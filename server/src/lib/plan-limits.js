import prisma from "./prisma.js";
import { getPlan } from "./plans.js";

export class PlanLimitError extends Error {
  constructor(limit, maximum) {
    const label = { teamSeats: "team members", kbDocuments: "knowledge base documents", nurturedLeads: "leads in automatic nurture" }[limit];
    super(`Your plan allows ${maximum} ${label}. Upgrade your plan to add more.`);
    this.status = 403;
    this.expose = true;
    this.code = "PLAN_LIMIT_REACHED";
    this.limit = limit;
    this.maximum = maximum;
  }
}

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
    return action(tx, getPlan(company.plan), company);
  });
}

export async function assertPlanCapacity(tx, companyId, plan, limit) {
  const maximum = plan.limits[limit];
  if (maximum === undefined) throw new Error(`Unknown plan limit: ${limit}`);
  if (maximum === null) return;
  let used;
  if (limit === "teamSeats") {
    used = await tx.user.count({ where: { companyId, role: { in: ["ADMIN", "STAFF"] } } });
  } else if (limit === "kbDocuments") {
    const [warranty, sales] = await Promise.all([
      tx.warrantyKB.count({ where: { companyId, scope: "COMPANY", isActive: true } }),
      tx.salesKB.count({ where: { companyId, scope: "COMPANY", isDeleted: false } }),
    ]);
    used = warranty + sales;
  } else if (limit === "nurturedLeads") {
    used = await tx.campaignEnrollment.count({
      where: { campaign: { companyId, kind: "AUTO_180" }, status: { in: ["ACTIVE", "PAUSED"] } },
    });
  } else throw new Error(`Unsupported count limit: ${limit}`);
  if (used >= maximum) throw new PlanLimitError(limit, maximum);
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
