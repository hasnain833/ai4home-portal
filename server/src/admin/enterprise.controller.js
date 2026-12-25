// Super Admin: custom Enterprise setup for one company (price, credits, manual setup steps).
import prisma from "../lib/prisma.js";
import { writeAuditLog } from "../lib/audit.js";
import { TRIAL_DAYS, getPlan } from "../lib/plans.js";
import { FEATURES } from "../lib/features.js";
import { createHomeownerAccount, passwordSetupLink } from "../lib/homeowner-account.js";
import { Templates } from "../services/templates.js";
import { cleanLimitOverrides, creditOverrides } from "../lib/plan-limits.js";
import { escapeHtml } from "../lib/utils.js";
import { MessagingService } from "../services/messaging-service.js";
import { MailService } from "../services/mail-service.js";
import { ENDED_STATUSES, LIVE_STATUSES, appUrl, ensureCustomer, stripe, stripeConfigured, syncSubscription } from "../lib/billing.js";

const settingKey = (companyId) => `enterprise:${companyId}`;
const MAX_PRICE_CENTS = 100_000_000;
const SELECT = {
  id: true, name: true, email: true, plan: true, limits: true, features: true, setupFeeCents: true, setupFeePaidAt: true,
  stripeCustomerId: true, stripeSubscriptionId: true, subscriptionStatus: true, billingInterval: true, currentPeriodEnd: true, cancelAtPeriodEnd: true,
};
const DUE_DAYS = [15, 30, 45, 60];
const centsFor = (saved, interval) => (interval === "year" ? saved.yearCents : saved.monthCents);
const liveSubscription = (company) => LIVE_STATUSES.has(company.subscriptionStatus) && !!company.stripeSubscriptionId;
// Only the subscription this tab started is invoice billing; a card plan the company had is left alone.
const invoicing = (company, saved) => liveSubscription(company) && saved?.invoiceSubscriptionId === company.stripeSubscriptionId;
const savedFor = async (companyId) => (await prisma.platformSetting.findUnique({ where: { key: settingKey(companyId) } }))?.value ?? {};

const priceOk = (v) => v === null || (Number.isInteger(v) && v >= 0 && v <= MAX_PRICE_CENTS);
const creditsOk = (v) => v === null || "monthlyCreditsMicros" in creditOverrides({ monthlyCreditsMicros: v });

async function enterpriseState(company) {
  const saved = await savedFor(company.id);
  const plan = getPlan(company.plan).limits;
  const credits = creditOverrides(company.limits);
  const manual = { privateEmail: !!saved.privateEmail, privateNumber: !!saved.privateNumber };
  return {
    plan: company.plan,
    price: { monthCents: saved.monthCents ?? null, yearCents: saved.yearCents ?? null },
    credits: { month: credits.monthlyCreditsMicros ?? null, year: credits.yearlyMonthlyCreditsMicros ?? null },
    planCredits: { month: plan.monthlyCreditsMicros ?? null, year: plan.yearlyMonthlyCreditsMicros ?? null },
    manual,
    contract: { termEndsAt: saved.termEndsAt ?? null, autoRenew: saved.autoRenew ?? true, dueDays: saved.dueDays ?? 30 },
    billing: {
      configured: stripeConfigured(),
      live: invoicing(company, saved),
      cardSubscription: liveSubscription(company) && !invoicing(company, saved),
      status: company.subscriptionStatus,
      interval: company.billingInterval,
      currentPeriodEnd: company.currentPeriodEnd,
      cancelAtPeriodEnd: company.cancelAtPeriodEnd,
      email: company.email,
    },
    steps: {
      price: saved.monthCents != null || saved.yearCents != null,
      credits: Object.keys(credits).length > 0,
      limits: Object.keys(cleanLimitOverrides(company.limits)).length > 0,
      features: !!company.features && Object.keys(company.features).length > 0,
      setupFee: company.setupFeeCents != null,
      setupFeePaid: !!company.setupFeePaidAt,
    },
  };
}

// The subscription's oldest open invoice, or null.
const openInvoice = async (subscriptionId) => (await stripe().invoices.list({ subscription: subscriptionId, status: "open", limit: 10 })).data.at(-1) ?? null;
const invoiceView = (i) => i && { number: i.number, amountCents: i.amount_due, dueDate: i.due_date ? new Date(i.due_date * 1000).toISOString() : null, url: i.hosted_invoice_url };
const invoiceRow = (i) => ({
  ...invoiceView(i), id: i.id, status: i.status, date: new Date(i.created * 1000).toISOString(), pdf: i.invoice_pdf,
  subscriptionId: i.subscription ?? i.parent?.subscription_details?.subscription ?? null,
});

