import { inngest } from "../../lib/inngest.js";
import { ComplianceService } from "../../services/compliance-service.js";
import prisma from "../../lib/prisma.js";
import { MailService, MAIL_OUTCOME } from "../../services/mail-service.js";
import { MessagingService } from "../../services/messaging-service.js";
import { SMS_OUTCOME, smsSent, smsConversationHold } from "../../services/sms.service.js";
import { getSenderIdentity, missingChannelsForSteps } from "../../lib/messaging-config.js";
import { deadLetterJob } from "../../lib/dead-letter.js";
import { renderMergeFields, leadMergeVars, escapeHtml } from "../../lib/utils.js";
import { Templates } from "../../services/templates.js";
import { DEFAULT_LEAD_STATUSES, LEAD_STATUS } from "../../lib/lead-statuses.js";
import { ensureAutoCampaign, isNewLeadEvent, enrollAutomaticLead } from "../../services/auto-nurture.service.js";
import { companyHasFeature } from "../../lib/features.js";
import { hasCredits } from "../../lib/credits.js";
import { dailyLimitReached, planRoom } from "../../lib/plan-limits.js";

const SEND_CHANNELS = { SEND_EMAIL: "EMAIL", SEND_SMS: "SMS" };

/** True when a rule for this trigger sends on a channel that is at today's limit. */
export async function dailyLimitHolds({ companyId, triggerEvent, ruleId }) {
  const rules = await prisma.marketingRule.findMany({
    where: { companyId, triggerEvent, isActive: true, ...(ruleId ? { id: ruleId } : {}) },
    select: { actions: true },
  });
  const channels = new Set(rules.flatMap((r) => (Array.isArray(r.actions) ? r.actions : []).map((a) => SEND_CHANNELS[a?.type]).filter(Boolean)));
  for (const channel of channels) if (await dailyLimitReached(companyId, channel, "automation")) return true;
  return false;
}


export function mergeFields(template, lead, html = false) {
  return renderMergeFields(template, leadMergeVars(lead), {
    html,
    blankUnknown: true,
  });
}

function leadFieldValue(lead, field) {
  if (!lead) return undefined;
  return lead[field];
}

function evaluateCondition(lead, cond) {
  const { field, operator, value } = cond || {};
  if (!field || !operator) return true;
  const actual = leadFieldValue(lead, field);
  const op = String(operator).toUpperCase();

  switch (op) {
    case "EQUALS":
      if (typeof actual === "boolean") return actual === (value === true || value === "true");
      return String(actual ?? "") === String(value ?? "");
    case "NOT_EQUALS":
      return String(actual ?? "") !== String(value ?? "");
    case "CONTAINS":
      if (Array.isArray(actual)) return actual.includes(value); // e.g. tags
      return String(actual ?? "").toLowerCase().includes(String(value ?? "").toLowerCase());
    case "IN": {
      const arr = Array.isArray(value) ? value : String(value ?? "").split(",").map((s) => s.trim());
      return arr.includes(String(actual ?? ""));
    }
    case "IS_TRUE":
      return actual === true;
    case "IS_FALSE":
      return actual === false;
    case "OLDER_THAN_DAYS": {
      const d = actual ? new Date(actual) : null;
      if (!d || isNaN(d.getTime())) return false;
      return d.getTime() < Date.now() - Number(value) * 86400000;
    }
    case "NEWER_THAN_DAYS": {
      const d = actual ? new Date(actual) : null;
      if (!d || isNaN(d.getTime())) return false;
      return d.getTime() > Date.now() - Number(value) * 86400000;
    }
    default:
      return true;
  }
}

export function evaluateConditions(lead, conditions) {
  if (!Array.isArray(conditions) || conditions.length === 0) return true;
  return conditions.every((c) => evaluateCondition(lead, c));
}

