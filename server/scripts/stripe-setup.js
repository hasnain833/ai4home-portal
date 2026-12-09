// One-time Stripe setup for the company plans. Safe to re-run: existing prices are kept.
//   node --env-file=server/.env server/scripts/stripe-setup.js           (test keys only)
//   node --env-file=server/.env server/scripts/stripe-setup.js --live    (production, on purpose)
// Creates one Product per plan with monthly and yearly Prices whose lookup keys
// ("pro_monthly", "pro_yearly"…) the webhook maps to Company.plan, then a customer
// portal configuration that lets builders switch between Basic, Pro and Premium.
import Stripe from "stripe";
import { PLANS, PLAN_PRICES, SELF_SERVE_PLANS, INTERVALS, priceLookupKey } from "../src/lib/plans.js";

const key = process.env.STRIPE_SECRET_KEY;
if (!key) throw new Error("STRIPE_SECRET_KEY is not set.");
if (key.startsWith("sk_live") && !process.argv.includes("--live")) {
  throw new Error("Refusing to use a live Stripe key without --live.");
}
const stripe = new Stripe(key);

const portalProducts = [];
for (const [plan, monthlyCents] of Object.entries(PLAN_PRICES)) {
  const keys = Object.keys(INTERVALS).map((interval) => priceLookupKey(plan, interval));
  const { data: existing } = await stripe.prices.list({ lookup_keys: keys, active: true, expand: ["data.product"] });
  let productId = existing[0]?.product?.id;
  if (!productId) {
    productId = (await stripe.products.create({ name: `AI4Home ${PLANS[plan].name}`, metadata: { plan } })).id;
  }
  const priceIds = [];
  for (const interval of Object.keys(INTERVALS)) {
    const lookup = priceLookupKey(plan, interval);
    let price = existing.find((p) => p.lookup_key === lookup);
    if (!price) {
      price = await stripe.prices.create({
        product: productId,
        currency: "usd",
        unit_amount: interval === "year" ? monthlyCents * 10 : monthlyCents,
        recurring: { interval },
        lookup_key: lookup,
        metadata: { plan, interval },
      });
      console.log(`Created ${lookup}: ${price.id}`);
    } else console.log(`Kept ${lookup}: ${price.id}`);
    priceIds.push(price.id);
  }
  if (SELF_SERVE_PLANS.includes(plan)) portalProducts.push({ product: productId, prices: priceIds });
}

const portal = await stripe.billingPortal.configurations.create({
  business_profile: { headline: "Manage your AI4Home plan" },
  features: {
    invoice_history: { enabled: true },
    payment_method_update: { enabled: true },
    customer_update: { enabled: true, allowed_updates: ["email", "address", "name"] },
    subscription_cancel: { enabled: true, mode: "at_period_end" },
    subscription_update: {
      enabled: true,
      default_allowed_updates: ["price"],
      proration_behavior: "create_prorations",
      products: portalProducts,
    },
  },
});
console.log(`\nSet in server/.env:\nSTRIPE_PORTAL_CONFIGURATION_ID=${portal.id}`);
