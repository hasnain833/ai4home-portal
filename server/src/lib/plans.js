// Proposed entitlements from docs/saas-plans.pdf (Dec 7, 2026).
// Client confirmation is pending. Access and count limits use this catalog.
// Both workspaces are included in every plan. Keys shared with features.js refer
// to the existing switches; the additional keys describe capabilities to gate later.

const BASIC_FEATURES = Object.freeze({
  "warranty.aiAgent": true,
  "warranty.widget": true,
  "warranty.properties": true,
  "warranty.communities": true,
  "warranty.homeowners": true,
  "warranty.trades": false,
  "warranty.scheduling": false,
  "warranty.reminders": false,
  // Basic can upload a warranty document; editing the KB is a separate capability.
  "warranty.knowledgeBase": true,
  "warranty.knowledgeBaseEdit": false,
  "warranty.integrations": false,
  "warranty.reports": false,
  "warranty.reportsLevel2": false,
  "warranty.customPrompts": false,
  "sales.aiAgent": true,
  "sales.leadForm": true,
  "sales.csvImport": true,
  "sales.homes": true,
  "sales.communities": true,
  "sales.campaigns": false,
  "sales.nurture": false,
  "sales.nurtureReactivation": false,
  "sales.automations": false,
  "sales.calendar": false,
  "sales.appointments": true,
  "sales.announcements": false,
  "sales.news": false,
  "sales.blog": false,
  "sales.knowledgeBase": false,
  "sales.salesforce": false,
  "sales.reports": false,
  "sales.reportsLevel2": false,
  "sales.coach": false,
  "messaging.sms": true,
  "account.guidedTour": true,
  "account.creditTopUp": true,
  "account.multipleDivisions": false,
  "account.fullService": false,
});

// Monthly list price in cents (SAAS Scope; Basic $199 confirmed Dec 17); yearly = 10 × monthly.
// Stripe Prices carry lookup keys "<plan>_monthly" / "<plan>_yearly" (server/scripts/stripe-setup.js).
// Enterprise is "Call us": billed by Stripe invoice, never through self-serve Checkout.
export const PLAN_PRICES = Object.freeze({ basic: 19_900, pro: 29_900, premium: 49_900, enterprise: 400_000 });
/** Free trial length for new sign-ups (client to confirm 14). */
export const TRIAL_DAYS = 14;
export const SELF_SERVE_PLANS = Object.freeze(["basic", "pro", "premium"]);
export const INTERVALS = Object.freeze({ month: "monthly", year: "yearly" });

export const priceLookupKey = (plan, interval) => `${plan}_${INTERVALS[interval]}`;

/** "pro_yearly" → { plan: "pro", interval: "year" }; anything else → null. */
export function planFromLookupKey(key) {
  const [plan, suffix] = String(key || "").split("_");
  const interval = Object.keys(INTERVALS).find((i) => INTERVALS[i] === suffix);
  return Object.hasOwn(PLAN_PRICES, plan) && interval ? { plan, interval } : null;
}

export function getPlan(id = "trial") {
  return Object.hasOwn(PLANS, id) ? PLANS[id] : PLANS.trial;
}

/** First paid plan offering a capability; explicit admin restrictions need support. */
export function featureUpgradePlans(company) {
  if (!company) return {};
  const current = getPlan(company.plan);
  const upgrades = {};
  for (const key of Object.keys(current.features)) {
    const workspace = key.split(".")[0];
    if (current.features[key] || company.features?.[key] === false ||
        (workspace === "sales" && company.salesEnabled === false) ||
        (workspace === "warranty" && company.warrantyEnabled === false)) continue;
    for (const id of ["basic", "pro", "premium", "enterprise"]) {
      if (PLANS[id].features[key]) {
        upgrades[key] = PLANS[id].name;
        break;
      }
    }
  }
  return upgrades;
}

const PRO_FEATURES = Object.freeze({
  ...BASIC_FEATURES,
  "warranty.knowledgeBaseEdit": true,
  "warranty.integrations": true,
  "warranty.trades": true,
  "warranty.reports": true,
  "sales.salesforce": true,
  "sales.knowledgeBase": true,
  "sales.nurture": true,
  "sales.campaigns": true,
  "sales.automations": true,
  "sales.reports": true,
});

const PREMIUM_FEATURES = Object.freeze({
  ...PRO_FEATURES,
  "warranty.scheduling": true,
  "warranty.reminders": true,
  "warranty.reportsLevel2": true,
  "warranty.customPrompts": true,
  "sales.nurtureReactivation": true,
  "sales.announcements": true,
  "sales.calendar": true,
  "sales.blog": true,
  "sales.news": true,
  "sales.reportsLevel2": true,
  "sales.coach": true,
});

// Credits are USD integer micros: $1 = 1,000,000. Trial credits are a one-time
// grant, not a monthly allowance. null means unlimited for count limits only.
// Team seats, KB documents and active nurtured leads are per company.
export const PLANS = Object.freeze({
  trial: Object.freeze({
    name: "Free trial",
    features: Object.freeze({ ...PRO_FEATURES, "account.creditTopUp": false }),
    limits: Object.freeze({
      teamSeats: 2,
      kbDocuments: 3,
      nurturedLeads: 50,
      monthlyCreditsMicros: 0,
    }),
    initialCreditsMicros: 10_000_000,
  }),
  basic: Object.freeze({
    name: "Basic",
    features: BASIC_FEATURES,
    limits: Object.freeze({
      teamSeats: 2,
      kbDocuments: 3,
      nurturedLeads: 0,
      monthlyCreditsMicros: 15_000_000,
    }),
    initialCreditsMicros: 0,
  }),
  pro: Object.freeze({
    name: "Pro",
    features: PRO_FEATURES,
    limits: Object.freeze({
      teamSeats: 5,
      kbDocuments: 50,
      nurturedLeads: 500,
      monthlyCreditsMicros: 50_000_000,
    }),
    initialCreditsMicros: 0,
  }),
  premium: Object.freeze({
    name: "Premium",
    features: PREMIUM_FEATURES,
    limits: Object.freeze({
      teamSeats: 15,
      kbDocuments: 200,
      nurturedLeads: 1_000,
      monthlyCreditsMicros: 100_000_000,
    }),
    initialCreditsMicros: 0,
  }),
  enterprise: Object.freeze({
    name: "Enterprise",
    features: Object.freeze({
      ...PREMIUM_FEATURES,
      "account.multipleDivisions": true,
      "account.fullService": true,
    }),
    limits: Object.freeze({
      teamSeats: null,
      kbDocuments: null,
      nurturedLeads: null,
      monthlyCreditsMicros: 400_000_000,
    }),
    initialCreditsMicros: 0,
  }),
});
