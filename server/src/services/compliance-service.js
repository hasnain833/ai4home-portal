import prisma from "../lib/prisma.js";
import { getLeadTimezone, resolveLeadTimezone, sendHoursFor } from "../lib/timezone.js";
import { toE164 } from "./sms.service.js";
import { setB2BSmsOptOut } from "../lib/b2b.js";
import { Templates } from "./templates.js";

const QUARTER_HOUR_MS = 15 * 60 * 1000;

const COMPLAINT_RATE_WINDOW_HOURS = 24;
const COMPLAINT_RATE_THRESHOLD = 0.001;
const COMPLAINT_RATE_MIN_VOLUME = 100;
const BOUNCE_RATE_THRESHOLD = 0.05;

export class ComplianceService {

  static checkSendingHours(timeZone, startHour = 8, endHour = 21, at = new Date()) {
    try {
      const formatter = new Intl.DateTimeFormat("en-US", {
        timeZone,
        hour: "numeric",
        hour12: false,
      });
      const hour = parseInt(formatter.format(at), 10) % 24;
      const start = Math.min(24, Math.max(0, startHour));
      const end = Math.min(24, Math.max(0, endHour));
      return start <= end ? hour >= start && hour < end : hour >= start || hour < end;
    } catch (error) {
      console.error(
        `[Compliance Service] Timezone check failed for ${timeZone}:`,
        error
      );
      return true;
    }
  }

  /**
   * The hours a text to this lead must fall in (every window must hold). A marketing text always keeps
   * to 8am-9pm on the lead's own clock (TCPA), narrower when their location is unknown; the
   * company's own quiet hours can only narrow that. Replies and appointment messages follow
   * only the company's setting.
   */
  static smsWindows(lead, marketing) {
    const { company } = lead;
    const windows = [];
    if (marketing) {
      const { timezone, known } = resolveLeadTimezone(lead.state, lead.phone);
      const hours = sendHoursFor(known);
      windows.push({ tz: timezone, start: parseInt(hours.start, 10), end: parseInt(hours.end, 10) });
    }
    if (company.smsQuietHoursEnabled !== false) {
      windows.push({
        tz: company.quietHoursTimezone || getLeadTimezone(lead.state, lead.phone),
        start: company.quietHoursStart ?? 8,
        end: company.quietHoursEnd ?? 21,
      });
    }
    return windows;
  }

  /** The first quarter hour, from `from` on, that is inside every window. Null when there is none in two days. */
  static nextSendTime(windows, from = new Date()) {
    const first = Math.ceil(from.getTime() / QUARTER_HOUR_MS) * QUARTER_HOUR_MS;
    for (let i = 0; i < 2 * 24 * 4; i++) {
      const at = new Date(first + i * QUARTER_HOUR_MS);
      if (windows.every((w) => this.checkSendingHours(w.tz, w.start, w.end, at))) return at;
    }
    return null;
  }

  /**
   * May this message go out now? Pass `marketing: true` for nurture, announcement and automation texts.
   * A text stopped by quiet hours also returns `resumeAt` (ISO), the next time it may go out.
   */
  static async validateOutboundMessage(leadId, channel, { marketing = false } = {}) {
    const lead = await prisma.lead.findUnique({
      where: { id: leadId },
      include: { company: true },
    });

    if (!lead) {
      return { allowed: false, reason: "Lead not found" };
    }

    const { company } = lead;
    const value = channel === "EMAIL" ? lead.email : lead.phone;

    if (!value) {
      return {
        allowed: false,
        reason: `Lead lacks contact details for channel ${channel}`,
      };
    }
    if (channel === "SMS" && !toE164(value)) {
      return { allowed: false, reason: "SMS skipped: not a +1 number" };
    }

    const normalizedValue =
      channel === "EMAIL"
        ? value.trim().toLowerCase()
        : value.replace(/\D/g, "");

    // 1. Check suppression list
    const suppressed = await prisma.suppressionList.findFirst({
      where: {
        // A null companyId is a platform-wide opt-out, recorded when a STOP
        // arrives on the shared sending number with no tenant attached.
        OR: [{ companyId: lead.companyId }, { companyId: null }],
        value: {
          equals: normalizedValue,
          mode: "insensitive",
        },
      },
    });

    if (suppressed) {
      return {
        allowed: false,
        reason: `Contact is on the suppression list (Reason: ${suppressed.reason})`,
      };
    }

    // 2. Check consent flags
    if (company.complianceOptInRequired) {
      if (channel === "SMS" && !lead.smsOptIn) {
        return {
          allowed: false,
          reason: "Explicit SMS consent is required and not granted",
        };
      }
      if (channel === "EMAIL" && lead.emailOptIn === false) {
        return {
          allowed: false,
          reason: "Explicit email consent was revoked (Opt-out)",
        };
      }
    } else {
      if (channel === "SMS" && lead.smsOptIn === false) {
        return { allowed: false, reason: "SMS communications are opted out" };
      }
      if (channel === "EMAIL" && lead.emailOptIn === false) {
        return { allowed: false, reason: "Email communications are opted out" };
      }
    }

    if (channel === "SMS") {
      const windows = this.smsWindows(lead, marketing);
      const closed = windows.find((w) => !this.checkSendingHours(w.tz, w.start, w.end));
      if (closed) {
        const resumeAt = this.nextSendTime(windows);
        if (!resumeAt) {
          return { allowed: false, reason: "The company's SMS hours never overlap the hours this contact may be texted" };
        }
        const fmt = (h) => `${String(h % 24).padStart(2, "0")}:00`;
        return {
          allowed: false,
          reason: `Quiet Hours active in timezone (${closed.tz}). Sending allowed between ${fmt(closed.start)} and ${fmt(closed.end)}.`,
          resumeAt: resumeAt.toISOString(),
        };
      }
    }

    return { allowed: true };
  }

