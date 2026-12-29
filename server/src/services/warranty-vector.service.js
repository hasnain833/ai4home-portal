import prisma from "../lib/prisma.js";
import { clearCardCache } from "../lib/warranty-cards.js";
import { embedText } from "./embedding.service.js";
import { embedChunks, retrievalStatus, saveEmbeddings, toSearchResult } from "./vector-store.service.js";

const FTS_LANG = "english";
const MAX_CHUNK_CHARS = 8000;

// Playbook files are not warranty terms. Repeated inline in ftsQuery.
const NOT_PLAYBOOK = `AND NOT EXISTS (SELECT 1 FROM "WarrantyKBChunk" p WHERE p."documentId" = c."documentId"
    AND (p.content LIKE '%topic_id: %' OR p.content LIKE '%Service Type / Problem Code: %'))`;

export async function upsertChunks(companyId, documentId, chunks, meta = {}) {
  if (!chunks.length) return 0;
  const embeddings = await embedChunks(chunks);

  const scope = meta.scope === "PLATFORM" ? "PLATFORM" : "COMPANY";

  // One transaction: a failed write keeps the old chunks instead of leaving the document empty.
  await prisma.$transaction(async (tx) => {
    await tx.warrantyKBChunk.deleteMany({ where: { documentId } });

    await tx.warrantyKBChunk.createMany({
      data: chunks.map((content, i) => ({
        companyId: scope === "PLATFORM" ? null : companyId,
        scope,
        communityId: meta.communityId || null,
        documentId,
        chunkIndex: i,
        content: String(content).slice(0, MAX_CHUNK_CHARS),
      })),
    });

    const inserted = await tx.warrantyKBChunk.findMany({
      where: { documentId },
      orderBy: { chunkIndex: "asc" },
      select: { id: true, chunkIndex: true },
    });

    await saveEmbeddings(
      "WarrantyKBChunk",
      inserted.map((row) => ({ id: row.id, embedding: embeddings[row.chunkIndex] })),
      tx,
    );
  }, { timeout: 120_000 });

  return chunks.length;
}

export async function deleteDocument(companyId, documentId) {
  await prisma.warrantyKBChunk.deleteMany({ where: { documentId } });
  // The deleted chunks may have held topic cards.
  clearCardCache();
}

const CANDIDATES = 20;
const RRF_K = 50;
// Up to about 80k tokens or 90 pages: a library this small is read whole, so no passage can be missed.
export const WHOLE_LIBRARY_CHARS = 200_000;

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

/** Meaning and keyword search together. Keyword search alone when embeddings are unavailable. */
export async function queryDetailed(companyId, text, k = 5, categories = null, communityId = null, includeSandbox = false) {
  const q = (text || "").trim();
  if (!q) return { method: "empty", results: [] };
  const limit = Math.min(Number(k) || 5, 20);

  const [semantic, keyword] = await Promise.all([
    semanticQuery(companyId, q, CANDIDATES, categories, communityId, includeSandbox),
    ftsQuery(companyId, q, CANDIDATES, categories, communityId, includeSandbox).catch((err) => err),
  ]);
  if (keyword instanceof Error) {
    if (semantic === null) throw keyword;
    console.error("[Vector Store] Keyword query failed:", keyword.message);
    return { method: "semantic", results: semantic.slice(0, limit).map(toSearchResult) };
  }
  return {
    method: semantic === null ? "fts (semantic unavailable)" : "hybrid",
    results: fuseRanks([semantic || [], keyword], limit).map(toSearchResult),
  };
}

/** Every passage this home may see, in reading order, or null when there is too much to read whole. */
export async function wholeLibrary(companyId, communityId = null, includeSandbox = false) {
  const rows = await prisma.$queryRaw`
    WITH lib AS (
      SELECT c.id, c."documentId", c."chunkIndex", doc.name, doc.category, c.content, c.scope
      FROM "WarrantyKBChunk" c
      JOIN "WarrantyKB" doc ON c."documentId" = doc.id
      WHERE (c.scope = 'PLATFORM' OR c."companyId" = ${companyId})
        AND (c."communityId" IS NULL OR c."communityId" = ${communityId})
        AND (${includeSandbox}::boolean OR doc."isSandbox" = false)
        AND NOT EXISTS (SELECT 1 FROM "WarrantyKBChunk" p WHERE p."documentId" = c."documentId"
          AND (p.content LIKE '%topic_id: %' OR p.content LIKE '%Service Type / Problem Code: %'))
        AND doc."isActive" = true
    )
    SELECT * FROM lib
    WHERE (SELECT SUM(LENGTH(content)) FROM lib) <= ${WHOLE_LIBRARY_CHARS}
    ORDER BY name, "documentId", "chunkIndex"`;
  return rows.length ? rows.map(toSearchResult) : null;
}

export const getRetrievalStatus = (companyId) => retrievalStatus("WarrantyKBChunk", companyId);