export const getEnterprise = async (req, res) => {
  const company = await prisma.company.findUnique({ where: { id: req.params.companyId }, select: SELECT });
  if (!company) return res.status(404).json({ message: "Company not found." });
  const state = await enterpriseState(company);
  // The company's invoices, newest first; the oldest open one of the live subscription is the one to chase.
  state.invoices = [];
  if (company.stripeCustomerId && stripeConfigured()) {
    try {
      const { data } = await stripe().invoices.list({ customer: company.stripeCustomerId, limit: 24 });
      state.invoices = data.filter((i) => i.status !== "draft").map(invoiceRow);
    } catch (e) {
      console.error("[Enterprise] Invoices not read:", e.message);
    }
  }
  if (state.billing.live) {
    const open = state.invoices.filter((i) => i.status === "open" && i.subscriptionId === company.stripeSubscriptionId).at(-1);
    state.billing.openInvoice = open ? { number: open.number, amountCents: open.amountCents, dueDate: open.dueDate, url: open.url } : null;
  }
  return res.json(state);
};

/** Stripe emails the open invoice again. */
async function remind(res, subscriptionId, log) {
  try {
    const invoice = await openInvoice(subscriptionId);
    if (!invoice) return res.status(409).json({ message: "There is no open invoice to remind about." });
    await stripe().invoices.sendInvoice(invoice.id);
    await log(invoice);
    return res.json({ invoice: invoiceView(invoice) });
  } catch (e) {
    return res.status(502).json({ message: `Stripe refused: ${e.message}` });
  }
}

export const remindCompanyInvoice = async (req, res) => {
  const company = await prisma.company.findUnique({ where: { id: req.params.companyId }, select: SELECT });
  if (!company) return res.status(404).json({ message: "Company not found." });
  if (!invoicing(company, await savedFor(company.id))) return res.status(409).json({ message: "This company has no live invoice billing." });
  return remind(res, company.stripeSubscriptionId, (i) => audit(req, company, "company.enterprise_invoice_reminded", { invoiceId: i.id }));
};

/** Webhook: an invoice-billed subscription went past due. The Super Admin is told. */
export async function enterpriseOverdue(subscription) {
  const companyId = subscription.metadata?.companyId;
  const to = process.env.SUPERADMIN_EMAIL;
  if (!companyId || !to) return;
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { name: true } });
  const name = escapeHtml(company?.name ?? companyId);
  const where = subscription.metadata?.dealId && (await savedFor(companyId)).invoiceSubscriptionId !== subscription.id
    ? `${appUrl()}/admin/companies` : `${appUrl()}/admin/companies/${companyId}?tab=enterprise`;
  await MailService.sendEmail({
    to, subject: `Enterprise invoice overdue: ${company?.name ?? companyId}`, source: "enterprise-overdue",
    html: `<p>${name} has an overdue Enterprise invoice. It stays open in Stripe until it is paid.</p><p>You can send a reminder or stop billing here: <a href="${where}">${where}</a></p>`,
  }).catch((e) => console.error("[Enterprise] Overdue alert not sent:", e.message));
}

/** Body: { price: {monthCents, yearCents}, credits: {month, year} in micros (null = plan's), manual: {privateEmail, privateNumber} } */
export const updateEnterprise = async (req, res) => {
  const { price = {}, credits = {}, manual = {} } = req.body || {};
  const company = await prisma.company.findUnique({ where: { id: req.params.companyId }, select: SELECT });
  if (!company) return res.status(404).json({ message: "Company not found." });
  if (company.plan !== "enterprise") return res.status(409).json({ message: "Switch this company to the Enterprise plan first." });
  const monthCents = price.monthCents ?? null, yearCents = price.yearCents ?? null;
  const month = credits.month ?? null, year = credits.year ?? null;
  if (![monthCents, yearCents].every(priceOk)) return res.status(400).json({ message: "Each price must be from $0 to $1,000,000." });
  if (![month, year].every(creditsOk)) return res.status(400).json({ message: "Monthly credits must be above 0, or empty for the plan's amount." });

  const before = await enterpriseState(company);
  const saved = await savedFor(company.id);
  // A live invoice subscription moves to the new price from its next invoice.
  if (invoicing(company, saved)) {
    const cents = company.billingInterval === "year" ? yearCents : monthCents;
    if (!cents) return res.status(409).json({ message: "This company is billed by invoice. Stop invoice billing before removing its price." });
    if (cents !== centsFor(before.price, company.billingInterval)) {
      try { await swapPrice(company, cents); }
      catch (e) { return res.status(502).json({ message: `Stripe did not take the new price: ${e.message}` }); }
    }
  }
  const value = { ...saved, monthCents, yearCents, privateEmail: !!manual.privateEmail, privateNumber: !!manual.privateNumber };
  // Count and daily limits stay; only the credit keys change.
  const limits = { ...cleanLimitOverrides(company.limits), ...creditOverrides({ monthlyCreditsMicros: month, yearlyMonthlyCreditsMicros: year }) };
  const key = settingKey(company.id);
  await prisma.$transaction([
    prisma.platformSetting.upsert({ where: { key }, create: { key, value }, update: { value } }),
    prisma.company.update({ where: { id: company.id }, data: { limits } }),
  ]);
  const after = await enterpriseState({ ...company, limits });
  const pick = (s) => ({ price: s.price, credits: s.credits, manual: s.manual });
  await writeAuditLog({
    req, action: "company.enterprise_updated", companyId: company.id, targetType: "Company", targetId: company.id,
    metadata: { before: pick(before), after: pick(after) },
  });
  return res.json(after);
};

