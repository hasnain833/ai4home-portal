import { Router } from "express";
import multer from "multer";
import prisma from "../lib/prisma.js";
import { canSpend } from "../lib/billing.js";
import { handleUploadErrors } from "../middlewares/upload.js";
import { UploadRejected } from "../lib/file-security.js";
import {
  addConversationPhotos,
  removeConversationPhoto,
  listConversationPhotos,
  MAX_PHOTOS_PER_CLAIM,
} from "../services/warranty-photos.service.js";
import { processWarrantyTurn } from "../lib/warranty-orchestrator.js";

// One turn at a time per conversation: a turn reads the whole chat and writes it back, so two at once
// would lose a message. The lease sits in issueState because API calls may run on different servers.
const TURN_LEASE_MS = 3 * 60 * 1000; // a turn normally takes seconds; one that crashed frees itself after this
const TURN_WAIT_MS = 60 * 1000;
const TURN_POLL_MS = 500;

/** Waits for its turn. Returns the lease to release, or null when the turn before is still running. */
export async function claimTurn(conversationId, waitMs = TURN_WAIT_MS) {
  const giveUpAt = Date.now() + waitMs;
  for (;;) {
    const lease = new Date(Date.now() + TURN_LEASE_MS).toISOString();
    const claimed = await prisma.$executeRaw`
      UPDATE "WarrantyConversation"
      SET "issueState" = (CASE WHEN jsonb_typeof("issueState") = 'object' THEN "issueState" ELSE '{}'::jsonb END)
        || jsonb_build_object('turnLease', ${lease}::text)
      WHERE id = ${conversationId}
        AND COALESCE("issueState"->>'turnLease', '') < ${new Date().toISOString()}`;
    if (claimed) return lease;
    if (Date.now() >= giveUpAt) return null;
    await new Promise((resolve) => setTimeout(resolve, TURN_POLL_MS));
  }
}

export const releaseTurn = (conversationId, lease) => prisma.$executeRaw`
  UPDATE "WarrantyConversation" SET "issueState" = "issueState" - 'turnLease'
  WHERE id = ${conversationId} AND "issueState"->>'turnLease' = ${lease}`;

const IDLE_MINUTES = Number(process.env.WARRANTY_SESSION_IDLE_MINUTES || 30);

function isStale(convo) {
  if (!convo?.updatedAt) return false;
  return Date.now() - new Date(convo.updatedAt).getTime() > IDLE_MINUTES * 60 * 1000;
}

// A signed-in homeowner's conversation is theirs alone. One that began without a
// login and was matched by email or address has no login to compare, so whoever
// opened it (and so holds its id) carries on.
function mayContinue(convo, homeownerId) {
  if (!convo.homeownerId || convo.homeownerId === homeownerId) return true;
  return !homeownerId && convo.issueState?.identifiedByLookup === true;
}

function resolveActor(req) {
  const session = req.user;
  const sessionCompanyId = session?.companyId || null;
  const role = String(session?.role || "").toUpperCase();

  if (!sessionCompanyId) {
    return { companyId: req.body?.companyId || null, homeownerId: null, viaSession: false };
  }

  if (role === "HOMEOWNER") {
    return { companyId: sessionCompanyId, homeownerId: session.id, viaSession: true };
  }

  return {
    companyId: sessionCompanyId,
    homeownerId: req.body?.homeownerId || null,
    viaSession: true,
  };
}

