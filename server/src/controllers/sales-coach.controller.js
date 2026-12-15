import { randomUUID } from "node:crypto";
import prisma from "../lib/prisma.js";
import { chat, toolCall, hasLLM, aiUnavailableMessage } from "../lib/llm.js";
import { adminHandler } from "../middlewares/auth.js";
import { writeAuditLog } from "../lib/audit.js";
import { checkTokens, renderTemplate } from "../prompts/template.js";
import { queryCoachKb, queryDetailed as querySalesKb } from "../services/vector-store.service.js";
import { BUYER_TOOL, COACH_PROMPTS, DEBRIEF_TOOL, PREP_TOOL, SCORE_TOOL } from "../prompts/sales-coach.js";
import {
  PROMPT_VERSION,
  SCENARIOS,
  SKILLS,
  TURN_LIMIT,
  buildScorecard,
  debriefedIds,
  deleteSessions,
  findScenario,
  getRecord,
  getSession,
  listSessions,
  recommendScenarios,
  saveRecord,
  skillSummary,
  publicScenario,
  saveSession,
  sessionSummary,
  teamSummary,
  traineeTurns,
} from "../lib/sales-coach.js";

const SOURCE = "sales-coach";
// New key: overrides saved for the old AI4Home-team coach ("sales-coach.prompts") don't fit home selling.
const PROMPTS_KEY = "sales-coach.builder.prompts";
const MAX_PROMPT_CHARS = 30_000;
const PROMPT_KEYS = Object.keys(COACH_PROMPTS);

/** Saved overrides only; anything not saved runs the code default. */
async function savedPrompts() {
  return (await prisma.platformSetting.findUnique({ where: { key: PROMPTS_KEY } }))?.value || {};
}

async function livePrompts() {
  const saved = await savedPrompts();
  const prompts = Object.fromEntries(PROMPT_KEYS.map((k) => [k, saved[k] || COACH_PROMPTS[k].default]));
  return { ...prompts, custom: PROMPT_KEYS.some((k) => saved[k]) };
}
const MAX_MESSAGE_CHARS = 2000;
const MAX_ASK_TURNS = 20;

// Builder routes: access is checked by the router (sales workspace + "sales.coach" feature).
// Prompt Lab routes keep the Super Admin check.
const handler = adminHandler("Sales Coach");
const wrap = (label, fn) => handler(label, fn, { admin: false });
const adminWrap = (label, fn) => handler(label, fn);

const bullets = (items) => items.map((i) => `- ${i}`).join("\n") || "(none)";

function scenarioVars(scenario, builderName) {
  return {
    builderName,
    title: scenario.title,
    personaName: scenario.persona.name,
    personaRole: scenario.persona.role,
    brief: scenario.brief,
    goal: scenario.goal,
    hidden: bullets(scenario.hidden.map((h) => `${h.fact}: "${h.reveal}"`)),
    objections: bullets(scenario.objections),
  };
}

/**
 * The builder's own sales KB (their homes, plans, incentives) plus the platform Sales Coach
 * material (general home-selling technique, uploaded by the Super Admin). Coach docs never reach a live agent.
 */
async function coachKnowledge(companyId, question) {
  const [own, coach] = await Promise.all([
    querySalesKb(companyId, question, 5).catch(() => ({ results: [] })),
    queryCoachKb(question, 3),
  ]);
  const results = [...(own?.results || []), ...coach.results];
  return results.length ? results.map((r) => `[${r.name}]\n${r.text}`).join("\n\n---\n\n") : "(no material matched)";
}

const isCompanyAdmin = (req) => req.user.role === "ADMIN";

async function builderName(companyId) {
  return (await prisma.company.findUnique({ where: { id: companyId }, select: { name: true } }))?.name || "the builder";
}

// The trainee, or their company's admin (the sales manager).
async function loadSession(req, res) {
  const session = await getSession(req.params.id);
  if (!session || session.companyId !== req.user.companyId || (session.userId !== req.user.id && !isCompanyAdmin(req))) {
    res.status(404).json({ message: "Session not found." });
    return null;
  }
  return session;
}