/** A Stripe price for this company only; its metadata names the plan for the webhook. */
const companyPrice = (company, interval, cents) => stripe().prices.create({
  currency: "usd", unit_amount: cents, recurring: { interval },
  product_data: { name: `Enterprise plan, ${company.name}` },
  metadata: { plan: "enterprise", interval, companyId: company.id },
}, { idempotencyKey: `enterprise-price-${company.id}-${interval}-${cents}` });

async function swapPrice(company, cents) {
  const subscription = await stripe().subscriptions.retrieve(company.stripeSubscriptionId);
  const price = await companyPrice(company, company.billingInterval, cents);
  await stripe().subscriptions.update(subscription.id, {
    items: [{ id: subscription.items.data[0].id, price: price.id }],
    proration_behavior: "none",
  });
}

const audit = (req, company, action, metadata) => writeAuditLog({ req, action, companyId: company.id, targetType: "Company", targetId: company.id, metadata });

/** Body: { stop: boolean }. Stops at the end of the paid period, or takes the stop back. */
export const stopInvoiceBilling = async (req, res) => {
  const company = await prisma.company.findUnique({ where: { id: req.params.companyId }, select: SELECT });
  if (!company) return res.status(404).json({ message: "Company not found." });
  if (!invoicing(company, await savedFor(company.id))) return res.status(409).json({ message: "This company has no live invoice billing." });
  const stop = req.body?.stop !== false;
  try {
    await stripe().subscriptions.update(company.stripeSubscriptionId, { cancel_at_period_end: stop });
    await syncSubscription(company.stripeSubscriptionId);
  } catch (e) {
    return res.status(502).json({ message: `Stripe refused: ${e.message}` });
  }
  await audit(req, company, stop ? "company.enterprise_invoicing_stopped" : "company.enterprise_invoicing_resumed", { subscriptionId: company.stripeSubscriptionId });
  return res.json(await enterpriseState(await prisma.company.findUnique({ where: { id: company.id }, select: SELECT })));
};

// Enterprise requests from the pricing page, newest first, kept in one setting.
const REQUESTS_KEY = "enterprise:requests";
const MAX_REQUESTS = 300;
const FIELDS = { name: 120, company: 160, email: 200, phone: 40, homes: 60, message: 2000 };

/** Changes the request list under a row lock, so two saves at once can't drop one. */
async function changeRequests(change) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`INSERT INTO "PlatformSetting" (key, value, "updatedAt") VALUES (${REQUESTS_KEY}, '[]'::jsonb, now()) ON CONFLICT (key) DO NOTHING`;
    const [row] = await tx.$queryRaw`SELECT value FROM "PlatformSetting" WHERE key = ${REQUESTS_KEY} FOR UPDATE`;
    const list = change(Array.isArray(row?.value) ? row.value : []);
    await tx.platformSetting.update({ where: { key: REQUESTS_KEY }, data: { value: list } });
    return list;
  });
}

/** Public: a builder asks for Enterprise. Saved first, then the Super Admin gets an email. */
export const createEnterpriseRequest = async (req, res) => {
  const body = req.body || {};
  // Bots fill the hidden field; they get a normal answer and nothing is saved.
  if (body.website) return res.status(201).json({ ok: true });
  const data = Object.fromEntries(Object.entries(FIELDS).map(([key, max]) => [key, String(body[key] ?? "").trim().slice(0, max)]));
  if (!data.name || !data.company) return res.status(400).json({ message: "Please enter your name and company." });
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(data.email)) return res.status(400).json({ message: "Please enter a valid email." });

  const request = { id: crypto.randomUUID(), ...data, createdAt: new Date().toISOString(), handledAt: null };
  // Only new and lost requests are trimmed; a deal in progress is never dropped.
  let kept = 0;
  await changeRequests((list) => [request, ...list].filter((r) => !["new", "lost"].includes(stageOf(r)) || ++kept <= MAX_REQUESTS));

  const to = process.env.SUPERADMIN_EMAIL;
  if (to) {
    const rows = [["Name", data.name], ["Company", data.company], ["Email", data.email], ["Phone", data.phone], ["Homes a year", data.homes], ["Message", data.message]]
      .filter(([, v]) => v).map(([k, v]) => `<p><strong>${k}:</strong> ${escapeHtml(v).replace(/\n/g, "<br>")}</p>`).join("");
    await MessagingService.sendEmail({ to, subject: `Enterprise request: ${data.company}`, html: `<p>A new Enterprise request came in from the pricing page.</p>${rows}`, replyTo: data.email, companyId: null, source: "enterprise-request" })
      .then((r) => r?.success === false && console.error("[Enterprise request] Email failed:", r.error || r.reason))
      .catch((e) => console.error("[Enterprise request] Email failed:", e.message));
  } else console.warn("[Enterprise request] SUPERADMIN_EMAIL is not set; request saved only.");
  return res.status(201).json({ ok: true });
};

