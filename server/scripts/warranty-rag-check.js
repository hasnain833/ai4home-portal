// Checks the warranty document search: node server/scripts/warranty-rag-check.js
// Costs about 50 small AI calls. Reads the database only to run text search, writes nothing.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { docs, qs, toText } from "./rag-check/data.js";

process.loadEnvFile(fileURLToPath(new URL("../.env", import.meta.url)));
const { default: prisma } = await import("../src/lib/prisma.js");
const { chunkText } = await import("../src/lib/kb-chunking.js");
const { routeTopic } = await import("../src/lib/warranty-router.js");
const { embedText, embedBatch } = await import("../src/services/embedding.service.js");
const { fuseRanks } = await import("../src/services/warranty-vector.service.js");

const PASS = { found: 0.85, asked: 0.9 };
const TOP = 8;
const flat = (s) => s.replace(/\s+/g, " ");

const others = JSON.parse(fs.readFileSync(new URL("./rag-check/other-docs.json", import.meta.url), "utf8"));
const chunks = [...Object.values(docs).map(toText), ...others.map((d) => d.text)].flatMap(chunkText);

// Direct call: the app's own one charges a company's credits.
async function call({ system, messages, tool, maxTokens }) {
  for (let i = 0; i < 4; i++) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_FAST_MODEL || "claude-haiku-4-5", max_tokens: maxTokens,
        system, messages, tools: [tool], tool_choice: { type: "tool", name: tool.name },
      }),
    });
    if (res.ok) return (await res.json()).content.find((b) => b.type === "tool_use")?.input;
    await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
  }
  throw new Error("The AI service did not answer.");
}

const vectors = await embedBatch(chunks);

async function search(q) {
  const v = await embedText(q);
  const semantic = vectors
    .map((e, id) => ({ id, score: e.reduce((sum, x, i) => sum + x * v[i], 0) }))
    .filter((r) => r.score >= 0.3)
    .sort((a, b) => b.score - a.score)
    .slice(0, 20);
  const keyword = await prisma.$queryRaw`
    WITH d AS (SELECT * FROM unnest(${chunks}::text[]) WITH ORDINALITY t(c, i)),
         x AS (SELECT replace(websearch_to_tsquery('english', ${q})::text, '&', '|')::tsquery q)
    SELECT (i - 1)::int AS id FROM d, x WHERE to_tsvector('english', c) @@ q
    ORDER BY ts_rank(to_tsvector('english', c), q) DESC LIMIT 20`;
  return fuseRanks([semantic, keyword], TOP).map((r) => flat(chunks[r.id]));
}

const intact = Object.values(docs)[0].filter(([title, body]) => chunks.some((c) => flat(c).includes(flat(`${title} ${body}`)))).length;
const rows = await Promise.all(qs.map(async ([group, question, answer]) => {
  const { reading } = await routeTopic({ companyId: "rag-check", cards: new Map(), newMsg: question, call });
  const query = reading?.warrantyQuestion;
  const rank = answer ? (await search(query || question)).findIndex((c) => c.includes(answer)) + 1 : null;
  return { group, question, answer, query, rank };
}));

const answerable = rows.filter((r) => r.answer);
const found = answerable.filter((r) => r.rank).length / answerable.length;
// "My door won't close" is a problem, not a question about the warranty.
const questions = answerable.filter((r) => r.question.includes("?"));
const asked = questions.filter((r) => r.query).length / questions.length;
const pct = (n) => `${Math.round(n * 100)}%`;
console.log(`Passages: ${chunks.length}. Warranty sections kept whole: ${intact}/${Object.values(docs)[0].length}`);
for (const g of new Set(answerable.map((r) => r.group))) {
  const list = answerable.filter((r) => r.group === g);
  console.log(`  ${g.padEnd(6)} ${list.filter((r) => r.rank).length}/${list.length}`);
}
for (const r of answerable.filter((x) => !x.rank || (!x.query && questions.includes(x)))) console.log(`  ${r.rank ? "not seen as a warranty question" : "missed"}: "${r.question}" -> "${r.query || ""}"`);
console.log(`Right passage in the first ${TOP}: ${pct(found)} (needs ${pct(PASS.found)})`);
console.log(`Seen as a warranty question: ${pct(asked)} (needs ${pct(PASS.asked)})`);
const ok = found >= PASS.found && asked >= PASS.asked;
console.log(ok ? "PASS" : "FAIL");
process.exit(ok ? 0 : 1);
