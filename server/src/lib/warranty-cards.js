// Warranty topic cards (kb/warranty/cards.csv uploaded through Prompt Lab) and
// their Bravo diagnostic question rows, read by exact text match — no vectors.
// Each uploaded table row is one chunk of "key: value" lines (see kb-chunking.js).

// Only the columns of cards.csv and the Bravo Diagnostic Q&A sheet start a field: a value
// line such as "Note: keep the valve shut" stays part of the field it is in.
const CARD_KEYS = [
  "topic_id", "agent", "category", "service_type", "problem_code", "triggers", "hazard", "goal_this_turn",
  "question_sequence", "self_help_steps", "must_collect", "must_not", "base_priority", "escalate_if", "trade",
  "tools", "next_topics", "exit_when", "eval_checks", "notes",
];
const QUESTION_KEYS = [
  "Category", "Service Type", "Problem Code", "Service Type / Problem Code", "Q#", "Diagnostic Question",
  "If Yes", "If No", "Disposition", "Urgency", "Ticket Fields to Capture",
];
const KNOWN_KEYS = new Set([...CARD_KEYS, ...QUESTION_KEYS, "Sheet"]);
const KEY_LINE = /^([^:\n]{1,40}): (.*)$/;
// A workbook with several tabs prefixes every row with "Sheet: <tab>".
const CARD_ROW = /^(?:Sheet: [^\n]*\n)?topic_id: /;
export const isCardChunk = (content) => CARD_ROW.test(String(content || ""));

/** "key: value" lines -> object. Lines that are not a known key continue the previous value. */
export function parseChunk(text) {
  const out = {};
  let key = null;
  for (const line of String(text || "").split("\n")) {
    const m = line.match(KEY_LINE);
    if (m && KNOWN_KEYS.has(m[1])) {
      key = m[1];
      if (key === "Sheet") { key = null; continue; }
      out[key] = m[2];
    } else if (key) {
      out[key] += `\n${line}`;
    }
  }
  return out;
}

/** The card's escalate_if conditions; the router's escalate index points into this list. */
export const escalations = (card) =>
  String(card?.escalate_if || "").split(" ; ").map((s) => s.trim()).filter(Boolean);

/**
 * Card chunks -> Map(topic_id -> card). A company's card beats the platform card with the same id.
 * Chunks arrive newest document first, then in row order: the newest copy of a card wins.
 * A row split by an older upload (before card rows were kept whole) arrives in pieces that
 * each repeat topic_id: the pieces are merged, the first piece's fields kept.
 */
export function indexCards(chunks) {
  const cards = new Map();
  for (const { content, scope } of chunks || []) {
    if (!isCardChunk(content)) continue;
    const card = parseChunk(content);
    // A later piece starts mid-text, which parses as a continuation of topic_id.
    card.topic_id = String(card.topic_id || "").split("\n")[0].trim();
    if (!card.topic_id) continue;
    const existing = cards.get(card.topic_id);
    if (existing && existing._scope === "COMPANY" && scope !== "COMPANY") continue;
    const earlier = existing && existing._scope === scope ? existing : {};
    cards.set(card.topic_id, { ...card, ...earlier, _scope: scope });
  }
  return cards;
}

/**
 * The card's Bravo question rows, in Q# order. A company's own rows for the topic replace the
 * platform's; the same Q# uploaded twice is asked once (newest document first).
 */
export function questionsFor(card, chunks) {
  const label = `${card.service_type}: ${card.problem_code}`;
  const rows = (chunks || [])
    .map(({ content, scope }) => ({ r: parseChunk(content), scope }))
    .filter(({ r }) => r["Service Type / Problem Code"] === label);
  const own = rows.some(({ scope }) => scope === "COMPANY");
  const seen = new Set();
  return rows
    .filter(({ scope }) => !own || scope === "COMPANY")
    .map(({ r }) => r)
    .filter((r) => !seen.has(r["Q#"]) && seen.add(r["Q#"]))
    .map((r) => ({
      q: Number.parseInt(r["Q#"], 10),
      question: r["Diagnostic Question"] || "",
      ifYes: r["If Yes"] || "",
      ifNo: r["If No"] || "",
      disposition: r["Disposition"] || "",
      urgency: r["Urgency"] || "",
      capture: r["Ticket Fields to Capture"] || "",
    }))
    .sort((a, b) => a.q - b.q);
}

const RANK = ["NORMAL", "MEDIUM", "HIGH", "URGENT"];
const higher = (a, b) => (RANK.indexOf(a) >= RANK.indexOf(b) ? a : b);

/**
 * Ticket priority from the card (sheet rule): base_priority, raised by the escalate_if
 * entry the homeowner stated, and never lower than an earlier turn's priority.
 * null when the card carries no priority (meta topics) and none was set before.
 */
