import prisma from "./prisma.js";
import { getPlan } from "./plans.js";

export class PlanLimitError extends Error {
  constructor(limit, maximum) {
    const label = { teamSeats: "team members", kbDocuments: "knowledge base documents", nurturedLeads: "leads in automatic nurture", communities: "communities", homes: "homes", activeLeads: "active leads", campaigns: "active campaigns" }[limit];
    super(`Your plan allows ${maximum} ${label}. Upgrade your plan to add more.`);
    this.status = 403;
    this.expose = true;
    this.code = "PLAN_LIMIT_REACHED";
    this.limit = limit;
    this.maximum = maximum;
  }
}

export const COUNT_LIMITS = ["teamSeats", "kbDocuments", "nurturedLeads", "communities", "homes", "activeLeads", "campaigns"];
export const DAILY_LIMITS = { EMAIL: "emailsPerDay", SMS: "smsSegmentsPerDay", AI: "aiCallsPerDay" };
/** Limits the Super Admin may set per company. */
export const OVERRIDE_LIMITS = [...COUNT_LIMITS, "csvImportRows", ...Object.values(DAILY_LIMITS)];
const MAX_LIMIT = 1_000_000;

/** Valid Super Admin overrides only: a whole number, or null for unlimited. */
export function cleanLimitOverrides(input) {
  return Object.fromEntries(OVERRIDE_LIMITS
    .filter((key) => input && Object.hasOwn(input, key) && (input[key] === null || (Number.isInteger(input[key]) && input[key] >= 0 && input[key] <= MAX_LIMIT)))
    .map((key) => [key, input[key]]));
}

export const CREDIT_LIMITS = ["monthlyCreditsMicros", "yearlyMonthlyCreditsMicros"];
const MAX_CREDIT_MICROS = 100_000_000_000;

/** Custom monthly credits (Enterprise): a positive whole number, never unlimited. */
export function creditOverrides(input) {
  return Object.fromEntries(CREDIT_LIMITS
    .filter((key) => input && Number.isInteger(input[key]) && input[key] > 0 && input[key] <= MAX_CREDIT_MICROS)
    .map((key) => [key, input[key]]));
}

/** The plan's limits with this company's own limits on top, and its own credits while on Enterprise. */
export const companyLimits = (company) => ({
  ...getPlan(company.plan).limits, ...cleanLimitOverrides(company.limits),
  ...(company.plan === "enterprise" && creditOverrides(company.limits)),
});

/** Leaving Enterprise drops the deal's own limits, credits and switched-off features. */
export const leavingEnterprise = (from, to) => (from === "enterprise" && to && to !== "enterprise" ? { limits: {}, features: {} } : {});

export const planLimitResponse = (error) => ({
  message: error.message, code: error.code, limit: error.limit, maximum: error.maximum,
});

// The same lock protects both KB upload paths, staff invitations and automatic
// nurture enrolment. Count and insertion must run inside this transaction.
export function withCompanyPlan(companyId, action) {
  if (!companyId) throw new Error("A company is required for plan limits.");
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Company" WHERE id = ${companyId} FOR UPDATE`;
    const company = await tx.company.findUnique({ where: { id: companyId } });
    if (!company) throw new Error("Company not found.");
    return action(tx, { ...getPlan(company.plan), limits: companyLimits(company) }, company);
  });
}

export async function assertPlanCapacity(tx, companyId, plan, limit) {
  const maximum = plan.limits[limit];
  if (maximum === undefined) throw new Error(`Unknown plan limit: ${limit}`);
  if (maximum === null) return;
  const used = await countUsed(tx, companyId, limit);
  if (used >= maximum) throw new PlanLimitError(limit, maximum);
}

