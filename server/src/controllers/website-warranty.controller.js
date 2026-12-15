import { createHmac, timingSafeEqual } from "node:crypto";
import { processWarrantyTurn, visitorHome } from "../lib/warranty-orchestrator.js";
import { MAX_PHOTOS_PER_CLAIM } from "../services/warranty-photos.service.js";
import prisma from "../lib/prisma.js";
import { VISITOR_HELP_KEY } from "../prompts/index.js";

// The website's Warranty Agent: the real warranty flow, with every visitor
// treated as a homeowner. Nothing is stored: the conversation travels in a
// signed token the browser sends back with each message, and photos never
// leave the browser.
const COMPANY = { id: null, name: "AI for Homebuilders", phone: null, email: null };
const IDLE_MS = 30 * 60 * 1000;
const MAX_ENTRIES = 60;
const PHASES = new Set(["INTAKE", "IDENTIFY", "DIAGNOSE", "RESOLVE"]);

// Signed so a visitor cannot edit the state that goes into the system prompt.
const sign = (body) => createHmac("sha256", process.env.WEBSITE_B2B_INTAKE_SECRET).update(body).digest("base64url");

export function sealState(state) {
  const body = Buffer.from(JSON.stringify(state)).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function openState(token, now = Date.now()) {
  const [body, sig] = String(token || "").split(".");
  if (!body || !sig) return null;
  const given = Buffer.from(sig);
  const expected = Buffer.from(sign(body));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const state = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!PHASES.has(state.phase) || !Array.isArray(state.transcript) || now - state.at > IDLE_MS) return null;
    return state;
  } catch {
    return null;
  }
}

// The visitor's home is on file from the start, so the agent never asks who they are.
function newVisitorState() {
  const home = visitorHome();
  const daysRemaining = Math.round((new Date(home.coverageTerm) - Date.now()) / 86_400_000);
  return {
    phase: "INTAKE",
    transcript: [],
    issueState: { visitorHome: home, coverage: { status: "VALID", endDate: home.coverageTerm, daysRemaining } },
    propertyId: home.id,
    ticketId: null,
  };
}

export async function websiteWarranty(req, res) {
  const { message, state: token, photoStepDone, photoCount } = req.body || {};
  if (typeof message !== "string" || !message.trim() || message.length > 2000) {
    return res.status(400).json({ message: "Please type a message under 2,000 characters." });
  }

  const opened = openState(token);
  // A token that no longer opens (idle too long, or altered): the browser must
  // clear the old messages, or they stay on screen while the agent forgot them.
  if (token && !opened) {
    return res.status(400).json({ message: "This conversation timed out. Please start again with your question.", restart: true });
  }
  const state = opened || newVisitorState();
  if (state.transcript.length >= MAX_ENTRIES) {
    return res.status(400).json({ message: "This conversation has reached its limit. Please start a new one.", restart: true });
  }

  try {
    // Edited in Prompt Lab → Website Agent; the built-in text when none is saved.
    // A database hiccup falls back to the built-in text rather than failing the turn.
    const saved = await prisma.platformSetting.findUnique({ where: { key: VISITOR_HELP_KEY } }).catch(() => null);
    const help = saved?.value?.prompt || null;
    const result = await processWarrantyTurn({
      company: COMPANY,
      convo: { id: null, homeownerId: null, status: "ACTIVE", ...state },
      newMsg: message.trim(),
      photoStepDone: photoStepDone === true,
      visitor: { help, photoCount: Math.min(Math.max(Number(photoCount) || 0, 0), MAX_PHOTOS_PER_CLAIM) },
    });

    return res.json({
      reply: result.reply,
      options: Array.isArray(result.options) ? result.options : [],
      photoRequest: result.photoRequest || null,
      state: sealState({
        phase: result.phase,
        transcript: result.transcript,
        issueState: result.issueState,
        propertyId: result.propertyId || null,
        ticketId: result.ticketId || null,
        at: Date.now(),
      }),
    });
  } catch (err) {
    console.error("[Website warranty] Turn failed:", err);
    return res.status(503).json({ message: "I'm having trouble connecting right now. Please try again in a moment." });
  }
}
