import prisma from "../lib/prisma.js";
import { applyPayment, reverseCredit } from "../lib/credits.js";
import { PLANS, PLAN_PRICES, SELF_SERVE_PLANS, INTERVALS, TRIAL_DAYS, getPlan, priceLookupKey } from "../lib/plans.js";
import { FEATURES } from "../lib/features.js";
import { LIVE_STATUSES, appUrl, ensureCustomer, stripe, stripeConfigured, syncSubscription } from "../lib/billing.js";

export const CREDIT_PACKS = [25, 50, 100];
/** Credits (micros of real cost) each pack price buys: 32% of the price, so packs keep a 68% margin. */
export const CREDIT_PACK_MICROS = Object.freeze({ 25: 2_400_000, 50: 4_800_000, 100: 9_600_000 });

// Plan extras that are not per-company switches.
const EXTRA_FEATURE_NAMES = {
  "account.creditTopUp": "Buy extra credits",
  "account.multipleDivisions": "Multiple divisions",
  "account.fullService": "Full-service setup and support",
  "warranty.customPrompts": "Custom AI prompts",
};

export const publicPlans = (req, res) => {
  const names = Object.fromEntries([...FEATURES.map((f) => [f.key, f.name]), ...Object.entries(EXTRA_FEATURE_NAMES)]);
  const order = ["basic", "pro", "premium", "enterprise"];
  const plans = order.map((id, i) => {
    const plan = PLANS[id];
    const before = i ? PLANS[order[i - 1]].features : {};
    return {
      id, name: plan.name,
      monthlyCents: PLAN_PRICES[id], yearlyCents: PLAN_PRICES[id] * 10,
      selfServe: SELF_SERVE_PLANS.includes(id),
      limits: plan.limits,
      features: Object.keys(plan.features).filter((key) => plan.features[key]),
      adds: Object.keys(plan.features).filter((key) => plan.features[key] && !before[key] && names[key]).map((key) => names[key]),
    };
  });
  res.set("Cache-Control", "public, max-age=300");
  res.json({
    trial: { days: TRIAL_DAYS, creditsMicros: PLANS.trial.initialCreditsMicros },
    setupFee: { minCents: 50_000, maxCents: 150_000 },
    plans,
  });
};

const COMPANY_SELECT = {
  id: true, name: true, email: true, plan: true, stripeCustomerId: true, stripeSubscriptionId: true,
  subscriptionStatus: true, billingInterval: true, currentPeriodEnd: true, cancelAtPeriodEnd: true,
  setupFeeCents: true, setupFeePaidAt: true,
};
const load = (id) => prisma.company.findUnique({ where: { id }, select: COMPANY_SELECT });
const billingPath = (workspace) => (workspace === "warranty" ? "/warranty/billing" : "/sales/billing");
const configured = () => stripeConfigured() && Boolean(process.env.STRIPE_WEBHOOK_SECRET);
const NOT_CONFIGURED = { message: "Online billing is awaiting Stripe configuration." };

/** The Premium setup fee still owed, in cents, or null. */
const setupFeeOwed = (company) => (company.setupFeeCents && !company.setupFeePaidAt ? company.setupFeeCents : null);

export async function getBilling(req, res) {
  const company = await load(req.user.companyId);
  if (!company) return res.status(404).json({ message: "Company not found." });
  res.json({
    plan: company.plan,
    planName: getPlan(company.plan).name,
    status: company.subscriptionStatus,
    interval: company.billingInterval,
    currentPeriodEnd: company.currentPeriodEnd,
    cancelAtPeriodEnd: company.cancelAtPeriodEnd,
    live: LIVE_STATUSES.has(company.subscriptionStatus),
    hasCustomer: Boolean(company.stripeCustomerId),
    setupFeeCents: setupFeeOwed(company),
    configured: configured(),
    canManage: req.user.role === "ADMIN",
    prices: Object.entries(PLAN_PRICES).map(([id, cents]) => ({
      id, name: PLANS[id].name, monthlyCents: cents, yearlyCents: cents * 10, selfServe: SELF_SERVE_PLANS.includes(id),
    })),
  });
}

// Paid and open Stripe invoices, newest first, with their PDF links.
export async function getInvoices(req, res) {
  const company = await load(req.user.companyId);
  if (!company?.stripeCustomerId || !stripeConfigured()) return res.json({ invoices: [] });
  const { data } = await stripe().invoices.list({ customer: company.stripeCustomerId, limit: 24 });
  res.json({ invoices: data.filter((i) => i.status === "paid" || i.status === "open").map((i) => ({
    id: i.id, number: i.number, date: new Date(i.created * 1000).toISOString(), amountCents: i.status === "paid" ? i.amount_paid : i.amount_due,
    status: i.status, pdf: i.invoice_pdf, url: i.hosted_invoice_url,
  })) });
}