async function loadOwnInProgress(req, res) {
  const session = await loadSession(req, res);
  if (!session) return null;
  if (session.userId !== req.user.id) {
    res.status(403).json({ message: "Only the trainee can continue this session." });
    return null;
  }
  if (session.status !== "IN_PROGRESS") {
    res.status(409).json({ message: "This session has ended. Start a new one to keep practising." });
    return null;
  }
  return session;
}

export const getScenarios = wrap("Scenarios", async (_req, res) => {
  res.json({ scenarios: SCENARIOS.map(publicScenario), turnLimit: TURN_LIMIT });
});

export const startSession = wrap("Start", async (req, res) => {
  const scenario = findScenario(req.body?.scenarioId);
  if (!scenario) return res.status(400).json({ message: "Pick a scenario first." });
  if (!hasLLM()) return res.status(503).json({ message: aiUnavailableMessage() });

  // Restart: drop this trainee's sessions that never got a message, so history stays clean.
  const empty = (await listSessions(req.user.companyId, req.user.id)).filter((s) => s.status === "IN_PROGRESS" && traineeTurns(s) === 0);
  await deleteSessions(empty.map((s) => s.id));

  const now = new Date().toISOString();
  const session = await saveSession({
    id: randomUUID(),
    track: "BUILDER",
    mode: "ROLEPLAY",
    companyId: req.user.companyId,
    userId: req.user.id,
    userName: req.user.name || req.user.email,
    scenarioId: scenario.id,
    status: "IN_PROGRESS",
    transcript: [{ role: "buyer", content: scenario.opener, at: now }],
    hintsUsed: 0,
    goalReached: false,
    scorecard: null,
    promptVersion: (await livePrompts()).custom ? "custom" : PROMPT_VERSION,
    startedAt: now,
    endedAt: null,
  });
  res.status(201).json({ session });
});

export const sendTurn = wrap("Turn", async (req, res) => {
  const session = await loadOwnInProgress(req, res);
  if (!session) return;
  const text = String(req.body?.message || "").trim().slice(0, MAX_MESSAGE_CHARS);
  if (!text) return res.status(400).json({ message: "Write a message first." });
  if (traineeTurns(session) >= TURN_LIMIT) return res.status(409).json({ message: "Turn limit reached. End & score the session." });
  const scenario = findScenario(session.scenarioId);

  const transcript = [...session.transcript, { role: "trainee", content: text, at: new Date().toISOString() }];
  // The API wants a user turn first; hints are for the trainee only.
  const messages = [
    { role: "user", content: "(The conversation starts.)" },
    ...transcript
      .filter((m) => m.role !== "hint")
      .map((m) => ({ role: m.role === "trainee" ? "user" : "assistant", content: m.content })),
  ];
  const out = await toolCall({
    companyId: req.user.companyId,
    system: renderTemplate((await livePrompts()).buyer, scenarioVars(scenario, await builderName(req.user.companyId))),
    messages,
    tool: BUYER_TOOL,
    maxTokens: 400,
    source: SOURCE,
  });
  const reply = String(out?.reply || "").trim();
  // NFR-10: nothing is saved on failure, so the trainee can resend the same message.
  if (!reply) return res.status(502).json({ message: "The buyer didn't answer. Send your message again." });

  transcript.push({ role: "buyer", content: reply, at: new Date().toISOString() });
  const outcome = ["reached", "lost"].includes(out.outcome) ? out.outcome : "open";
  const saved = await saveSession({ ...session, transcript, goalReached: outcome === "reached" });
  const ended = outcome !== "open" || traineeTurns(saved) >= TURN_LIMIT;
  res.json({ reply, outcome, ended, turns: traineeTurns(saved) });
});

export const getHint = wrap("Hint", async (req, res) => {
  const session = await loadOwnInProgress(req, res);
  if (!session) return;
  const scenario = findScenario(session.scenarioId);
  const transcript = session.transcript
    .filter((m) => m.role !== "hint")
    .map((m) => `${m.role === "trainee" ? "TRAINEE" : "BUYER"}: ${m.content}`)
    .join("\n");
  const hint = String(
    (await chat({
      companyId: req.user.companyId,
      system: renderTemplate((await livePrompts()).hint, scenarioVars(scenario, await builderName(req.user.companyId))),
      user: `Transcript so far:\n${transcript}\n\nYour one tip:`,
      maxTokens: 150,
      source: SOURCE,
    })) || "",
  ).trim();
  if (!hint) return res.status(502).json({ message: "No hint just now. Try again." });

  await saveSession({
    ...session,
    hintsUsed: session.hintsUsed + 1,
    transcript: [...session.transcript, { role: "hint", content: hint, at: new Date().toISOString() }],
  });
  res.json({ hint });
});

