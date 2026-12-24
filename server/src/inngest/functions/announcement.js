import { randomUUID } from "node:crypto";
import { inngest } from "../../lib/inngest.js";
import prisma from "../../lib/prisma.js";
import { MailService, mailShouldPark } from "../../services/mail-service.js";
import { sendSms, smsSent, smsShouldPark, smsConversationHold } from "../../services/sms.service.js";
import { ComplianceService } from "../../services/compliance-service.js";
import { getSenderIdentity } from "../../lib/messaging-config.js";
import { buildPrismaWhereClause } from "../../controllers/segments.controller.js";
import { htmlToText, looksLikeHtml } from "../../lib/sanitize-html.js";
import { withActiveLeadFilter } from "../../lib/lead-audience.js";
import { deadLetter, deadLetterJob } from "../../lib/dead-letter.js";
import { renderMergeFields, leadMergeVars, safeUrl, leadUnsubscribeUrl } from "../../lib/utils.js";
import { Templates } from "../../services/templates.js";
import { companyHasFeature } from "../../lib/features.js";

const CHUNK_SIZE = 50;
// Texts held by quiet hours or another sender's conversation are retried this many times, then skipped.
const MAX_HOLD_ROUNDS = 30;
// Over the plan's daily limit: try again just after midnight UTC.
const nextUtcDay = () => new Date(new Date().setUTCHours(24, 5, 0, 0)).toISOString();
// Out of credits: look again in 6 hours, so a top-up resumes the send.
const creditRetry = () => new Date(Date.now() + 6 * 3_600_000).toISOString();

function channelsFor(channel) {
  const c = (channel || "EMAIL").toUpperCase();
  return { email: c === "EMAIL" || c === "BOTH", sms: c === "SMS" || c === "BOTH" };
}
export async function resolveAnnouncementAudience(announcement) {
  const { email: wantEmail, sms: wantSms } = channelsFor(announcement.channel);

  const contactOr = [];
  if (wantEmail) contactOr.push({ email: { not: null } });
  if (wantSms) contactOr.push({ phone: { not: null } });

  let where = { companyId: announcement.companyId };

  if (announcement.audienceType === "SEGMENT") {
    const segment = announcement.segmentId && await prisma.leadSegment.findFirst({
      where: { id: announcement.segmentId, companyId: announcement.companyId },
    });
    // A deleted segment means nobody, never "everyone": sending to every lead was not what was chosen.
    if (!segment) {
      console.warn(`[Announcement] ${announcement.id}: segment ${announcement.segmentId} not found, no one sent.`);
      return [];
    }
    where = { ...buildPrismaWhereClause(segment.filters, announcement.companyId) };
  }

  where = withActiveLeadFilter(where);

  const andParts = [...(where.AND || [])];
  if (contactOr.length) andParts.push({ OR: contactOr });
  const geo = announcement.geoFilter || {};
  const geoOr = [];
  if (Array.isArray(geo.states) && geo.states.length) geoOr.push({ state: { in: geo.states } });
  if (Array.isArray(geo.cities) && geo.cities.length) geoOr.push({ city: { in: geo.cities } });
  if (Array.isArray(geo.zips) && geo.zips.length) geoOr.push({ zipCode: { in: geo.zips } });
  if (geoOr.length) andParts.push({ OR: geoOr });

  if (andParts.length) where.AND = andParts;

  return prisma.lead.findMany({
    where,
    include: { company: true },
    orderBy: { createdAt: "asc" },
  });
}

// NFR-S-008: `html` escapes the substituted lead values (not the template — the
// tenant's own body may legitimately contain markup).
function renderText(templateText, lead, html = false) {
  return renderMergeFields(templateText, leadMergeVars(lead), { html });
}

function buildEmailHtml(announcement, lead, body) {
  const ctaHref = safeUrl(announcement.ctaLink);
  const bodyHtml = looksLikeHtml(body) ? body : body.replace(/\n/g, "<br />");
  return Templates.getAnnouncementEmail(bodyHtml, ctaHref, {
    companyName: lead.companyName || "Warranty Care Portal",
    phone: lead.companyPhone,
    email: lead.companyEmail,
    address: lead.companyAddress,
    unsubscribeUrl: leadUnsubscribeUrl(lead.id),
  });
}

// Has this announcement already been sent to this lead on this channel? A retried chunk
// must not send twice. Each send is metered with campaignId = the announcement id.
async function alreadySent(leadId, announcementId, channel) {
  const row = await prisma.messageUsage.findFirst({
    where: { leadId, campaignId: announcementId, channel, outcome: "sent" },
    select: { id: true },
  });
  return Boolean(row);
}

