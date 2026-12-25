// Stripe subscriptions for the company plans (ported from warranty-care-mini).
// Stripe is the source of truth: each webhook re-reads the subscription and
// stores its state, so out-of-order events settle on the latest state.
import Stripe from "stripe";
import prisma from "./prisma.js";
import { planFromLookupKey, priceLookupKey } from "./plans.js";
import { leavingEnterprise } from "./plan-limits.js";

// past_due keeps the plan so Stripe's card retries can recover before a lockout.
export const LIVE_STATUSES = new Set(["active", "trialing", "past_due"]);

// A subscription in one of these states no longer pays for a plan.
export const ENDED_STATUSES = new Set(["canceled", "unpaid", "incomplete_expired", "paused"]);

// Read-only when credits run out (any plan) or the trial ends.
export function accessState(company, now = new Date()) {
  if (!company) return { locked: false, reason: null, inTrial: false, trialEndsAt: null, overdue: false };
  const trial = company.plan === "trial" && company.trialEndsAt && !LIVE_STATUSES.has(company.subscriptionStatus);
  const trialEndsAt = trial ? new Date(company.trialEndsAt) : null;
  const reason = trial && trialEndsAt <= now ? "trial_ended" : Number(company.creditBalanceMicros) <= 0 ? "credits_used" : null;
  return { locked: !!reason, reason, inTrial: Boolean(trial) && !reason, trialEndsAt, overdue: company.subscriptionStatus === "past_due" };
}

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const READ_ONLY_EXEMPT = ["/api/billing/", "/api/auth/", "/api/credits/checkout", "/api/credits/auto-recharge"];
// Homeowners and trades are the builder's customers: the builder's unpaid trial must not stop
// them filing or updating warranty work.
const READ_ONLY_EXEMPT_ROLES = new Set(["HOMEOWNER", "TRADE"]);

/**
 * Does the read-only lock refuse this request? Only writes by the builder's own staff are refused,
 * and never on Billing, sign-in/out or the credit top-up, so a locked builder can still pay.
 */
export function trialLockBlocks({ isSuperAdmin, role, method, url, company }, now = new Date()) {
  if (isSuperAdmin || READ_ONLY_EXEMPT_ROLES.has(role) || READ_METHODS.has(method)) return false;
  if (READ_ONLY_EXEMPT.some((p) => String(url || "").startsWith(p))) return false;
  return accessState(company, now).locked;
}

/** Email, SMS and AI may spend: credits left and the account isn't read-only. */
export const canSpend = (company) => Number(company?.creditBalanceMicros) > 0 && !accessState(company).locked;

/** canSpend as a Prisma filter on Company, for jobs that pick work in bulk. Keep the two in step. */
export const canSpendWhere = (now = new Date()) => ({
  creditBalanceMicros: { gt: 0 },
  OR: [
    { plan: { not: "trial" } },
    { trialEndsAt: null },
    { trialEndsAt: { gt: now } },
    { subscriptionStatus: { in: [...LIVE_STATUSES] } },
  ],
});

export const ACCESS_SELECT = { plan: true, trialEndsAt: true, subscriptionStatus: true, creditBalanceMicros: true };

let client = null;
export const stripeConfigured = () => Boolean(process.env.STRIPE_SECRET_KEY);
export function stripe() {
  if (!stripeConfigured()) throw new Error("STRIPE_SECRET_KEY is not set.");
  client ??= new Stripe(process.env.STRIPE_SECRET_KEY);
  return client;
}

export const appUrl = () => (process.env.NEXT_PUBLIC_URL || "http://localhost:3000").replace(/\/$/, "");

/** One Stripe customer per company, shared by plan checkout and credit packs. */
export async function ensureCustomer(company) {
  if (company.stripeCustomerId) return company.stripeCustomerId;
  const customer = await stripe().customers.create(
    { name: company.name, email: company.email || undefined, metadata: { companyId: company.id } },
    { idempotencyKey: "company-customer-" + company.id },
  );
  await prisma.company.update({ where: { id: company.id }, data: { stripeCustomerId: customer.id } });
  return customer.id;
}