// Also scores a session left in progress or abandoned (NFR-10: score it later).
export const scoreSession = wrap("Score", async (req, res) => {
  const session = await loadSession(req, res);
  if (!session) return;
  if (session.scorecard) return res.json({ scorecard: session.scorecard });
  if (session.userId !== req.user.id) return res.status(403).json({ message: "Only the trainee can score this session." });
  if (traineeTurns(session) === 0) return res.status(400).json({ message: "Say something to the buyer before scoring." });
  const scenario = findScenario(session.scenarioId);

  const lines = session.transcript.map((m) =>
    m.role === "hint" ? `[Trainee used a hint: ${m.content}]` : `${m.role === "trainee" ? "TRAINEE" : "BUYER"}: ${m.content}`,
  );
  const traineeText = session.transcript.filter((m) => m.role === "trainee").map((m) => m.content).join(" ");
  const rubric = SKILLS.map((s) => `- ${s.key} (${s.label}, ${s.weight}%): 5 = ${s.five} 1 = ${s.one}`).join("\n");
  const system = renderTemplate((await livePrompts()).score, {
    ...scenarioVars(scenario, await builderName(req.user.companyId)),
    hidden: scenario.hidden.map((h, i) => `${i + 1}. ${h.fact}`).join("\n"),
    emphasis: scenario.emphasis.map((k) => SKILLS.find((s) => s.key === k)?.label).join(", ") || "none",
    rubric,
    kbContext: await coachKnowledge(req.user.companyId, traineeText.slice(0, 1000)),
  });

  const raw = await toolCall({
    companyId: req.user.companyId,
    system,
    messages: [{ role: "user", content: `Transcript:\n${lines.join("\n")}\n\nScore it.` }],
    tool: SCORE_TOOL,
    maxTokens: 2000,
    source: SOURCE,
  });
  if (!raw?.skills) return res.status(502).json({ message: "The scorecard couldn't be prepared. Your transcript is saved; try again." });

  const scorecard = buildScorecard(scenario, raw, { goalReached: session.goalReached, hintsUsed: session.hintsUsed });
  await saveSession({ ...session, scorecard, status: "SCORED", endedAt: new Date().toISOString() });
  res.json({ scorecard });
});

export const getSessions = wrap("List", async (req, res) => {
  // The company admin can read a team member's (FR-MG-02); everyone else only their own.
  const userId = isCompanyAdmin(req) && req.query.userId ? String(req.query.userId) : req.user.id;
  const sessions = (await listSessions(req.user.companyId, userId)).filter((s) => s.transcript.some((m) => m.role === "trainee"));
  res.json({ sessions: sessions.map(sessionSummary) });
});

export const getSessionDetail = wrap("Detail", async (req, res) => {
  const session = await loadSession(req, res);
  if (session) res.json({ session });
});

export const getTeam = wrap("Team", async (req, res) => {
  if (!isCompanyAdmin(req)) return res.status(403).json({ message: "Only your company admin can see the team." });
  // ponytail: everyone on the sales side counts as a trainee; filter by a sales permission if builders ask.
  const members = await prisma.user.findMany({
    where: { companyId: req.user.companyId, role: { in: ["ADMIN", "STAFF"] } },
    select: { id: true, name: true, email: true },
  });
  const sessions = (await listSessions(req.user.companyId)).filter((s) => s.transcript.some((m) => m.role === "trainee"));
  res.json({ team: teamSummary(sessions, members) });
});

