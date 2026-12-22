import prisma from "./prisma.js";
import { getPlan } from "./plans.js";

export class PlanLimitError extends Error {
  constructor(limit, maximum) {
    const label = { teamSeats: "team members", kbDocuments: "knowledge base documents", nurturedLeads: "leads in automatic nurture", communities: "communities" }[limit];
    super(`Your plan allows ${maximum} ${label}. Upgrade your plan to add more.`);
    this.status = 403;
    this.expose = true;
    this.code = "PLAN_LIMIT_REACHED";
    this.limit = limit;
    this.maximum = maximum;
  }
}

export const COUNT_LIMITS = ["teamSeats", "kbDocuments", "nurturedLeads", "communities"];
const MAX_LIMIT = 1_000_000;

/** Valid Super Admin overrides only: a whole number, or null for unlimited. */
export function cleanLimitOverrides(input) {
  return Object.fromEntries(COUNT_LIMITS
    .filter((key) => input && Object.hasOwn(input, key) && (input[key] === null || (Number.isInteger(input[key]) && input[key] >= 0 && input[key] <= MAX_LIMIT)))
    .map((key) => [key, input[key]]));
}

/** The plan's limits with this company's own limits on top. */
export const companyLimits = (company) => ({ ...getPlan(company.plan).limits, ...cleanLimitOverrides(company.limits) });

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
  }
  throw new Error(`Unsupported count limit: ${limit}`);
}

const DAILY = { EMAIL: "emailsPerDay", SMS: "smsSegmentsPerDay", AI: "aiCallsPerDay" };
// Email and SMS limits count marketing only; ticket and booking messages always go.
const MARKETING_SOURCES = ["nurture", "announcement", "automation"];

/** True when the company has used today's (UTC) limit for this channel. */
export async function dailyLimitReached(companyId, channel, source = null) {
  if (!companyId || (channel !== "AI" && !MARKETING_SOURCES.includes(source))) return false;
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { plan: true, limits: true } });
  const max = company ? companyLimits(company)[DAILY[channel]] : null;
  if (max == null) return false;
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  const where = { companyId, channel, outcome: "sent", createdAt: { gte: since }, ...(channel !== "AI" && { source: { in: MARKETING_SOURCES } }) };
  const used = channel === "SMS"
    ? (await prisma.messageUsage.aggregate({ where, _sum: { units: true } }))._sum.units || 0
    : await prisma.messageUsage.count({ where });
  return used >= max;
}

export function createWithPlanLimit(companyId, limit, create) {
  return withCompanyPlan(companyId, async (tx, plan) => {
    await assertPlanCapacity(tx, companyId, plan, limit);
    return create(tx);
  });
}

/** Cheap preflight before external work; the insertion still rechecks atomically. */
export function checkPlanCapacity(companyId, limit) {
  return withCompanyPlan(companyId, (tx, plan) => assertPlanCapacity(tx, companyId, plan, limit));
}