export async function createCheckoutSession(req, res) {
  const { plan, interval, workspace } = req.body || {};
  if (!SELF_SERVE_PLANS.includes(plan) || !Object.hasOwn(INTERVALS, interval)) {
    return res.status(400).json({ message: "Choose Basic, Pro or Premium, billed monthly or yearly." });
  }
  if (!configured()) return res.status(503).json(NOT_CONFIGURED);
  const company = await load(req.user.companyId);
  if (!company) return res.status(404).json({ message: "Company not found." });
  if (LIVE_STATUSES.has(company.subscriptionStatus)) {
    return res.status(409).json({ message: "You already have a subscription. Use Manage billing to change plans." });
  }

  const key = priceLookupKey(plan, interval);
  const { data: [price] } = await stripe().prices.list({ lookup_keys: [key], active: true, limit: 1 });
  if (!price) {
    console.error(`[Billing] No active Stripe price with lookup key ${key}. Run server/scripts/stripe-setup.js.`);
    return res.status(503).json({ message: "This plan isn't available for online checkout yet." });
  }

  const lineItems = [{ price: price.id, quantity: 1 }];
  const setupFee = plan === "premium" ? setupFeeOwed(company) : null;
  if (setupFee) {
    lineItems.push({ quantity: 1, price_data: { currency: "usd", unit_amount: setupFee, product_data: { name: "Premium setup" } } });
  }

  const back = appUrl() + billingPath(workspace);
  const session = await stripe().checkout.sessions.create({
    mode: "subscription",
    customer: await ensureCustomer(company),
    client_reference_id: company.id,
    line_items: lineItems,
    subscription_data: { metadata: { companyId: company.id } },
    metadata: { purpose: "subscription", companyId: company.id, ...(setupFee && { setupFeeCents: String(setupFee) }) },
    allow_promotion_codes: true,
    expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
    success_url: `${back}?checkout=success`,
    cancel_url: `${back}?checkout=cancelled`,
  });
  res.json({ url: session.url });
}

export async function createPortalSession(req, res) {
  const { action, plan, interval } = req.body || {};
  const change = plan !== undefined;
  if (change && (!SELF_SERVE_PLANS.includes(plan) || !Object.hasOwn(INTERVALS, interval))) {
    return res.status(400).json({ message: "Choose Basic, Pro or Premium, billed monthly or yearly." });
  }
  if (!configured()) return res.status(503).json(NOT_CONFIGURED);
  const company = await load(req.user.companyId);
  if (!company?.stripeCustomerId) return res.status(400).json({ message: "No billing account yet. Choose a plan first." });

  const back = appUrl() + billingPath(req.body?.workspace);
  let flow = null;
  if (change || action === "cancel") {
    if (!company.stripeSubscriptionId || !LIVE_STATUSES.has(company.subscriptionStatus)) {
      return res.status(409).json({ message: "There is no active subscription to change." });
    }
    if (company.cancelAtPeriodEnd) {
      return res.status(409).json({ message: "This plan is already cancelled. Open Manage billing to keep it." });
    }
    const subscription = company.stripeSubscriptionId;
    if (change) {
      // Checkout adds the setup fee to the first invoice; a portal plan change can't.
      if (plan === "premium" && setupFeeOwed(company)) {
        return res.status(409).json({ message: "Premium has a one-time setup fee. Contact AI for Homebuilders to upgrade." });
      }
      const [{ data: [price] }, current] = await Promise.all([
        stripe().prices.list({ lookup_keys: [priceLookupKey(plan, interval)], active: true, limit: 1 }),
        stripe().subscriptions.retrieve(subscription),
      ]);
      if (!price) return res.status(503).json({ message: "This plan isn't available online yet." });
      const [item] = current.items.data;
      if (item.price.id === price.id) return res.status(409).json({ message: "You already pay for this plan." });
      flow = { type: "subscription_update_confirm", subscription_update_confirm: { subscription, items: [{ id: item.id, price: price.id, quantity: 1 }] } };
    } else {
      flow = { type: "subscription_cancel", subscription_cancel: { subscription } };
    }
    flow.after_completion = { type: "redirect", redirect: { return_url: `${back}?billing=${change ? "changed" : "cancelled"}` } };
  }

  const session = await stripe().billingPortal.sessions.create({
    customer: company.stripeCustomerId,
    return_url: back,
    ...(flow && { flow_data: flow }),
    // The portal configuration lists the plans builders may switch between (stripe-setup.js prints it).
    ...(process.env.STRIPE_PORTAL_CONFIGURATION_ID && { configuration: process.env.STRIPE_PORTAL_CONFIGURATION_ID }),
  });
  res.json({ url: session.url });
}

export async function createCreditCheckout(req, res) {
  const pack = req.body?.pack;
  if (!CREDIT_PACKS.includes(pack)) return res.status(400).json({ message: "Choose a supported credit pack." });
  if (!configured()) return res.status(503).json({ message: "Credit checkout is awaiting Stripe configuration." });
  const company = await load(req.user.companyId);
  if (!company) return res.status(404).json({ message: "Company not found." });
  const back = appUrl() + billingPath(req.body?.workspace);
  const session = await stripe().checkout.sessions.create({
    mode: "payment",
    customer: await ensureCustomer(company),
    line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: pack * 100, product_data: { name: `Portal credits — ${(CREDIT_PACK_MICROS[pack] / 1000).toLocaleString("en-US")} credits` } } }],
    metadata: { purpose: "credit_pack", companyId: company.id, pack: String(pack) },
    success_url: back,
    cancel_url: back,
  });
  res.json({ url: session.url });
}

