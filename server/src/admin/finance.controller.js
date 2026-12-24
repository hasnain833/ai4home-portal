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

// Stripe money earned in the month, in cents, by customer: yearly invoices count 1/12 a month, refunds and disputes come off.
async function stripeRevenue(start, end) {
  const byCustomer = new Map();
  const add = (customer, cents) => customer && byCustomer.set(customer, (byCustomer.get(customer) || 0) + cents);
  const from = Math.floor(start / 1000);
  const to = Math.floor(end / 1000);
  const created = { gte: from, lt: to };
  for await (const inv of stripe().invoices.list({ status: "paid", created: { gte: from - 366 * 86_400, lt: to }, limit: 100 })) {
    const period = inv.lines?.data?.[0]?.period;
    const yearly = period && period.end - period.start > 60 * 86_400;
    if (yearly) { if (period.start < to && period.end > from) add(inv.customer, Math.round(inv.amount_paid / 12)); }
    else if (inv.created >= from) add(inv.customer, inv.amount_paid);
  }
  for await (const s of stripe().checkout.sessions.list({ status: "complete", created, limit: 100 })) {
    if (s.metadata?.purpose === "credit_pack" && s.payment_status === "paid") add(s.customer, s.amount_total);
  }
  for await (const r of stripe().refunds.list({ created, limit: 100, expand: ["data.charge"] })) {
    if (r.status === "succeeded") add(r.charge?.customer, -r.amount);
  }
  for await (const d of stripe().disputes.list({ created, limit: 100, expand: ["data.charge"] })) add(d.charge?.customer, -d.amount);
  return byCustomer;
}

// Each Enterprise company's agreed price ({monthCents, yearCents}), set on its Enterprise tab.
async function enterprisePrices() {
  const rows = await prisma.platformSetting.findMany({ where: { key: { startsWith: "enterprise:" } }, select: { key: true, value: true } });
  return new Map(rows.map((r) => [r.key.slice("enterprise:".length), r.value]));
}

// Plan price a month in cents. Enterprise uses its own price, billed by Stripe or not.
export const monthlyPrice = (c, own) => {
  if (c.plan === "enterprise") {
    const year = own?.yearCents ? Math.round(own.yearCents / 12) : 0;
    return (c.billingInterval === "year" ? year || own?.monthCents : own?.monthCents || year) || 0;
  }
  if (!LIVE_STATUSES.has(c.subscriptionStatus) || !PLAN_PRICES[c.plan]) return 0;
  return c.billingInterval === "year" ? Math.round((PLAN_PRICES[c.plan] * 10) / 12) : PLAN_PRICES[c.plan];
};

