import crypto from "node:crypto";
import prisma from "./prisma.js";
import { MailService } from "../services/mail-service.js";
import { Templates } from "../services/templates.js";

const TTL_MS = 10 * 60 * 1000;
const MAX_TRIES = 5;
export const MAX_CODES_PER_CHAT = 3;
const MAX_CHATS_PER_HOUR = 5;
const CODE_RE = /(?<!\d[\s-]?)(\d{3})[\s-]?(\d{3})(?![\s-]?\d)/;

const mac = (chatId, code) =>
  crypto.createHmac("sha256", process.env.SESSION_SECRET || "").update(`warranty-code:${chatId}:${code}`).digest();

/** Emails a one-time code if the address is on a warranty file. The chat says the same either way. */
export async function sendCode({ company, chatId, email, issueState }) {
  const to = email.toLowerCase();
  issueState.verify = { email: to, tries: 0, exp: Date.now() + TTL_MS };
  try {
    const home = await prisma.property.findFirst({
      where: { companyId: company.id, homeowner: { email: { equals: to, mode: "insensitive" } } },
    });
    if (!home || (issueState.codesSent || 0) >= MAX_CODES_PER_CHAT) return;
    const chats = await prisma.warrantyConversation.count({
      where: {
        companyId: company.id,
        id: { not: chatId },
        updatedAt: { gte: new Date(Date.now() - 60 * 60 * 1000) },
        issueState: { path: ["codeSentTo"], equals: to },
      },
    });
    if (chats >= MAX_CHATS_PER_HOUR) return console.warn("[Warranty Verify] Hourly code limit reached for one address.");

    const code = String(crypto.randomInt(100000, 1000000));
    issueState.verify.mac = mac(chatId, code).toString("hex");
    issueState.codeSentTo = to;
    issueState.codesSent = (issueState.codesSent || 0) + 1;
    const sent = await MailService.sendEmail({
      to,
      subject: `Your ${company.name} warranty chat code`,
      html: Templates.getWarrantyCodeEmail(code, company.name),
      fromName: company.name,
      companyId: company.id,
      source: "warranty-code",
      noReply: true,
    });
    if (!sent.success) console.error("[Warranty Verify] Code not delivered:", sent.error);
  } catch (err) {
    console.error("[Warranty Verify] Could not send a code:", err.message);
  }
}

/** "ok", "wrong" or "expired"; null when no code is expected or none was typed. */
export function checkCode({ chatId, issueState, text }) {
  const typed = String(text || "").match(CODE_RE);
  const { verify } = issueState;
  if (!verify || !typed) return null;
  if (Date.now() > verify.exp || verify.tries >= MAX_TRIES) return "expired";
  issueState.verify = { ...verify, tries: verify.tries + 1 };
  if (!verify.mac) return "wrong";
  return crypto.timingSafeEqual(mac(chatId, typed[1] + typed[2]), Buffer.from(verify.mac, "hex")) ? "ok" : "wrong";
}
