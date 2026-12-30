import { redactPII } from "./utils.js";

// The 10 approved pieces and their readiness weights. The scoring rules below follow
// "Buyer readiness and confidence" in the sales prompt; change both together.
const PIECES = {
  timeline: { label: "Move timeline", weight: 20 },
  home_to_sell: { label: "Home to sell", weight: 15 },
  financing: { label: "Cash or loan", weight: 15 },
  pre_approval: { label: "Pre-approval", weight: 15 },
  budget: { label: "Budget", weight: 15 },
  area: { label: "Preferred area", weight: 5 },
  decision_makers: { label: "Decision makers", weight: 5 },
  current_housing: { label: "Current housing", weight: 4 },
  reason: { label: "Reason for moving", weight: 3 },
  bedrooms: { label: "Bedrooms", weight: 3 },
};
const KEYS = Object.keys(PIECES);
const FINANCIAL_AND_TIMING = ["timeline", "home_to_sell", "financing", "pre_approval", "budget"];
const JUDGMENT = { ready: 1, partly: 0.5, early: 0 };

const FLAG_READINESS = 8;
const FLAG_CONFIDENCE = 60;

/** What the agent reports each turn. The scores themselves are worked out in code. */
export const QUALIFICATION_TOOL_FIELDS = {
  buyer_info: {
    type: "array",
    description:
      "Internal, never mentioned to the buyer. One entry for each item the buyer has actually stated anywhere in this conversation; leave out anything not stated and never guess. Status meanings: timeline: ready = within 90 days, partly = 3 to 6 months, early = longer or just exploring. home_to_sell: ready = none or already sold, partly = listed, early = not listed. financing: ready = cash, partly = loan, early = unsure. pre_approval: ready = pre-approved or paying cash, partly = in process, early = not pre-approved. Every other item: ready = moves them forward, partly = neutral or still open, early = holds them back. Budget is only a range the buyer offered. Use [] when nothing is known yet.",
    items: {
      type: "object",
      properties: {
        item: { type: "string", enum: KEYS },
        status: { type: "string", enum: Object.keys(JUDGMENT) },
      },
      required: ["item", "status"],
    },
  },
  visit_requested: { type: "boolean", description: "Internal. True once the buyer has asked for or agreed to a visit or a call." },
  readiness_reason: {
    type: "string",
    description:
      "Internal, for the sales team, never mentioned to the buyer. One short line on how ready they are and why, using only what they said, e.g. 'Moving in 60 days, pre-approved, nothing to sell'. Never include children, household size, income, credit score, employer, or any protected trait such as race, religion, national origin or disability.",
  },
};

function readinessOf(items, visitRequested) {
  const known = KEYS.filter((k) => k in items);
  if (!known.length) return 1;

  const is = (key, status) => items[key] === status;
  const cash = is("financing", "ready");
  const soon = is("timeline", "ready");
  if (cash || soon) {
    const top = soon && (cash || is("pre_approval", "ready")) && is("home_to_sell", "ready") && visitRequested;
    return top ? 10 : 9;
  }
  if (items.timeline && is("home_to_sell", "early")) return 3;
  if (items.timeline && is("home_to_sell", "partly")) return 4;
  if (!FINANCIAL_AND_TIMING.some((k) => k in items)) return 2;

  const total = known.reduce((n, k) => n + PIECES[k].weight, 0);
  const share = known.reduce((n, k) => n + PIECES[k].weight * JUDGMENT[items[k]], 0) / total;
  if (share < 0.2) return 2;
  if (share < 0.35) return 3;
  if (share < 0.5) return 4;
  if (share < 0.65) return 5;
  if (share < 0.8) return 6;
  if (share < 0.9) return 7;
  return 8;
}

/** Scores from the raw items. Anything that isn't an approved item or status is dropped. */
export function scoreQualification({ items, visitRequested, reason } = {}) {
  const clean = {};
  for (const key of KEYS) {
    const status = items?.[key];
    if (typeof status === "string" && Object.hasOwn(JUDGMENT, status)) clean[key] = status;
  }
  const collected = KEYS.filter((k) => k in clean);
  const readiness = readinessOf(clean, visitRequested === true);
  const confidence = Math.round((collected.length / KEYS.length) * 100);
  return {
    readiness,
    confidence,
    salespersonFlag: readiness >= FLAG_READINESS && confidence >= FLAG_CONFIDENCE,
    reason: typeof reason === "string" ? redactPII(reason).replace(/\s+/g, " ").trim().slice(0, 200) || null : null,
    collected: collected.map((k) => PIECES[k].label),
    unknown: KEYS.filter((k) => !(k in clean)).map((k) => PIECES[k].label),
    visitRequested: visitRequested === true,
    items: clean,
  };
}

/** Adds what this turn learned to what was already known. Null when the agent reported nothing at all. */
export function updateQualification(previous, decision) {
  const before = previous && typeof previous === "object" ? previous : null;
  if (!Array.isArray(decision?.buyer_info)) return before ? scoreQualification(before) : null;
  const items = { ...before?.items };
  for (const entry of decision.buyer_info) if (entry?.item) items[entry.item] = entry.status;
  return scoreQualification({
    items,
    visitRequested: before?.visitRequested === true || decision.visit_requested === true || decision.action === "book",
    reason: decision.readiness_reason || before?.reason,
  });
}