async function creditPackPaid(session) {
  const pack = Number(session.metadata.pack);
  if (!CREDIT_PACKS.includes(pack) || session.mode !== "payment" || session.currency !== "usd" || session.amount_total !== pack * 100) {
    throw Object.assign(new Error("Credit pack does not match its payment."), { status: 400 });
  }
  const company = await prisma.company.findUnique({ where: { stripeCustomerId: session.customer }, select: { id: true } });
  if (!company || company.id !== session.metadata.companyId) {
    throw Object.assign(new Error("Credit pack customer does not match its company."), { status: 400 });
  }
  await applyPayment(company.id, "checkout:" + session.id, CREDIT_PACK_MICROS[pack], null);
}

async function subscriptionCheckoutDone(session) {
  if (!session.subscription) return;
  const companyId = await syncSubscription(session.subscription);
  if (companyId && session.metadata?.setupFeeCents && session.payment_status === "paid") {
    await prisma.company.updateMany({ where: { id: companyId, setupFeePaidAt: null }, data: { setupFeePaidAt: new Date() } });
  }
}

async function paymentReversed(charge, reference, refundedCents, priorPrefix = reference) {
  if (!charge?.amount || !refundedCents) return;
  const share = refundedCents / charge.amount;
  const invoiceId = typeof charge.invoice === "string" ? charge.invoice : charge.invoice?.id;
  let grantReference = invoiceId ? "invoice:" + invoiceId : null;
  if (!grantReference && charge.payment_intent) {
    const intent = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent.id;
    // Current Stripe API versions have no charge.invoice; the invoice is found through its payment.
    const { data: [paid] } = await stripe().invoicePayments.list({ payment: { type: "payment_intent", payment_intent: intent }, limit: 1 });
    if (paid) {
      grantReference = "invoice:" + (typeof paid.invoice === "string" ? paid.invoice : paid.invoice.id);
    } else {
      const { data: [session] } = await stripe().checkout.sessions.list({ payment_intent: intent, limit: 1 });
      if (session) grantReference = "checkout:" + session.id;
    }
  }
  if (!grantReference) return console.warn(`[Billing] ${reference}: no credit grant found for charge ${charge.id}.`);
  const result = await reverseCredit(grantReference, reference, share, priorPrefix);
  if (result.reason === "no-grant") console.warn(`[Billing] ${reference}: ${grantReference} granted no credits.`);
}

/** One endpoint for every Stripe event: plan subscriptions and credit packs. */
export async function stripeWebhook(req, res) {
  if (!configured()) return res.status(503).json(NOT_CONFIGURED);
  let event;
  try {
    event = stripe().webhooks.constructEvent(req.rawBody, req.headers["stripe-signature"], process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    console.warn("[Billing] Rejected webhook with a bad signature:", err.message);
    return res.status(400).json({ message: "Invalid signature" });
  }

  const obj = event.data.object;
  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
        if (obj.metadata?.purpose === "credit_pack" && obj.payment_status === "paid") await creditPackPaid(obj);
        else if (obj.mode === "subscription") await subscriptionCheckoutDone(obj);
        break;
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
      case "customer.subscription.paused":
      case "customer.subscription.resumed":
        await syncSubscription(obj.id);
        break;
      case "invoice.paid":
      case "invoice.payment_failed": {
        const subscriptionId = obj.subscription ?? obj.parent?.subscription_details?.subscription;
        if (!subscriptionId) break;
        // Sync first so the monthly grant uses the plan that was just paid for.
        const companyId = await syncSubscription(subscriptionId);
        if (companyId && event.type === "invoice.paid" && ["subscription_create", "subscription_cycle"].includes(obj.billing_reason)) {
          await applyPayment(companyId, "invoice:" + obj.id, 0, new Date(obj.period_end * 1000));
        }
        break;
      }
      case "charge.refunded":
        // amount_refunded is cumulative: each new partial refund reverses the new total once.
        await paymentReversed(obj, `refund:${obj.id}:${obj.amount_refunded}`, obj.amount_refunded, `refund:${obj.id}:`);
        break;
      case "charge.dispute.created": {
        const chargeId = typeof obj.charge === "string" ? obj.charge : obj.charge?.id;
        if (chargeId) await paymentReversed(await stripe().charges.retrieve(chargeId), "dispute:" + obj.id, obj.amount);
        break;
      }
      default:
        break;
    }
  } catch (err) {
    if (err.status === 400) {
      console.warn(`[Billing] ${event.type} ${event.id} refused:`, err.message);
      return res.status(400).json({ message: err.message });
    }
    throw err; // 500: Stripe retries the event.
  }
  res.json({ received: true });
}
