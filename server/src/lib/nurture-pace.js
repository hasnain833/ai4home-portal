import prisma from "./prisma.js";

const DAY_MS = 86_400_000;
const WEEKLY_LIMIT = { EMAIL: 3, SMS: 2 };
const SILENT_AFTER = 5;
export const SILENT_DELAY_FACTOR = 2;

/** When this lead may get another marketing message, or null for now. Counts every campaign. */
export async function weeklyHoldUntil(leadId, channel, now = new Date()) {
  const limit = WEEKLY_LIMIT[channel];
  if (!limit) return null;
  const sent = await prisma.messageUsage.findMany({
    where: { leadId, channel, outcome: "sent", campaignId: { not: null }, createdAt: { gt: new Date(now - 7 * DAY_MS) } },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: { createdAt: true },
  });
  return sent.length < limit ? null : new Date(sent.at(-1).createdAt.getTime() + 7 * DAY_MS);
}

/** True when the last emails were all ignored. Never true until open tracking works for this company. */
export async function isSilent(leadId, companyId) {
  const last = await prisma.messageUsage.findMany({
    where: { leadId, channel: "EMAIL", outcome: "sent", campaignId: { not: null } },
    orderBy: { createdAt: "desc" },
    take: SILENT_AFTER,
    select: { openedAt: true, clickedAt: true, repliedAt: true },
  });
  if (last.length < SILENT_AFTER || last.some((m) => m.openedAt || m.clickedAt || m.repliedAt)) return false;
  return !!(await prisma.messageUsage.findFirst({ where: { companyId, channel: "EMAIL", openedAt: { not: null } }, select: { id: true } }));
}

/** After a click the next message comes within a day. Returns the enrollment to wake, or null. */
export async function pullForward(providerMessageId, now = new Date()) {
  const usage = await prisma.messageUsage.findFirst({
    where: { providerMessageId, source: "nurture" },
    select: { leadId: true, campaignId: true, companyId: true },
  });
  if (!usage?.leadId || !usage.campaignId) return null;
  const soon = new Date(now.getTime() + DAY_MS);
  const where = { leadId: usage.leadId, campaignId: usage.campaignId, status: "ACTIVE", nextRunAt: { gt: soon } };
  const row = await prisma.campaignEnrollment.findFirst({ where, select: { id: true } });
  if (!row) return null;
  const { count } = await prisma.campaignEnrollment.updateMany({ where: { ...where, id: row.id }, data: { nextRunAt: soon } });
  return count ? { ...usage, enrollmentId: row.id } : null;
}