// A deal moves new → talking → quoted → won (accepted, first invoice unpaid) → live (paid), or to lost.
const OPEN_STAGES = ["new", "talking", "quoted"];
const stageOf = (r) => r.stage ?? (r.handledAt ? "lost" : "new");

// Adds the deal's company: the one linked by hand, else the one whose user has the request's email.
const withCompany = async (list) => {
  const users = await prisma.user.findMany({
    where: { email: { in: list.map((r) => r.email), mode: "insensitive" }, companyId: { not: null } },
    select: { email: true, company: { select: { id: true, name: true } } },
  });
  const linked = await prisma.company.findMany({ where: { id: { in: list.map((r) => r.companyId).filter(Boolean) } }, select: { id: true, name: true } });
  const byEmail = new Map(users.map((u) => [u.email.toLowerCase(), u.company]));
  const byId = new Map(linked.map((c) => [c.id, c]));
  return list.map((r) => ({ ...r, stage: stageOf(r), match: byId.get(r.companyId) ?? byEmail.get(r.email.toLowerCase()) ?? null }));
};

const readRequests = async () => {
  const row = await prisma.platformSetting.findUnique({ where: { key: REQUESTS_KEY } });
  return Array.isArray(row?.value) ? row.value : [];
};
const findDeal = async (id) => (await withCompany((await readRequests()).filter((r) => r.id === id)))[0] ?? null;
const saveDeal = (id, changes) => changeRequests((items) => items.map((r) => (r.id === id ? { ...r, ...changes } : r)));
const dealAudit = (req, deal, action, metadata = {}) =>
  writeAuditLog({ req, action, companyId: deal.match?.id ?? null, targetType: "PlatformSetting", targetId: REQUESTS_KEY, metadata: { dealId: deal.id, ...metadata } });

export const listEnterpriseRequests = async (_req, res) => res.json(await withCompany(await readRequests()));

/** Daily: emails the Super Admin the open deals whose follow-up day has come. */
export async function sendFollowUpDigest(today = isoDay(new Date())) {
  const due = (await readRequests()).filter((r) => OPEN_STAGES.includes(stageOf(r)) && r.followUpAt && r.followUpAt <= today);
  const to = process.env.SUPERADMIN_EMAIL;
  if (!to || !due.length) return { due: due.length };
  const rows = due.map((r) => `<li><strong>${escapeHtml(r.company)}</strong>, ${escapeHtml(r.name)}: ${stageOf(r)}, follow up ${r.followUpAt}${r.notes ? `. ${escapeHtml(r.notes.slice(0, 200))}` : ""}</li>`).join("");
  await MailService.sendEmail({
    to, subject: `${due.length} Enterprise follow-up${due.length > 1 ? "s" : ""} due`, source: "enterprise-follow-up",
    html: `<p>These deals are waiting on you:</p><ul>${rows}</ul><p><a href="${appUrl()}/admin/companies">Open the deals</a></p>`,
  });
  return { due: due.length };
}

const DAY_MS = 86_400_000;
const isoDay = (date) => date.toISOString().slice(0, 10);

