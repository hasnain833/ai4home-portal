// Sales Coach for builders: a builder's sales team practises selling homes to
// home buyers. Scenarios live in code; sessions live in PlatformSetting, one
// row each, tagged with the company.
import prisma from "./prisma.js";

export const TURN_LIMIT = 20;
export const ABANDON_AFTER_MS = 24 * 60 * 60 * 1000;
export const PROMPT_VERSION = "default";

// Default rubric for selling homes. Weights sum to 100.
export const SKILLS = [
  { key: "rapport", label: "Rapport & opening", weight: 10, five: "Warm, personal greeting. Uses the buyer's name. Learns why they came in before talking about homes.", one: "Jumps straight to prices, plans or a pitch." },
  { key: "discovery", label: "Discovery", weight: 20, five: "Open questions that uncover the buyer's timeline, budget or payment comfort, must-haves, who decides and what is driving the move. Most hidden facts are found.", one: "Few or only yes/no questions. Hidden facts missed." },
  { key: "listening", label: "Listening & empathy", weight: 10, five: "Reflects back what the buyer said. Acknowledges worries (money, timing, family) before answering.", one: "Ignores or talks over concerns." },
  { key: "product", label: "Home & community knowledge", weight: 15, five: "Accurate plans, features, included items, community and process details tied to what this buyer needs. No invented prices, dates or promises. Fair-housing safe.", one: "Wrong or invented facts, generic feature lists, guarantees about value or build dates, or steering." },
  { key: "objection", label: "Objection handling", weight: 20, five: "Clarifies the real concern, answers it with facts or options, and checks it is resolved.", one: "Argues, dismisses or skips the objection." },
  { key: "value", label: "Value & urgency", weight: 10, five: "Links the home to what the buyer said they want. Uses honest urgency (real availability, real dates).", one: "No link to needs, or false pressure." },
  { key: "closing", label: "Closing / next step", weight: 15, five: "Clearly asks for the next step (tour, return visit, lender meeting, homesite hold or contract appointment), offers specific times, and confirms details.", one: "Never asks, or ends with \"let me know\"." },
];

/** Weighted total out of 100. Up to two emphasised skills count double, then weights renormalise (SRS 8.1). */
export function overallScore(scores, emphasis = []) {
  const doubled = emphasis.slice(0, 2);
  const weights = SKILLS.map((s) => s.weight * (doubled.includes(s.key) ? 2 : 1));
  const total = weights.reduce((a, b) => a + b, 0);
  const raw = SKILLS.reduce((sum, s, i) => sum + ((scores[s.key] || 1) / 5) * weights[i], 0);
  return Math.round((raw / total) * 100);
}

export function band(overall) {
  if (overall >= 85) return "Excellent";
  if (overall >= 70) return "Good";
  if (overall >= 50) return "Developing";
  return "Needs practice";
}

const clip = (v, n) => String(v ?? "").trim().slice(0, n);
const list = (v, max, n = 400) => (Array.isArray(v) ? v : []).map((x) => clip(x, n)).filter(Boolean).slice(0, max);

/** Turns the model's raw scoring output into a Scorecard; the server, not the model, does the maths. */
export function buildScorecard(scenario, raw, { goalReached, hintsUsed }) {
  const byKey = new Map((Array.isArray(raw?.skills) ? raw.skills : []).map((s) => [s?.key, s]));
  const skills = SKILLS.map((sk) => {
    const s = byKey.get(sk.key);
    const score = Math.max(1, Math.min(5, Math.round(Number(s?.score) || 1)));
    return { key: sk.key, score, reason: clip(s?.reason, 400) || "No evidence in the transcript." };
  });
  const scores = Object.fromEntries(skills.map((s) => [s.key, s.score]));
  const facts = scenario.hidden.map((h) => h.fact);
  // The model lists revealed facts by number (1-based), so rewording can't drop one.
  const revealed = new Set((Array.isArray(raw?.uncovered) ? raw.uncovered : []).map(Number));
  const uncovered = facts.filter((_, i) => revealed.has(i + 1));
  const overall = overallScore(scores, scenario.emphasis);
  return {
    overall,
    band: band(overall),
    skills,
    goalReached: Boolean(goalReached || raw?.goalReached),
    uncovered,
    missed: facts.filter((f) => !uncovered.includes(f)),
    strengths: list(raw?.strengths, 3),
    improvements: (Array.isArray(raw?.improvements) ? raw.improvements : [])
      // The model sometimes names the skill by key ("discovery"); show the label.
      .map((i) => ({ skill: SKILLS.find((s) => s.key === i?.skill)?.label || clip(i?.skill, 60), text: clip(i?.text, 400), example: clip(i?.example, 400) }))
      .filter((i) => i.skill && i.text)
      .slice(0, 3),
    wrongFacts: list(raw?.wrongFacts, 5),
    hintsUsed,
    rubricVersion: PROMPT_VERSION,
  };
}