/** How much of a limit a company uses now. */
export async function countUsed(tx, companyId, limit) {
  if (limit === "teamSeats") {
    return tx.user.count({ where: { companyId, role: { in: ["ADMIN", "STAFF"] } } });
  } else if (limit === "kbDocuments") {
    const [warranty, sales] = await Promise.all([
      tx.warrantyKB.count({ where: { companyId, scope: "COMPANY", isActive: true } }),
      tx.salesKB.count({ where: { companyId, scope: "COMPANY", isDeleted: false } }),
    ]);
    return warranty + sales;
  } else if (limit === "nurturedLeads") {
    return tx.campaignEnrollment.count({
      where: { campaign: { companyId, kind: "AUTO_180" }, status: { in: ["ACTIVE", "PAUSED"] } },
    });
  } else if (limit === "communities") {
    return tx.community.count({ where: { companyId } });
  } else if (limit === "homes") {
    return tx.property.count({ where: { companyId } });
  } else if (limit === "activeLeads") {
    return tx.lead.count({ where: { companyId, archived: false } });
  } else if (limit === "campaigns") {
    return tx.campaign.count({ where: { companyId, kind: "MANUAL", status: "Active" } });
  }
  throw new Error(`Unsupported count limit: ${limit}`);
}

// Email and SMS limits count marketing only; ticket and booking messages always go.
const MARKETING_SOURCES = ["nurture", "announcement", "automation"];

/** What counts toward today's (UTC) limit for this channel: emails, SMS segments or AI calls. */
export async function dailyUsed(companyId, channel) {
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  const where = { companyId, channel, outcome: "sent", createdAt: { gte: since }, ...(channel !== "AI" && { source: { in: MARKETING_SOURCES } }) };
  return channel === "SMS"
    ? (await prisma.messageUsage.aggregate({ where, _sum: { units: true } }))._sum.units || 0
    : prisma.messageUsage.count({ where });
}

// Marketing email stops while a spam guard pause is on; Super Admin resumes it.
export const emailPauseKey = (companyId) => `emailPause:${companyId}`;
export async function pauseMarketingEmail(companyId, reason) {
  const key = emailPauseKey(companyId);
  const value = { reason, at: new Date().toISOString() };
  const existing = await prisma.platformSetting.findUnique({ where: { key } });
  if (!existing) await prisma.platformSetting.create({ data: { key, value } }).catch(() => {});
  return !existing;
}

/** True when the company has used today's (UTC) limit for this channel. */
export async function dailyLimitReached(companyId, channel, source = null) {
  if (!companyId || (channel !== "AI" && !MARKETING_SOURCES.includes(source))) return false;
  if (channel === "EMAIL" && (await prisma.platformSetting.findUnique({ where: { key: emailPauseKey(companyId) } }))) return true;
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { plan: true, limits: true } });
  const max = company ? companyLimits(company)[DAILY_LIMITS[channel]] : null;
  if (max == null) return false;
  return (await dailyUsed(companyId, channel)) >= max;
}

export function createWithPlanLimit(companyId, limit, create) {
  return withCompanyPlan(companyId, async (tx, plan) => {
    await assertPlanCapacity(tx, companyId, plan, limit);
    return create(tx);
  });
}

/** How many more fit under the limit (Infinity when unlimited). */
export function planRoom(companyId, limit) {
  return withCompanyPlan(companyId, async (tx, plan) => {
    const maximum = plan.limits[limit];
    return maximum == null ? Infinity : Math.max(0, maximum - (await countUsed(tx, companyId, limit)));
  });
}

/** Throws when adding this many would go over the limit. */
// ponytail: not locked with the insert, so two bulk imports at once can overshoot slightly.
export function checkPlanRoom(companyId, limit, adding = 1) {
  return withCompanyPlan(companyId, async (tx, plan) => {
    const maximum = plan.limits[limit];
    if (maximum != null && (await countUsed(tx, companyId, limit)) + adding > maximum) throw new PlanLimitError(limit, maximum);
  });
}

/** Cheap preflight before external work; the insertion still rechecks atomically. */
export function checkPlanCapacity(companyId, limit) {
  return withCompanyPlan(companyId, (tx, plan) => assertPlanCapacity(tx, companyId, plan, limit));
}
