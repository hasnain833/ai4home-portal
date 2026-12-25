import prisma from "./prisma.js";
import { companyLimits } from "./plan-limits.js";
import { ACCESS_SELECT, canSpend } from "./billing.js";

export const hasCredits = async (id) => !id || canSpend(await prisma.company.findUnique({ where: { id }, select: ACCESS_SELECT }));

async function locked(tx, id) {
  const [company] = await tx.$queryRaw`SELECT id, plan, limits, "billingInterval", "creditBalanceMicros", "creditPurchasedMicros", "creditBudgetMicros", "creditRenewedAt" FROM "Company" WHERE id = ${id} FOR UPDATE`;
  if (!company) throw new Error("Company not found");
  return company;
}

// Credits per action (per text segment, per AI call). Balances store 1 credit as 1,000.
export const CREDIT_PRICES = Object.freeze({ EMAIL: 2, SMS: 4, AI: 3 });
// Floor: never below real cost at $0.0025 a credit.
const COST_PER_CREDIT_MICROS = 2_500;

export function creditCharge({ channel, units = 1, costMicros = 0, outcome = "sent" }) {
  const listed = outcome === "sent" ? (CREDIT_PRICES[channel] ?? 0) * (channel === "AI" ? 1 : units) : 0;
  return Math.max(listed * 1000, Math.ceil((costMicros * 1000) / COST_PER_CREDIT_MICROS));
}

const DAY = 86_400_000;
const LIFE_DAYS = { monthly: 90, purchased: 365, admin: 365 };
const SPEND_ORDER = { trial: 0, monthly: 0, purchased: 1, admin: 1 };

export function addGrant(tx, companyId, kind, micros, reference = null, expiresAt = new Date(Date.now() + LIFE_DAYS[kind] * DAY)) {
  return tx.creditGrant.create({ data: { companyId, kind, amountMicros: micros, remainingMicros: micros, expiresAt, reference } });
}

// Monthly and trial credits first, then bought ones; soonest expiry first. Caller holds the company lock.
async function takeFromGrants(tx, companyId, micros, firstReference = null) {
  const grants = (await tx.creditGrant.findMany({ where: { companyId, remainingMicros: { gt: 0 } } }))
    .sort((a, b) => (b.reference === firstReference) - (a.reference === firstReference)
      || SPEND_ORDER[a.kind] - SPEND_ORDER[b.kind] || a.expiresAt - b.expiresAt);
  let left = micros;
  for (const grant of grants) {
    if (left <= 0) break;
    const take = Math.min(left, Number(grant.remainingMicros));
    await tx.creditGrant.update({ where: { id: grant.id }, data: { remainingMicros: Number(grant.remainingMicros) - take } });
    left -= take;
  }
}