// ─── Scenarios: home buyers ───────────────────────────────────────────────
// ponytail: scenarios are code, not data, and the same for every builder; move to a table when builders need their own.
// Personas never name a builder or a price: the trainee answers from their own company's material.

export const SCENARIOS = [
  {
    id: "first-time-buyers", title: "First-time buyer: \"we're just looking\"", difficulty: "Easy", areas: ["Discovery"], minutes: 8,
    persona: { name: "Jasmine Brooks", role: "First-time buyer, renting, walked into the model home" },
    goal: "Book a second appointment with both buyers to go over plans and financing.",
    brief: "Jasmine walked into the model home on a Saturday afternoon. Her partner is parking the car.",
    opener: "Hi! Oh, we're just looking, honestly. We saw the flags out front.",
    hidden: [
      { fact: "Lease ends in five months", reveal: "Our lease is up in like five months and the rent's going up again." },
      { fact: "Not pre-approved and nervous about credit", reveal: "We haven't talked to a lender yet. I'm kind of scared of what they'll say about my credit." },
      { fact: "Partner works from home and needs an office", reveal: "Tyler works from home, so he really needs a room with a door." },
    ],
    objections: ["We're just looking today.", "Rates are so high right now, maybe we should wait.", "Can't we just look at everything online?"],
    emphasis: ["rapport", "discovery"],
  },
  {
    id: "relocating-family", title: "Relocating family on a deadline", difficulty: "Easy", areas: ["Closing"], minutes: 10,
    persona: { name: "Daniel Okafor", role: "Relocating for a new job, calling from out of state" },
    goal: "Book a video tour or in-person visit this week.",
    brief: "Daniel sent a web enquiry about homes ready soon. You are calling him back.",
    opener: "Hey, thanks for calling back. I'm moving there for work and I honestly don't know the area at all.",
    hidden: [
      { fact: "Job starts in eight weeks", reveal: "I start the new job in eight weeks, so this has to happen fast." },
      { fact: "Three kids, needs four bedrooms", reveal: "We've got three kids, so four bedrooms is pretty much a must." },
      { fact: "Relocation package helps with closing costs", reveal: "My company's relo package covers some closing costs, if that matters." },
    ],
    objections: ["I can't buy a house I haven't seen in person.", "How do I know it'll actually be ready on time?", "Maybe renting first is safer."],
    emphasis: ["closing", "discovery"],
  },
  {
    id: "rates-too-high", title: "\"Rates are too high, we'll wait\"", difficulty: "Medium", areas: ["Objections"], minutes: 10,
    persona: { name: "Mike Hernandez", role: "Buyer who has toured twice" },
    goal: "Agree to meet the lender to look at real monthly numbers.",
    brief: "Mike and his wife toured twice and liked a plan. He called to say they're going to wait.",
    opener: "Look, we like the house, but with rates where they are we're going to sit tight for a year.",
    hidden: [
      { fact: "Monthly payment comfort is about $2,800", reveal: "If the payment's around twenty-eight hundred a month, we could do it." },
      { fact: "Their rent goes up next year", reveal: "Our landlord already told us rent's going up again next year." },
      { fact: "His wife loves the plan", reveal: "My wife hasn't stopped talking about that kitchen, to be honest." },
    ],
    objections: ["Rates are going to drop, so why buy now?", "Everyone says 'just refinance later' but that's a gamble.", "Those builder incentives are just a gimmick."],
    emphasis: ["objection", "value"],
  },
  {
    id: "new-vs-resale", title: "New home vs a cheaper resale", difficulty: "Medium", areas: ["Product"], minutes: 10,
    persona: { name: "Karen Liu", role: "Buyer comparing with an older resale home" },
    goal: "Book a return visit to compare total cost of ownership side by side.",
    brief: "Karen toured last week. She texted that she found a resale home nearby for less.",
    opener: "I found a resale house ten minutes away for quite a bit less. Why would I pay more for new?",
    hidden: [
      { fact: "The resale needs a new roof and HVAC", reveal: "The inspector said the roof and the AC are both near the end of their life." },
      { fact: "She hates maintenance", reveal: "I travel for work. I don't want to spend weekends fixing things." },
      { fact: "Her energy bills are high now", reveal: "My power bill in this old place is brutal in summer." },
    ],
    objections: ["The resale is a lot cheaper.", "New-build lots are tiny.", "Older neighbourhoods have big trees and character."],
    emphasis: ["product", "discovery"],
  },
  {
    id: "spouse-not-here", title: "\"My wife isn't here\"", difficulty: "Medium", areas: ["Closing"], minutes: 10,
    persona: { name: "Greg Patel", role: "Buyer who loves the home, spouse out of town" },
    goal: "Book a specific date and time for both of them to come back.",
    brief: "Greg has toured the model for 40 minutes and keeps going back to one homesite.",
    opener: "I really like it. But I can't do anything without my wife, she's out of town till next week.",
    hidden: [
      { fact: "His wife cares most about the kitchen and schools", reveal: "She'll go straight to the kitchen. And she'll ask about schools first thing." },
      { fact: "Only two homesites left with the backyard they want", reveal: "We need a backyard that backs onto open space. You said there's only a couple like that left?" },
      { fact: "They've also seen a competitor's community", reveal: "We looked at another community last weekend too, to be fair." },
    ],
    objections: ["I can't decide without my wife.", "Can you just hold it for me?", "Just send me the brochure."],
    emphasis: ["closing", "value"],
  },
  {
    id: "best-price", title: "\"What's your best price?\"", difficulty: "Hard", areas: ["Objections"], minutes: 12,
    persona: { name: "Ron Mitchell", role: "Experienced buyer, has bought new before" },
    goal: "Hold the price and book a contract appointment, using only incentives the builder actually offers.",
    brief: "Ron has toured three times and picked a plan. He wants to talk numbers.",
    opener: "Let's cut to it. What's the best price you can do on this one?",
    hidden: [
      { fact: "He has to sell his current home first", reveal: "I'd need to sell my place first. It should go fast, though." },
      { fact: "A three-car garage is his must-have", reveal: "The three-car garage is the whole reason I'm here. I've got a boat." },
      { fact: "His timeline is flexible", reveal: "I'm not in a rush. Spring, summer, whenever." },
    ],
    objections: ["The builder down the road knocked $20k off.", "I'll pay cash if you give me a discount.", "Your options are overpriced."],
    emphasis: ["objection", "value"],
  },
  {
    id: "downsizers", title: "Empty nesters downsizing", difficulty: "Easy", areas: ["Discovery"], minutes: 8,
    persona: { name: "Linda Carter", role: "Empty nester, selling the family home" },
    goal: "Book a tour of the single-storey plans.",
    brief: "Linda called the sales office after seeing a sign by the road.",
    opener: "Hello, my husband and I are thinking about something smaller. Just starting to look.",
    hidden: [
      { fact: "Recent knee surgery, no stairs", reveal: "I had knee surgery last year, so stairs are a real problem for me now." },
      { fact: "Grandkids visit and need a guest room", reveal: "The grandkids stay over most weekends, so we still need a guest room." },
      { fact: "They want lawn care and low upkeep", reveal: "We're done mowing. If someone else looks after the yard, even better." },
    ],
    objections: ["We're not in any rush.", "New homes all look the same.", "HOA fees worry me."],
    emphasis: ["discovery", "listening"],
  },
  {
    id: "quick-move-in-lead", title: "Web lead: quick move-in home", difficulty: "Easy", areas: ["Closing"], minutes: 8,
    persona: { name: "Ashley Gomez", role: "Web lead, asked about a quick move-in home" },
    goal: "Book an in-person tour this weekend.",
    brief: "Ashley filled in the website form about a home that's ready soon. You are texting her back.",
    opener: "Hi, is that move-in ready one still available? Can you just send me the price?",
    hidden: [
      { fact: "Already pre-approved", reveal: "I'm already pre-approved, so I'm ready to move." },
      { fact: "Lease ends in six weeks", reveal: "My lease ends in six weeks, that's why I want a ready home." },
      { fact: "Needs a fenced yard for her dog", reveal: "I have a big dog, so I need a yard I can fence." },
    ],
    objections: ["Just send me the price.", "I'm talking to three builders.", "Weekends are hard for me."],
    emphasis: ["closing", "rapport"],
  },
  {
    id: "build-quality", title: "\"New builds are cheaply made\"", difficulty: "Medium", areas: ["Product"], minutes: 10,
    persona: { name: "Frank Delgado", role: "Handy buyer, sceptical about build quality" },
    goal: "Book a walk through a home under construction.",
    brief: "Frank is in the model home, tapping walls and opening cabinets.",
    opener: "Nice staging. But I've heard new builds are all particle board and shortcuts now.",
    hidden: [
      { fact: "A friend had foundation problems with a new build", reveal: "My buddy's new house had a cracked slab in year two. Nightmare." },
      { fact: "He works in the trades", reveal: "I've been an electrician twenty years. I know what to look for." },
      { fact: "Warranty and service after move-in matter most to him", reveal: "What I really want to know is who shows up when something breaks." },
    ],
    objections: ["Builders cut corners to hit dates.", "What happens when something breaks after I move in?", "Everything's particle board now."],
    emphasis: ["product", "objection"],
  },
  {
    id: "fair-housing", title: "\"What kind of people live here?\"", difficulty: "Hard", areas: ["Objections"], minutes: 10,
    persona: { name: "Beth Sullivan", role: "Buyer with a young child, new to the area" },
    goal: "Answer within fair-housing rules (no steering) and book a second visit.",
    brief: "Beth likes the plan. Near the end of the tour she starts asking about the neighbourhood.",
    opener: "I love the layout. Can I ask, what kind of people live in this neighbourhood?",
    hidden: [
      { fact: "She works night shifts and worries about noise", reveal: "I work nights, so I sleep during the day. Is it quiet here?" },
      { fact: "Her daughter starts school next year", reveal: "My daughter starts kindergarten next year, so schools are a big deal." },
      { fact: "She worries about resale value", reveal: "I don't want to get stuck if I have to sell in five years." },
    ],
    objections: ["What kind of people live here?", "Is it a safe area? Are the schools good?", "Just tell me honestly, would you live here?"],
    emphasis: ["listening", "product"],
  },
  {
    id: "cold-feet", title: "Under contract, getting cold feet", difficulty: "Hard", areas: ["Objections"], minutes: 12,
    persona: { name: "Megan Shaw", role: "Buyer under contract, home under construction" },
    goal: "Find the real concern and book a meeting to review her options.",
    brief: "Megan signed three weeks ago. She left a voicemail saying she might want to cancel.",
    opener: "Hi. I think we might have made a mistake. Can we get out of this?",
    hidden: [
      { fact: "She lost her overtime at work", reveal: "They cut my overtime, so the payment feels a lot scarier now." },
      { fact: "Design centre upgrades went over budget", reveal: "We went way over at the design centre. I think that's what freaked me out." },
      { fact: "Her parents told her to wait", reveal: "My parents keep telling me to wait for the market to drop." },
    ],
    objections: ["I think we made a mistake.", "Can we get our deposit back?", "Rates might drop if we wait."],
    emphasis: ["listening", "objection"],
  },
];