  static async handleInboundKeyword(companyId, senderContact, messageText, channel) {
    // "Stop.", "STOP!", "stop please", "opt-out" and "stop all" all count: carriers treat them as opt-outs.
    const text = String(messageText || "").toUpperCase().replace(/[^A-Z ]/g, "").replace(/\bPLEASE\b/g, "").replace(/\s+/g, "");
    const isSms = channel === "SMS";

    const stopKeywords = ["STOP", "STOPALL", "UNSUBSCRIBE", "QUIT", "CANCEL", "END", "OPTOUT", "REVOKE"];
    // No "YES": it is an ordinary answer ("Does Tuesday work?"), not consent.
    const startKeywords = ["START", "UNSTOP", "RESUBSCRIBE"];
    const helpKeywords = ["HELP", "INFO"];

    const normalizedContact = isSms
      ? senderContact.replace(/\D/g, "")
      : senderContact.trim().toLowerCase();

    const leads = await prisma.lead.findMany({
      where: {
        ...(companyId ? { companyId } : {}),
        OR: [
          { email: normalizedContact },
          { phone: { contains: normalizedContact.slice(-10) } }, // match last 10 digits
        ],
      },
    });

    const isComplianceKeyword =
      stopKeywords.includes(text) || startKeywords.includes(text) || helpKeywords.includes(text);
    if (leads.length === 0 && !isComplianceKeyword) {
      return { isComplianceAction: false };
    }

    if (stopKeywords.includes(text)) {
      // 1. Opt-out
      for (const lead of leads) {
        // Never opted in: nothing to revoke, and no STOP stamp for START to
        // read later as consent this lead once gave.
        if (isSms && !lead.smsOptIn) continue;
        await prisma.lead.update({
          where: { id: lead.id },
          data: {
            smsOptIn: isSms ? false : lead.smsOptIn,
            emailOptIn: !isSms ? false : lead.emailOptIn,
            consentSource: isSms
              ? "SMS STOP Keyword"
              : "Email Unsubscribe Request",
            consentTimestamp: new Date(),
          },
        });
      }

      // Add to suppression list
      if (companyId) {
        await prisma.suppressionList.upsert({
          where: { companyId_value: { companyId, value: normalizedContact } },
          create: { companyId, value: normalizedContact, reason: "UNSUBSCRIBE" },
          update: { reason: "UNSUBSCRIBE" },
        });
      } else {
        const existing = await prisma.suppressionList.findFirst({
          where: { companyId: null, value: normalizedContact },
        });
        if (!existing) {
          await prisma.suppressionList.create({
            data: { companyId: null, value: normalizedContact, reason: "UNSUBSCRIBE" },
          });
        }
      }
      // A STOP to one builder never touches AI4Home's B2B texts (SRS SMS-08); only the shared number's does.
      if (isSms && !companyId) await setB2BSmsOptOut(normalizedContact, true);

      return {
        isComplianceAction: true,
        replyText: isSms
          ? "You have successfully been unsubscribed. You will receive no further SMS alerts from this number. Reply START to resubscribe."
          : "You have been unsubscribed from all marketing emails.",
      };
    }

    if (startKeywords.includes(text) && isSms) {
      for (const lead of leads) {
        if (lead.consentSource !== "SMS STOP Keyword") continue;
        await prisma.lead.update({
          where: { id: lead.id },
          data: {
            smsOptIn: true,
            consentSource: "SMS START Keyword",
            consentTimestamp: new Date(),
          },
        });
      }

      await prisma.suppressionList
        .deleteMany({
          where: {
            value: normalizedContact,
            OR: companyId ? [{ companyId }, { companyId: null }] : [{ companyId: null }],
          },
        })
        .catch(() => {});
      if (!companyId) await setB2BSmsOptOut(normalizedContact, false);

      return {
        isComplianceAction: true,
        replyText:
          "You have successfully resubscribed to SMS alerts. Standard message & data rates may apply. Reply STOP to opt out.",
      };
    }

    if (helpKeywords.includes(text) && isSms) {
      return {
        isComplianceAction: true,
        replyText:
          "Aiforhomebuilder Marketing Hub: For client assistance, reply to this thread. Msg & data rates may apply. Reply STOP to cancel.",
      };
    }

    return { isComplianceAction: false };
  }