export async function executeAction(action, lead, ctx = {}) {
  const type = String(action?.type || "").toUpperCase();
  const params = action?.params || {};
  const budget = ctx.sendBudget;
  const loadMessaging = ctx.loadMessaging || (() => getSenderIdentity(lead.companyId));

  switch (type) {
    case "PAUSE_CAMPAIGNS": {
      const r = await prisma.campaignEnrollment.updateMany({
        where: { leadId: lead.id, status: "ACTIVE" },
        data: { status: "PAUSED" },
      });
      return { type, paused: r.count };
    }

    case "ENROLL_CAMPAIGN": {
      const campaignId = params.campaignId;
      if (!campaignId) return { type, error: "missing campaignId" };
      const campaign = await prisma.campaign.findFirst({
        where: { id: campaignId, companyId: lead.companyId },
        include: { steps: { select: { type: true } } },
      });
      if (!campaign) return { type, error: "campaign not found" };

      const missing = await missingChannelsForSteps(lead.companyId, campaign.steps);
      if (missing.length) {
        return { type, skipped: `${missing.join(" and ").toLowerCase()} not configured` };
      }

      const existing = await prisma.campaignEnrollment.findUnique({
        where: { leadId_campaignId: { leadId: lead.id, campaignId } },
      });
      if (existing && (existing.status === "ACTIVE" || existing.status === "PAUSED")) {
        return { type, skipped: "already enrolled" };
      }
      let enrollment;
      if (campaign.kind === "AUTO_180") {
        const result = await enrollAutomaticLead(campaign, lead, { olderLeads: !!params.olderLeads });
        if (result.skipped) return { type, ...result };
        enrollment = result.enrollment;
      } else {
        if (!(await companyHasFeature(lead.companyId, "sales.campaigns"))) return { type, skipped: "Campaigns are not included or are switched off." };
        // Reopening a finished campaign makes it active again, so it counts toward the plan's limit.
        if (campaign.status === "Completed" && (await planRoom(lead.companyId, "campaigns")) < 1) return { type, skipped: "The plan's limit of active campaigns is reached." };
        enrollment = await prisma.campaignEnrollment.upsert({
          where: { leadId_campaignId: { leadId: lead.id, campaignId } },
          create: { leadId: lead.id, campaignId, status: "ACTIVE", currentStepPosition: 1 },
          update: { status: "ACTIVE", currentStepPosition: 1, exitedReason: null, nextRunAt: null },
        });
      }
      if (lead.status === LEAD_STATUS.NEW) {
        await prisma.lead.update({
          where: { id: lead.id },
          data: { status: LEAD_STATUS.NURTURING },
        });
      }
      // A campaign completes when its last lead finishes; a new lead opens it again. Only this lead
      // starts at step 1: every enrollment keeps its own position, and finished leads stay finished.
      const { count: reopened } = await prisma.campaign.updateMany({
        where: { id: campaignId, status: "Completed" },
        data: { status: "Active" },
      });
      if (reopened || campaign.status === "Active") {
        await inngest.send({
          name: "campaign.enrollment.started",
          data: { leadId: lead.id, campaignId, enrollmentId: enrollment.id, companyId: lead.companyId },
        });
      }
      return { type, enrolled: campaignId };
    }

    case "UPDATE_STATUS": {
      const newStatus = params.newStatus || params.status;
      if (!newStatus) return { type, error: "missing status" };
      if (!DEFAULT_LEAD_STATUSES.includes(newStatus)) return { type, error: "invalid status" };
      await prisma.lead.update({ where: { id: lead.id }, data: { status: newStatus } });
      return { type, status: newStatus };
    }

    case "UPDATE_TAGS": {
      const toAdd = Array.isArray(params.tags)
        ? params.tags
        : String(params.tags || "").split(",").map((t) => t.trim()).filter(Boolean);
      if (!toAdd.length) return { type, error: "missing tags" };
      const merged = Array.from(new Set([...(lead.tags || []), ...toAdd]));
      await prisma.lead.update({ where: { id: lead.id }, data: { tags: merged } });
      return { type, tags: merged };
    }

    case "NOTIFY_OWNER": {
      const owner = lead.ownerId
        ? await prisma.user.findUnique({ where: { id: lead.ownerId }, select: { email: true, name: true } })
        : null;
      const to = owner?.email || lead.company?.email;
      if (!to) return { type, skipped: "no owner/company email" };
      const { replyTo } = await loadMessaging();
      const notifyResult = await MailService.sendEmail({
        to,
        subject: `[Automation] Follow up: ${lead.firstName} ${lead.lastName}`,
        html: Templates.getNotifyOwnerEmail(
          `${escapeHtml(lead.firstName)} ${escapeHtml(lead.lastName)}`,
          escapeHtml(lead.email || lead.phone || "no contact"),
          escapeHtml(params.message || "Please review this lead in the Sales workspace."),
          lead.company?.name
        ),
        replyTo,
        companyId: lead.companyId,
        // A staff alert, not marketing: outside the daily limit.
        source: "automation-alert",
      });
      if (notifyResult.outcome === MAIL_OUTCOME.NOT_CONFIGURED) {
        return { type, skipped: "email not configured" };
      }
      if (!notifyResult.success) {
        return { type, failed: true, to, error: notifyResult.error || "Unknown error" };
      }
      return { type, notified: to };
    }

    case "SEND_EMAIL": {
      if (!lead.email) return { type, skipped: "no email" };
      const optInRequired = lead.company?.complianceOptInRequired ?? true;
      if (optInRequired && !lead.emailOptIn) return { type, skipped: "no email opt-in" };
      if (budget && budget.remaining <= 0) return { type, skipped: "daily cap reached" };
      const subject = mergeFields(params.subject || "A quick note", lead, false);
      const html = `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">${mergeFields(params.body || "", lead, true)}</div>`;
      const { replyTo } = await loadMessaging();
      const r = await MessagingService.sendEmail({ companyId: lead.companyId, to: lead.email, subject, html, replyTo, source: "automation" });
      if (r?.blocked) return { type, skipped: r.reason || "send blocked" };
      if (r?.outcome === MAIL_OUTCOME.NOT_CONFIGURED) return { type, skipped: "email not configured" };
      if (!r?.success) return { type, failed: true, to: lead.email, error: r?.error || "Unknown error" };
      if (budget) budget.remaining -= 1;
      return { type, sent: true, to: lead.email };
    }

    case "SEND_SMS": {
      if (!lead.phone) return { type, skipped: "no phone" };
      if (!lead.smsOptIn) return { type, skipped: "no sms opt-in" };
      if (budget && budget.remaining <= 0) return { type, skipped: "daily cap reached" };
      // Same gate as campaigns: suppression and quiet hours (TCPA). ponytail: a text in quiet hours
      // is skipped, not delayed; add a sleep-until-morning step if builders need it delivered.
      const gate = await ComplianceService.validateOutboundMessage(lead.id, "SMS", { marketing: true });
      if (!gate.allowed) return { type, skipped: gate.reason };
      // Shared number: while another sender is in a conversation with this phone, a text from us
      // would mix the two and route the reply wrongly. Skipped like quiet hours, not delayed.
      if (await smsConversationHold(lead.phone, lead.companyId)) {
        return { type, skipped: "another sender is in a conversation with this phone" };
      }
      const body = mergeFields(params.body || "", lead, false);
      if (!body.trim()) return { type, skipped: "empty body" };
      const r = await MessagingService.sendSms({ companyId: lead.companyId, to: lead.phone, body, source: "automation" });
      if (r?.blocked) return { type, skipped: r.reason || "send blocked" };
      if (r?.outcome === SMS_OUTCOME.NOT_CONFIGURED) return { type, skipped: "sms not configured" };
      if (r?.outcome === SMS_OUTCOME.SKIPPED) return { type, skipped: r.error };
      if (!smsSent(r)) return { type, failed: true, to: lead.phone, error: r?.error || "Unknown error" };
      if (budget) budget.remaining -= 1;
      return { type, sent: true, to: lead.phone };
    }
    case "CREATE_TASK": {
      const title = mergeFields(params.title || params.message || "Follow up with lead", lead, false);
      const dueInDays = Number(params.dueInDays);
      const dueAt = Number.isFinite(dueInDays) && dueInDays > 0
        ? new Date(Date.now() + dueInDays * 86400000)
        : null;
      return { type, task: true, title, dueAt, skippedPersistence: "task storage unavailable" };
    }

    case "DRAFT_ANNOUNCEMENT": {
      const ann = await prisma.announcement.create({
        data: {
          companyId: lead.companyId,
          title: params.title || "Automation-drafted announcement",
          subject: params.subject || params.title || "News update",
          body: params.body || "",
          channel: params.channel || "EMAIL",
          status: "Draft",
        },
      });
      return { type, announcementId: ann.id };
    }

    default:
      return { type: type || "UNKNOWN", skipped: "unsupported action" };
  }
}

