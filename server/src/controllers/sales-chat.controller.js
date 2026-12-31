import prisma from "../lib/prisma.js";
import { inngest } from "../lib/inngest.js";
import { consentText } from "./lead-form.controller.js";
import { loadLeadRecord } from "../lib/lead-record.js";
import { canSpend } from "../lib/billing.js";
import { isLeadPhoneError } from "../lib/lead-phone.js";
import { cleanPreferredName, loadSalesKnowledge, runClaudeTurn, withInsights } from "../inngest/functions/appointment.js";
import {
  getAvailableSlots,
  getAvailabilitySetting,
  resolveAgentId,
  leadTimezone,
  bookSlot,
  BOOKING_WINDOW,
} from "../services/scheduling-service.js";
import { PHONE_ERROR, toE164 } from "../services/sms.service.js";
import { spreadSlots, visitType, VISIT_TYPES } from "../lib/scheduling.js";
import { scoreQualification } from "../lib/lead-qualification.js";
import { homeCards, homeRef } from "../lib/sales-homes.js";
import { hasPlatformAi } from "../lib/ai-config.js";
import { logOpenQuestion, readOpenQuestion } from "../services/open-questions.service.js";
import { getSalesSuggestions } from "../services/sales-suggestions.service.js";

const MAX_TURNS = 20;
const MAX_MESSAGE_CHARS = 4000;
const EMAIL_RE = /^[^\s@]+@([^\s@.,]+\.)+[^\s@.,]{2,}$/;

function readTranscript(body) {
  const list = Array.isArray(body?.messages) ? body.messages.slice(-MAX_TURNS) : [];
  const transcript = [];
  const shownHomeIds = new Set();
  for (const m of list) {
    let content = typeof m?.content === "string" ? m.content.trim() : "";
    if (!content) continue;
    if (content.length > MAX_MESSAGE_CHARS) return { error: `Messages must be under ${MAX_MESSAGE_CHARS} characters` };
    const role = m.role === "agent" ? "agent" : "lead";
    const homeIds = role === "agent" && Array.isArray(m.homeIds) ? m.homeIds.map(homeRef).filter(Boolean).slice(0, 6) : [];
    if (homeIds.length) {
      homeIds.forEach((id) => shownHomeIds.add(id));
      content += `\n[Shown as cards: ${homeIds.map((id) => `home:${id}`).join(", ")}]`;
    }
    transcript.push({ role, content });
  }
  return { transcript, shownHomeIds };
}

const ASKS_FOR_PICTURES = /\b(photos?|pi[ctrue]{3,6}s?|pics?|images?|show me)\b/i;
const CLAIMS_TO_SHOW = /\b(here(?:'s|’s| is| are| they| it)|take a look|have a look|i(?:'ve|’ve| have) (?:attached|pulled up)|showing you)\b/i;
const SHOWABLE = /\b(looks?|photos?|pictures?|pics?|images?|layouts?|plans?|homes?|they are|it is)\b/i;

/** The reply says homes or pictures are being shown. */
export function claimsToShow(reply) {
  return String(reply || "").split(/(?<=[.!?])\s+/).some((s) => CLAIMS_TO_SHOW.test(s) && SHOWABLE.test(s));
}

function newHomeIds(ids, shownHomeIds, question, reply) {
  const list = Array.isArray(ids) ? ids.map(homeRef) : [];
  if (ASKS_FOR_PICTURES.test(question)) return list;
  const fresh = list.filter((id) => !shownHomeIds.has(id));
  // "Here they are" with only already-shown homes: show them again rather than nothing.
  return fresh.length || !claimsToShow(reply) ? fresh : list;
}

const isHomeowner = (user) => String(user?.role || "").toUpperCase() === "HOMEOWNER";

function firstNameOf(name) {
  return String(name || "").trim().split(/\s+/)[0] || null;
}

/**
 * What earlier turns learned, sent back by the chat because nothing is stored until a visit is booked.
 * It comes from the browser, so it is cleaned and the scores are worked out again.
 */
