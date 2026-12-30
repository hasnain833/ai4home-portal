import prisma from "../lib/prisma.js";
import { embedText, embedBatch } from "./embedding.service.js";

const FTS_LANG = "english";

const SCOPE_FILTER_SQL = `(scope = 'PLATFORM' OR "companyId" = $2)`;
const MAX_CHUNK_CHARS = 8000;

const EMBEDDING_TABLES = new Set(["SalesKBChunk", "WarrantyKBChunk"]);
const EMBEDDING_WRITE_BATCH = 200;

export async function saveEmbeddings(table, rows, db = prisma) {
  if (!EMBEDDING_TABLES.has(table)) throw new Error(`saveEmbeddings: unknown table ${table}`);
  const ready = rows.filter((r) => r.embedding);
  for (let i = 0; i < ready.length; i += EMBEDDING_WRITE_BATCH) {
    const batch = ready.slice(i, i + EMBEDDING_WRITE_BATCH);
    await db.$executeRawUnsafe(
      `UPDATE "${table}" AS c SET embedding = v.emb::vector
         FROM unnest($1::text[], $2::text[]) AS v(id, emb)
        WHERE c.id = v.id`,
      batch.map((r) => r.id),
      batch.map((r) => `[${r.embedding.join(",")}]`),
    );
  }
  return ready.length;
}

/** Embeds every chunk. If embedding fails the chunks are still stored, just without vectors. */
export async function embedChunks(chunks) {
  try {
    const embeddings = await embedBatch(chunks);
    console.log(`[Vector Store] Generated embeddings for ${embeddings.filter(Boolean).length}/${chunks.length} chunks.`);
    return embeddings;
  } catch (err) {
    console.error("[Vector Store] Batch embedding failed, storing without embeddings:", err.message);
    return new Array(chunks.length).fill(null);
  }
}

export const toSearchResult = (r) => ({
  documentId: r.documentId,
  name: r.name || "",
  category: r.category || "General",
  scope: r.scope || "COMPANY",
  text: r.content || "",
  score: Number(r.score) || 0,
  // Chunks are rewritten whenever the document is saved, so this is its last update.
  updatedAt: r.createdAt || null,
});

const RRF_K = 50;
// Up to about 80k tokens or 90 pages: a library this small is read whole, so no passage can be missed.
export const WHOLE_LIBRARY_CHARS = 200_000;
// A platform document longer than this is a book: general reading, never the builder's own facts.
const GUIDE_MAX_CHARS = 100_000;

/** Reciprocal rank fusion: a passage high in either list comes first. */
export function fuseRanks(lists, k, idOf = (r) => r.id) {
  const scores = new Map();
  for (const list of lists) {
    list.forEach((row, rank) => {
      const entry = scores.get(idOf(row)) || { row, score: 0 };
      entry.score += 1 / (RRF_K + rank + 1);
      scores.set(idOf(row), entry);
    });
  }
  return [...scores.values()].sort((a, b) => b.score - a.score).slice(0, k).map((e) => e.row);
}

/** Meaning and keyword search together, inside the given documents only. */
async function searchDocuments(documentIds, text, k) {
  const q = (text || "").trim();
  if (!q || !documentIds.length) return [];
  const emb = await embedText(q).catch(() => null);
  const [semantic, keyword] = await Promise.all([
    emb
      ? prisma.$queryRaw`
          SELECT id, "documentId", name, category, content, scope, "createdAt", 1 - (embedding <=> ${`[${emb.join(",")}]`}::vector) AS score
          FROM "SalesKBChunk" WHERE "documentId" = ANY(${documentIds}) AND embedding IS NOT NULL
          ORDER BY score DESC LIMIT 20`
      : [],
    prisma.$queryRaw`
      SELECT id, "documentId", name, category, content, scope, "createdAt",
             ts_rank(to_tsvector('english'::regconfig, content), replace(websearch_to_tsquery(${FTS_LANG}::regconfig, ${q})::text, '&', '|')::tsquery) AS score
      FROM "SalesKBChunk"
      WHERE "documentId" = ANY(${documentIds})
        AND to_tsvector('english'::regconfig, content) @@ replace(websearch_to_tsquery(${FTS_LANG}::regconfig, ${q})::text, '&', '|')::tsquery
      ORDER BY score DESC LIMIT 20`,
  ]);
  return fuseRanks([semantic.filter((r) => Number(r.score) >= 0.3), keyword], k).map(toSearchResult);
}