/** Body: { stage?: "talking" | "lost", notes?, companyId?, lostReason?, followUpAt?: "YYYY-MM-DD" | null }. Lost cancels an open quote or an unpaid subscription. */
export const updateDeal = async (req, res) => {
  const deal = await findDeal(req.params.requestId);
  if (!deal) return res.status(404).json({ message: "Request not found." });
  const { stage, notes, companyId, lostReason, followUpAt } = req.body || {};
  const changes = {};
  if (notes !== undefined) changes.notes = String(notes).slice(0, 4000);
  if (followUpAt !== undefined) {
    if (followUpAt !== null && !(/^\d{4}-\d{2}-\d{2}$/.test(followUpAt) && !Number.isNaN(Date.parse(followUpAt)))) return res.status(400).json({ message: "Choose a follow-up date." });
    changes.followUpAt = followUpAt;
  }
  if (companyId !== undefined) {
    if (!["new", "talking"].includes(deal.stage)) return res.status(409).json({ message: "The company can't change after a quote is sent. Mark the deal lost and start again." });
    if (companyId && !(await prisma.company.findUnique({ where: { id: companyId }, select: { id: true } }))) return res.status(400).json({ message: "Company not found." });
    changes.companyId = companyId || null;
  }
  if (stage === "talking" && deal.stage === "new") changes.stage = "talking";
  else if (stage === "lost" && deal.stage !== "live") {
    if (deal.stage === "won" && !req.user?.isSuperAdmin) return res.status(403).json({ message: "Only the Super Admin can cancel billing." });
    try {
      if (deal.stage === "quoted" && deal.quote?.id) await stripe().quotes.cancel(deal.quote.id);
      if (deal.stage === "won" && deal.subscriptionId) {
        const sub = await stripe().subscriptions.cancel(deal.subscriptionId, { expand: ["latest_invoice"] });
        if (sub.latest_invoice?.status === "open") await stripe().invoices.voidInvoice(sub.latest_invoice.id);
      }
    } catch (e) {
      return res.status(502).json({ message: `Stripe refused: ${e.message}` });
    }
    Object.assign(changes, { stage: "lost", lostReason: String(lostReason ?? "").slice(0, 500), closedAt: new Date().toISOString() });
  } else if (stage !== undefined) return res.status(409).json({ message: `A ${deal.stage} deal can't move to ${stage}.` });
  await saveDeal(deal.id, changes);
  await dealAudit(req, deal, "platform.enterprise_deal_updated", { from: deal.stage, ...changes });
  return res.json(await withCompany(await readRequests()));
};

const usd = (cents) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
const readStream = async (stream) => { const parts = []; for await (const part of stream) parts.push(Buffer.from(part)); return Buffer.concat(parts); };

const HUB_NAMES = { warranty: "Warranty Hub", sales: "Sales Hub" };
// Hubs and switched-off features from the quote form; features of a hub left out don't count.
function readPackage(body) {
  const hubs = { warranty: body?.hubs?.warranty === true, sales: body?.hubs?.sales === true };
  if (!hubs.warranty && !hubs.sales) return null;
  const allowed = new Set(FEATURES.filter((f) => !f.workspace || hubs[f.workspace]).map((f) => f.key));
  const featuresOff = [...new Set(Array.isArray(body?.featuresOff) ? body.featuresOff : [])].filter((k) => allowed.has(k));
  return { hubs, featuresOff };
}
// Contract terms: minimum term in months (whole years on yearly billing), renewal, days to pay, extra text for the PDF.
function readTerms(body, interval) {
  const t = body?.terms ?? {};
  const months = t.months ?? null;
  if (months !== null && !(Number.isInteger(months) && months >= 1 && months <= 60 && (interval === "month" || months % 12 === 0))) return null;
  const dueDays = t.dueDays ?? 30;
  if (!DUE_DAYS.includes(dueDays)) return null;
  return { months, autoRenew: months === null || t.autoRenew !== false, dueDays, text: String(t.text ?? "").trim().slice(0, 500) };
}
const termText = (terms, interval) => (terms.months
  ? `Minimum term ${terms.months} months, ${terms.autoRenew ? `then renews each ${interval}` : "ending after the term"}.`
  : `Renews each ${interval} until cancelled.`);
const addMonths = (date, months) => { const d = new Date(date); d.setUTCMonth(d.getUTCMonth() + months); return d; };
const hubText = (hubs) => Object.keys(HUB_NAMES).filter((h) => hubs[h]).map((h) => HUB_NAMES[h]).join(" and ");

const LIMIT_NAMES = {
  teamSeats: "team members", kbDocuments: "knowledge base documents", nurturedLeads: "nurtured leads", communities: "communities", homes: "homes", activeLeads: "active leads", campaigns: "active campaigns",
  csvImportRows: "rows per CSV import", emailsPerDay: "marketing emails a day", smsSegmentsPerDay: "marketing texts a day", aiCallsPerDay: "AI replies a day",
};
const limitText = (limits) => Object.entries(limits).map(([k, v]) => `${v === null ? "unlimited" : v.toLocaleString("en-US")} ${LIMIT_NAMES[k]}`).join(", ");