async function postMessage(req, res) {
  try {
    const { conversationId, message } = req.body;
    // Sent by the photo card's Done / Skip, never typed.
    const photoStepDone = req.body?.photoStepDone === true;
    const actor = resolveActor(req);
    const companyId = actor.companyId;
    let homeownerId = actor.homeownerId;

    if (!companyId || !message) {
      return res.status(400).json({ error: "companyId and message are required" });
    }

    if (typeof message !== "string" || message.length > 4000) {
      return res.status(400).json({ error: "message must be a string under 4000 characters" });
    }

    const company = await prisma.company.findUnique({ where: { id: companyId } });
    if (!company) {
      return res.status(404).json({ error: "Company not found" });
    }
    // Suspended tenants get no AI replies (each one is a paid model call).
    // Unverified companies count too: this public route spends platform-paid AI.
    if (company.suspendedAt || company.verificationStatus !== "VERIFIED") {
      return res.status(403).json({ error: "This assistant is currently unavailable." });
    }

    if (homeownerId && actor.viaSession) {
      const owner = await prisma.user.findUnique({
        where: { id: homeownerId },
        select: { companyId: true, role: true },
      });
      // Staff chatting from the portal send their own id; only a homeowner counts.
      if (!owner || owner.companyId !== companyId || String(owner.role).toUpperCase() !== "HOMEOWNER") {
        homeownerId = null;
      }
    }

    let convo = null;
    if (conversationId) {
      convo = await prisma.warrantyConversation.findUnique({ where: { id: conversationId } });
      if (convo && convo.companyId !== companyId) convo = null;
      if (convo && !mayContinue(convo, homeownerId)) convo = null;

      if (convo && isStale(convo)) {
        await prisma.warrantyConversation
          .update({ where: { id: convo.id }, data: { status: "CLOSED" } })
          .catch(() => null);
        convo = null;
      }
    }

    if (!convo) {
      convo = await prisma.warrantyConversation.create({
        data: {
          companyId,
          homeownerId: homeownerId || null,
          status: "ACTIVE",
          phase: "INTAKE",
          transcript: [],
        },
      });
    } else if (homeownerId && actor.viaSession && !convo.homeownerId) {
      convo = await prisma.warrantyConversation.update({
        where: { id: convo.id },
        data: { homeownerId },
      });
    }

    if (!canSpend(company)) return res.json({ conversationId: convo.id, reply: "Thanks for your message. We'll get back to you.", phase: convo.phase, options: [] });
    // A homeowner signed in to the portal can open their Home Manual, so the agent may link to it.
    const portalHomeowner = Boolean(actor.viaSession && homeownerId && homeownerId === req.user?.id);
    const lease = await claimTurn(convo.id);
    if (!lease) return res.status(409).json({ error: "I'm still working on your last message. Please send this again in a moment." });
    let result;
    try {
      // The turn before may have just finished: carry on from what it saved.
      convo = await prisma.warrantyConversation.findUnique({ where: { id: convo.id } });
      result = await processWarrantyTurn({ company, convo, newMsg: message, photoStepDone, portalHomeowner });
    } finally {
      // Before the response: a serverless function can be frozen once it has replied.
      await releaseTurn(convo.id, lease).catch((err) => console.error("[Warranty chat] Could not release the turn:", err.message));
    }

    return res.json({
      conversationId: convo.id,
      reply: result.reply,
      phase: result.phase,
      // Choices for this turn, for the client to render as buttons. Empty on
      // turns that ask an open question.
      options: Array.isArray(result.options) ? result.options : [],
      // Present on the turn the agent asks for photos; the client shows the card.
      photoRequest: result.photoRequest || null,
    });
  } catch (err) {
    console.error("Error in warranty chat:", err);
    res.status(500).json({ error: "Internal server error" });
  }
}




async function photoConversation(req) {
  const conversationId = req.body?.conversationId || req.query?.conversationId || null;
  const actor = resolveActor(req);
  const companyId = actor.companyId || req.query?.companyId || null;
  if (!conversationId || !companyId) return null;
  const convo = await prisma.warrantyConversation.findUnique({ where: { id: String(conversationId) } });
  if (!convo || convo.companyId !== companyId || convo.ticketId || isStale(convo)) return null;
  if (!mayContinue(convo, actor.homeownerId)) return null;
  return convo;
}

async function uploadPhotos(req, res) {
  try {
    const convo = await photoConversation(req);
    if (!convo) return res.status(404).json({ error: "This conversation can no longer take photos." });
    const files = req.files || [];
    if (!files.length) return res.status(400).json({ error: "No photos provided" });
    const photos = await addConversationPhotos(convo, files);
    return res.status(201).json({ photos, max: MAX_PHOTOS_PER_CLAIM });
  } catch (err) {
    if (err instanceof UploadRejected || err?.status) {
      return res.status(err.status || 400).json({ error: err.message });
    }
    console.error("[Warranty chat] Photo upload failed:", err);
    return res.status(500).json({ error: "Could not upload the photos" });
  }
}

async function deletePhoto(req, res) {
  try {
    const convo = await photoConversation(req);
    if (!convo) return res.status(404).json({ error: "This conversation can no longer change photos." });
    const removed = await removeConversationPhoto(convo, req.params.photoId);
    if (!removed) return res.status(404).json({ error: "Photo not found" });
    return res.json({ photos: await listConversationPhotos(convo.id) });
  } catch (err) {
    console.error("[Warranty chat] Photo delete failed:", err);
    return res.status(500).json({ error: "Could not remove the photo" });
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: MAX_PHOTOS_PER_CLAIM },
});
const photoFiles = handleUploadErrors(upload.array("photos", MAX_PHOTOS_PER_CLAIM));

export const publicWarrantyChatRouter = Router();
publicWarrantyChatRouter.post("/photos", photoFiles, uploadPhotos);
publicWarrantyChatRouter.delete("/photos/:photoId", deletePhoto);
publicWarrantyChatRouter.post("/", postMessage);

const router = Router();

router.post("/", postMessage);
router.post("/photos", photoFiles, uploadPhotos);
router.delete("/photos/:photoId", deletePhoto);

export default router;