function countSentActions(runs) {
  let n = 0;
  for (const r of runs || []) {
    const acts = Array.isArray(r.actionsTaken) ? r.actionsTaken : [];
    for (const a of acts) if (a && a.sent === true) n += 1;
  }
  return n;
}

/** ruleId: a date-based event is sent for one rule and must run only that one. */
export async function evaluateRulesForTrigger({ companyId, leadId, triggerEvent, ruleId }) {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { automationsKillSwitch: true, automationDailyCap: true },
  });
  if (!company || company.automationsKillSwitch) {
    return { status: "skipped", reason: "kill-switch-or-no-company" };
  }
  if (!(await companyHasFeature(companyId, "sales.automations"))) {
    return { status: "skipped", reason: "feature-off" };
  }

  const rules = await prisma.marketingRule.findMany({
    where: { companyId, triggerEvent, isActive: true, ...(ruleId ? { id: ruleId } : {}) },
  });
  if (rules.length === 0) return { status: "no-rules", triggerEvent };

  const lead = leadId
    ? await prisma.lead.findUnique({ where: { id: leadId }, include: { company: true } })
    : null;

  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const cap = company.automationDailyCap ?? 1000;
  const todaysRuns = await prisma.marketingRuleRun.findMany({
    where: { companyId, matched: true, createdAt: { gte: startOfDay } },
    select: { actionsTaken: true },
    take: 10000,
  });
  const sendBudget = { remaining: Math.max(0, cap - countSentActions(todaysRuns)) };
  // Lazily loaded once, then shared by every action this trigger runs.
  let messagingPromise = null;
  const loadMessaging = () => (messagingPromise ||= getSenderIdentity(companyId));

  let executed = 0;
  for (const rule of rules) {
    if (leadId) {
      const since = new Date(Date.now() - (rule.cooldownHours || 24) * 3600 * 1000);
      const recent = await prisma.marketingRuleRun.findFirst({
        where: { ruleId: rule.id, leadId, matched: true, createdAt: { gte: since } },
      });
      if (recent) {
        await prisma.marketingRuleRun.create({
          data: { ruleId: rule.id, companyId, leadId, triggerEvent, matched: false, outcome: "SKIPPED_COOLDOWN" },
        });
        continue;
      }
    }

    // Conditions
    if (!evaluateConditions(lead, rule.conditions)) {
      await prisma.marketingRuleRun.create({
        data: { ruleId: rule.id, companyId, leadId, triggerEvent, matched: false, outcome: "SKIPPED_CONDITIONS" },
      });
      continue;
    }

    // Actions
    const actionsTaken = [];
    let outcome = "MATCHED";
    try {
      if (lead) {
        for (const action of rule.actions || []) {
          actionsTaken.push(await executeAction(action, lead, { sendBudget, loadMessaging }));
        }
      }
    } catch (e) {
      outcome = "ERROR";
      actionsTaken.push({ error: e?.message || String(e) });
    }

    await prisma.marketingRuleRun.create({
      data: { ruleId: rule.id, companyId, leadId, triggerEvent, matched: true, actionsTaken, outcome },
    });
    await prisma.marketingRule.update({
      where: { id: rule.id },
      data: { runCount: { increment: 1 }, lastTriggeredAt: new Date() },
    });
    executed += 1;
  }

  return { status: "done", triggerEvent, rulesEvaluated: rules.length, executed };
}