export const askCoach = wrap("Ask", async (req, res) => {
  const messages = (Array.isArray(req.body?.messages) ? req.body.messages : [])
    .filter((m) => ["user", "assistant"].includes(m?.role) && typeof m.content === "string" && m.content.trim())
    .slice(-MAX_ASK_TURNS)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_MESSAGE_CHARS) }));
  while (messages.length && messages[0].role !== "user") messages.shift();
  if (!messages.length || messages[messages.length - 1].role !== "user") {
    return res.status(400).json({ message: "Ask a question first." });
  }
  if (!hasLLM()) return res.status(503).json({ message: aiUnavailableMessage() });

  const question = messages[messages.length - 1].content;
  const lead = req.body?.leadId ? await leadContext(req.user.companyId, String(req.body.leadId)) : null;
  if (req.body?.leadId && !lead) return res.status(404).json({ message: "That lead wasn't found." });
  const system = renderTemplate((await livePrompts()).ask, {
    builderName: await builderName(req.user.companyId),
    scenarios: SCENARIOS.map((s) => `"${s.title}"`).join(", "),
    leadContext: lead?.text || "(none picked)",
    kbContext: await coachKnowledge(req.user.companyId, `${question}\n${lead?.interests || ""}`.slice(0, 1000)),
  });
  const reply = await chat({ companyId: req.user.companyId, system, messages, maxTokens: 900, source: SOURCE });
  if (!reply) return res.status(502).json({ message: "The Coach couldn't answer just now. Please try again." });
  res.json({ reply });
});

// ─── Real work: home, appointment prep and debrief ────────────────────────

const DAY = 24 * 60 * 60 * 1000;
const CLOSED_STATUSES = ["CANCELLED", "CANCELED", "NO_SHOW"];
const MAX_DEBRIEF_CHARS = 4000;
const clip = (v, n) => String(v ?? "").trim().slice(0, n);
const list = (v, max, n = 300) => (Array.isArray(v) ? v : []).map((x) => clip(x, n)).filter(Boolean).slice(0, max);
const leadName = (l) => [l.firstName, l.lastName].filter(Boolean).join(" ") || "the buyer";
const ended = (a, now = Date.now()) => new Date(a.time).getTime() + (a.durationMinutes || 30) * 60_000 < now;

/**
 * Everything the coach may know about one of the company's leads, as prompt text, plus the
 * buyer's own words (for knowledge-base search). Null when the lead isn't the company's.
 */
async function leadContext(companyId, leadId, appointment = null) {
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, companyId },
    select: {
      firstName: true, lastName: true, status: true, source: true, city: true, state: true, tags: true, createdAt: true, customFields: true,
      appointments: { orderBy: { time: "desc" }, take: 5, select: { id: true, title: true, time: true, status: true, locationType: true, notes: true } },
      schedulingConversations: { orderBy: { updatedAt: "desc" }, take: 2, select: { channel: true, transcript: true } },
      campaignEnrollments: { orderBy: { createdAt: "desc" }, take: 5, select: { campaign: { select: { name: true } } } },
    },
  });
  if (!lead) return null;
  const messages = lead.schedulingConversations
    .flatMap((c) => (Array.isArray(c.transcript) ? c.transcript : []).map((m) => ({ ...m, channel: c.channel })))
    .filter((m) => m?.content)
    .sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")))
    .slice(-30);
  const custom = lead.customFields && typeof lead.customFields === "object" ? JSON.stringify(lead.customFields).slice(0, 1200) : "";
  const lines = [
    `Buyer: ${leadName(lead)}. Lead status: ${lead.status}. Source: ${lead.source}. ${[lead.city, lead.state].filter(Boolean).join(", ")}`.trim(),
    `Lead since: ${lead.createdAt.toISOString().slice(0, 10)}.${lead.tags.length ? ` Tags: ${lead.tags.join(", ")}.` : ""}`,
    custom && `Other details on file: ${custom}`,
    lead.campaignEnrollments.length && `Campaigns: ${lead.campaignEnrollments.map((e) => e.campaign?.name).filter(Boolean).join(", ")}.`,
    appointment && `\nTHIS APPOINTMENT: ${appointment.title}, ${new Date(appointment.time).toUTCString()}, ${appointment.locationType}.${appointment.notes ? ` Notes: ${clip(appointment.notes, 800)}` : ""}`,
    lead.appointments.filter((a) => a.id !== appointment?.id).length &&
      `\nOther appointments:\n${bullets(lead.appointments.filter((a) => a.id !== appointment?.id).map((a) => `${a.time.toISOString().slice(0, 10)} ${a.title} (${a.status})${a.notes ? `: ${clip(a.notes, 300)}` : ""}`))}`,
    `\nMessages with our AI assistant (${messages.length ? "oldest first" : "none"}):`,
    ...messages.map((m) => `${m.role === "lead" ? "BUYER" : "OUR ASSISTANT"} (${m.channel}): ${clip(m.content, 500)}`),
  ].filter(Boolean);
  const interests = messages.filter((m) => m.role === "lead").map((m) => m.content).join(" ").slice(0, 800);
  return { text: lines.join("\n"), interests, name: leadName(lead) };
}

