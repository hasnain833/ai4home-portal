// Super Admin control of a company's credits, trial and limits, plus the change history and AI models.
// Nothing here charges a card or changes a Stripe subscription.
import { randomUUID } from "node:crypto";
import prisma from "../lib/prisma.js";
import { writeAuditLog } from "../lib/audit.js";
import { adjustCredits } from "../lib/credits.js";
import { LIVE_STATUSES, accessState } from "../lib/billing.js";
import { PLANS, getPlan } from "../lib/plans.js";
import { COUNT_LIMITS, OVERRIDE_LIMITS, cleanLimitOverrides, countUsed, creditOverrides, emailPauseKey } from "../lib/plan-limits.js";
import { AI_MODELS, AI_MODELS_SETTING_KEY, SERVER_MODELS, forgetAiModels, getAiModels } from "../lib/ai-config.js";
import { modelWorks } from "../lib/llm.js";

const MAX_CREDITS = 10_000_000;
const MAX_TRIAL_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

const SELECT = {
  id: true, plan: true, limits: true, trialEndsAt: true, subscriptionStatus: true, billingInterval: true,
  currentPeriodEnd: true, cancelAtPeriodEnd: true, creditBalanceMicros: true, creditBudgetMicros: true,
  setupFeeCents: true, setupFeePaidAt: true,
};
const load = (id) => prisma.company.findUnique({ where: { id }, select: SELECT });
const NOT_FOUND = { message: "Company not found." };
const audit = (req, action, metadata) => writeAuditLog({
  req, action, companyId: req.params.companyId, targetType: "Company", targetId: req.params.companyId, metadata,
});

async function billingState(company) {
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const [month, ledger, reasons, emailPause, ...used] = await Promise.all([
    prisma.messageUsage.aggregate({ where: { companyId: company.id, createdAt: { gte: monthStart } }, _sum: { costMicros: true, chargedMicros: true } }),
    prisma.creditLedger.findMany({ where: { companyId: company.id, kind: { not: "usage" } }, orderBy: { createdAt: "desc" }, take: 10 }),
    prisma.auditLog.findMany({ where: { companyId: company.id, action: "company.credits_adjusted" }, orderBy: { createdAt: "desc" }, take: 10 }),
    prisma.platformSetting.findUnique({ where: { key: emailPauseKey(company.id) } }),
    ...COUNT_LIMITS.map((key) => countUsed(prisma, company.id, key)),
  ]);
  const reasonOf = new Map(reasons.map((r) => [r.metadata?.reference, r]));
  return {
    plan: company.plan,
    planName: getPlan(company.plan).name,
    status: company.subscriptionStatus,
    stripeLive: LIVE_STATUSES.has(company.subscriptionStatus),
    interval: company.billingInterval,
    currentPeriodEnd: company.currentPeriodEnd,
    cancelAtPeriodEnd: company.cancelAtPeriodEnd,
    trialEndsAt: company.trialEndsAt,
    lockedReason: accessState(company).reason,
    emailPause: emailPause?.value || null,
    balanceMicros: Number(company.creditBalanceMicros),
    budgetMicros: Number(company.creditBudgetMicros),
    plans: Object.entries(PLANS).map(([id, plan]) => ({ id, name: plan.name })),
    setupFee: { cents: company.setupFeeCents ?? null, paidAt: company.setupFeePaidAt ?? null },
    usage: Object.fromEntries(COUNT_LIMITS.map((key, i) => [key, used[i]])),
    month: { costMicros: month._sum.costMicros || 0, chargedMicros: month._sum.chargedMicros || 0 },
    ledger: ledger.map((e) => ({
      id: e.id, kind: e.kind, amountMicros: Number(e.amountMicros), balanceMicros: Number(e.balanceMicros), createdAt: e.createdAt,
      reason: reasonOf.get(e.reference)?.metadata?.reason || null, by: reasonOf.get(e.reference)?.actorEmail || null,
    })),
    planLimits: Object.fromEntries(OVERRIDE_LIMITS.map((key) => [key, getPlan(company.plan).limits[key] ?? null])),
    limitOverrides: cleanLimitOverrides(company.limits),
    enterpriseLimits: Object.fromEntries(OVERRIDE_LIMITS.map((key) => [key, getPlan("enterprise").limits[key] ?? null])),
  };
}

