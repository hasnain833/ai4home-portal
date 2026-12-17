import prisma from "../lib/prisma.js";
import { formatSmsError } from "../services/sms.service.js";
import { endB2BJourney, exitB2BEnrollments, notifySuperAdmin } from "../lib/b2b.js";
import { escapeHtml } from "../lib/utils.js";
import { ComplianceService } from "../services/compliance-service.js";

// Brevo transactional events -> the MessageUsage column they stamp. Unlisted
// events are ignored: proxy_open is Apple Mail pre-loading the pixel (not a real
// open), and a soft bounce or deferral is still retried by Brevo.
const BREVO_FIELDS = {
  delivered: "deliveredAt",
  opened: "openedAt",
  unique_opened: "openedAt",
  click: "clickedAt",
  hard_bounce: "failedAt",
  blocked: "failedAt",
  invalid_email: "failedAt",
  error: "failedAt",
};

const TELNYX_FIELDS = {
  delivered: "deliveredAt",
  delivery_failed: "failedAt",
  sending_failed: "failedAt",
};

// First occurrence wins, so a repeat open or click never moves the timestamp.
async function stamp(providerMessageId, field, at) {
  if (!providerMessageId || !field) return 0;
  const { count } = await prisma.messageUsage.updateMany({
    where: { providerMessageId, [field]: null },
    data: { [field]: at },
  });
  // A click with images blocked never fires the pixel; count it as opened too
  // so the funnel never shows more clicks than opens.
  if (field === "clickedAt") {
    await prisma.messageUsage.updateMany({
      where: { providerMessageId, openedAt: null },
      data: { openedAt: at },
    });
  }
  return count;
}

export function brevoEventToStamp(evt) {
  const field = BREVO_FIELDS[evt?.event];
  const key = evt?.["X-Mailin-custom"] || null;
  const seconds = Number(evt?.ts_event || evt?.ts);
  const at = Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000) : new Date();
  return field && key ? { key, field, at } : null;
}

// A provider-reported failure arrives after the campaign moved on; show it on the enrollment.
async function flagB2BDeliveryFailure(providerMessageId, describe) {
  const usage = await prisma.messageUsage.findFirst({
    where: { providerMessageId, source: "b2b-campaign", outcome: "sent" },
    select: { leadId: true, campaignId: true, stepId: true },
  });
  if (!usage?.leadId || !usage?.campaignId) return;
  await prisma.b2BEnrollment.updateMany({
    where: { leadId: usage.leadId, campaignId: usage.campaignId },
    data: { failedCount: { increment: 1 }, lastError: describe(usage.stepId || "").slice(0, 1000) },
  });
}

const PERMANENT_EMAIL_FAILURES = new Set(["hard_bounce", "invalid_email", "blocked"]);

/**
 * Repeatedly mailing a dead address hurts delivery for every other lead. Stop scheduled email and
 * tell staff. It isn't recorded as an unsubscribe: the person never asked for that.
 */
async function stopEmailingBadAddress(providerMessageId, evt) {
  const usage = await prisma.messageUsage.findFirst({
    where: { providerMessageId, source: { in: ["b2b-campaign", "b2b-agent", "b2b-meeting"] }, outcome: "sent" },
    select: { leadId: true },
  });
  const lead = usage?.leadId ? await prisma.b2BLead.findUnique({ where: { id: usage.leadId } }) : null;
  if (!lead) return;
  await exitB2BEnrollments(lead.id, "BOUNCED");
  await endB2BJourney(lead.id);
  await notifySuperAdmin(
    `B2B email bounced: ${lead.companyName}`,
    `<p>Email to ${escapeHtml(lead.email)} (${escapeHtml(lead.companyName)}) failed permanently (${escapeHtml(evt.event)}), so its scheduled messages have stopped. Correct the address to contact this lead again.</p>`,
  );
}

const SUPPRESSING = new Set(["BOUNCED", "COMPLAINED", "UNSUBSCRIBED"]);

/**
 * A builder lead's spam complaint, Brevo unsubscribe or hard bounce suppresses the address and
 * opts the lead out (announcement counts move too). The company comes from the metered send.
 * Runs once per event: on the first stamp, or always for the suppressing events, which have
 * no stamp column (suppressing twice is harmless).
 */
async function applyLeadEmailEvent(evt, stamped) {
  const category = ComplianceService.mapEventCategory(evt?.event);
  const key = evt?.["X-Mailin-custom"];
  if (!key || !evt?.email || !category || category === "IGNORE") return;
  if (!stamped && !SUPPRESSING.has(category)) return;
  const usage = await prisma.messageUsage.findFirst({ where: { providerMessageId: key }, select: { companyId: true } });
  if (!usage?.companyId) return;
  await ComplianceService.handleMessageEvent({
    companyId: usage.companyId,
    channel: "EMAIL",
    provider: "Brevo",
    contact: evt.email,
    rawEventType: evt.event,
    errorCode: evt.reason || null,
    metadata: { tag: evt.tag || (Array.isArray(evt.tags) ? evt.tags[0] : null) },
  });
}

export const processBrevoEmailEvents = async (req, res) => {
  try {
    const events = Array.isArray(req.body) ? req.body : [req.body];
    for (const evt of events) {
      const s = brevoEventToStamp(evt);
      const count = s ? await stamp(s.key, s.field, s.at) : 0;
      await applyLeadEmailEvent(evt, count);
      if (count && s.field === "failedAt") {
        await flagB2BDeliveryFailure(s.key, (stepId) => `Email ${stepId} not delivered (${evt.event})${evt.reason ? `: ${evt.reason}` : ""}`);
        if (PERMANENT_EMAIL_FAILURES.has(evt.event)) await stopEmailingBadAddress(s.key, evt);
      }
    }
  } catch (error) {
    console.error("[Brevo Events] Failed to record email event:", error.message);
  }
  // Always 200: a non-2xx makes Brevo retry, and a bad row will not fix itself.
  return res.status(200).json({ received: true });
};

export async function recordTelnyxStatus(payload) {
  const field = TELNYX_FIELDS[payload?.to?.[0]?.status];
  const at = payload?.completed_at ? new Date(payload.completed_at) : new Date();
  if (!Number.isFinite(at.getTime())) return 0;
  const count = await stamp(payload?.id, field, at);
  if (count && field === "failedAt") {
    await flagB2BDeliveryFailure(payload.id, (stepId) => `SMS ${stepId} delivery failed: ${formatSmsError(payload.errors)}. Telnyx message: ${payload.id}`);
  }
  return count;
}