export const runAutomationRules = inngest.createFunction(
  {
    id: "run-automation-rules",
    // One run at a time per lead: two at once would both pass the cooldown check and send twice.
    concurrency: [{ key: "event.data.companyId", limit: 5 }, { key: "event.data.leadId", limit: 1 }],
    triggers: [{ event: "automation.trigger" }],
    onFailure: async ({ event, error }) =>
      deadLetterJob({ functionId: "run-automation-rules", event, error }),
  },
  async ({ event, step }) => {
    const { companyId, leadId, event: triggerEvent, context } = event.data;

    if (leadId && isNewLeadEvent(triggerEvent, context)) {
      await step.run("auto-nurture-enroll", async () => {
        if (!(await companyHasFeature(companyId, "sales.nurture"))) return { skipped: "nurture is not switched on for this company" };
        const campaign = await ensureAutoCampaign(companyId);
        if (campaign.status !== "Active") return { skipped: "180-day nurture is switched off" };
        const lead = await prisma.lead.findUnique({ where: { id: leadId } });
        if (!lead) return { skipped: "lead not found" };
        return executeAction({ type: "ENROLL_CAMPAIGN", params: { campaignId: campaign.id, olderLeads: !!context?.olderLeads } }, lead);
      });
    }

    // At 0 credits wait for a top-up (checked every 6 hours, up to 7 days) so the sends aren't lost.
    for (let i = 0; i < 28 && !(await step.run(`credits-check-${i}`, () => hasCredits(companyId))); i++) {
      await step.sleep(`wait-for-credits-${i}`, "6h");
    }

    // Over today's email or text limit: wait for the next UTC day (up to 7 days) instead of failing.
    // ponytail: runs that wake together can still pass the check and overshoot; add a per-company queue if that shows up.
    for (let i = 0; i < 7; i++) {
      const until = await step.run(`daily-limit-check-${i}`, async () =>
        (await dailyLimitHolds({ companyId, triggerEvent, ruleId: context?.ruleId })) ? new Date(new Date().setUTCHours(24, 5, 0, 0)).toISOString() : null);
      if (!until) break;
      await step.sleepUntil(`wait-for-next-day-${i}`, until);
    }

    return await step.run("evaluate-rules", async () =>
      evaluateRulesForTrigger({ companyId, leadId, triggerEvent, ruleId: context?.ruleId })
    );
  }
);

