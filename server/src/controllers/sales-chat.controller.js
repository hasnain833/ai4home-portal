import prisma from "../lib/prisma.js";
import { canSpend } from "../lib/billing.js";
import { isLeadPhoneError } from "../lib/lead-phone.js";
import { runClaudeTurn } from "../inngest/functions/appointment.js";
import { queryDetailed as kbQueryDetailed } from "../services/vector-store.service.js";
import {
  getAvailableSlots,
  getAvailabilitySetting,
  resolveAgentId,
  leadTimezone,
  bookSlot,
} from "../services/scheduling-service.js";
import { PHONE_ERROR, toE164 } from "../services/sms.service.js";
import { KB_SCOPES } from "../lib/sales-ai.js";
import { withInventory, homeCards, homeRef } from "../lib/sales-homes.js";
import { hasPlatformAi } from "../lib/ai-config.js";
import { getSalesSuggestions } from "../services/sales-suggestions.service.js";

const MAX_TURNS = 20;
const MAX_MESSAGE_CHARS = 4000;
const EMAIL_RE = /^[^\s@]+@([^\s@.,]+\.)+[^\s@.,]{2,}$/;
const SLOT_DAYS = 14;
const SLOT_LIMIT = 8;
const PICKER_SLOT_LIMIT = 1000;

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
  if (!transcript.length || transcript[transcript.length - 1].role !== "lead") {
    return { error: "Send a message to reply to" };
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

async function openSlots(companyId, limit = SLOT_LIMIT) {
  const setting = await getAvailabilitySetting(companyId);
  const timezone = leadTimezone(null, setting);
  const agentId = await resolveAgentId({ companyId, ownerId: null });
  const slots = (
    await getAvailableSlots({ companyId, agentId, days: SLOT_DAYS, limit, displayTz: timezone }).catch(() => [])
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

    if (!(await hasPlatformAi())) {
      return res.status(503).json({ message: "The AI Assistant is not available right now." });
    }

    const companyId = req.user.companyId;
    const company = await prisma.company.findUnique({ where: { id: companyId } });
    if (!company) return res.status(404).json({ message: "Company not found" });

    if (!canSpend(company)) return res.json({ reply: "Thanks for your message. We'll get back to you.", action: "reply", slots: [], homes: [], pendingBooking: null });

    // Only a homeowner is chatting as themselves; for staff the buyer is unknown
    // until they fill in the booking form.
    const leadForPrompt = {
      id: "portal-chat",
      companyId,
      company,
      firstName: (isHomeowner(req.user) && firstNameOf(req.user.name)) || "not given yet",
    };

    const { slots, timezone } = await openSlots(companyId);

    const question = transcript[transcript.length - 1].content;
    let kbChunks = [];
    let retrievalMethod = null;
    try {
      const found = await kbQueryDetailed(companyId, question, 5, KB_SCOPES.scheduling);
      kbChunks = found.results || [];
      retrievalMethod = found.method || null;
    } catch (e) {
      console.warn("[Sales Chat] KB retrieval failed:", e.message);
    }
    kbChunks = await withInventory(companyId, kbChunks);

    const turn = (messages) => runClaudeTurn({
      lead: leadForPrompt,
      company,
      channel: "WEBCHAT",
      transcript: messages,
      slots,
      timezone,
      kbChunks,
      retrievalMethod,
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
        // Nothing is booked yet: the agent's "you're all set" would be untrue
        // until the buyer says who they are.
        pendingBooking = {
          slotIso: offered.iso,
          label: offered.label,
          locationType: decision.location_type === "VIRTUAL" ? "VIRTUAL" : "ONSITE",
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
        ? (await openSlots(companyId, PICKER_SLOT_LIMIT)).slots
        : [];

    return res.json({
      reply,
      action: decision.action || "reply",
      slots: pickerSlots,
      homes,
      pendingBooking,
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

    const { slots } = await openSlots(companyId, PICKER_SLOT_LIMIT);
    const slot = slots.find((s) => s.iso === b.slotIso);
    if (!slot) {
      return res.status(409).json({
        message: "That time was just taken.",
        slots: slots.slice(0, 3),
      });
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
      const patch = {};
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
        },
      });
    }

    const interest = Array.isArray(b.homes)
      ? b.homes.map((h) => String(h || "").trim()).filter(Boolean).slice(0, 6)
      : [];
    const notes = [
      `Booked through the Sales AI Assistant by ${req.user.name || req.user.email}.`,
      interest.length ? `Homes discussed: ${interest.join("; ")}.` : null,
    ].filter(Boolean).join("\n");

    const result = await bookSlot({
      leadId: lead.id,
      startTime: slot.iso,
      title: "Model Home Visit",
      locationType: b.locationType === "VIRTUAL" ? "VIRTUAL" : "ONSITE",
      bookedVia: "AI_CHAT",
      notes,
    });

    if (!result.success) {
      return res.status(result.conflict ? 409 : 400).json({ message: result.reason || "Could not book that time" });
    }

    return res.status(201).json({
      reply: `You're booked, ${firstName} — ${slot.label}. A confirmation is on its way to ${email}.`,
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