export const getCompanyBilling = async (req, res) => {
  const company = await load(req.params.companyId);
  if (!company) return res.status(404).json(NOT_FOUND);
  return res.json(await billingState(company));
};

export const adjustCompanyCredits = async (req, res) => {
  const { credits } = req.body || {};
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 500) : "";
  if (!Number.isInteger(credits) || !credits || Math.abs(credits) > MAX_CREDITS) {
    return res.status(400).json({ message: `Enter whole credits, up to ${MAX_CREDITS.toLocaleString("en-US")}.` });
  }
  if (reason.length < 5) return res.status(400).json({ message: "Give a short reason (5 characters or more). It is kept in the history." });
  const { companyId } = req.params;
  if (!(await load(companyId))) return res.status(404).json(NOT_FOUND);

  const reference = `admin:${randomUUID()}`;
  const result = await adjustCredits(companyId, credits * 1000, reference);
  await audit(req, "company.credits_adjusted", { requestedMicros: credits * 1000, ...result, reason, reference });
  return res.json(await billingState(await load(companyId)));
};

export const extendCompanyTrial = async (req, res) => {
  const { days } = req.body || {};
  if (!Number.isInteger(days) || days < 1 || days > MAX_TRIAL_DAYS) {
    return res.status(400).json({ message: `Enter 1 to ${MAX_TRIAL_DAYS} days.` });
  }
  const company = await load(req.params.companyId);
  if (!company) return res.status(404).json(NOT_FOUND);
  if (company.plan !== "trial" || LIVE_STATUSES.has(company.subscriptionStatus)) {
    return res.status(409).json({ message: "This company is not on a trial." });
  }
  // No end date means the trial never locks; giving it one would take access away.
  if (!company.trialEndsAt) return res.status(409).json({ message: "This trial has no end date, so there is nothing to extend." });
  const trialEndsAt = new Date(Math.max(Date.now(), +new Date(company.trialEndsAt)) + days * DAY_MS);
  await prisma.$transaction([
    prisma.company.update({ where: { id: company.id }, data: { trialEndsAt } }),
    prisma.creditGrant.updateMany({ where: { companyId: company.id, kind: "trial" }, data: { expiresAt: trialEndsAt } }),
  ]);
  await audit(req, "company.trial_extended", { days, before: company.trialEndsAt, after: trialEndsAt });
  return res.json(await billingState({ ...company, trialEndsAt }));
};

/** Replaces the company's own limits; {} returns to the plan's limits. */
export const updateCompanyLimits = async (req, res) => {
  const input = req.body?.limits;
  const limits = cleanLimitOverrides(input);
  if (!input || typeof input !== "object" || Object.keys(input).length !== Object.keys(limits).length) {
    return res.status(400).json({ message: "Each limit must be a whole number from 0 to 1,000,000, or unlimited." });
  }
  const company = await load(req.params.companyId);
  if (!company) return res.status(404).json(NOT_FOUND);
  // Custom credits live in the same field and are set on the Enterprise tab: keep them.
  const saved = { ...creditOverrides(company.limits), ...limits };
  await prisma.company.update({ where: { id: company.id }, data: { limits: saved } });
  await audit(req, "company.limits_updated", { before: cleanLimitOverrides(company.limits), after: limits });
  return res.json(await billingState({ ...company, limits: saved }));
};