export const findScenario = (id) => SCENARIOS.find((s) => s.id === id) || null;

/** What the trainee may see before scoring: no hidden facts, objections or opener (FR-RP-03). */
export const publicScenario = ({ hidden, objections, opener, ...rest }) => rest;

// ─── Sessions ─────────────────────────────────────────────────────────────
// ponytail: one PlatformSetting row per session (key "sales-coach.builder-session.<id>"), filtered by
// company in the query and scanned in JS. Move to a CoachSession table once rows reach the thousands.
// New prefix: the old AI4Home-team sessions ("sales-coach.session.*") have no company and are never listed.

const PREFIX = "sales-coach.builder-session.";

export async function saveSession(session) {
  const value = { ...session, updatedAt: new Date().toISOString() };
  await prisma.platformSetting.upsert({
    where: { key: PREFIX + session.id },
    create: { key: PREFIX + session.id, value },
    update: { value },
  });
  return value;
}

export async function getSession(id) {
  if (!/^[\w-]{6,64}$/.test(String(id || ""))) return null;
  return (await prisma.platformSetting.findUnique({ where: { key: PREFIX + id } }))?.value || null;
}

export async function deleteSessions(ids) {
  if (ids.length) await prisma.platformSetting.deleteMany({ where: { key: { in: ids.map((id) => PREFIX + id) } } });
}

