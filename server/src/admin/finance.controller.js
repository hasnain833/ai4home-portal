import prisma from "../lib/prisma.js";
import { PLAN_PRICES, getPlan } from "../lib/plans.js";
import { LIVE_STATUSES, stripe, stripeConfigured } from "../lib/billing.js";
import { getPricing } from "../lib/usage.js";

const FIXED_KEY = "finance.fixedCosts";
const DAY = 86_400_000;

function monthRange(month) {
  const now = new Date();
  const [y, m] = /^\d{4}-\d{2}$/.test(month || "") ? month.split("-").map(Number) : [now.getUTCFullYear(), now.getUTCMonth() + 1];
  return [new Date(Date.UTC(y, m - 1, 1)), new Date(Date.UTC(y, m, 1))];
}

// Stripe money received in the month, in cents, by customer.
async function stripeRevenue(start, end) {
  const byCustomer = new Map();
  const add = (customer, cents) => customer && byCustomer.set(customer, (byCustomer.get(customer) || 0) + cents);
  const created = { gte: Math.floor(start / 1000), lt: Math.floor(end / 1000) };
  for await (const inv of stripe().invoices.list({ status: "paid", created, limit: 100 })) add(inv.customer, inv.amount_paid);
  for await (const s of stripe().checkout.sessions.list({ status: "complete", created, limit: 100 })) {
    if (s.metadata?.purpose === "credit_pack" && s.payment_status === "paid") add(s.customer, s.amount_total);
  }
  return byCustomer;
}

const monthlyPrice = (c) => {
  if (!LIVE_STATUSES.has(c.subscriptionStatus) || !PLAN_PRICES[c.plan]) return 0;
  return c.billingInterval === "year" ? Math.round((PLAN_PRICES[c.plan] * 10) / 12) : PLAN_PRICES[c.plan];
};

export const getFinance = async (req, res) => {
  const [start, end] = monthRange(req.query.month);
  const now = new Date();
  const [companies, usage, actions, outstanding, expiring, expired, fixed, pricing] = await Promise.all([
    prisma.company.findMany({ select: { id: true, name: true, plan: true, billingInterval: true, subscriptionStatus: true, stripeCustomerId: true, creditBalanceMicros: true } }),
    prisma.messageUsage.groupBy({ by: ["companyId"], where: { createdAt: { gte: start, lt: end } }, _sum: { costMicros: true, chargedMicros: true } }),
    prisma.messageUsage.groupBy({ by: ["channel"], where: { createdAt: { gte: start, lt: end }, outcome: "sent" }, _count: { _all: true }, _sum: { costMicros: true, units: true, chargedMicros: true } }),
    prisma.creditGrant.groupBy({ by: ["kind"], where: { remainingMicros: { gt: 0 }, expiresAt: { gt: now } }, _sum: { remainingMicros: true } }),
    prisma.creditGrant.aggregate({ where: { remainingMicros: { gt: 0 }, expiresAt: { gt: now, lte: new Date(+now + 30 * DAY) } }, _sum: { remainingMicros: true } }),
    prisma.creditLedger.aggregate({ where: { kind: "expired", createdAt: { gte: start, lt: end } }, _sum: { amountMicros: true } }),
    prisma.platformSetting.findUnique({ where: { key: FIXED_KEY } }),
    getPricing(),
  ]);

  let revenue = null;
  let stripeError = null;
  if (stripeConfigured()) {
    try { revenue = await stripeRevenue(start, end); } catch (error) { stripeError = error.message; }
  }
  const used = new Map(usage.map((u) => [u.companyId, u._sum]));
  const rows = companies.map((c) => {
    const costCents = Number(used.get(c.id)?.costMicros || 0) / 10_000;
    const price = monthlyPrice(c);
    const revenueCents = revenue ? revenue.get(c.stripeCustomerId) || 0 : null;
    return {
      id: c.id, name: c.name, plan: getPlan(c.plan).name, interval: c.billingInterval, status: c.subscriptionStatus,
      planPriceCents: price, revenueCents, costCents,
      creditsUsed: Number(used.get(c.id)?.chargedMicros || 0) / 1000,
      creditsLeft: Number(c.creditBalanceMicros) / 1000,
      costShare: price ? costCents / price : null,
      profitCents: revenueCents === null ? null : revenueCents - costCents,
    };
  }).filter((r) => r.costCents || r.revenueCents || r.planPriceCents).sort((a, b) => b.costCents - a.costCents);

  const fixedCents = Number(fixed?.value?.monthlyCents || 0);
  const revenueCents = revenue ? [...revenue.values()].reduce((a, b) => a + b, 0) : null;
  const costCents = usage.reduce((a, u) => a + Number(u._sum.costMicros || 0) / 10_000, 0);
  const profitCents = revenueCents === null ? null : revenueCents - costCents - fixedCents;
  res.json({
    month: start.toISOString().slice(0, 7),
    pricing,
    overview: { revenueCents, costCents, fixedCents, profitCents, margin: revenueCents ? profitCents / revenueCents : null, stripeError },
    companies: rows,
    actions: actions.map((a) => ({
      channel: a.channel, count: a._count._all, units: Number(a._sum.units || 0),
      costCents: Number(a._sum.costMicros || 0) / 10_000, creditsCharged: Number(a._sum.chargedMicros || 0) / 1000,
    })),
    credits: {
      outstanding: Object.fromEntries(outstanding.map((o) => [o.kind, Number(o._sum.remainingMicros || 0) / 1000])),
      expiringIn30Days: Number(expiring._sum.remainingMicros || 0) / 1000,
      expiredThisMonth: -Number(expired._sum.amountMicros || 0) / 1000,
    },
  });
};

export const setFixedCosts = async (req, res) => {
  const cents = req.body?.monthlyCents;
  if (!Number.isInteger(cents) || cents < 0 || cents > 100_000_000) return res.status(400).json({ message: "Enter the monthly fixed costs in whole cents." });
  await prisma.platformSetting.upsert({ where: { key: FIXED_KEY }, create: { key: FIXED_KEY, value: { monthlyCents: cents } }, update: { value: { monthlyCents: cents } } });
  res.json({ monthlyCents: cents });
};