function readInsights(value) {
  if (!value || typeof value !== "object") return {};
  const preferredName = cleanPreferredName(value.preferredName);
  const q = value.qualification;
  const openQuestionIds = (Array.isArray(value.openQuestionIds) ? value.openQuestionIds : [])
    .filter((id) => typeof id === "string" && id.length <= 40)
    .slice(-20);
  return {
    ...(preferredName ? { preferredName } : {}),
    ...(q && typeof q === "object" ? { qualification: scoreQualification(q) } : {}),
    ...(openQuestionIds.length ? { openQuestionIds } : {}),
  };
}

async function openSlots(companyId) {
  const setting = await getAvailabilitySetting(companyId);
  const timezone = leadTimezone(null, setting);
  const agentId = await resolveAgentId({ companyId, ownerId: null });
  const slots = (
    await getAvailableSlots({ companyId, agentId, ...BOOKING_WINDOW, displayTz: timezone }).catch(() => [])
  ).map((s) => ({ iso: s.iso, label: s.label }));
  return { slots, timezone };
}

export const getSuggestions = async (req, res) => {
  try {
    return res.json({ suggestions: await getSalesSuggestions(req.user.companyId) });
  } catch (error) {
    console.error("[Sales Chat] Suggestions failed:", error);
    // Cosmetic: the chat works without them.
    return res.json({ suggestions: [] });
  }
};

export const postMessage = async (req, res) => {
  try {
    const { transcript, shownHomeIds, error } = readTranscript(req.body);
    if (error) return res.status(400).json({ message: error });
    if (transcript.at(-1)?.role !== "lead") return res.status(400).json({ message: "Send a message to reply to" });

    if (!(await hasPlatformAi())) {
      return res.status(503).json({ message: "The AI Assistant is not available right now." });
    }

    const companyId = req.user.companyId;
    const company = await prisma.company.findUnique({ where: { id: companyId } });
    if (!company) return res.status(404).json({ message: "Company not found" });

    if (!canSpend(company)) return res.json({ reply: "Thanks for your message. We'll get back to you.", action: "reply", slots: [], homes: [], pendingBooking: null });

    const known = readInsights(req.body?.insights);
    const onFile =
      isHomeowner(req.user) && req.user.email
        ? await prisma.lead.findFirst({
            where: { companyId, archived: false, email: { equals: req.user.email, mode: "insensitive" } },
            orderBy: { updatedAt: "desc" },
          })
        : null;
    const leadRecord = onFile ? await loadLeadRecord(onFile) : undefined;
    const leadForPrompt = {
      id: "portal-chat",
      customFields: { ...(onFile?.customFields || {}), ...known },
      companyId,
      company,
      firstName: (isHomeowner(req.user) && firstNameOf(req.user.name)) || "not given yet",
    };

    const { slots, timezone } = await openSlots(companyId);

    const question = transcript[transcript.length - 1].content;
    const kbChunks = await loadSalesKnowledge(companyId, transcript);

    const turn = (messages) => runClaudeTurn({
      lead: leadForPrompt,
      company,
      channel: "WEBCHAT",
      transcript: messages,
      slots: spreadSlots(slots),
      timezone,
      kbChunks,
      leadRecord,
    });
    const cardsFor = (d) => homeCards(companyId, newHomeIds(d.home_ids, shownHomeIds, question, d.message));
    const emptyPromise = (d, cards) => d.action === "reply" && !cards.length && claimsToShow(d.message);

    let decision = await turn(transcript);
    let homes = await cardsFor(decision);
    if (emptyPromise(decision, homes)) {
      // Said it was showing homes but attached none: one more try, told why.
      decision = await turn([
        ...transcript.slice(0, -1),
        {
          role: "lead",
          content: `${question}\n\n[System check, not from the buyer: your draft said you were showing homes but home_ids was empty. Attach the homes in home_ids, or do not say you are showing any. Do not mention this check.]`,
        },
      ]);
      homes = await cardsFor(decision);
      if (emptyPromise(decision, homes) && ASKS_FOR_PICTURES.test(question)) {
        decision = { ...decision, message: "I want to pull up the right pictures for you. Which community or floor plan would you like to see?" };
      }
    }

    let reply = decision.message || "";
    let pendingBooking = null;

    if (decision.action === "book") {
      const offered = slots.find((s) => s.iso === decision.slot_iso);
      if (offered) {
        pendingBooking = {
          slotIso: offered.iso,
          label: offered.label,
          locationType: visitType(decision.location_type),
        };
        reply = `Great — ${offered.label} it is. Just add your details below so I can lock it in and send you a confirmation.`;
      } else {
        reply =
          `Sorry — that time isn't open anymore.` +
          (slots.length
            ? ` Here are the next available options:\n${slots.slice(0, 3).map((s) => `• ${s.label}`).join("\n")}\nWhich one works?`
            : " I'll have a team member reach out to find a time that works.");
      }
    }

    const pickerSlots =
      decision.show_calendar && !pendingBooking && slots.length
        ? slots
        : [];

    const insights = withInsights(known, decision) || known;
    // The scores are for the sales team, never the buyer.
    if (isHomeowner(req.user)) delete insights.qualification;

    // No rep is emailed from this chat, so a handoff is logged the same way as a missing fact.
    const open =
      readOpenQuestion(decision) ||
      (decision.action === "escalate" ? readOpenQuestion({ open_question: { question: decision.handoff_reason } }) : null);
    if (open) {
      const knownIds = known.openQuestionIds || [];
      const id = await logOpenQuestion({ companyId, channel: "WEBCHAT", open, knownIds });
      if (id) insights.openQuestionIds = [...new Set([...knownIds, id])];
    }

    return res.json({
      reply,
      insights,
      visitType: visitType(decision.location_type),
      action: decision.action || "reply",
      slots: pickerSlots,
      homes,
      pendingBooking,
      consent: consentText(company.name),
      contactPrefill: isHomeowner(req.user)
        ? { name: req.user.name || "", email: req.user.email || "", phone: "" }
        : null,
    });
  } catch (error) {
    console.error("[Sales Chat] Turn failed:", error);
    return res.status(500).json({ message: "The assistant could not reply. Please try again." });
  }
};