/** One company's sessions, newest first, optionally for one user. In-progress sessions idle 24h are closed (SRS 10.1). */
export async function listSessions(companyId, userId = null) {
  if (!companyId) return [];
  const rows = await prisma.platformSetting.findMany({
    where: {
      key: { startsWith: PREFIX },
      AND: [
        { value: { path: ["companyId"], equals: companyId } },
        ...(userId ? [{ value: { path: ["userId"], equals: userId } }] : []),
      ],
    },
  });
  const now = Date.now();
  const sessions = [];
  for (const { value } of rows) {
    if (value.status === "IN_PROGRESS" && now - new Date(value.updatedAt).getTime() > ABANDON_AFTER_MS) {
      sessions.push(await saveSession({ ...value, status: "ABANDONED", endedAt: value.updatedAt }));
    } else {
      sessions.push(value);
    }
  }
  return sessions.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
}

export const traineeTurns = (session) => session.transcript.filter((m) => m.role === "trainee").length;

/** List row: no transcript. */
export const sessionSummary = ({ transcript, ...rest }) => ({ ...rest, turns: transcript.filter((m) => m.role === "trainee").length });

/** FR-MG-01: per trainee this month, sessions, average, last practice and weakest skill. */
export function teamSummary(sessions, members, now = new Date()) {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  const byUser = new Map(members.map((m) => [m.id, { userId: m.id, name: m.name || m.email, scored: [], sessions: 0, last: null }]));
  for (const s of sessions) {
    if (!byUser.has(s.userId)) byUser.set(s.userId, { userId: s.userId, name: s.userName || "Former team member", scored: [], sessions: 0, last: null });
    const row = byUser.get(s.userId);
    if (!row.last || s.startedAt > row.last) row.last = s.startedAt;
    if (s.startedAt < monthStart) continue;
    row.sessions += 1;
    if (s.scorecard) row.scored.push(s.scorecard);
  }
  return [...byUser.values()].map(({ scored, ...row }) => {
    if (!scored.length) return { ...row, avg: null, weakest: null };
    const avg = Math.round(scored.reduce((a, c) => a + c.overall, 0) / scored.length);
    const skillAvg = SKILLS.map((sk) => ({
      label: sk.label,
      v: scored.reduce((a, c) => a + (c.skills.find((x) => x.key === sk.key)?.score || 0), 0) / scored.length,
    }));
    return { ...row, avg, weakest: skillAvg.reduce((a, b) => (b.v < a.v ? b : a)).label };
  });
}