const readDocuments = async (documentIds) =>
  (await prisma.salesKBChunk.findMany({
    where: { documentId: { in: documentIds } },
    orderBy: [{ name: "asc" }, { documentId: "asc" }, { chunkIndex: "asc" }],
  })).map((r) => ({ ...toSearchResult(r), whole: true }));

const charsOf = (docs) => docs.reduce((sum, d) => sum + d.chars, 0);

/** What the B2C agent may use: the builder's documents (whole when they fit) and a few passages from short platform guides. */
export async function salesKnowledge(companyId, question, categories) {
  const docs = await prisma.$queryRaw`
    SELECT "documentId" AS id, scope::text AS scope, SUM(LENGTH(content))::int AS chars
    FROM "SalesKBChunk"
    WHERE (scope = 'PLATFORM' OR (scope = 'COMPANY' AND "companyId" = ${companyId})) AND category = ANY(${categories})
    GROUP BY "documentId", scope`;
  const own = docs.filter((d) => d.scope === "COMPANY");
  const guides = docs.filter((d) => d.scope === "PLATFORM" && d.chars <= GUIDE_MAX_CHARS).map((d) => d.id);
  const ids = own.map((d) => d.id);
  const [ownPassages, guidePassages] = await Promise.all([
    charsOf(own) <= WHOLE_LIBRARY_CHARS ? readDocuments(ids) : searchDocuments(ids, question, 10),
    searchDocuments(guides, question, 4),
  ]);
  return [...ownPassages, ...guidePassages];
}

/** The whole B2B library when it fits, otherwise the best passages. */
export async function b2bKnowledge(question) {
  const docs = await prisma.$queryRaw`
    SELECT "documentId" AS id, SUM(LENGTH(content))::int AS chars FROM "SalesKBChunk" WHERE scope = 'B2B' GROUP BY "documentId"`;
  const ids = docs.map((d) => d.id);
  return charsOf(docs) <= WHOLE_LIBRARY_CHARS ? readDocuments(ids) : searchDocuments(ids, question, 10);
}

/** Semantic search first; keyword search when it is unavailable or finds nothing. */
export async function searchWithFallback(text, k, semantic, fts) {
  const q = (text || "").trim();
  if (!q) return { method: "empty", results: [] };
  const limit = Math.min(Number(k) || 5, 20);

  const semanticResults = await semantic(q, limit);
  if (semanticResults && semanticResults.length > 0) {
    return { method: "semantic", results: semanticResults };
  }

  const method = semanticResults === null ? "fts (semantic unavailable)" : "fts (no semantic match)";
  console.log(`[Vector Store] Using ${method} for query.`);
  return { method, results: await fts(q, limit) };
}

