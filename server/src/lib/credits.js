import prisma from "./prisma.js";
import { getPlan } from "./plans.js";
import { ACCESS_SELECT, canSpend } from "./billing.js";

/** False when the company's credits are spent or its trial has ended (read-only). No company = platform. */
export const hasCredits = async (id) => !id || canSpend(await prisma.company.findUnique({ where: { id }, select: ACCESS_SELECT }));

async function locked(tx, id) {
  const [company] = await tx.$queryRaw`SELECT id, plan, "creditBalanceMicros", "creditPurchasedMicros", "creditBudgetMicros", "creditRenewedAt" FROM "Company" WHERE id = ${id} FOR UPDATE`;
  if (!company) throw new Error("Company not found");
  return company;
}

export async function meterUsage(data) {
  if (!data.companyId || !data.costMicros) return prisma.messageUsage.create({ data });
  const companyId = data.companyId;
  const thresholds = await prisma.$transaction(async tx => {
    const company = await locked(tx, companyId);
    const before = Number(company.creditBalanceMicros);
    const charge = Math.min(before, data.costMicros * 2);
    if (charge < data.costMicros * 2) console.warn(`[Credits] Company ${companyId} ran out of credits: ${data.costMicros * 2 - charge} micros of ${data.channel} usage not charged.`);
    const balance = before - charge;
    const usage = await tx.messageUsage.create({ data: { ...data, chargedMicros: charge } });
    await tx.company.update({ where: { id: companyId }, data: {
      creditBalanceMicros: balance, creditPurchasedMicros: Math.min(balance, Number(company.creditPurchasedMicros)),
    } });
    await tx.creditLedger.create({ data: { companyId, kind: "usage", reference: usage.id, amountMicros: -charge, balanceMicros: balance } });
    return [80, 100].filter(percent => {
      const boundary = Number(company.creditBudgetMicros) * (100 - percent) / 100;
      return before > boundary && balance <= boundary;
    });
  });
  if (!thresholds.length) return;
  // The charge is committed: an alert failure must not throw, or the caller's retry charges twice.
  try {
    const { MailService } = await import("../services/mail-service.js");
    const admins = await prisma.user.findMany({ where: { companyId, role: "ADMIN" }, select: { email: true } });
    for (const percent of thresholds) {
      for (const { email } of admins) {
        const result = await MailService.sendEmail({ to: email, subject: `Your company has used ${percent}% of its credits`, html: "<p>Open Billing in your portal to review usage and add credits.</p>", source: "credit-alert" });
        if (!result.success) console.error("[Credits] Alert delivery failed", companyId, percent);
      }
    }
  } catch (error) {
    console.error("[Credits] Alert failed", companyId, error.message);
  }
}

export async function applyPayment(companyId, reference, pack, renewal) {
  return prisma.$transaction(async tx => {
    const company = await locked(tx, companyId);
    if (await tx.creditLedger.findUnique({ where: { reference } })) return;
    if (renewal && company.creditRenewedAt && renewal <= company.creditRenewedAt) return;
    const before = Number(company.creditBalanceMicros);
    const purchased = Number(company.creditPurchasedMicros) + pack;
    const monthly = getPlan(company.plan).limits.monthlyCreditsMicros;
    if (renewal && !monthly) {
      console.error(`[Credits] Renewal ${reference} skipped: company ${companyId} is on plan "${company.plan}", which has no monthly credits.`);
      return;
    }
    const balance = renewal ? purchased + monthly : before + pack;
    await tx.company.update({ where: { id: companyId }, data: {
      creditBalanceMicros: balance, creditPurchasedMicros: purchased,
      creditBudgetMicros: renewal ? balance : Number(company.creditBudgetMicros) + pack,
      ...(renewal && { creditRenewedAt: renewal }),
    } });
    await tx.creditLedger.create({ data: { companyId, reference, kind: renewal ? "monthly_reset" : "top_up", amountMicros: balance - before, balanceMicros: balance } });
  });
}

/**
 * Takes back credits granted by a payment that was refunded or disputed. `grantReference` is the
 * ledger reference of the grant ("checkout:<session>" or "invoice:<id>"); `share` is the refunded
 * fraction (0..1), cumulative: entries already written under `priorPrefix` count as taken back.
 * Idempotent by `reference`. The balance never goes below zero: what was already
 * spent is logged, not recovered.
 */
export async function reverseCredit(grantReference, reference, share, priorPrefix = reference) {
  return prisma.$transaction(async tx => {
    const grant = await tx.creditLedger.findUnique({ where: { reference: grantReference } });
    if (!grant) return { reversed: 0, reason: "no-grant" };
    if (await tx.creditLedger.findUnique({ where: { reference } })) return { reversed: 0, reason: "done" };
    const company = await locked(tx, grant.companyId);
    const prior = await tx.creditLedger.findMany({ where: { reference: { startsWith: priorPrefix } }, select: { amountMicros: true } });
    const alreadyTaken = prior.reduce((sum, e) => sum - Number(e.amountMicros), 0);
    const wanted = Math.max(0, Math.round(Math.max(0, Number(grant.amountMicros)) * Math.min(1, Math.max(0, share))) - alreadyTaken);
    const before = Number(company.creditBalanceMicros);
    const taken = Math.min(before, wanted);
    const balance = before - taken;
    await tx.company.update({ where: { id: company.id }, data: {
      creditBalanceMicros: balance,
      creditPurchasedMicros: Math.min(balance, Math.max(0, Number(company.creditPurchasedMicros) - taken)),
    } });
    await tx.creditLedger.create({ data: { companyId: company.id, kind: "refund", reference, amountMicros: -taken, balanceMicros: balance } });
    if (taken < wanted) console.error(`[Credits] Refund ${reference}: ${wanted - taken} micros were already spent by company ${company.id}.`);
    return { reversed: taken, companyId: company.id };
  });
}