  static addSmsOptOutSuffix(body) {
    const suffix = " Reply STOP to opt out.";
    if (body.toLowerCase().includes("reply stop")) {
      return body;
    }
    return `${body}${suffix}`;
  }

  static normalizeContact(channel, value) {
    if (!value) return "";
    return channel === "EMAIL"
      ? value.trim().toLowerCase()
      : value.replace(/\D/g, "");
  }

  static async checkSuppression(companyId, channel, value) {
    const normalizedValue = this.normalizeContact(channel, value);
    if (!companyId || !normalizedValue) return { suppressed: false };

    const scope = [{ companyId }, { companyId: null }];
    const match =
      channel === "EMAIL"
        ? await prisma.suppressionList.findFirst({
          where: {
            OR: scope,
            value: { equals: normalizedValue, mode: "insensitive" },
          },
        })
        : await prisma.suppressionList.findFirst({
          where: { OR: scope, value: { contains: normalizedValue.slice(-10) } },
        });

    return match
      ? { suppressed: true, reason: match.reason }
      : { suppressed: false };
  }

  static mapEventCategory(rawEventType) {
    const map = {
      delivered: "DELIVERED",
      delivery: "DELIVERED",
      opened: "OPENED",
      unique_opened: "OPENED",
      open: "OPENED",
      click: "CLICKED",
      clicks: "CLICKED",
      proxy_open: "OPENED",
      hard_bounce: "BOUNCED",
      invalid_email: "BOUNCED",
      blocked: "BOUNCED",
      soft_bounce: "SOFT_BOUNCE",
      deferred: "SOFT_BOUNCE",
      spam: "COMPLAINED",
      complaint: "COMPLAINED",
      unsubscribed: "UNSUBSCRIBED",
      unsubscribe: "UNSUBSCRIBED",
      failed: "FAILED",
      undelivered: "FAILED",
      sent: "IGNORE",
      request: "IGNORE",
      queued: "IGNORE",
      sending: "IGNORE",
      accepted: "IGNORE",
    };
    return map[(rawEventType || "").toLowerCase()] || null;
  }


  static async suppressAndOptOut({ companyId, channel, normalizedValue, reason, sourceLabel }) {
    if (!companyId || !normalizedValue) return [];

    await prisma.suppressionList.upsert({
      where: { companyId_value: { companyId, value: normalizedValue } },
      create: { companyId, value: normalizedValue, reason },
      update: { reason },
    });

    const isEmail = channel === "EMAIL";
    const where = isEmail
      ? { companyId, email: normalizedValue }
      : { companyId, phone: { contains: normalizedValue.slice(-10) } };

    const leads = await prisma.lead.findMany({ where });

    const exitReason =
      reason === "COMPLAINT" ? "COMPLAINT" : reason === "BOUNCE" ? "BOUNCE" : "UNSUBSCRIBE";

    for (const lead of leads) {
      await prisma.lead.update({
        where: { id: lead.id },
        data: {
          ...(isEmail ? { emailOptIn: false } : { smsOptIn: false }),
          consentSource: sourceLabel,
          consentTimestamp: new Date(),
        },
      });

      const { inngest } = await import("../lib/inngest.js");
      await inngest.send({
        name: "campaign.exit",
        data: { leadId: lead.id, reason: exitReason },
      });
    }

    return leads;
  }