async function semanticQuery(companyId, text, limit, categories, communityId = null, includeSandbox = false) {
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

  const catParams = hasCats ? 1 : 0;
  const communityClause = communityId
    ? `AND (c."communityId" IS NULL OR c."communityId" = $${4 + catParams})`
    : `AND c."communityId" IS NULL`;
  const communityArgs = communityId ? [communityId] : [];

  const sandboxClause = includeSandbox ? "" : `AND doc."isSandbox" = false`;

  try {
    const rows = hasCats
      ? await prisma.$queryRawUnsafe(
        `SELECT c.id, c."documentId", doc.name, doc.category, c.content, c.scope,
                  1 - (c.embedding <=> $1::vector) AS score
           FROM "WarrantyKBChunk" c
           JOIN "WarrantyKB" doc ON c."documentId" = doc.id
           WHERE (c.scope = 'PLATFORM' OR c."companyId" = $2)
             AND doc.category = ANY($3::text[])
             ${communityClause}
             ${sandboxClause}
             ${NOT_PLAYBOOK}
             AND doc."isActive" = true
             AND c.embedding IS NOT NULL
           ORDER BY c.embedding <=> $1::vector
           LIMIT $4`,
        vecStr,
        companyId,
        categories,
        limit,
        ...communityArgs,
      )
      : await prisma.$queryRawUnsafe(
        `SELECT c.id, c."documentId", doc.name, doc.category, c.content, c.scope,
                  1 - (c.embedding <=> $1::vector) AS score
           FROM "WarrantyKBChunk" c
           JOIN "WarrantyKB" doc ON c."documentId" = doc.id
           WHERE (c.scope = 'PLATFORM' OR c."companyId" = $2)
             ${communityClause}
             ${sandboxClause}
             ${NOT_PLAYBOOK}
             AND doc."isActive" = true
             AND c.embedding IS NOT NULL
           ORDER BY c.embedding <=> $1::vector
           LIMIT $3`,
        vecStr,
        companyId,
        limit,
        ...communityArgs,
      );

    return rows.filter((r) => Number(r.score) >= 0.3);
  } catch (err) {
    console.error("[Vector Store] Semantic query failed (pgvector may not be set up):", err.message);
    return null;
  }
}


async function ftsQuery(companyId, text, limit, categories, communityId = null, includeSandbox = false) {
  const hasCats = Array.isArray(categories) && categories.length > 0;

  const rows = hasCats
    ? await prisma.$queryRaw`
        SELECT c.id, c."documentId", doc.name, doc.category, c.content, c.scope,
               ts_rank(to_tsvector('english'::regconfig, c.content), replace(websearch_to_tsquery(${FTS_LANG}::regconfig, ${text})::text, '&', '|')::tsquery) AS score
        FROM "WarrantyKBChunk" c
        JOIN "WarrantyKB" doc ON c."documentId" = doc.id
        WHERE (c.scope = 'PLATFORM' OR c."companyId" = ${companyId})
          AND (c."communityId" IS NULL OR c."communityId" = ${communityId})
          AND (${includeSandbox}::boolean OR doc."isSandbox" = false)
          AND NOT EXISTS (SELECT 1 FROM "WarrantyKBChunk" p WHERE p."documentId" = c."documentId"
            AND (p.content LIKE '%topic_id: %' OR p.content LIKE '%Service Type / Problem Code: %'))
          AND doc."isActive" = true
          AND doc.category = ANY(${categories})
          AND to_tsvector('english'::regconfig, c.content) @@ replace(websearch_to_tsquery(${FTS_LANG}::regconfig, ${text})::text, '&', '|')::tsquery
        ORDER BY score DESC
        LIMIT ${limit}`
    : await prisma.$queryRaw`
        SELECT c.id, c."documentId", doc.name, doc.category, c.content, c.scope,
               ts_rank(to_tsvector('english'::regconfig, c.content), replace(websearch_to_tsquery(${FTS_LANG}::regconfig, ${text})::text, '&', '|')::tsquery) AS score
        FROM "WarrantyKBChunk" c
        JOIN "WarrantyKB" doc ON c."documentId" = doc.id
        WHERE (c.scope = 'PLATFORM' OR c."companyId" = ${companyId})
          AND (c."communityId" IS NULL OR c."communityId" = ${communityId})
          AND (${includeSandbox}::boolean OR doc."isSandbox" = false)
          AND NOT EXISTS (SELECT 1 FROM "WarrantyKBChunk" p WHERE p."documentId" = c."documentId"
            AND (p.content LIKE '%topic_id: %' OR p.content LIKE '%Service Type / Problem Code: %'))
          AND doc."isActive" = true
          AND to_tsvector('english'::regconfig, c.content) @@ replace(websearch_to_tsquery(${FTS_LANG}::regconfig, ${text})::text, '&', '|')::tsquery
        ORDER BY score DESC
        LIMIT ${limit}`;

  return rows;
}
