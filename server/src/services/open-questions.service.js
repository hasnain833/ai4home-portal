import prisma from "../lib/prisma.js";
import { redactPII } from "../lib/utils.js";
import { MailService } from "./mail-service.js";
import { Templates } from "./templates.js";
import { createWithPlanLimit } from "../lib/plan-limits.js";
import { upsertChunks } from "./vector-store.service.js";

const ANSWERS_DOC = "Answers to buyer questions";

const oneLine = (value, max) =>
  typeof value === "string" ? redactPII(value).replace(/\s+/g, " ").trim().slice(0, max) || null : null;

const FILLER = new Set(["what", "are", "the", "and", "for", "can", "does", "how", "much", "there", "any", "have", "homes", "home"]);
const keyWords = (text) => new Set((text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter((w) => !FILLER.has(w)));

/** The agent words the same question a little differently on later turns. */
export function sameQuestion(a, b) {
  const [x, y] = [keyWords(a), keyWords(b)];
  const shared = [...x].filter((w) => y.has(w)).length;
  const all = x.size + y.size - shared;
  return all ? shared / all >= 0.7 : a.toLowerCase() === b.toLowerCase();
}

/** The question the agent reported this turn, cleaned, or null. */
export function readOpenQuestion(decision) {
  const question = oneLine(decision?.open_question?.question, 500);
  return question ? { question, community: oneLine(decision.open_question.community, 120) } : null;
}

/**
 * Stores the question and emails the builder. Never throws: the buyer's reply matters more.
 * `knownIds` are the ones this chat already logged, so a repeat isn't logged or emailed again.
 */
export async function logOpenQuestion({ companyId, lead = null, channel, open, knownIds = [] }) {
  try {
    const waiting = await prisma.salesOpenQuestion.findMany({
      where: { companyId, status: "OPEN", ...(lead ? { leadId: lead.id } : { id: { in: knownIds } }) },
      select: { id: true, question: true },
    });
    const repeat = waiting.find((q) => sameQuestion(q.question, open.question));
    if (repeat) return repeat.id;

    const row = await prisma.salesOpenQuestion.create({
      data: { companyId, leadId: lead?.id || null, channel, ...open },
    });

    const company = await prisma.company.findUnique({ where: { id: companyId }, select: { email: true } });
    if (company?.email) {
      await MailService.sendEmail({
        to: company.email,
        subject: "A buyer question needs an answer",
        html: Templates.getOpenQuestionEmail({
          ...open,
          channel,
          leadName: lead ? [lead.firstName, lead.lastName].filter((n) => n && n !== "-").join(" ") : null,
          url: `${process.env.NEXT_PUBLIC_URL || "http://localhost:3000"}/sales/knowledge-base`,
        }),
        companyId,
        source: "sales-agent",
      }).catch((e) => console.error("[Open Questions] alert email failed:", e.message));
    }
    return row.id;
  } catch (e) {
    console.error("[Open Questions] could not log a question:", e.message);
    return null;
  }
}

export function answerChunk({ question, community, answer, answeredAt }) {
  const on = new Date(answeredAt).toISOString().slice(0, 10);
  return `Question${community ? ` about ${community}` : ""}: ${question}\nAnswer (confirmed by the builder on ${on}): ${answer}`;
}

/** Rewrites the builder's one answers document from every answered question. */
export async function syncAnswersToKb(companyId) {
  const answered = await prisma.salesOpenQuestion.findMany({
    where: { companyId, status: "ANSWERED" },
    orderBy: { answeredAt: "asc" },
  });
  const chunks = answered.map(answerChunk);
  const where = { companyId, scope: "COMPANY", name: ANSWERS_DOC, url: "", isDeleted: false };
  const doc =
    (await prisma.salesKB.findFirst({ where })) ||
    (await createWithPlanLimit(companyId, "kbDocuments", (tx) =>
      tx.salesKB.create({ data: { companyId, scope: "COMPANY", name: ANSWERS_DOC, size: "", url: "", category: "faq" } }),
    ));
  await upsertChunks(companyId, doc.id, chunks, { name: ANSWERS_DOC, category: "faq", scope: "COMPANY" });
  await prisma.salesKB.update({
    where: { id: doc.id },
    data: { status: "READY", chunkCount: chunks.length, size: `${chunks.length} answer${chunks.length === 1 ? "" : "s"}`, error: null },
  });
}