/** Lifts a spam guard pause on marketing email. */
export const resumeCompanyEmail = async (req, res) => {
  const company = await load(req.params.companyId);
  if (!company) return res.status(404).json(NOT_FOUND);
  await prisma.platformSetting.deleteMany({ where: { key: emailPauseKey(company.id) } });
  await audit(req, "company.email_resumed", {});
  return res.json(await billingState(company));
};

// ---------- History of Super Admin changes ----------

// The audit log also holds builders' own activity; these prefixes are the platform team's.
const HISTORY_GROUPS = {
  billing: ["company.credits_", "company.trial_", "company.limits_", "company.plan_", "company.setup_fee_", "company.enterprise_"],
  companies: ["company.features_", "COMPANY_VERIF", "COMPANY_WORKSPACES_", "COMPANY_SUSPENDED", "COMPANY_REACTIVATED", "COMPANY_ONBOARDING", "COMPANY_SMS_UPDATED", "USER_ACCESS_"],
  ai: ["platform.ai_", "sales_agent_prompt.", "warranty_agent_prompt.", "help_agent.", "prompt_lab.", "sales_coach.prompts"],
  platform: ["PLATFORM_", "platform_salesforce.", "admin_calendar.", "HANDOFF_", "SUPER_STAFF_"],
  support: ["SUPPORT_LEAD_ACCESS"],
};
const HISTORY_PAGE = 50;

export const getAdminHistory = async (req, res) => {
  const { group, companyId } = req.query;
  const page = Math.min(1000, Math.max(1, Number.parseInt(req.query.page, 10) || 1));
  const prefixes = Object.hasOwn(HISTORY_GROUPS, String(group)) ? HISTORY_GROUPS[group] : Object.values(HISTORY_GROUPS).flat();
  const rows = await prisma.auditLog.findMany({
    where: { OR: prefixes.map((startsWith) => ({ action: { startsWith } })), ...(companyId && { companyId: String(companyId) }) },
    select: { id: true, companyId: true, actorEmail: true, action: true, metadata: true, createdAt: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * HISTORY_PAGE,
    take: HISTORY_PAGE + 1,
  });
  const entries = rows.slice(0, HISTORY_PAGE);
  const companies = await prisma.company.findMany({
    where: { id: { in: [...new Set(entries.map((e) => e.companyId).filter(Boolean))] } }, select: { id: true, name: true },
  });
  const nameOf = new Map(companies.map((c) => [c.id, c.name]));
  return res.json({ page, more: rows.length > HISTORY_PAGE, entries: entries.map((e) => ({ ...e, companyName: nameOf.get(e.companyId) || null })) });
};

// ---------- AI models ----------

const modelState = async () => ({ options: AI_MODELS, current: await getAiModels(), server: SERVER_MODELS });

export const getModels = async (req, res) => res.json(await modelState());

/** Saves the main and fast model after a small live call to each new one. */
export const updateModels = async (req, res) => {
  const next = { main: req.body?.main, fast: req.body?.fast };
  if (!Object.values(next).every((id) => AI_MODELS.some((m) => m.id === id))) {
    return res.status(400).json({ message: "Choose a main and a fast model from the list." });
  }
  forgetAiModels();
  const before = await getAiModels();
  const inUse = new Set(Object.values(before));
  for (const id of new Set(Object.values(next).filter((m) => !inUse.has(m)))) {
    if (!(await modelWorks(id))) {
      return res.status(502).json({ message: `${AI_MODELS.find((m) => m.id === id).name} did not answer a test call, so nothing was changed.` });
    }
  }
  await prisma.platformSetting.upsert({
    where: { key: AI_MODELS_SETTING_KEY }, create: { key: AI_MODELS_SETTING_KEY, value: next }, update: { value: next },
  });
  forgetAiModels();
  await writeAuditLog({ req, action: "platform.ai_models_updated", targetType: "PlatformSetting", targetId: AI_MODELS_SETTING_KEY, metadata: { before, after: next } });
  return res.json(await modelState());
};