/** Company fields for a Stripe subscription. The plan changes only while the subscription is live. */
export function subscriptionFields(subscription) {
  const item = subscription.items?.data?.[0];
  // Newer Stripe API versions keep current_period_end on the item.
  const end = subscription.current_period_end ?? item?.current_period_end;
  const fields = {
    stripeSubscriptionId: subscription.id,
    subscriptionStatus: subscription.status,
    currentPeriodEnd: end ? new Date(end * 1000) : null,
    cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
  };
  // A price that was replaced has lost its lookup key to the new one; its metadata still names the plan.
  const { plan, interval } = item?.price?.metadata || {};
  const paid = planFromLookupKey(item?.price?.lookup_key) || planFromLookupKey(priceLookupKey(plan, interval));
  if (paid) fields.billingInterval = paid.interval;
  // A mid-cycle plan switch changes features now; the new plan's monthly credits arrive with the
  // next paid invoice (the renewal grant), not at the moment of the switch.
  if (paid && LIVE_STATUSES.has(subscription.status)) fields.plan = paid.plan;
  else if (!paid) console.warn(`[Billing] Subscription ${subscription.id} has no known plan price (${item?.price?.lookup_key}).`);
  // An ended subscription returns the company to an expired trial: read-only until a new plan is paid.
  if (ENDED_STATUSES.has(subscription.status)) Object.assign(fields, { plan: "trial", trialEndsAt: new Date() });
  return fields;
}

/** Re-reads a subscription from Stripe and stores it on its company. Returns the company id or null. */
export async function syncSubscription(subscriptionId) {
  const subscription = await stripe().subscriptions.retrieve(subscriptionId);
  const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
  const select = { id: true, plan: true, stripeSubscriptionId: true, subscriptionStatus: true };
  const company =
    (await prisma.company.findUnique({ where: { stripeCustomerId: customerId }, select })) ||
    (subscription.metadata?.companyId &&
      (await prisma.company.findUnique({ where: { id: subscription.metadata.companyId }, select })));
  if (!company) {
    console.warn(`[Billing] No company for Stripe customer ${customerId}; subscription ${subscription.id} ignored.`);
    return null;
  }
  // Only the company's own subscription, or a new live one, may change it. A late event for an
  // older subscription must not replace a live one or a plan the Super Admin set since.
  // An Enterprise deal's subscription counts only after its first invoice is paid (enterpriseFirstPaid).
  if (subscription.metadata?.dealId) {
    const saved = (await prisma.platformSetting.findUnique({ where: { key: `enterprise:${company.id}` } }))?.value;
    if (saved?.invoiceSubscriptionId !== subscription.id) return null;
  }
  const own = company.stripeSubscriptionId === subscription.id;
  if (!own && !LIVE_STATUSES.has(subscription.status)) {
    console.warn(`[Billing] Ignored ${subscription.status} subscription ${subscription.id}; the company's subscription is ${company.stripeSubscriptionId}.`);
    return company.id;
  }
  // A second live subscription (two Checkout tabs both paid) is cancelled, not adopted: the
  // company keeps the one it has, and the duplicate grants no credits (null = not this company's).
  if (!own && company.stripeSubscriptionId && LIVE_STATUSES.has(company.subscriptionStatus)) {
    console.error(
      `[Billing] Duplicate subscription ${subscription.id} for company ${company.id} (keeps ${company.stripeSubscriptionId}); cancelling it. Refund its first invoice in Stripe.`,
    );
    await stripe().subscriptions.cancel(subscription.id).catch((err) =>
      console.error(`[Billing] Could not cancel duplicate subscription ${subscription.id}:`, err.message),
    );
    return null;
  }
  const fields = subscriptionFields(subscription);
  // The end of a subscription returns the company to an ended trial once; a retried event must not
  // undo a plan set after that.
  if (own && ENDED_STATUSES.has(company.subscriptionStatus) && ENDED_STATUSES.has(subscription.status)) {
    delete fields.plan;
    delete fields.trialEndsAt;
  }
  await prisma.company.update({
    where: { id: company.id },
    data: { stripeCustomerId: customerId, ...fields, ...leavingEnterprise(company.plan, fields.plan) },
  });
  return company.id;
}