const apptSelect = {
  id: true, title: true, time: true, durationMinutes: true, locationType: true, status: true, notes: true,
  lead: { select: { id: true, firstName: true, lastName: true, status: true } },
};

// Only the salesperson's own appointments, in their company.
async function loadMyAppointment(req, res) {
  const appt = await prisma.salesAppointment.findFirst({
    where: { id: String(req.params.id), agentId: req.user.id, lead: { companyId: req.user.companyId } },
    select: apptSelect,
  });
  if (!appt) res.status(404).json({ message: "Appointment not found." });
  return appt;
}

const apptCard = (a) => ({
  id: a.id, title: a.title, time: a.time, durationMinutes: a.durationMinutes, locationType: a.locationType,
  lead: { id: a.lead.id, name: leadName(a.lead), status: a.lead.status },
});

export const getHome = wrap("Home", async (req, res) => {
  const now = Date.now();
  const [appts, sessions] = await Promise.all([
    prisma.salesAppointment.findMany({
      where: {
        agentId: req.user.id,
        lead: { companyId: req.user.companyId },
        status: { notIn: CLOSED_STATUSES },
        time: { gte: new Date(now - 7 * DAY), lte: new Date(now + 14 * DAY) },
      },
      orderBy: { time: "asc" },
      take: 60,
      select: apptSelect,
    }),
    listSessions(req.user.companyId, req.user.id),
  ]);
  const past = appts.filter((a) => ended(a, now)).reverse();
  const done = await debriefedIds(past.map((a) => a.id));
  const skills = skillSummary(sessions);
  res.json({
    upcoming: appts.filter((a) => !ended(a, now)).slice(0, 8).map(apptCard),
    toDebrief: past.filter((a) => !done.has(a.id)).slice(0, 5).map(apptCard),
    skills,
    recommended: recommendScenarios(sessions, skills?.weakest).map(publicScenario),
    practiced: sessions.filter((s) => traineeTurns(s) > 0).length,
  });
});

export const prepAppointment = wrap("Prep", async (req, res) => {
  const appt = await loadMyAppointment(req, res);
  if (!appt) return;
  const cached = await getRecord("prep", appt.id);
  if (cached && !req.body?.refresh) return res.json({ prep: cached });
  if (!hasLLM()) return res.status(503).json({ message: aiUnavailableMessage() });

  const lead = await leadContext(req.user.companyId, appt.lead.id, appt);
  const system = renderTemplate((await livePrompts()).prep, {
    builderName: await builderName(req.user.companyId),
    leadContext: lead.text,
    kbContext: await coachKnowledge(req.user.companyId, `${appt.title}\n${lead.interests}`.slice(0, 1000)),
  });
  const raw = await toolCall({
    companyId: req.user.companyId,
    system,
    messages: [{ role: "user", content: `Prepare me for my appointment with ${lead.name}.` }],
    tool: PREP_TOOL,
    maxTokens: 1500,
    source: SOURCE,
  });
  if (!raw?.summary) return res.status(502).json({ message: "The brief couldn't be prepared. Try again." });
  const prep = await saveRecord("prep", appt.id, {
    userId: req.user.id,
    companyId: req.user.companyId,
    summary: clip(raw.summary, 600),
    knownFacts: list(raw.knownFacts, 6),
    questions: list(raw.questions, 5),
    objections: (Array.isArray(raw.objections) ? raw.objections : [])
      .map((o) => ({ objection: clip(o?.objection, 200), answer: clip(o?.answer, 400) }))
      .filter((o) => o.objection && o.answer)
      .slice(0, 3),
    talkingPoints: list(raw.talkingPoints, 4),
    opener: clip(raw.opener, 300),
    nextStep: clip(raw.nextStep, 300),
  });
  res.json({ prep });
});

export const getDebrief = wrap("Debrief", async (req, res) => {
  const appt = await loadMyAppointment(req, res);
  if (appt) res.json({ debrief: await getRecord("debrief", appt.id) });
});