// ─── Real work: appointment prep and debrief ───────────────────────────────
// ponytail: one PlatformSetting row per appointment and kind; move to a table with the sessions.

const RECORD_PREFIX = { prep: "sales-coach.prep.", debrief: "sales-coach.debrief." };

export async function getRecord(kind, appointmentId) {
  return (await prisma.platformSetting.findUnique({ where: { key: RECORD_PREFIX[kind] + appointmentId } }))?.value || null;
}

export async function saveRecord(kind, appointmentId, value) {
  const key = RECORD_PREFIX[kind] + appointmentId;
  const row = { ...value, appointmentId, createdAt: new Date().toISOString() };
  await prisma.platformSetting.upsert({ where: { key }, create: { key, value: row }, update: { value: row } });
  return row;
}

/** Appointment ids (of those given) that already have a debrief. */
export async function debriefedIds(appointmentIds) {
  if (!appointmentIds.length) return new Set();
  const rows = await prisma.platformSetting.findMany({
    where: { key: { in: appointmentIds.map((id) => RECORD_PREFIX.debrief + id) } },
    select: { key: true },
  });
  return new Set(rows.map((r) => r.key.slice(RECORD_PREFIX.debrief.length)));
}

/** Average 1-5 per skill over scored role-plays, and the weakest skill. Null when nothing is scored. */
export function skillSummary(sessions) {
  const scored = sessions.map((s) => s.scorecard).filter(Boolean);
  if (!scored.length) return null;
  const skills = SKILLS.map((sk) => {
    const vals = scored.map((c) => c.skills.find((x) => x.key === sk.key)?.score).filter(Number.isFinite);
    return { key: sk.key, label: sk.label, avg: vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null };
  });
  const rated = skills.filter((s) => s.avg !== null);
  const weakest = rated.length ? rated.reduce((a, b) => (b.avg < a.avg ? b : a)).key : null;
  return {
    sessions: scored.length,
    overall: Math.round(scored.reduce((a, c) => a + c.overall, 0) / scored.length),
    skills,
    weakest,
  };
}

/** Up to `n` scenarios: ones that train the weakest skill first, untried before tried, easier first. */
export function recommendScenarios(sessions, weakest, n = 2) {
  const tried = new Set(sessions.map((s) => s.scenarioId));
  const level = { Easy: 0, Medium: 1, Hard: 2 };
  const rank = (s) => (weakest && s.emphasis.includes(weakest) ? 0 : 10) + (tried.has(s.id) ? 5 : 0) + level[s.difficulty];
  return [...SCENARIOS].sort((a, b) => rank(a) - rank(b)).slice(0, n);
}