export const bookVisit = async (req, res) => {
  try {
    const companyId = req.user.companyId;
    const b = req.body || {};
    const name = String(b.name || "").trim().replace(/\s+/g, " ");
    const email = String(b.email || "").trim().toLowerCase();
    const phone = toE164(b.phone);

    if (name.length < 2) return res.status(400).json({ message: "Enter the buyer's name" });
    if (!EMAIL_RE.test(email)) return res.status(400).json({ message: "Enter a valid email address" });
    if (b.phone && !toE164(b.phone)) return res.status(400).json({ message: PHONE_ERROR });
    const locationType = visitType(b.locationType);
    if (locationType === "PHONE" && !phone) return res.status(400).json({ message: "Enter the number to call" });
    const { openQuestionIds = [], ...insights } = readInsights(b.insights);

    const { slots } = await openSlots(companyId);
    const slot = slots.find((s) => s.iso === b.slotIso);
    if (!slot) {
      return res.status(409).json({
        message: "That time was just taken.",
        slots: slots.slice(0, 3),
      });
    }

    // Only ever adds consent: an unticked box is not an opt-out.
    const emailOptIn = b.emailOptIn === true;
    const smsOptIn = !!phone && b.smsOptIn === true;
    const consentData = {
      ...(emailOptIn ? { emailOptIn } : {}),
      ...(smsOptIn ? { smsOptIn } : {}),
      ...(emailOptIn || smsOptIn ? { consentSource: "Sales AI Assistant (portal chat)", consentTimestamp: new Date() } : {}),
    };
    if (emailOptIn || smsOptIn) {
      const company = await prisma.company.findUnique({ where: { id: companyId }, select: { name: true } });
      const wording = consentText(company.name);
      insights.chatConsent = { given: [emailOptIn && wording.email, smsOptIn && wording.sms].filter(Boolean), at: new Date().toISOString() };
    }

    const [firstName, ...rest] = name.split(" ");
    const lastName = rest.join(" ") || "-";
    const contactMatch = [{ email: { equals: email, mode: "insensitive" } }, ...(phone ? [{ phone }] : [])];

    let lead = await prisma.lead.findFirst({
      where: { companyId, archived: false, OR: contactMatch },
      orderBy: { updatedAt: "desc" },
    });
    if (lead) {
      // Fill gaps only; what is on file already wins over a chat form.
      const patch = { ...consentData };
      if (!lead.phone && phone) patch.phone = phone;
      if (!lead.email) patch.email = email;
      if (!lead.tags.includes("ai-assistant")) patch.tags = [...lead.tags, "ai-assistant"];
      if (Object.keys(patch).length) lead = await prisma.lead.update({ where: { id: lead.id }, data: patch });
    } else {
      lead = await prisma.lead.create({
        data: {
          companyId,
          source: "MANUAL",
          firstName,
          lastName,
          email,
          phone: phone || null,
          tags: ["ai-assistant"],
          consentSource: "Sales AI Assistant (portal chat)",
          ...consentData,
        },
      });
    }

    if (Object.keys(insights).length) {
      await prisma.lead.update({
        where: { id: lead.id },
        data: {
          customFields: {
            ...(lead.customFields || {}),
            ...insights,
            ...(insights.qualification
              ? { qualification: { ...insights.qualification, updatedAt: new Date().toISOString() } }
              : {}),
          },
        },
      });
    }

    // The buyer is known now, so what they asked earlier can be answered to them.
    if (openQuestionIds.length) {
      await prisma.salesOpenQuestion
        .updateMany({ where: { id: { in: openQuestionIds }, companyId, leadId: null }, data: { leadId: lead.id } })
        .catch((e) => console.error("[Sales Chat] could not link open questions:", e.message));
    }

    const interest = Array.isArray(b.homes)
      ? b.homes.map((h) => String(h || "").trim()).filter(Boolean).slice(0, 6)
      : [];
    const notes = [
      `Booked through the Sales AI Assistant by ${req.user.name || req.user.email}.`,
      locationType === "PHONE" ? `Phone call to ${phone}.` : null,
      interest.length ? `Homes discussed: ${interest.join("; ")}.` : null,
    ].filter(Boolean).join("\n");

    const result = await bookSlot({
      leadId: lead.id,
      startTime: slot.iso,
      title: VISIT_TYPES[locationType].title,
      locationType,
      bookedVia: "AI_CHAT",
      notes,
    });

    if (!result.success) {
      return res.status(result.conflict ? 409 : 400).json({ message: result.reason || "Could not book that time" });
    }

    // Kept on the lead so the rep can read it and the agent recognises them next time.
    const { transcript = [] } = readTranscript(b);
    if (transcript.length) {
      try {
        await prisma.schedulingConversation.create({
          data: { leadId: lead.id, channel: "WEBCHAT", status: "BOOKED", transcript, turnCount: transcript.filter((m) => m.role === "agent").length },
        });
        await inngest.send({ name: "lead.chat.booked", data: { leadId: lead.id } });
      } catch (e) {
        console.error("[Sales Chat] could not save the conversation:", e.message);
      }
    }

    return res.status(201).json({
      reply: `You're booked, ${insights.preferredName || firstName} — ${slot.label}. A confirmation is on its way to ${email}.`,
      booked: {
        when: slot.label,
        locationType: result.appointment.locationType,
        leadId: lead.id,
        leadName: `${lead.firstName} ${lead.lastName === "-" ? "" : lead.lastName}`.trim(),
      },
    });
  } catch (error) {
    console.error("[Sales Chat] Booking failed:", error);
    if (isLeadPhoneError(error)) return res.status(error.status).json({ message: error.message });
    return res.status(500).json({ message: "The visit could not be booked. Please try again." });
  }
};
