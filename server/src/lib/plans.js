const BASIC_FEATURES = Object.freeze({
  "warranty.aiAgent": true,
  "warranty.widget": true,
  "warranty.properties": true,
  "warranty.communities": true,
  "warranty.homeowners": true,
  "warranty.trades": false,
  "warranty.scheduling": false,
  "warranty.reminders": false,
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

export const PLAN_PRICES = Object.freeze({ basic: 19_900, pro: 29_900, premium: 49_900, enterprise: 400_000 });
export const TRIAL_DAYS = 14;
export const SELF_SERVE_PLANS = Object.freeze(["basic", "pro", "premium"]);
export const INTERVALS = Object.freeze({ month: "monthly", year: "yearly" });

export const priceLookupKey = (plan, interval) => `${plan}_${INTERVALS[interval]}`;

export function planFromLookupKey(key) {
  const [plan, suffix] = String(key || "").split("_");
  const interval = Object.keys(INTERVALS).find((i) => INTERVALS[i] === suffix);
  return Object.hasOwn(PLAN_PRICES, plan) && interval ? { plan, interval } : null;
}

export function getPlan(id = "trial") {
  return Object.hasOwn(PLANS, id) ? PLANS[id] : PLANS.trial;
}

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

export const PLANS = Object.freeze({
  trial: Object.freeze({
    name: "Free trial",
    features: Object.freeze({ ...PRO_FEATURES, "sales.salesforce": false, "account.creditTopUp": false }),
    limits: Object.freeze({
      teamSeats: 2,
      kbDocuments: 3,
      nurturedLeads: 25,
      monthlyCreditsMicros: 0,
      yearlyMonthlyCreditsMicros: 0,
      communities: 1,
      csvImportRows: 100,
      homes: 25,
      activeLeads: 250,
      campaigns: 2,
      emailsPerDay: 20,
      smsSegmentsPerDay: 5,
      aiCallsPerDay: 60,
    }),
    initialCreditsMicros: 1_500_000,
  }),
  basic: Object.freeze({
    name: "Basic",
    features: BASIC_FEATURES,
    limits: Object.freeze({
      teamSeats: 2,
      kbDocuments: 3,
      nurturedLeads: 0,
      monthlyCreditsMicros: 15_000_000,
      yearlyMonthlyCreditsMicros: 12_000_000,
      communities: null,
      csvImportRows: null,
      homes: 250,
      activeLeads: 1_000,
      campaigns: 0,
      emailsPerDay: 150,
      smsSegmentsPerDay: 30,
      aiCallsPerDay: 300,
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
      monthlyCreditsMicros: 24_000_000,
      yearlyMonthlyCreditsMicros: 19_500_000,
      communities: null,
      csvImportRows: null,
      homes: 1_000,
      activeLeads: 5_000,
      campaigns: 10,
      emailsPerDay: 300,
      smsSegmentsPerDay: 75,
      aiCallsPerDay: 600,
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
      monthlyCreditsMicros: 42_000_000,
      yearlyMonthlyCreditsMicros: 34_500_000,
      communities: null,
      csvImportRows: null,
      homes: 5_000,
      activeLeads: 20_000,
      campaigns: null,
      emailsPerDay: 600,
      smsSegmentsPerDay: 150,
      aiCallsPerDay: 1_200,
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
      monthlyCreditsMicros: 357_000_000,
      yearlyMonthlyCreditsMicros: 297_000_000,
      communities: null,
      csvImportRows: null,
      homes: null,
      activeLeads: null,
      campaigns: null,
      emailsPerDay: 2_000,
      smsSegmentsPerDay: 500,
      aiCallsPerDay: 4_000,
    }),
    initialCreditsMicros: 0,
  }),
});