export async function meterUsage(data) {
  const charge = creditCharge(data);
  if (!data.companyId || !charge) return prisma.messageUsage.create({ data });
  const companyId = data.companyId;
  const { thresholds, balance } = await prisma.$transaction(async tx => {
    const company = await locked(tx, companyId);
    const before = Number(company.creditBalanceMicros);
    // Never below zero: the send already happened, so charge what is left.
    const taken = Math.min(charge, Math.max(0, before));
    const balance = before - taken;
    if (taken < charge) console.warn(`[Credits] Company ${companyId} ran out: ${charge - taken} of ${data.channel} not charged.`);
    const usage = await tx.messageUsage.create({ data: { ...data, chargedMicros: taken } });
    await tx.company.update({ where: { id: companyId }, data: {
      creditBalanceMicros: balance, creditPurchasedMicros: Math.max(0, Math.min(balance, Number(company.creditPurchasedMicros))),
    } });
    await tx.creditLedger.create({ data: { companyId, kind: "usage", reference: usage.id, amountMicros: -taken, balanceMicros: balance } });
    await takeFromGrants(tx, companyId, taken);
    return { balance, thresholds: [50, 80, 100].filter(percent => {
      const boundary = Number(company.creditBudgetMicros) * (100 - percent) / 100;
      return before > boundary && balance <= boundary;
    }) };
  });
  // Below the highest top-up line (2,000 credits): maybe buy a pack. Runs in the background.
  if (balance < 2_000_000) import("./auto-recharge.js").then((m) => m.maybeAutoRecharge(companyId, balance)).catch(() => {});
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
    // The company's own credits (Enterprise) win over the plan's.
    const limits = companyLimits(company);
    const monthly = company.billingInterval === "year" ? limits.yearlyMonthlyCreditsMicros || limits.monthlyCreditsMicros : limits.monthlyCreditsMicros;
    if (renewal && !monthly) {
      console.error(`[Credits] Renewal ${reference} skipped: company ${companyId} is on plan "${company.plan}", which has no monthly credits.`);
      return;
    }
    const balance = renewal ? before + monthly + pack : before + pack;
    await tx.company.update({ where: { id: companyId }, data: {
      creditBalanceMicros: balance, creditPurchasedMicros: purchased,
      creditBudgetMicros: renewal ? balance : Number(company.creditBudgetMicros) + pack,
      ...(renewal && { creditRenewedAt: renewal }),
    } });
    await tx.creditLedger.create({ data: { companyId, reference, kind: renewal ? "monthly_reset" : "top_up", amountMicros: balance - before, balanceMicros: balance } });
    await addGrant(tx, companyId, renewal ? "monthly" : "purchased", balance - before, reference);
  });
}

export async function adjustCredits(companyId, micros, reference) {
  return prisma.$transaction(async tx => {
    const company = await locked(tx, companyId);
    const before = Number(company.creditBalanceMicros);
    const applied = Math.max(-Math.max(0, before), micros);
    const balance = before + applied;
    await tx.company.update({ where: { id: companyId }, data: {
      creditBalanceMicros: balance,
      creditPurchasedMicros: Math.min(balance, Number(company.creditPurchasedMicros) + Math.max(0, applied)),
      creditBudgetMicros: Math.max(balance, Number(company.creditBudgetMicros) + applied),
    } });
    await tx.creditLedger.create({ data: { companyId, kind: "admin_adjustment", reference, amountMicros: applied, balanceMicros: balance } });
    if (applied > 0) await addGrant(tx, companyId, "admin", applied, reference);
    else await takeFromGrants(tx, companyId, -applied);
    return { appliedMicros: applied, balanceMicros: balance };
  });
}

export async function reverseCredit(grantReference, reference, share, priorPrefix = reference) {
  return prisma.$transaction(async tx => {
    const grant = await tx.creditLedger.findUnique({ where: { reference: grantReference } });
    if (!grant) return { reversed: 0, reason: "no-grant" };
    if (await tx.creditLedger.findUnique({ where: { reference } })) return { reversed: 0, reason: "done" };
    const company = await locked(tx, grant.companyId);
    const prior = await tx.creditLedger.findMany({ where: { reference: { startsWith: priorPrefix } }, select: { amountMicros: true } });
    const purchased = Number(company.creditPurchasedMicros);
    const before = Number(company.creditBalanceMicros);
    const granted = Math.max(0, Number(grant.amountMicros));
    const isPlan = grant.kind === "monthly_reset";
    // Take back only what is left of that payment's own credits; a plan refund never takes bought ones.
    const source = await tx.creditGrant.findUnique({ where: { reference: grantReference } });
    const left = Math.max(0, isPlan ? before - purchased : before);
    const available = source ? Math.min(left, Number(source.remainingMicros)) : left;
    const alreadyTaken = prior.reduce((sum, e) => sum - Number(e.amountMicros), 0);
    const wanted = Math.max(0, Math.round(granted * Math.min(1, Math.max(0, share))) - alreadyTaken);
    const taken = Math.min(available, wanted);
    const balance = before - taken;
    await tx.company.update({ where: { id: company.id }, data: {
      creditBalanceMicros: balance,
      creditPurchasedMicros: Math.min(balance, Math.max(0, purchased - (isPlan ? 0 : taken))),
    } });
    await tx.creditLedger.create({ data: { companyId: company.id, kind: "refund", reference, amountMicros: -taken, balanceMicros: balance } });
    await takeFromGrants(tx, company.id, taken, grantReference);
    if (taken < wanted) console.error(`[Credits] Refund ${reference}: ${wanted - taken} micros were already spent or expired for company ${company.id}.`);
    return { reversed: taken, companyId: company.id };
  });
}

