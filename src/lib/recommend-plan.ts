export type Limits = { teamSeats: number | null; kbDocuments: number | null; nurturedLeads: number | null; homes?: number | null; activeLeads?: number | null; campaigns?: number | null; monthlyCreditsMicros: number; yearlyMonthlyCreditsMicros?: number; emailsPerDay?: number; smsSegmentsPerDay?: number; aiCallsPerDay?: number };

// Yearly plans give fewer credits a month than monthly ones.
export const creditsPerMonth = (limits: Limits, yearly: boolean) => (yearly && limits.yearlyMonthlyCreditsMicros) || limits.monthlyCreditsMicros;
export type Plan = {
  id: string; name: string; monthlyCents: number; yearlyCents: number; selfServe: boolean;
  limits: Limits; adds: string[]; features: string[];
};
export type Needs = {
  teamSeats: number; kbDocuments: number; nurturedLeads: number;
  messages: number;
  aiReplies: number;
  features: string[];
};

export const FEATURE_NEEDS = [
  ["sales.campaigns", "Email and text campaigns"],
  ["sales.salesforce", "Connect our Salesforce"],
  ["warranty.trades", "Send repairs to trade partners"],
  ["warranty.reports", "Warranty reports"],
  ["warranty.scheduling", "Book repair visits"],
  ["sales.nurtureReactivation", "Win back leads from an old CRM"],
  ["sales.coach", "Sales coaching and role-play"],
  ["sales.blog", "Blog posts"],
  ["account.fullService", "Setup done for us"],
] as const;

const MESSAGE_CREDITS = 2;
const AI_REPLY_CREDITS = 8;
const MICROS_PER_CREDIT = 1_000;
const SMALLEST_PACK_CENTS = 2500;
const SMALLEST_PACK_CREDITS = 2_400;

const COUNTS = [
  ["teamSeats", "team members"],
  ["kbDocuments", "documents"],
  ["nurturedLeads", "leads in follow-up"],
] as const;

function missing(plan: Plan, needs: Needs) {
  const gaps: string[] = [];
  for (const [key, noun] of COUNTS) {
    const limit = plan.limits[key];
    if (limit !== null && needs[key] > limit) gaps.push(limit === 0 ? "Automatic lead follow-up" : `More than ${limit.toLocaleString("en-US")} ${noun}`);
  }
  for (const [key, label] of FEATURE_NEEDS) {
    if (needs.features.includes(key) && !plan.features.includes(key)) gaps.push(label);
  }
  return gaps;
}

export function recommendPlan(plans: Plan[], needs: Needs, yearly = false) {
  const credits = Math.round(needs.messages * MESSAGE_CREDITS + needs.aiReplies * AI_REPLY_CREDITS);
  const options = plans.map((plan) => {
    const short = Math.max(0, credits - creditsPerMonth(plan.limits, yearly) / MICROS_PER_CREDIT);
    const topUpCents = Math.ceil(short / SMALLEST_PACK_CREDITS) * SMALLEST_PACK_CENTS;
    return { plan, gaps: missing(plan, needs), topUpCents, totalCents: (yearly ? plan.yearlyCents / 12 : plan.monthlyCents) + topUpCents };
  });
  const best = options.filter((o) => !o.gaps.length).sort((a, b) => a.totalCents - b.totalCents)[0];
  if (!best) return null;
  const below = options[options.indexOf(best) - 1];
  return { plan: best.plan, credits, topUpCents: best.topUpCents, below: below ? { name: below.plan.name, gaps: below.gaps } : null };
}