export function cardPriority(card, escalateIndex, previous) {
  let p = RANK.includes(card?.base_priority) ? card.base_priority : null;
  if (escalateIndex != null) {
    const entry = escalations(card)[escalateIndex] || "";
    const word = entry.trim().split(/\s+/)[0]?.toUpperCase();
    if (RANK.includes(word)) p = p ? higher(word, p) : word;
  }
  if (RANK.includes(previous)) p = p ? higher(p, previous) : previous;
  return p;
}

/**
 * Writes the router's choice into issueState and returns the card to show this turn
 * (null when there is none). issueState keeps the homeowner's ISSUE: a meta card
 * (coverage question, status, documents, unclear — no priority of its own) is shown
 * but does not replace the issue's topic, priority or trade.
 */
export function applyRoute(issueState, route, cards) {
  const card = route?.topicId ? cards.get(route.topicId) : null;
  if (!card) return null;
  if (!RANK.includes(card.base_priority)) return card;

  const sameIssue = issueState.topicId === card.topic_id;
  issueState.topicId = card.topic_id;
  // A stated escalation ("it's spraying") stays stated when the router moves to another card.
  const stated = route.escalateIndex != null ? cardPriority({ escalate_if: card.escalate_if }, route.escalateIndex, null) : null;
  if (stated) issueState.statedPriority = RANK.includes(issueState.statedPriority) ? higher(stated, issueState.statedPriority) : stated;
  const priority = cardPriority(card, route.escalateIndex, sameIssue ? issueState.cardPriority : null);
  issueState.cardPriority = RANK.includes(issueState.statedPriority) ? higher(priority, issueState.statedPriority) : priority;
  const trade = String(card.trade || "");
  if (trade && trade !== "n/a" && !trade.startsWith("(")) issueState.cardTrade = trade;
  else delete issueState.cardTrade;
  return card;
}

/**
 * Ticket priority at filing. A trade card's priority wins (sheet rule: a leak is URGENT
 * only once an escalation is stated). A card without a trade of its own (fire, gas, CO:
 * "(per hazard)") may only raise the classifier's priority, never lower it.
 */
export function filingPriority(issueState, classifierPriority) {
  const p = issueState.cardPriority;
  if (!RANK.includes(p)) return classifierPriority;
  if (issueState.cardTrade) return p;
  return RANK.includes(classifierPriority) ? higher(p, classifierPriority) : p;
}

/** The card as prompt text. It sits after the fixed rules, which still win. */
export function cardBlock(card, questions = []) {
  const lines = ["Playbook for this issue (follow it; the rules above still win):"];
  if (card.goal_this_turn) lines.push(`Goal: ${card.goal_this_turn}`);
  if (questions.length) {
    lines.push("Questions, in this order — ask the first one the homeowner has not answered yet, one per message:");
    for (const q of questions) {
      const branch = [q.ifYes && `if yes: ${q.ifYes}`, q.ifNo && `if no: ${q.ifNo}`].filter(Boolean).join(" / ");
      lines.push(`${q.q} — ${q.question}${branch ? ` (${branch})` : ""}`);
    }
  }
  if (card.self_help_steps) lines.push(`Self-help steps you may offer, one at a time: ${card.self_help_steps}`);
  if (card.must_collect) lines.push(`Details the ticket needs: ${card.must_collect}`);
  if (card.must_not) lines.push(`Never: ${card.must_not}`);
  if (card.exit_when) lines.push(`Done when: ${card.exit_when}`);
  return lines.join("\n");
}

const CACHE_MS = 60_000;
const cache = new Map();
const EMPTY = Object.freeze({ cards: new Map(), questionChunks: [] });

// Clears every key: a PLATFORM document changes the card set of every company.
export function clearCardCache() {
  cache.clear();
}

// ponytail: per-process 60 s cache, so a re-upload shows up within a minute on each server.
export async function loadCardSet({ companyId, communityId = null, includeSandbox = false }) {
  const key = `${companyId}|${communityId}|${includeSandbox}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.set;

  try {
    // Imported here: prisma.js needs DATABASE_URL at load, and the pure helpers above must stay testable without it.
    const { default: prisma } = await import("./prisma.js");
    const rows = await prisma.$queryRaw`
      SELECT c.content, c.scope
      FROM "WarrantyKBChunk" c
      JOIN "WarrantyKB" doc ON c."documentId" = doc.id
      WHERE (c.scope = 'PLATFORM' OR c."companyId" = ${companyId})
        AND (c."communityId" IS NULL OR c."communityId" = ${communityId})
        AND (${includeSandbox}::boolean OR doc."isSandbox" = false)
        AND doc."isActive" = true
        AND (c.content LIKE '%topic_id: %' OR c.content LIKE '%Service Type / Problem Code: %')
      ORDER BY doc."createdAt" DESC, c."chunkIndex" ASC`;
    const set = {
      cards: indexCards(rows),
      questionChunks: rows.filter((r) => !isCardChunk(r.content)),
    };
    cache.set(key, { at: Date.now(), set });
    return set;
  } catch (err) {
    console.error("[Warranty Cards] Could not load cards:", err.message);
    return EMPTY;
  }
}