/** Body: { interval, cents, creditsMicros|null, setupFeeCents|null, limits: {key: number|null}, hubs: {warranty, sales}, featuresOff: [keys] }. Makes a Stripe quote for the deal's company and emails its PDF to the requester. */
export const sendQuote = async (req, res) => {
  const { interval, cents, creditsMicros = null, setupFeeCents = null, limits: limitInput = {} } = req.body || {};
  const limits = cleanLimitOverrides(limitInput);
  if (!limitInput || typeof limitInput !== "object" || Object.keys(limitInput).length !== Object.keys(limits).length) {
    return res.status(400).json({ message: "Each limit must be a whole number from 0 to 1,000,000, or unlimited." });
  }
  if (!["month", "year"].includes(interval)) return res.status(400).json({ message: "Choose monthly or yearly." });
  if (!priceOk(cents) || !cents) return res.status(400).json({ message: "The price must be from $0.01 to $1,000,000." });
  if (!creditsOk(creditsMicros)) return res.status(400).json({ message: "Monthly credits must be above 0, or empty for the plan's amount." });
  if (setupFeeCents !== null && (!priceOk(setupFeeCents) || !setupFeeCents)) return res.status(400).json({ message: "The setup fee must be from $0.01 to $1,000,000, or empty." });
  const pack = readPackage(req.body);
  if (!pack) return res.status(400).json({ message: "Choose at least one hub." });
  const terms = readTerms(req.body, interval);
  if (!terms) return res.status(400).json({ message: "The term must be 1 to 60 months (whole years on yearly billing), and payment due in 15, 30, 45 or 60 days." });
  if (!stripeConfigured()) return res.status(503).json({ message: "Stripe is not set up on this server." });
  const deal = await findDeal(req.params.requestId);
  if (!deal) return res.status(404).json({ message: "Request not found." });
  if (!OPEN_STAGES.includes(deal.stage)) return res.status(409).json({ message: `This deal is ${deal.stage}; it takes no new quote.` });
  if (!deal.match) return res.status(409).json({ message: "Link a company first. A new builder signs up, then the deal links to their account." });
  const company = await prisma.company.findUnique({ where: { id: deal.match.id }, select: SELECT });
  if (invoicing(company, await savedFor(company.id))) return res.status(409).json({ message: "This company is already billed by Enterprise invoice." });

  const credits = creditsMicros ? `${(creditsMicros / 1000).toLocaleString("en-US")} credits each month` : "the Enterprise plan's monthly credits";
  let quote, pdf;
  try {
    const customer = await ensureCustomer(company);
    const price = await companyPrice(company, interval, cents);
    // A one-time price goes on the first invoice only.
    const fee = setupFeeCents && await stripe().prices.create({
      currency: "usd", unit_amount: setupFeeCents, product_data: { name: `Enterprise setup, ${company.name}` },
      metadata: { purpose: "setup-fee", companyId: company.id },
    }, { idempotencyKey: `enterprise-setup-${company.id}-${setupFeeCents}` });
    const draft = await stripe().quotes.create({
      customer, line_items: [{ price: price.id, quantity: 1 }, ...(fee ? [{ price: fee.id, quantity: 1 }] : [])],
      collection_method: "send_invoice", invoice_settings: { days_until_due: terms.dueDays },
      description: `AI for Homebuilders Enterprise plan: ${hubText(pack.hubs)}, with ${credits}.${setupFeeCents ? ` One-time setup fee of ${usd(setupFeeCents)} on the first invoice.` : ""}${Object.keys(limits).length ? ` Limits: ${limitText(limits)}.` : ""} ${termText(terms, interval)} Invoices are due in ${terms.dueDays} days.`,
      ...(terms.text && { footer: terms.text }),
      subscription_data: { metadata: { companyId: company.id, plan: "enterprise", interval, dealId: deal.id } },
      metadata: { dealId: deal.id, companyId: company.id },
    });
    quote = await stripe().quotes.finalizeQuote(draft.id);
    // The earlier quote is cancelled only once the new one exists.
    if (deal.quote?.id) await stripe().quotes.cancel(deal.quote.id).catch(() => {});
    pdf =await readStream(await stripe().quotes.pdf(quote.id));
  } catch (e) {
    return res.status(502).json({ message: `Stripe refused: ${e.message}` });
  }
  const sent = await MailService.sendEmail({
    to: deal.email, subject: `Your Enterprise quote ${quote.number ?? ""}`.trim(), replyTo: process.env.SUPERADMIN_EMAIL || undefined,
    html: `<p>Hi ${escapeHtml(deal.name)},</p><p>Thanks for talking with us. Your Enterprise quote is attached: ${hubText(pack.hubs)}, ${usd(cents)} a ${interval} with ${escapeHtml(credits)}${setupFeeCents ? `, plus a one-time setup fee of ${usd(setupFeeCents)}` : ""}. ${termText(terms, interval)}</p><p>Reply to this email to accept it, and we will send the first invoice.</p>`,
    attachments: [{ filename: `${quote.number ?? "quote"}.pdf`, content: pdf, contentType: "application/pdf" }],
    source: "enterprise-quote",
  }).catch((e) => ({ success: false, error: e.message }));
  const emailed = sent?.success !== false;
  // Chase the quote in a week, unless a later follow-up is set.
  const inWeek = isoDay(new Date(Date.now() + 7 * DAY_MS));
  await saveDeal(deal.id, { stage: "quoted", companyId: company.id, followUpAt: deal.followUpAt > inWeek ? deal.followUpAt : inWeek, quote: { id: quote.id, number: quote.number, expiresAt: quote.expires_at ? new Date(quote.expires_at * 1000).toISOString() : null, interval, cents, creditsMicros, setupFeeCents, limits, terms, ...pack, sentAt: new Date().toISOString(), emailed } });
  await dealAudit(req, deal, "platform.enterprise_quote_sent", { quoteId: quote.id, interval, cents, creditsMicros, setupFeeCents, limits, terms, ...pack, emailed });
  return res.json(await withCompany(await readRequests()));
};