export const debriefAppointment = wrap("Debrief", async (req, res) => {
  const appt = await loadMyAppointment(req, res);
  if (!appt) return;
  const notes = String(req.body?.notes || "").trim().slice(0, MAX_DEBRIEF_CHARS);
  if (notes.length < 15) return res.status(400).json({ message: "Write a few lines about how it went first." });
  if (!hasLLM()) return res.status(503).json({ message: aiUnavailableMessage() });

  const lead = await leadContext(req.user.companyId, appt.lead.id, appt);
  const system = renderTemplate((await livePrompts()).debrief, {
    builderName: await builderName(req.user.companyId),
    leadContext: lead.text,
    kbContext: await coachKnowledge(req.user.companyId, `${notes}\n${lead.interests}`.slice(0, 1000)),
    rubric: SKILLS.map((s) => `- ${s.label}: ${s.five}`).join("\n"),
  });
  const raw = await toolCall({
    companyId: req.user.companyId,
    system,
    messages: [{ role: "user", content: `My debrief of the appointment with ${lead.name}:\n${notes}` }],
    tool: DEBRIEF_TOOL,
    maxTokens: 1500,
    source: SOURCE,
  });
  if (!raw?.followUp?.message) return res.status(502).json({ message: "The debrief couldn't be prepared. Your notes are still here; try again." });
  const skill = SKILLS.find((s) => s.key === raw.practiceSkill) || null;
  const debrief = await saveRecord("debrief", appt.id, {
    userId: req.user.id,
    companyId: req.user.companyId,
    notes,
    wentWell: list(raw.wentWell, 3, 400),
    missed: list(raw.missed, 3, 400),
    followUp: {
      channel: raw.followUp.channel === "email" ? "email" : "text",
      subject: clip(raw.followUp.subject, 150),
      message: clip(raw.followUp.message, 2000),
    },
    nextStep: clip(raw.nextStep, 300),
    practiceSkill: skill ? { key: skill.key, label: skill.label } : null,
    practiceScenario: skill ? publicScenario(recommendScenarios([], skill.key, 1)[0]) : null,
  });
  res.json({ debrief });
});

// ─── Prompt Lab ───────────────────────────────────────────────────────────
// ponytail: Save goes live at once for every builder (Help Agent pattern). Copy the B2B versions table if history is wanted.

export const getCoachPrompts = adminWrap("Prompts", async (_req, res) => {
  const saved = await savedPrompts();
  res.json({
    prompts: PROMPT_KEYS.map((key) => {
      const { label, description, placeholders } = COACH_PROMPTS[key];
      return { key, label, description, placeholders, defaultPrompt: COACH_PROMPTS[key].default, prompt: saved[key] || COACH_PROMPTS[key].default, isDefault: !saved[key] };
    }),
  });
});

// An empty prompt, or the default itself, resets that prompt.
export const saveCoachPrompts = adminWrap("Save prompts", async (req, res) => {
  const input = req.body?.prompts || {};
  const next = { ...(await savedPrompts()) };
  for (const key of PROMPT_KEYS) {
    if (typeof input[key] !== "string") continue;
    const text = input[key].trim();
    const spec = COACH_PROMPTS[key];
    if (!text || text === spec.default.trim()) {
      delete next[key];
      continue;
    }
    if (text.length > MAX_PROMPT_CHARS) return res.status(400).json({ message: `${spec.label}: keep it under ${MAX_PROMPT_CHARS} characters.` });
    const { errors, missing } = checkTokens(text, spec.placeholders);
    if (errors.length) return res.status(400).json({ message: `${spec.label}: ${errors[0]}` });
    if (missing.length) return res.status(400).json({ message: `${spec.label}: keep {{${missing[0]}}} in the prompt.` });
    next[key] = text;
  }
  if (Object.keys(next).length) {
    await prisma.platformSetting.upsert({ where: { key: PROMPTS_KEY }, create: { key: PROMPTS_KEY, value: next }, update: { value: next } });
  } else {
    await prisma.platformSetting.deleteMany({ where: { key: PROMPTS_KEY } });
  }
  await writeAuditLog({ req, action: "sales_coach.prompts_saved", targetType: "PlatformSetting", targetId: PROMPTS_KEY, metadata: { custom: Object.keys(next) } });
  res.json({ ok: true, custom: Object.keys(next) });
});
