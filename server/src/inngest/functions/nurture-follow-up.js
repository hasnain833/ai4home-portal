import { randomUUID } from "crypto";
import { inngest } from "../../lib/inngest.js";
import prisma from "../../lib/prisma.js";
import { canSpendWhere } from "../../lib/billing.js";
import { companyHasFeature } from "../../lib/features.js";
import { LEAD_STATUS } from "../../lib/lead-statuses.js";
import { getSenderIdentity } from "../../lib/messaging-config.js";
import { getOrCreateLeadBookingToken } from "../../lib/public-tokens.js";
import { escapeHtml, leadUnsubscribeHeaders, leadUnsubscribeUrl } from "../../lib/utils.js";
import { resumeAutomaticLead } from "../../services/auto-nurture.service.js";
import { ComplianceService } from "../../services/compliance-service.js";
import { MailService } from "../../services/mail-service.js";
import { sendSms } from "../../services/sms.service.js";
import { Templates } from "../../services/templates.js";

const DAY_MS = 86_400_000;
const QUIET_DAYS = 3;
const BATCH = 100;
const daysAgo = (n) => new Date(Date.now() - n * DAY_MS);

const OPEN_LEAD = { archived: false, status: { notIn: [LEAD_STATUS.CLOSED_WON, LEAD_STATUS.CLOSED_LOST, LEAD_STATUS.UNSUBSCRIBED] } };
const NURTURE_ON = { kind: "AUTO_180", status: "Active" };
const COMPANY_ON = { suspendedAt: null, ...canSpendWhere() };

/** Buyers who replied or booked, then went quiet. Someone a person is handling is left alone. */
export function findQuietLeads() {
  return prisma.campaignEnrollment.findMany({
    where: {
      status: "EXITED",
      exitedReason: { in: ["REPLY", "APPOINTMENT"] },
      // Older exits stay closed, so switching this on never wakes up old lists.
      updatedAt: { lt: daysAgo(QUIET_DAYS), gt: daysAgo(30) },
      campaign: { ...NURTURE_ON, company: COMPANY_ON },
      lead: {
        ...OPEN_LEAD,
        schedulingConversations: { none: { OR: [{ status: "ESCALATED" }, { updatedAt: { gt: daysAgo(QUIET_DAYS) } }] } },
        appointments: { none: { status: "CONFIRMED", time: { gt: daysAgo(QUIET_DAYS) } } },
      },
    },
    orderBy: { updatedAt: "asc" },
    take: BATCH,
    select: { id: true, leadId: true, campaignId: true, lead: { select: { companyId: true } } },
  });
}

/** We don't know who turned up, so one message covers both. */
export function afterVisitText({ firstName, companyName, isCall, link }) {
  const what = isCall ? "call" : "visit";
  return {
    subject: `After your ${what} with ${companyName}`,
    email: `Hi ${firstName},\n\nThank you for making time for ${companyName}. If we spoke, what did you think? Reply with any question that came up and we'll get you an answer.\n\nIf we missed each other, that's no problem. You can pick a new time here: ${link}`,
    sms: `Hi ${firstName}, thanks for making time for ${companyName}. Any questions after your ${what}? Just reply. If we missed each other, pick a new time: ${link}`,
  };
}

export async function sendAfterVisit(appt) {
  const { lead } = appt;
  const stepId = `after-visit:${appt.id}`;
  if (await prisma.messageUsage.findFirst({ where: { leadId: lead.id, stepId }, select: { id: true } })) return false;
  if (!(await companyHasFeature(lead.companyId, "sales.nurture"))) return false;
  const allowed = async (channel) => (await ComplianceService.validateOutboundMessage(lead.id, channel, { marketing: true })).allowed;
  const channel = (await allowed("EMAIL")) ? "EMAIL" : (await allowed("SMS")) ? "SMS" : null;
  if (!channel) return false;

  const companyName = lead.company?.name || "us";
  const link = `${process.env.NEXT_PUBLIC_URL || "http://localhost:3000"}/book/${await getOrCreateLeadBookingToken(lead.id)}`;
  const text = afterVisitText({ firstName: lead.firstName || "there", companyName, isCall: appt.locationType === "PHONE", link });
  const track = { leadId: lead.id, stepId };
  if (channel === "SMS") {
    await sendSms({ to: lead.phone, body: ComplianceService.addSmsOptOutSuffix(text.sms), companyId: lead.companyId, source: "nurture", track });
    return true;
  }
  const { replyTo } = await getSenderIdentity(lead.companyId);
  const trackId = randomUUID();
  await MailService.sendEmail({
    to: lead.email,
    subject: text.subject,
    html: Templates.getNurtureEmail(escapeHtml(text.email).replace(/\n/g, "<br />"), {
      companyName,
      phone: lead.company?.phone,
      email: lead.company?.email,
      address: lead.company?.address,
      unsubscribeUrl: leadUnsubscribeUrl(lead.id),
    }),
    fromName: companyName,
    replyTo,
    companyId: lead.companyId,
    source: "nurture",
    headers: { ...leadUnsubscribeHeaders(lead.id), "X-Mailin-Tag": "after-visit", "X-Mailin-custom": trackId },
    track: { ...track, providerMessageId: trackId },
  });
  return true;
}

export const nurtureFollowUp = inngest.createFunction(
  { id: "nurture-follow-up", concurrency: 1, triggers: [{ cron: "20 * * * *" }] },
  async ({ step }) => {
    const visits = await step.run("find-visits", async () => {
      const rows = await prisma.salesAppointment.findMany({
        where: {
          status: { in: ["CONFIRMED", "COMPLETED"] },
          time: { gt: daysAgo(3), lt: daysAgo(1) },
          lead: {
            ...OPEN_LEAD,
            company: { ...COMPANY_ON, campaigns: { some: NURTURE_ON } },
            appointments: { none: { status: "CONFIRMED", time: { gt: new Date() } } },
          },
        },
        orderBy: { time: "asc" },
        select: { id: true },
        take: BATCH,
      });
      return rows.map((r) => r.id);
    });
    for (const id of visits) {
      await step.run(`after-visit-${id}`, async () =>
        sendAfterVisit(await prisma.salesAppointment.findUnique({ where: { id }, include: { lead: { include: { company: true } } } })),
      );
    }

    const resumed = await step.run("resume-quiet", async () => {
      const woken = [];
      for (const row of await findQuietLeads()) {
        if (await resumeAutomaticLead(row)) woken.push({ enrollmentId: row.id, leadId: row.leadId, campaignId: row.campaignId, companyId: row.lead.companyId });
      }
      return woken;
    });
    if (resumed.length) await step.sendEvent("wake-quiet", resumed.map((data) => ({ name: "campaign.enrollment.started", data })));
    return { visits: visits.length, resumed: resumed.length };
  },
);
