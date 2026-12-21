// Picks the plan for a visitor's needs on the public pricing page.
export type Limits = { teamSeats: number | null; kbDocuments: number | null; nurturedLeads: number | null; monthlyCreditsMicros: number };
export type Plan = {
  id: string; name: string; monthlyCents: number; yearlyCents: number; selfServe: boolean;
  limits: Limits; adds: string[]; features: string[];
};
export type Needs = {
  teamSeats: number; kbDocuments: number; nurturedLeads: number;
  /** Emails and texts sent in a month. */
  messages: number;
  /** AI replies to leads and homeowners in a month. */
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
  ["account.multipleDivisions", "Several divisions"],
  ["account.fullService", "Setup done for us"],
] as const;

// ponytail: typical credit prices, not live rates. A text is $0.008 (an email less). An AI reply averaged
// about $0.03 on staging in Dec 2026 (Sonnet 5 plus a Haiku check). Update when prices or models change.
const MESSAGE_CENTS = 0.8;
const AI_REPLY_CENTS = 3;
const SMALLEST_PACK_CENTS = 2500;

const COUNTS = [
  ["teamSeats", "team members"],
  ["kbDocuments", "documents"],
  ["nurturedLeads", "leads in follow-up"],
] as const;

/** What a plan is missing for these needs; empty when it fits. */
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

/** The cheapest plan that covers the needs, counting credits bought on top. Null only for an empty list. */
export function recommendPlan(plans: Plan[], needs: Needs, yearly = false) {
  const creditCents = Math.round(needs.messages * MESSAGE_CENTS + needs.aiReplies * AI_REPLY_CENTS);
  const options = plans.map((plan) => {
    const short = Math.max(0, creditCents - plan.limits.monthlyCreditsMicros / 10_000);
    const topUpCents = Math.ceil(short / SMALLEST_PACK_CENTS) * SMALLEST_PACK_CENTS;
    return { plan, gaps: missing(plan, needs), topUpCents, totalCents: (yearly ? plan.yearlyCents / 12 : plan.monthlyCents) + topUpCents };
  });
  const best = options.filter((o) => !o.gaps.length).sort((a, b) => a.totalCents - b.totalCents)[0];
  if (!best) return null;
  // Why not the plan just below: its gaps, or none when it only loses on the cost of extra credits.
  const below = options[options.indexOf(best) - 1];
  return { plan: best.plan, creditCents, topUpCents: best.topUpCents, below: below ? { name: below.plan.name, gaps: below.gaps } : null };
}