  /** "Don't contact me again", in the lead's own words: stops both email and texts from this company. */
  static async optOutEverywhere(lead, sourceLabel) {
    let stopped = 0;
    for (const [channel, contact] of [["SMS", lead.phone], ["EMAIL", lead.email]]) {
      const normalizedValue = this.normalizeContact(channel, contact);
      if (!normalizedValue) continue;
      await this.suppressAndOptOut({ companyId: lead.companyId, channel, normalizedValue, reason: "UNSUBSCRIBE", sourceLabel });
      stopped += 1;
    }
    return stopped;
  }

  static async handleMessageEvent({
    companyId,
    channel,
    provider,
    contact,
    rawEventType,
    errorCode = null,
    metadata = {},
  }) {
    let category = this.mapEventCategory(rawEventType);



    if (!category || category === "IGNORE") {
      return { handled: false, category: null, leadsMatched: 0 };
    }

    const normalizedValue = this.normalizeContact(channel, contact);
    if (!normalizedValue) return { handled: false, category, leadsMatched: 0 };

    const where =
      channel === "EMAIL"
        ? { companyId, email: normalizedValue }
        : { companyId, phone: { contains: normalizedValue.slice(-10) } };
    const leads = await prisma.lead.findMany({ where });

    // Suppression-triggering categories.
    const sourceLabel = `${provider} ${rawEventType}${errorCode ? ` (${errorCode})` : ""}`;
    if (category === "BOUNCED") {
      await this.suppressAndOptOut({ companyId, channel, normalizedValue, reason: "BOUNCE", sourceLabel });
      if (channel === "EMAIL") await this.checkBounceRate(companyId);
    } else if (category === "COMPLAINED") {
      await this.suppressAndOptOut({ companyId, channel, normalizedValue, reason: "COMPLAINT", sourceLabel });
      // NFR-O-001: re-evaluate the rolling complaint rate after every new complaint.
      await this.checkComplaintRate(companyId, channel);
    } else if (category === "UNSUBSCRIBED") {
      await this.suppressAndOptOut({ companyId, channel, normalizedValue, reason: "UNSUBSCRIBE", sourceLabel });
    }

    if (metadata.tag) {
      if (metadata.tag.startsWith("ann_")) {
        const annFieldMap = {
          DELIVERED: "deliveredCount",
          OPENED: "openedCount",
          CLICKED: "clickedCount",
          BOUNCED: "failedCount",
          FAILED: "failedCount",
          UNSUBSCRIBED: "unsubscribedCount",
        };
        const field = annFieldMap[category];
        if (field) {
          try {
            await prisma.announcement.update({
              where: { id: metadata.tag.slice(4) },
              data: { [field]: { increment: 1 } },
            });
          } catch {
            // ignore if tag is not a valid Announcement ID
          }
        }
      } else {
        const metricFieldMap = {
          DELIVERED: "deliveredCount",
          OPENED: "openedCount",
          CLICKED: "clickedCount",
          BOUNCED: "bouncedCount",
          COMPLAINED: "complaintCount",
        };
        const field = metricFieldMap[category];
        if (field) {
          try {
            await prisma.campaignStep.update({
              where: { id: metadata.tag },
              data: { [field]: { increment: 1 } }
            });
          } catch {
            // ignore if tag is not a valid CampaignStep ID
          }
        }
      }
    }

    return { handled: true, category, leadsMatched: leads.length };
  }

  static async checkComplaintRate(companyId, channel = "EMAIL") {
    const windowHours = COMPLAINT_RATE_WINDOW_HOURS;
    const threshold = COMPLAINT_RATE_THRESHOLD;
    const minVolume = COMPLAINT_RATE_MIN_VOLUME;
    const since = new Date(Date.now() - windowHours * 3600 * 1000);
    const [sentCount, suppressed] = await Promise.all([
      // Only messages to leads: mail to the builder's own staff would hide the real rate.
      prisma.messageUsage.count({ where: { companyId, channel, outcome: "sent", leadId: { not: null }, createdAt: { gte: since } } }),
      prisma.suppressionList.count({ where: { companyId, reason: "COMPLAINT", createdAt: { gte: since } } }),
    ]);
    // Called after a complaint, so there is at least one, even from an address suppressed earlier.
    const complaintCount = Math.max(1, suppressed);

    const rate = sentCount > 0 ? complaintCount / sentCount : 0;

    if (sentCount < minVolume) {
      return { alerted: false, rate, sentCount, complaintCount, reason: "below-min-volume" };
    }

    if (rate > threshold) {
      console.error(
        `[Compliance ALERT][NFR-O-001] Complaint rate ${(rate * 100).toFixed(3)}% exceeds ` +
        `threshold ${(threshold * 100).toFixed(3)}% for company ${companyId} ` +
        `(${complaintCount} complaints / ${sentCount} ${channel} sent in last ${windowHours}h).`
      );
      if (channel === "EMAIL") await this.pauseEmail(companyId, `Complaint rate ${(rate * 100).toFixed(2)}% in the last ${windowHours}h`);
      await this.sendComplaintRateAlert(companyId, {
        rate,
        threshold,
        complaintCount,
        sentCount,
        windowHours,
        channel,
      });
      return { alerted: true, rate, sentCount, complaintCount };
    }

    return { alerted: false, rate, sentCount, complaintCount };
  }