// Sends one announcement text. Returns "sent", "failed" or "skipped", or { heldUntil } in
// quiet hours, or when another sender is in a conversation with this phone on the shared number
// (same lock as nurture).
async function sendAnnouncementSms(announcement, lead, tag) {
  if (await alreadySent(lead.id, announcement.id, "SMS")) return "skipped";
  const compliance = await ComplianceService.validateOutboundMessage(lead.id, "SMS", { marketing: true });
  if (compliance.resumeAt) return { heldUntil: compliance.resumeAt };
  if (!compliance.allowed) return "skipped";

  const until = await smsConversationHold(lead.phone, announcement.companyId);
  if (until) return { heldUntil: until.toISOString() };

  // SMS is plain text — flatten any rich-text HTML from the editor.
  const rendered = renderText(announcement.body, lead);
  const base = looksLikeHtml(rendered) ? htmlToText(rendered) : rendered;
  const withCta = announcement.ctaLink ? `${base} ${announcement.ctaLink}` : base;
  const smsBody = ComplianceService.addSmsOptOutSuffix(withCta);
  const smsResult = await sendSms({ to: lead.phone, body: smsBody, tag, companyId: announcement.companyId, source: "announcement", track: { leadId: lead.id, campaignId: announcement.id } });
  if (smsResult.dailyLimit) return { heldUntil: nextUtcDay() };
  if (smsResult.creditsExhausted) return { heldUntil: creditRetry() };
  if (smsSent(smsResult)) return "sent";
  if (smsShouldPark(smsResult)) {
    await deadLetter({
      companyId: announcement.companyId,
      source: "ANNOUNCEMENT",
      channel: "SMS",
      leadId: lead.id,
      refId: announcement.id,
      payload: { to: lead.phone, body: smsBody },
      error: smsResult.error || "Unknown error",
    });
    return "failed";
  }
  return "skipped";
}

// Sends one announcement email. Returns "sent", "failed" or "skipped", or { heldUntil } over the daily limit.
async function sendAnnouncementEmail(announcement, lead, tag, replyTo) {
  if (await alreadySent(lead.id, announcement.id, "EMAIL")) return "skipped";
  const compliance = await ComplianceService.validateOutboundMessage(lead.id, "EMAIL");
  if (!compliance.allowed) return "skipped";
  const subject = renderText(announcement.subject, lead) || announcement.title;
  const finalHtml = buildEmailHtml(announcement, lead, renderText(announcement.body, lead, true));
  // Brevo echoes X-Mailin-custom on every event: a spam report or unsubscribe finds this send.
  const trackId = randomUUID();
  const result = await MailService.sendEmail({
    to: lead.email,
    subject,
    html: finalHtml,
    fromName: lead.companyName || undefined,
    replyTo,
    companyId: announcement.companyId,
    source: "announcement",
    track: { leadId: lead.id, campaignId: announcement.id, providerMessageId: trackId },
    headers: { "X-Mailin-Tag": tag, "X-Mailin-custom": trackId },
  });
  if (result.success) return "sent";
  if (result.outcome === "daily_limit") return { heldUntil: nextUtcDay() };
  if (result.outcome === "credits_exhausted") return { heldUntil: creditRetry() };
  if (!mailShouldPark(result)) return "skipped";
  await deadLetter({
    companyId: announcement.companyId,
    source: "ANNOUNCEMENT",
    channel: "EMAIL",
    leadId: lead.id,
    refId: announcement.id,
    payload: { to: lead.email, subject, html: finalHtml, fromName: lead.companyName || null },
    error: result.error,
  });
  return "failed";
}

