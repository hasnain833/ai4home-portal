import prisma from "../lib/prisma.js";
import { cleanPreferredName, sendLeadMessage } from "../inngest/functions/appointment.js";
import { PlanLimitError, planLimitResponse } from "../lib/plan-limits.js";
import { syncAnswersToKb } from "../services/open-questions.service.js";
import { invalidateSalesSuggestions } from "../services/sales-suggestions.service.js";

export const listOpenQuestions = async (req, res) => {
  try {
    const questions = await prisma.salesOpenQuestion.findMany({
      where: { companyId: req.user.companyId, status: "OPEN" },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true, question: true, community: true, channel: true, createdAt: true,
        lead: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    return res.json({ questions });
  } catch (error) {
    console.error("[Open Questions] List failed:", error);
    return res.status(500).json({ message: "Could not load the open questions." });
  }
};

/** Tells the buyer, on a channel they allow. True when it was delivered. */
async function tellBuyer(row, answer) {
  const { lead } = row;
  if (!lead) return false;
  const name = cleanPreferredName(lead.customFields?.preferredName) || lead.firstName;
  const text = `Hi ${name}, you asked: "${row.question}" Here is the answer: ${answer} Reply if you have any other questions.`;
  const subject = "The answer to your question";
  let result = await sendLeadMessage(lead, row.channel === "SMS" ? "SMS" : "EMAIL", text, subject);
  if (result.blocked && result.channel === "SMS" && lead.email) result = await sendLeadMessage(lead, "EMAIL", text, subject);
  if (!result.delivered) return false;

  // Any status: a chat that was handed off is closed, and the agent reads the latest one if they write back.
  const convo = await prisma.schedulingConversation.findFirst({
    where: { leadId: lead.id },
    orderBy: { updatedAt: "desc" },
  });
  if (convo) {
    await prisma.schedulingConversation.update({
      where: { id: convo.id },
      data: { transcript: [...(convo.transcript || []), { role: "agent", content: text, at: new Date().toISOString() }] },
    });
  }
  return true;
}

export const answerOpenQuestion = async (req, res) => {
  const companyId = req.user.companyId;
  const { id } = req.params;
  const answer = String(req.body?.answer || "").trim().slice(0, 2000);
  if (!answer) return res.status(400).json({ message: "Write the answer first." });

  try {
    // Only one person can answer it, so a double click can't message the buyer twice.
    const claimed = await prisma.salesOpenQuestion.updateMany({
      where: { id, companyId, status: "OPEN" },
      data: { status: "ANSWERED", answer, answeredAt: new Date() },
    });
    if (!claimed.count) return res.status(404).json({ message: "This question was already handled." });

    try {
      await syncAnswersToKb(companyId);
    } catch (error) {
      await prisma.salesOpenQuestion.updateMany({
        where: { id, companyId },
        data: { status: "OPEN", answer: null, answeredAt: null },
      });
      throw error;
    }
    invalidateSalesSuggestions(companyId);

    let buyerNotified = false;
    if (req.body?.tellBuyer !== false) {
      const row = await prisma.salesOpenQuestion.findUnique({
        where: { id },
        include: { lead: { include: { company: true } } },
      });
      buyerNotified = await tellBuyer(row, answer).catch((e) => {
        console.error("[Open Questions] could not tell the buyer:", e.message);
        return false;
      });
      if (buyerNotified) await prisma.salesOpenQuestion.update({ where: { id }, data: { buyerNotifiedAt: new Date() } });
    }
    return res.json({ success: true, buyerNotified });
  } catch (error) {
    if (error instanceof PlanLimitError) return res.status(403).json(planLimitResponse(error));
    console.error("[Open Questions] Answer failed:", error);
    return res.status(500).json({ message: "Could not save the answer. Please try again." });
  }
};

export const dismissOpenQuestion = async (req, res) => {
  try {
    const { count } = await prisma.salesOpenQuestion.updateMany({
      where: { id: req.params.id, companyId: req.user.companyId, status: "OPEN" },
      data: { status: "DISMISSED" },
    });
    if (!count) return res.status(404).json({ message: "This question was already handled." });
    return res.json({ success: true });
  } catch (error) {
    console.error("[Open Questions] Dismiss failed:", error);
    return res.status(500).json({ message: "Could not dismiss this question." });
  }
};