  /** Pauses marketing email when over 5% of the last day's emails to leads bounced. */
  static async checkBounceRate(companyId) {
    const since = new Date(Date.now() - COMPLAINT_RATE_WINDOW_HOURS * 3600 * 1000);
    const [sentCount, bounced] = await Promise.all([
      prisma.messageUsage.count({ where: { companyId, channel: "EMAIL", outcome: "sent", leadId: { not: null }, createdAt: { gte: since } } }),
      // Email addresses only: SMS failures are suppressed as BOUNCE too.
      prisma.suppressionList.count({ where: { companyId, reason: "BOUNCE", value: { contains: "@" }, createdAt: { gte: since } } }),
    ]);
    if (sentCount < COMPLAINT_RATE_MIN_VOLUME || bounced / sentCount <= BOUNCE_RATE_THRESHOLD) return false;
    await this.pauseEmail(companyId, `Bounce rate ${((bounced / sentCount) * 100).toFixed(1)}% in the last ${COMPLAINT_RATE_WINDOW_HOURS}h`);
    return true;
  }

  static async pauseEmail(companyId, reason) {
    const { pauseMarketingEmail } = await import("../lib/plan-limits.js");
    if (!(await pauseMarketingEmail(companyId, reason))) return;
    console.error(`[Compliance] Marketing email paused for company ${companyId}: ${reason}`);
    const to = process.env.SUPERADMIN_EMAIL;
    if (!to) return;
    try {
      const company = await prisma.company.findUnique({ where: { id: companyId }, select: { name: true } });
      const { MailService } = await import("./mail-service.js");
      await MailService.sendEmail({
        source: "opt-out-confirmation", to,
        subject: `[ALERT] Marketing email paused — ${company?.name || companyId}`,
        html: Templates.getComplianceReportEmail(
          `<p><strong>Company:</strong> ${company?.name || "(unknown)"} (${companyId})</p><p><strong>Why:</strong> ${reason}</p>
          <p>Nurture, announcement and automation emails are held. Ticket and booking emails still go. Check their lists, then resume email on the company's Billing tab in Super Admin.</p>`,
          "Spam guard paused marketing email"
        ),
      });
    } catch (error) {
      console.error("[Compliance] Pause alert failed:", error?.message || error);
    }
  }

  static async sendComplaintRateAlert(companyId, metrics) {
    const to = process.env.SUPERADMIN_EMAIL;
    if (!to) return;

    try {
      const company = await prisma.company.findUnique({ where: { id: companyId } });
      const { MailService } = await import("./mail-service.js");
      const ratePct = (metrics.rate * 100).toFixed(3);
      const thresholdPct = (metrics.threshold * 100).toFixed(3);

      await MailService.sendEmail({
        source: "opt-out-confirmation",
        to,
        subject: `[ALERT] High ${metrics.channel} complaint rate (${ratePct}%) — ${company?.name || companyId}`,
        html: Templates.getComplianceReportEmail(
          `<p><strong>Company:</strong> ${company?.name || "(unknown)"} (${companyId})</p>
          <p><strong>Channel:</strong> ${metrics.channel}</p>
          <p><strong>Complaint rate:</strong> ${ratePct}% (threshold ${thresholdPct}%)</p>
          <p><strong>Volume:</strong> ${metrics.complaintCount} complaints / ${metrics.sentCount} sent in the last ${metrics.windowHours}h</p>
          <p>Review recent campaigns and sending lists. Affected contacts are auto-suppressed.</p>`,
          "Complaint-rate threshold exceeded (NFR-O-001)"
        ),
      });
    } catch (error) {
      console.error("[Compliance] Failed to send complaint-rate alert email:", error?.message || error);
    }
  }
}