export const sendAnnouncement = inngest.createFunction(
  {
    id: "send-announcement",
    // Fair-share the fan-out per tenant and throttle to a provider-friendly rate.
    concurrency: [{ key: "event.data.companyId", limit: 3 }],
    throttle: { key: "event.data.companyId", limit: 200, period: "1m" },
    onFailure: async ({ event, error }) =>
      deadLetterJob({ functionId: "send-announcement", event, error }),
    // SW-ANN-003: scheduled sends are cancelable until the batch pipeline starts.
    cancelOn: [{ event: "announcement.cancel", match: "data.announcementId" }],
    triggers: [{ event: "announcement.send" }],
  },
  async ({ event, step }) => {
    const { announcementId } = event.data;

    const announcement = await step.run("load-announcement", async () => {
      return prisma.announcement.findUnique({ where: { id: announcementId } });
    });

    if (!announcement) return { status: "skipped", reason: "Announcement not found" };
    if (["Sent", "Sending", "Cancelled"].includes(announcement.status)) {
      return { status: "skipped", reason: `Announcement already ${announcement.status}` };
    }

    // SW-ANN-003: hold scheduled sends until their time. cancelOn interrupts this sleep.
    if (announcement.scheduledAt && new Date(announcement.scheduledAt).getTime() > Date.now()) {
      await step.sleepUntil("wait-until-scheduled", new Date(announcement.scheduledAt));
    }

    // Switched off for this builder: leave the announcement unsent (it can be sent again once switched on).
    const featureOn = await step.run("feature-check", () => companyHasFeature(announcement.companyId, "sales.announcements"));
    if (!featureOn) return { status: "skipped", reason: "Announcements are not switched on for this company" };
    const wants = channelsFor(announcement.channel);

    const audience = await step.run("snapshot-audience", async () => {
      const leads = await resolveAnnouncementAudience(announcement);
      await prisma.announcement.update({
        where: { id: announcementId },
        data: { status: "Sending", audienceCount: leads.length },
      });
      return leads.map((l) => ({
        id: l.id,
        firstName: l.firstName,
        lastName: l.lastName,
        email: l.email,
        phone: l.phone,
        companyId: l.companyId,
        companyName: l.company?.name || null,
        companyPhone: l.company?.phone || null,
        companyEmail: l.company?.email || null,
        companyAddress: l.company?.address || null,
      }));
    });

    const { replyTo } = await getSenderIdentity(announcement.companyId);
    const tag = `ann_${announcementId}`;

    const totals = { sent: 0, failed: 0, skipped: 0 };
    let waiting = [];
    for (let i = 0; i < audience.length; i += CHUNK_SIZE) {
      const chunk = audience.slice(i, i + CHUNK_SIZE);
      const chunkResult = await step.run(`send-chunk-${i}`, async () => {
        let sent = 0;
        let failed = 0;
        let skipped = 0;
        const held = [];

        for (const lead of chunk) {
          // ── EMAIL ──────────────────────────────────────────────────────────
          if (wants.email && lead.email) {
            const outcome = await sendAnnouncementEmail(announcement, lead, tag, replyTo);
            if (outcome.heldUntil) held.push({ lead, until: outcome.heldUntil, channel: "EMAIL" });
            else if (outcome === "sent") sent += 1;
            else if (outcome === "failed") failed += 1;
            else skipped += 1;
          }

          if (wants.sms && lead.phone) {
            const outcome = await sendAnnouncementSms(announcement, lead, tag);
            if (outcome.heldUntil) held.push({ lead, until: outcome.heldUntil, channel: "SMS" });
            else if (outcome === "sent") sent += 1;
            else if (outcome === "failed") failed += 1;
            else skipped += 1;
          }
        }

        return { sent, failed, skipped, held };
      });

      totals.sent += chunkResult.sent;
      totals.failed += chunkResult.failed;
      totals.skipped += chunkResult.skipped;
      waiting.push(...chunkResult.held);
    }

    // Held by quiet hours, another sender's conversation, the daily limit or no credits: wait until the last hold ends, then try again.
    for (let round = 0; waiting.length && round < MAX_HOLD_ROUNDS; round++) {
      const until = new Date(Math.max(...waiting.map((h) => Date.parse(h.until))));
      await step.sleepUntil(`wait-for-sms-hold-${round}`, until);
      const retry = await step.run(`send-held-sms-${round}`, async () => {
        const result = { sent: 0, failed: 0, skipped: 0, held: [] };
        for (const { lead, channel } of waiting) {
          const outcome = channel === "EMAIL" ? await sendAnnouncementEmail(announcement, lead, tag, replyTo) : await sendAnnouncementSms(announcement, lead, tag);
          if (outcome.heldUntil) result.held.push({ lead, until: outcome.heldUntil, channel });
          else result[outcome] += 1;
        }
        return result;
      });
      totals.sent += retry.sent;
      totals.failed += retry.failed;
      totals.skipped += retry.skipped;
      waiting = retry.held;
    }
    // Still held after the last round: not sent, counted as skipped.
    totals.skipped += waiting.length;

    await step.run("finalize", async () => {
      await prisma.announcement.update({
        where: { id: announcementId },
        data: {
          status: "Sent",
          sentAt: new Date(),
          sentCount: totals.sent,
          failedCount: totals.failed,
          skippedCount: totals.skipped,
        },
      });
    });

    return { status: "sent", ...totals };
  }
);