const DATE_RULE_PAGE_SIZE = 500;

export const automationDateTriggers = inngest.createFunction(
  { id: "automation-date-based-triggers", triggers: [{ cron: "0 13 * * *" }] },
  async ({ step }) => {
    const rules = await step.run("load-date-rules", () =>
      prisma.marketingRule.findMany({
        where: { triggerEvent: "DATE_BASED", isActive: true, company: { automationsKillSwitch: false } },
        select: { id: true, companyId: true, conditions: true },
      }),
    );

    const day = await step.run("today", () => new Date().toISOString().slice(0, 10));
    let enqueued = 0;
    for (const rule of rules) {
      let cursor = null;
      for (let page = 0; ; page++) {
        const result = await step.run(`rule-${rule.id}-page-${page}`, async () => {
          const leads = await prisma.lead.findMany({
            where: { companyId: rule.companyId, archived: false },
            orderBy: { id: "asc" },
            take: DATE_RULE_PAGE_SIZE,
            ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
          });
          const events = leads
            .filter((lead) => evaluateConditions(lead, rule.conditions))
            .map((lead) => ({
              // Inngest drops a repeated id, so a retried page does not run the rule twice.
              id: `date-rule-${rule.id}-${lead.id}-${day}`,
              name: "automation.trigger",
              data: { companyId: rule.companyId, leadId: lead.id, event: "DATE_BASED", context: { ruleId: rule.id } },
            }));
          if (events.length) await inngest.send(events);
          return {
            sent: events.length,
            next: leads.length === DATE_RULE_PAGE_SIZE ? leads[leads.length - 1].id : null,
          };
        });
        enqueued += result.sent;
        if (!result.next) break;
        cursor = result.next;
      }
    }
    return { status: "done", rules: rules.length, enqueued };
  }
);