export const getFinance = async (req, res) => {
  const [start, end] = monthRange(req.query.month);
  const now = new Date();
  const months = [5, 4, 3, 2, 1, 0].map((back) => [-back, 1 - back].map((m) => new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + m, 1))));
  // One company's view when the route names it.
  const companyId = req.params.companyId || null;
  const only = companyId ? { companyId } : {};
  const [companies, usage, actions, outstanding, expiring, expired, fixed, pricing, monthCosts, dayCosts, sources, ownPrices] = await Promise.all([
    prisma.company.findMany({ where: companyId ? { id: companyId } : undefined, select: { id: true, name: true, plan: true, billingInterval: true, subscriptionStatus: true, stripeCustomerId: true, creditBalanceMicros: true } }),
    prisma.messageUsage.groupBy({ by: ["companyId"], where: { ...only, createdAt: { gte: start, lt: end } }, _sum: { costMicros: true, chargedMicros: true } }),
    prisma.messageUsage.groupBy({ by: ["channel"], where: { ...only, createdAt: { gte: start, lt: end }, outcome: "sent" }, _count: { _all: true }, _sum: { costMicros: true, units: true, chargedMicros: true } }),
    prisma.creditGrant.groupBy({ by: ["kind"], where: { ...only, remainingMicros: { gt: 0 }, expiresAt: { gt: now } }, _sum: { remainingMicros: true } }),
    prisma.creditGrant.aggregate({ where: { ...only, remainingMicros: { gt: 0 }, expiresAt: { gt: now, lte: new Date(+now + 30 * DAY) } }, _sum: { remainingMicros: true } }),
    prisma.creditLedger.aggregate({ where: { ...only, kind: "expired", createdAt: { gte: start, lt: end } }, _sum: { amountMicros: true } }),
    prisma.platformSetting.findUnique({ where: { key: FIXED_KEY } }),
    getPricing(),
    prisma.$queryRaw`SELECT to_char("createdAt", 'YYYY-MM') AS m, SUM("costMicros")::bigint AS cost FROM "MessageUsage" WHERE "createdAt" >= ${months[0][0]} AND "createdAt" < ${end} AND (${companyId}::text IS NULL OR "companyId" = ${companyId}) GROUP BY 1`,
    prisma.$queryRaw`SELECT EXTRACT(DAY FROM "createdAt")::int AS d, SUM("costMicros")::bigint AS cost FROM "MessageUsage" WHERE "createdAt" >= ${start} AND "createdAt" < ${end} AND (${companyId}::text IS NULL OR "companyId" = ${companyId}) GROUP BY 1`,
    prisma.messageUsage.groupBy({ by: ["channel", "provider", "source"], where: { ...only, createdAt: { gte: start, lt: end } }, _count: { _all: true }, _sum: { costMicros: true } }),
    enterprisePrices(),
  ]);
  if (companyId && !companies.length) return res.status(404).json({ message: "Company not found." });
  const customers = companyId ? new Set(companies.map((c) => c.stripeCustomerId)) : null;
  const sum = (map) => [...map].reduce((a, [customer, cents]) => a + (!customers || customers.has(customer) ? cents : 0), 0);

  let revenue = null;
  let byMonth = null;
  let stripeError = null;
  if (stripeConfigured()) {
    // ponytail: one Stripe scan per month; bucket one scan if this gets slow.
    try { byMonth = await Promise.all(months.map(([s, e]) => stripeRevenue(s, e))); revenue = byMonth[5]; } catch (error) { stripeError = error.message; }
  }
  const monthCost = new Map(monthCosts.map((r) => [r.m, Number(r.cost) / 10_000]));
  const dayCost = new Map(dayCosts.map((r) => [r.d, Number(r.cost) / 10_000]));
  const days = Math.max(0, Math.min(Math.round((end - start) / DAY), Math.ceil((now - start) / DAY)));
  const used = new Map(usage.map((u) => [u.companyId, u._sum]));
  const rows = companies.map((c) => {
    const costCents = Number(used.get(c.id)?.costMicros || 0) / 10_000;
    const price = monthlyPrice(c, ownPrices.get(c.id));
    const revenueCents = revenue ? revenue.get(c.stripeCustomerId) || 0 : null;
    return {
      id: c.id, name: c.name, plan: getPlan(c.plan).name, interval: c.billingInterval, status: c.subscriptionStatus,
      planPriceCents: price, revenueCents, costCents,
      creditsUsed: Number(used.get(c.id)?.chargedMicros || 0) / 1000,
      creditsLeft: Number(c.creditBalanceMicros) / 1000,
      costShare: price ? costCents / price : null,
      profitCents: revenueCents === null ? null : revenueCents - costCents,
    };
  }).filter((r) => companyId || r.costCents || r.revenueCents || r.planPriceCents).sort((a, b) => b.costCents - a.costCents);

  // Fixed costs are platform-wide, so a single company carries none.
  const fixedCents = companyId ? 0 : Number(fixed?.value?.monthlyCents || 0);
  const revenueCents = revenue ? sum(revenue) : null;
  const costCents = usage.reduce((a, u) => a + Number(u._sum.costMicros || 0) / 10_000, 0);
  const profitCents = revenueCents === null ? null : revenueCents - costCents - fixedCents;
  res.json({
    month: start.toISOString().slice(0, 7),
    pricing,
    overview: { revenueCents, costCents, fixedCents, profitCents, margin: revenueCents ? profitCents / revenueCents : null, stripeError },
    companies: rows,
    trend: months.map(([s], i) => {
      const month = s.toISOString().slice(0, 7);
      return { month, revenueCents: byMonth ? sum(byMonth[i]) : null, costCents: monthCost.get(month) || 0 };
    }),
    daily: Array.from({ length: days }, (_, i) => dayCost.get(i + 1) || 0),
    // Cost by feature and AI model, costliest first.
    sources: sources
      .map((s) => ({ channel: s.channel, model: s.provider, source: s.source, count: s._count._all, costCents: Number(s._sum.costMicros || 0) / 10_000 }))
      .sort((a, b) => b.costCents - a.costCents)
      .slice(0, 12),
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

const ALERT_SHARES = [0.25, 0.3];
const escape = (s) => String(s).replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);

// Daily: email the Super Admin once a month per company passing 25% / 30% cost share, and once if margin falls under 60%.
export async function checkFinanceAlerts(now = new Date()) {
  const to = process.env.SUPERADMIN_EMAIL;
  if (!to) return { skipped: "SUPERADMIN_EMAIL is not set" };
  const [start, end] = monthRange(now.toISOString().slice(0, 7));
  const key = `finance.alerts:${start.toISOString().slice(0, 7)}`;
  const [companies, usage, fixed, log, ownPrices] = await Promise.all([
    prisma.company.findMany({ select: { id: true, name: true, plan: true, billingInterval: true, subscriptionStatus: true } }),
    prisma.messageUsage.groupBy({ by: ["companyId"], where: { createdAt: { gte: start, lt: end } }, _sum: { costMicros: true } }),
    prisma.platformSetting.findUnique({ where: { key: FIXED_KEY } }),
    prisma.platformSetting.findUnique({ where: { key } }),
    enterprisePrices(),
  ]);
  const sent = new Set(log?.value?.sent || []);
  const cost = new Map(usage.map((u) => [u.companyId, Number(u._sum.costMicros || 0) / 10_000]));
  const lines = [];
  const fresh = [];
  let priceCents = 0;
  for (const c of companies) {
    const price = monthlyPrice(c, ownPrices.get(c.id));
    priceCents += price;
    const share = price ? (cost.get(c.id) || 0) / price : 0;
    const hit = ALERT_SHARES.filter((s) => share >= s).at(-1);
    if (!hit || sent.has(`${c.id}:${hit}`)) continue;
    lines.push(`${escape(c.name)}: usage cost is ${Math.round(share * 100)}% of its plan price (cap 30%).`);
    fresh.push(...ALERT_SHARES.filter((s) => s <= hit).map((s) => `${c.id}:${s}`));
  }
  const costCents = [...cost.values()].reduce((a, b) => a + b, 0);
  const margin = priceCents ? (priceCents - costCents - Number(fixed?.value?.monthlyCents || 0)) / priceCents : null;
  if (margin !== null && margin < 0.6 && !sent.has("margin")) {
    lines.push(`Platform margin this month is ${Math.round(margin * 100)}% of plan prices (target 60–70%).`);
    fresh.push("margin");
  }
  if (!lines.length) return { sent: 0 };
  const { MailService } = await import("../services/mail-service.js");
  const result = await MailService.sendEmail({ to, subject: "Finance alert: costs need a look", html: `<p>${lines.join("<br>")}</p><p>Open Finance in the admin portal for details.</p>`, source: "finance-alert" });
  if (!result.success) throw new Error("Finance alert email failed.");
  const value = { sent: [...sent, ...fresh] };
  await prisma.platformSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
  return { sent: lines.length };
}

export const setFixedCosts = async (req, res) => {
  const cents = req.body?.monthlyCents;
  if (!Number.isInteger(cents) || cents < 0 || cents > 100_000_000) return res.status(400).json({ message: "Enter the monthly fixed costs in whole cents." });
  await prisma.platformSetting.upsert({ where: { key: FIXED_KEY }, create: { key: FIXED_KEY, value: { monthlyCents: cents } }, update: { value: { monthlyCents: cents } } });
  res.json({ monthlyCents: cents });
};