/** The quote PDF, for the Super Admin to download. */
export const quotePdf = async (req, res) => {
  const deal = await findDeal(req.params.requestId);
  if (!deal?.quote?.id) return res.status(404).json({ message: "This deal has no quote." });
  try {
    res.type("application/pdf").attachment(`${deal.quote.number ?? "quote"}.pdf`).send(await readStream(await stripe().quotes.pdf(deal.quote.id)));
  } catch (e) {
    res.status(502).json({ message: `Stripe refused: ${e.message}` });
  }
};

export const remindDealInvoice = async (req, res) => {
  const deal = await findDeal(req.params.requestId);
  if (!deal) return res.status(404).json({ message: "Request not found." });
  if (deal.stage !== "won" || !deal.subscriptionId) return res.status(409).json({ message: "Only an accepted deal has an invoice to remind about." });
  return remind(res, deal.subscriptionId, (i) => dealAudit(req, deal, "platform.enterprise_invoice_reminded", { invoiceId: i.id }));
};

/** Webhook: a deal's subscription ended before its first invoice was paid. The deal is lost. */
export async function enterpriseDealEnded(subscription) {
  const dealId = subscription.metadata?.dealId;
  if (!dealId || !ENDED_STATUSES.has(subscription.status)) return;
  await changeRequests((items) => items.map((r) => (r.id === dealId && stageOf(r) === "won"
    ? { ...r, stage: "lost", lostReason: "The first invoice was not paid, so Stripe ended the subscription.", closedAt: new Date().toISOString() }
    : r)));
}

/** The customer agreed: accept the quote, so Stripe makes the subscription and emails the first invoice. The plan changes when it is paid. */
export const acceptQuote = async (req, res) => {
  const deal = await findDeal(req.params.requestId);
  if (!deal) return res.status(404).json({ message: "Request not found." });
  if (deal.stage !== "quoted" || !deal.quote?.id) return res.status(409).json({ message: "Send a quote first." });
  let subscriptionId, invoice;
  try {
    const quote = await stripe().quotes.accept(deal.quote.id);
    subscriptionId = typeof quote.subscription === "string" ? quote.subscription : quote.subscription?.id;
    const sub = await stripe().subscriptions.retrieve(subscriptionId, { expand: ["latest_invoice"] });
    invoice = sub.latest_invoice;
    if (invoice?.status === "draft") invoice = await stripe().invoices.sendInvoice(invoice.id);
  } catch (e) {
    return res.status(502).json({ message: `Stripe refused: ${e.message}` });
  }
  await saveDeal(deal.id, { stage: "won", subscriptionId, acceptedAt: new Date().toISOString(), invoiceUrl: invoice?.hosted_invoice_url ?? null });
  await dealAudit(req, deal, "platform.enterprise_quote_accepted", { subscriptionId });
  return res.json(await withCompany(await readRequests()));
};

// The quoted hubs and switched-off features; an older quote without them leaves the company as it is.
// The setup fee was on the paid first invoice.
const packageData = (quote) => ({
  ...(quote?.hubs && {
    warrantyEnabled: quote.hubs.warranty, salesEnabled: quote.hubs.sales,
    features: quote.featuresOff?.length ? Object.fromEntries(quote.featuresOff.map((k) => [k, false])) : null,
  }),
  ...(quote?.setupFeeCents && { setupFeeCents: quote.setupFeeCents, setupFeePaidAt: new Date() }),
});