/** Daily: email company admins about credits that expire 7 days from now (a 24-hour window, so each grant warns once). */
export async function warnExpiringCredits(now = new Date()) {
  const from = new Date(+now + 6 * 86_400_000);
  const grants = await prisma.creditGrant.findMany({
    where: { remainingMicros: { gt: 0 }, expiresAt: { gt: from, lte: new Date(+from + 86_400_000) } },
    select: { companyId: true, remainingMicros: true, expiresAt: true },
  });
  const byCompany = new Map();
  for (const g of grants) {
    const c = byCompany.get(g.companyId) || { micros: 0, expiresAt: g.expiresAt };
    byCompany.set(g.companyId, { micros: c.micros + Number(g.remainingMicros), expiresAt: g.expiresAt < c.expiresAt ? g.expiresAt : c.expiresAt });
  }
  const { MailService } = await import("../services/mail-service.js");
  let sent = 0;
  for (const [companyId, { micros, expiresAt }] of byCompany) {
    const credits = Math.round(micros / 1000).toLocaleString("en-US");
    const day = new Date(expiresAt).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    const admins = await prisma.user.findMany({ where: { companyId, role: "ADMIN" }, select: { email: true } });
    for (const { email } of admins) {
      const result = await MailService.sendEmail({ to: email, subject: `${credits} credits expire on ${day}`, html: `<p>${credits} of your company's credits expire on ${day}. Unused credits can't be brought back after that.</p><p>Open Billing in your portal to see your balance.</p>`, source: "credit-alert" });
      if (result.success) sent++;
      else console.error("[Credits] Expiry warning failed", companyId, result.error);
    }
  }
  return { companies: byCompany.size, sent };
}

/** Zeroes expired grants and takes them off the balance. */
export async function expireGrants(now = new Date()) {
  const due = await prisma.creditGrant.findMany({ where: { expiresAt: { lte: now }, remainingMicros: { gt: 0 } }, select: { id: true, companyId: true } });
  for (const { id, companyId } of due) {
    await prisma.$transaction(async tx => {
      const company = await locked(tx, companyId);
      const grant = await tx.creditGrant.findUnique({ where: { id } });
      const left = Number(grant.remainingMicros);
      if (left <= 0) return;
      const before = Number(company.creditBalanceMicros);
      const balance = before - Math.min(left, Math.max(0, before));
      const bought = grant.kind === "purchased" || grant.kind === "admin";
      const purchased = Number(company.creditPurchasedMicros) - (bought ? before - balance : 0);
      await tx.creditGrant.update({ where: { id }, data: { remainingMicros: 0 } });
      await tx.company.update({ where: { id: companyId }, data: { creditBalanceMicros: balance, creditPurchasedMicros: Math.max(0, Math.min(balance, purchased)) } });
      await tx.creditLedger.create({ data: { companyId, kind: "expired", reference: `expire:${id}`, amountMicros: balance - before, balanceMicros: balance } });
    });
  }
  const { maybeAutoRecharge } = await import("./auto-recharge.js");
  for (const companyId of new Set(due.map((g) => g.companyId))) {
    const company = await prisma.company.findUnique({ where: { id: companyId }, select: { creditBalanceMicros: true } });
    if (company) await maybeAutoRecharge(companyId, Number(company.creditBalanceMicros));
  }
  return due.length;
}