export async function retrievalStatus(table, companyId) {
  if (!EMBEDDING_TABLES.has(table)) throw new Error(`retrievalStatus: unknown table ${table}`);
  let pgvectorReady = false;
  let embeddedChunks = 0;
  let totalChunks = 0;
  let detail = null;

  try {
    totalChunks = await prisma[table[0].toLowerCase() + table.slice(1)].count({
      where: { OR: [{ scope: "PLATFORM" }, { companyId }] },
    });
  } catch (err) {
    detail = `Could not count chunks: ${err.message}`;
  }

  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*)::int AS n FROM "${table}"
        WHERE (scope = 'PLATFORM' OR "companyId" = $1) AND embedding IS NOT NULL`,
      companyId,
    );
    embeddedChunks = rows?.[0]?.n ?? 0;
    pgvectorReady = true;
  } catch (err) {
    pgvectorReady = false;
    detail = err.message;
  }

  const coverage = totalChunks > 0 ? embeddedChunks / totalChunks : 0;
  let status = "SEMANTIC";
  if (!pgvectorReady) status = "UNAVAILABLE";
  else if (totalChunks === 0) status = "EMPTY";
  else if (embeddedChunks === 0) status = "UNAVAILABLE";
  else if (coverage < 1) status = "PARTIAL";

  return { status, pgvectorReady, totalChunks, embeddedChunks, coverage: Math.round(coverage * 100), detail };
}

export async function upsertChunks(companyId, documentId, chunks, meta = {}) {
  if (!chunks.length) return 0;
  const embeddings = await embedChunks(chunks);

  const scope = ["PLATFORM", "HELP", "B2B", "COACH"].includes(meta.scope) ? meta.scope : "COMPANY";

  // One transaction: a failed write keeps the old chunks instead of leaving the document empty.
  await prisma.$transaction(async (tx) => {
    await tx.salesKBChunk.deleteMany({ where: { documentId } });

    await tx.salesKBChunk.createMany({
      data: chunks.map((content, i) => ({
        companyId: scope === "COMPANY" ? companyId : null,
        scope,
        documentId,
        chunkIndex: i,
        name: meta.name || "",
        category: meta.category || "General",
        content: String(content).slice(0, MAX_CHUNK_CHARS),
      })),
    });

    const inserted = await tx.salesKBChunk.findMany({
      where: { documentId },
      orderBy: { chunkIndex: "asc" },
      select: { id: true, chunkIndex: true },
    });

    await saveEmbeddings(
      "SalesKBChunk",
      inserted.map((row) => ({ id: row.id, embedding: embeddings[row.chunkIndex] })),
      tx,
    );
  }, { timeout: 120_000 });

  return chunks.length;
}

export async function deleteDocument(companyId, documentId) {
  await prisma.salesKBChunk.deleteMany({ where: { documentId } });
}

export const queryDetailed = (companyId, text, k = 5, categories = null) =>
  searchWithFallback(
    text,
    k,
    (q, limit) => semanticQuery(companyId, q, limit, categories),
    (q, limit) => ftsQuery(companyId, q, limit, categories),
  );

export async function query(companyId, text, k = 5, categories = null, context = "unknown") {
  const { method, results } = await queryDetailed(companyId, text, k, categories);
  if (method && method.startsWith("fts")) {
    console.warn(
      `[Vector Store] ${context}: retrieval degraded to ${method} for company ${companyId}. ` +
      `Semantic search needs the pgvector setup SQL + POST /api/sales/kb/reindex.`,
    );
  }
  return results;
}

export const getRetrievalStatus = (companyId) => retrievalStatus("SalesKBChunk", companyId);


async function semanticQuery(companyId, text, limit, categories) {
  let queryEmbedding;
  try {
    queryEmbedding = await embedText(text);
  } catch (err) {
    console.error("[Vector Store] Query embedding failed:", err.message);
    return null;
  }
  if (!queryEmbedding) return null;

  const vecStr = `[${queryEmbedding.join(",")}]`;
  const hasCats = Array.isArray(categories) && categories.length > 0;

  try {
    const rows = hasCats
      ? await prisma.$queryRawUnsafe(
        `SELECT id, "documentId", name, category, content, scope, "createdAt",
                  1 - (embedding <=> $1::vector) AS score
           FROM "SalesKBChunk"
           WHERE ${SCOPE_FILTER_SQL}
             AND category = ANY($3::text[])
             AND embedding IS NOT NULL
           ORDER BY embedding <=> $1::vector
           LIMIT $4`,
        vecStr,
        companyId,
        categories,
        limit,
      )
      : await prisma.$queryRawUnsafe(
        `SELECT id, "documentId", name, category, content, scope, "createdAt",
                  1 - (embedding <=> $1::vector) AS score
           FROM "SalesKBChunk"
           WHERE ${SCOPE_FILTER_SQL}
             AND embedding IS NOT NULL
           ORDER BY embedding <=> $1::vector
           LIMIT $3`,
        vecStr,
        companyId,
        limit,
      );

    return rows.filter((r) => Number(r.score) >= 0.3).map(toSearchResult);
  } catch (err) {
    console.error("[Vector Store] Semantic query failed (pgvector may not be set up):", err.message);
    return null;
  }
}


async function ftsQuery(companyId, text, limit, categories) {
  const hasCats = Array.isArray(categories) && categories.length > 0;

  const rows = hasCats
    ? await prisma.$queryRaw`
        SELECT id, "documentId", name, category, content, scope, "createdAt",
               ts_rank(to_tsvector('english'::regconfig, content), replace(websearch_to_tsquery(${FTS_LANG}::regconfig, ${text})::text, '&', '|')::tsquery) AS score
        FROM "SalesKBChunk"
        WHERE (scope = 'PLATFORM' OR "companyId" = ${companyId})
          AND category = ANY(${categories})
          AND to_tsvector('english'::regconfig, content) @@ replace(websearch_to_tsquery(${FTS_LANG}::regconfig, ${text})::text, '&', '|')::tsquery
        ORDER BY score DESC
        LIMIT ${limit}`
    : await prisma.$queryRaw`
        SELECT id, "documentId", name, category, content, scope, "createdAt",
               ts_rank(to_tsvector('english'::regconfig, content), replace(websearch_to_tsquery(${FTS_LANG}::regconfig, ${text})::text, '&', '|')::tsquery) AS score
        FROM "SalesKBChunk"
        WHERE (scope = 'PLATFORM' OR "companyId" = ${companyId})
          AND to_tsvector('english'::regconfig, content) @@ replace(websearch_to_tsquery(${FTS_LANG}::regconfig, ${text})::text, '&', '|')::tsquery
        ORDER BY score DESC
        LIMIT ${limit}`;

  return rows.map(toSearchResult);
}

export async function backfillEmbeddings(companyId, batchSize = 50) {
  const chunks = await prisma.$queryRawUnsafe(
    `SELECT id, content FROM "SalesKBChunk"
      WHERE (scope = 'PLATFORM' OR "companyId" = $1) AND embedding IS NULL
      ORDER BY "createdAt" ASC LIMIT $2`,
    companyId,
    batchSize,
  );

  if (chunks.length === 0) return { processed: 0, remaining: 0 };

  const texts = chunks.map((c) => c.content);
  const embeddings = await embedBatch(texts);

  const updated = await saveEmbeddings(
    "SalesKBChunk",
    chunks.map((c, i) => ({ id: c.id, embedding: embeddings[i] })),
  );

  const remaining = await prisma.$queryRawUnsafe(
    `SELECT COUNT(*)::int AS count FROM "SalesKBChunk"
      WHERE (scope = 'PLATFORM' OR "companyId" = $1) AND embedding IS NULL`,
    companyId,
  );

  return { processed: updated, remaining: remaining[0]?.count || 0 };
}

async function queryOwnScope(scope, text, limit) {
  const q = (text || "").trim();
  if (!q) return { method: "empty", results: [] };
  const toResult = (r) => ({
    documentId: r.documentId, name: r.name || "", category: r.category || "General",
    scope, text: r.content || "", score: Number(r.score) || 0,
  });
  try {
    const emb = await embedText(q);
    if (emb) {
      const rows = await prisma.$queryRawUnsafe(
        `SELECT "documentId", name, category, content, 1 - (embedding <=> $1::vector) AS score
           FROM "SalesKBChunk" WHERE scope = $3::"KBScope" AND embedding IS NOT NULL
           ORDER BY embedding <=> $1::vector LIMIT $2`,
        `[${emb.join(",")}]`, limit, scope,
      );
      const hits = rows.filter((r) => Number(r.score) >= 0.3).map(toResult);
      if (hits.length) return { method: "semantic", results: hits };
    }
    const rows = await prisma.$queryRaw`
      SELECT "documentId", name, category, content,
             ts_rank(to_tsvector('english'::regconfig, content), replace(websearch_to_tsquery(${FTS_LANG}::regconfig, ${q})::text, '&', '|')::tsquery) AS score
      FROM "SalesKBChunk"
      WHERE scope = ${scope}::"KBScope"
        AND to_tsvector('english'::regconfig, content) @@ replace(websearch_to_tsquery(${FTS_LANG}::regconfig, ${q})::text, '&', '|')::tsquery
      ORDER BY score DESC LIMIT ${limit}`;
    return { method: "fts", results: rows.map(toResult) };
  } catch (err) {
    console.error(`[Vector Store] ${scope} query failed:`, err.message);
    return { method: "unavailable", results: [] };
  }
}

async function ownScopeStatus(scope) {
  try {
    const [row] = await prisma.$queryRawUnsafe(
      `SELECT COUNT(*)::int AS total, COUNT(embedding)::int AS embedded FROM "SalesKBChunk" WHERE scope = $1::"KBScope"`,
      scope,
    );
    const { total, embedded } = row;
    const status = total === 0 ? "EMPTY" : embedded === 0 ? "UNAVAILABLE" : embedded < total ? "PARTIAL" : "SEMANTIC";
    return { status, pgvectorReady: true, totalChunks: total, embeddedChunks: embedded, coverage: total ? Math.round((embedded / total) * 100) : 0, detail: null };
  } catch (err) {
    return { status: "UNAVAILABLE", pgvectorReady: false, totalChunks: 0, embeddedChunks: 0, coverage: 0, detail: err.message };
  }
}

export const queryHelp = (text, limit = 6) => queryOwnScope("HELP", text, limit);
export const getHelpRetrievalStatus = () => ownScopeStatus("HELP");
export const queryB2BKb = (text, limit = 6) => queryOwnScope("B2B", text, limit);
export const getB2BKbStatus = () => ownScopeStatus("B2B");
export const queryCoachKb = (text, limit = 6) => queryOwnScope("COACH", text, limit);
export const getCoachKbStatus = () => ownScopeStatus("COACH");