/** Webhook, first invoice of a deal's subscription paid: the company moves to Enterprise with the quoted price and credits. */
export async function enterpriseFirstPaid(subscriptionId) {
  const sub = await stripe().subscriptions.retrieve(subscriptionId);
  const { dealId, companyId, interval } = sub.metadata || {};
  if (!dealId || !companyId) return;
  const saved = await savedFor(companyId);
  if (saved.invoiceSubscriptionId === sub.id) return; // retried event
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: SELECT });
  if (!company) return console.warn(`[Enterprise] Deal ${dealId}: company ${companyId} is gone.`);
  const deal = (await readRequests()).find((r) => r.id === dealId);
  const credits = deal?.quote?.creditsMicros ?? null;
  const cents = sub.items.data[0]?.price?.unit_amount ?? deal?.quote?.cents ?? null;
  const terms = deal?.quote?.terms;
  const termEndsAt = terms?.months ? addMonths(sub.start_date * 1000, terms.months) : null;
  const value = {
    ...saved, [interval === "year" ? "yearCents" : "monthCents"]: cents, invoiceSubscriptionId: sub.id,
    termEndsAt: termEndsAt?.toISOString() ?? null, autoRenew: terms?.autoRenew ?? true, dueDays: terms?.dueDays ?? 30,
  };
  // The quoted limits replace the company's own; an older quote without them keeps what it has.
  const own = deal?.quote?.limits ? cleanLimitOverrides(deal.quote.limits) : cleanLimitOverrides(company.limits);
  const limits = { ...own, ...creditOverrides({ monthlyCreditsMicros: credits, yearlyMonthlyCreditsMicros: credits }) };
  const oldCard = liveSubscription(company) && company.stripeSubscriptionId !== sub.id ? company.stripeSubscriptionId : null;
  const key = settingKey(companyId);
  // The new subscription becomes the company's own first, so the old one's cancel event is ignored.
  await prisma.$transaction([
    prisma.platformSetting.upsert({ where: { key }, create: { key, value }, update: { value } }),
    prisma.company.update({ where: { id: companyId }, data: { limits, stripeSubscriptionId: sub.id, subscriptionStatus: sub.status, ...packageData(deal?.quote) } }),
  ]);
  // Unused card days become a credit on the next invoice.
  if (oldCard) await stripe().subscriptions.cancel(oldCard, { prorate: true }).catch((e) => console.error(`[Enterprise] Could not cancel card subscription ${oldCard}:`, e.message));
  // No renewal: Stripe stops billing when the term ends.
  if (termEndsAt && !terms.autoRenew) {
    await stripe().subscriptions.update(sub.id, { cancel_at: Math.floor(termEndsAt.getTime() / 1000), proration_behavior: "none" })
      .catch((e) => console.error(`[Enterprise] Could not set the term end on ${sub.id}:`, e.message));
  }
  if (deal) await saveDeal(dealId, { stage: "live", paidAt: new Date().toISOString() });
}

/** A new builder who has not signed up: make a trial company and its admin, and email them a set-password link. */
export const createDealAccount = async (req, res) => {
  const deal = await findDeal(req.params.requestId);
  if (!deal) return res.status(404).json({ message: "Request not found." });
  if (!OPEN_STAGES.includes(deal.stage)) return res.status(409).json({ message: `This deal is ${deal.stage}.` });
  if (deal.match) return res.status(409).json({ message: `This deal already has an account: ${deal.match.name}.` });
  const email = deal.email.trim().toLowerCase();
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) return res.status(409).json({ message: "An account with this email already exists. Link its company instead." });

  // Same start as a self sign-up: a trial with its credits, both hubs on.
  const grant = getPlan("trial").initialCreditsMicros;
  const trialEndsAt = new Date(Date.now() + TRIAL_DAYS * 86_400_000);
  const company = await prisma.company.create({
    data: {
      name: deal.company, email, phone: deal.phone || null, trialEndsAt, warrantyEnabled: true, salesEnabled: true, verificationStatus: "VERIFIED",
      creditBalanceMicros: grant, creditBudgetMicros: grant,
      creditLedger: { create: { kind: "grant", amountMicros: grant, balanceMicros: grant } },
      creditGrants: { create: { kind: "trial", amountMicros: grant, remainingMicros: grant, expiresAt: trialEndsAt } },
    },
    select: { id: true, name: true },
  });
  try {
    await createHomeownerAccount({ name: deal.name, email, phone: deal.phone || null, companyId: company.id, role: "ADMIN" });
  } catch (e) {
    await prisma.company.delete({ where: { id: company.id } }).catch(() => {});
    return res.status(e.status || 500).json({ message: `Account not created: ${e.message}` });
  }
  let emailed = false;
  try {
    const link = await passwordSetupLink(email);
    const sent = await MailService.sendEmail({ to: email, subject: "Your AI for Homebuilders account is ready", html: Templates.getBuilderAccountInviteEmail(deal.name, company.name, link), noReply: true, source: "account-invite" });
    emailed = sent?.success !== false;
  } catch (e) {
    console.error(`[Enterprise] Invite to ${email} not sent:`, e.message);
  }
  await saveDeal(deal.id, { companyId: company.id, accountCreatedAt: new Date().toISOString(), accountEmailed: emailed });
  await dealAudit(req, { ...deal, match: company }, "platform.enterprise_account_created", { companyId: company.id, emailed });
  return res.json(await withCompany(await readRequests()));
};
