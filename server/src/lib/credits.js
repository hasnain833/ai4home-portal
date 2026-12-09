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
  const { MailService } = await import("../services/mail-service.js");
  const admins = await prisma.user.findMany({ where: { companyId, role: "ADMIN" }, select: { email: true } });
  for (const percent of thresholds) {
    for (const { email } of admins) {
      const result = await MailService.sendEmail({ to: email, subject: `Your company has used ${percent}% of its credits`, html: "<p>Open Billing in your portal to review usage and add credits.</p>", source: "credit-alert" });
      if (!result.success) console.error("[Credits] Alert delivery failed", companyId, percent);
    }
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
