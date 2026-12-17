import prisma from "../lib/prisma.js";
import { handleB2BReply, B2B_REPLY_TAG, notifySuperAdmin } from "../lib/b2b.js";
import { B2B_OWNER, CONVERSATION_LOCK_MS, recentSmsOwners, sendSms, companyForSmsNumber, toE164 } from "../services/sms.service.js";
import { inngest } from "../lib/inngest.js";
import { ComplianceService } from "../services/compliance-service.js";
import { triggerAutomation } from "../lib/automation-events.js";
import { writeBackLeadToSalesforce } from "../services/salesforce-writeback.js";
import { LEAD_STATUS } from "../lib/lead-statuses.js";
import { normalizePhone } from "../services/sms.service.js";
import { MailService } from "../services/mail-service.js";
import { escapeHtml, readLeadUnsubscribeToken } from "../lib/utils.js";
import { recordTelnyxStatus } from "./message-events.controller.js";

async function markLeadEngaged(leadId) {
  await prisma.lead.updateMany({
    where: {
      id: leadId,
      status: { in: [LEAD_STATUS.NEW, LEAD_STATUS.NURTURING] },
    },
    data: { status: LEAD_STATUS.ENGAGED },
  });
}

export const getSuppressions = async (req, res) => {
  try {
    if (!req.user || !req.user.companyId) {
      return res.status(403).json({ message: "No company associated" });
    }

    const companyId = req.user.companyId;
    const page = parseInt(req.query.page || "1", 10);
    const limit = Math.min(
      parseInt(req.query.limit || "10", 10),
      50
    );
    const search = req.query.search || "";

    const where = { companyId };
    if (search) {
      where.value = { contains: search, mode: "insensitive" };
    }

    const [suppressedItems, total] = await Promise.all([
      prisma.suppressionList.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.suppressionList.count({ where }),
    ]);

    return res.json({
      suppressedItems,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error("[Suppression GET] Error:", error);
    return res
      .status(500)
      .json({ message: error.message || "Internal server error" });
  }
};

export const addSuppression = async (req, res) => {
  try {
    if (!req.user || !req.user.companyId) {
      return res.status(403).json({ message: "No company associated" });
    }

    const companyId = req.user.companyId;
    const { value, reason } = req.body;

    if (!value || typeof value !== "string") {
      return res.status(400).json({ message: "Invalid value parameter" });
    }

    const isEmail = value.includes("@");
    const normalizedValue = isEmail
      ? value.trim().toLowerCase()
      : value.replace(/\D/g, "");

    if (!normalizedValue) {
      return res
        .status(400)
        .json({ message: "Value cannot be empty after normalization" });
    }

    const item = await prisma.suppressionList.upsert({
      where: {
        companyId_value: {
          companyId,
          value: normalizedValue,
        },
      },
      create: {
        companyId,
        value: normalizedValue,
        reason: reason || "UNSUBSCRIBE",
      },
      update: {
        reason: reason || "UNSUBSCRIBE",
      },
    });

    if (isEmail) {
      await prisma.lead.updateMany({
        where: { companyId, email: normalizedValue },
        data: {
          emailOptIn: false,
          consentSource: "Manual Suppression",
          consentTimestamp: new Date(),
        },
      });
    } else {
      await prisma.lead.updateMany({
        where: {
          companyId,
          phone: { contains: normalizedValue.slice(-10) },
        },
        data: {
          smsOptIn: false,
          consentSource: "Manual Suppression",
          consentTimestamp: new Date(),
        },
      });
    }

    return res.json({ success: true, item });
  } catch (error) {
    console.error("[Suppression POST] Error:", error);
    return res
      .status(500)
      .json({ message: error.message || "Internal server error" });
  }
};

export const deleteSuppression = async (req, res) => {
  try {
    if (!req.user || !req.user.companyId) {
      return res.status(403).json({ message: "No company associated" });
    }

    const companyId = req.user.companyId;
    const { id, value } = req.body;

    if (!id && !value) {
      return res
        .status(400)
        .json({ message: "Must provide either id or value" });
    }

    if (id) {
      const existing = await prisma.suppressionList.findUnique({
        where: { id },
      });

      if (!existing || existing.companyId !== companyId) {
        return res
          .status(404)
          .json({ message: "Record not found or unauthorized" });
      }

      await prisma.suppressionList.delete({
        where: { id },
      });
    } else {
      const isEmail = value.includes("@");
      const normalizedValue = isEmail
        ? value.trim().toLowerCase()
        : value.replace(/\D/g, "");

      try {
        await prisma.suppressionList.delete({
          where: {
            companyId_value: {
              companyId,
              value: normalizedValue,
            },
          },
        });
      } catch {
        return res.status(404).json({ message: "Record not found" });
      }
    }

    return res.json({ success: true });
  } catch (error) {
    console.error("[Suppression DELETE] Error:", error);
    return res
      .status(500)
      .json({ message: error.message || "Internal server error" });
  }
};

export const processInbound = async (req, res) => {
  try {
    const { sender, body, channel, companyId } = req.body;

    if (!sender || !body || !channel || !companyId) {
      return res
        .status(400)
        .json({
          message:
            "Missing required parameters: sender, body, channel, companyId",
        });
    }

    if (channel !== "SMS" && channel !== "EMAIL") {
      return res
        .status(400)
        .json({ message: "Channel must be either 'SMS' or 'EMAIL'" });
    }

    // 1. Process via keywords
    const result = await ComplianceService.handleInboundKeyword(
      companyId,
      sender,
      body,
      channel
    );

    if (result.isComplianceAction) {
      return res.json({
        success: true,
        isComplianceAction: true,
        replyText: result.replyText,
        message: "Inbound message processed as a compliance keywords transaction",
      });
    }

    const isSms = channel === "SMS";
    const normalizedContact = isSms
      ? sender.replace(/\D/g, "")
      : sender.trim().toLowerCase();

    const leads = await prisma.lead.findMany({
      where: {
        companyId,
        OR: [
          { email: normalizedContact },
          { phone: { contains: normalizedContact.slice(-10) } },
        ],
      },
    });

    if (leads.length > 0) {
      for (const lead of leads) {
        const { inngest } = await import("../lib/inngest.js");
        await inngest.send({ name: "campaign.exit", data: { leadId: lead.id, reason: "REPLY" } });
        await inngest.send({
          name: "lead.reply.received",
          data: { leadId: lead.id, companyId, channel, body, sender },
        });
        await markLeadEngaged(lead.id);
        await triggerAutomation({ companyId, leadId: lead.id, event: "LEAD_REPLIED", context: { channel } });
      }

      return res.json({
        success: true,
        isComplianceAction: false,
        processed: true,
        leadsMatched: leads.length,
        message: "Processed inbound reply",
      });
    }

    return res.json({
      success: true,
      isComplianceAction: false,
      processed: false,
      message: "No matching lead found to attach this reply to",
    });
  } catch (error) {
    console.error("[Inbound Webhook] Error:", error);
    return res
      .status(500)
      .json({ message: error.message || "Internal server error" });
  }
};

export const unsubscribeByLead = async (req, res) => {
  try {
    const token = readLeadUnsubscribeToken(req.params.leadId);
    if (!token) {
      return res.status(404).json({ success: false, message: "This unsubscribe link is invalid or has expired." });
    }
    const { leadId } = token;
    const channel = String(req.query.channel || req.body?.channel || "EMAIL").toUpperCase();
    const isEmail = channel !== "SMS";

    const lead = await prisma.lead.findUnique({
      where: { id: leadId },
      include: { company: true },
    });
    if (!lead) {
      return res.status(404).json({ success: false, message: "This unsubscribe link is invalid or has expired." });
    }

    const value = isEmail ? lead.email : lead.phone;
    if (value) {
      const normalized = isEmail ? value.trim().toLowerCase() : value.replace(/\D/g, "");
      await prisma.suppressionList.upsert({
        where: { companyId_value: { companyId: lead.companyId, value: normalized } },
        create: { companyId: lead.companyId, value: normalized, reason: "UNSUBSCRIBE" },
        update: { reason: "UNSUBSCRIBE" },
      });
    }

    await prisma.lead.update({
      where: { id: lead.id },
      data: {
        ...(isEmail ? { emailOptIn: false } : { smsOptIn: false }),
        consentSource: isEmail ? "Email unsubscribe link" : "SMS unsubscribe link",
        consentTimestamp: new Date(),
      },
    });

    import("../lib/inngest.js")
      .then(({ inngest }) =>
        inngest.send({ name: "campaign.exit", data: { leadId: lead.id, reason: "UNSUBSCRIBE" } }),
      )
      .catch((e) =>
        console.error("[Unsubscribe] campaign.exit dispatch failed:", e?.message || e),
      );

    writeBackLeadToSalesforce(
      lead.companyId,
      lead.id,
      isEmail ? { emailOptIn: false } : { smsOptIn: false },
    ).catch((e) => console.error("[Unsubscribe] Salesforce write-back failed:", e?.message || e));

    return res.json({
      success: true,
      channel: isEmail ? "EMAIL" : "SMS",
      // Only a signed link (sent to that inbox) may show the address.
      email: isEmail && token.signed ? lead.email : null,
      companyName: lead.company?.name || null,
    });
  } catch (error) {
    console.error("[Unsubscribe Link] Error:", error);
    return res.status(500).json({ success: false, message: "Something went wrong. Please try again." });
  }
};

export const unsubscribeWebhook = async (req, res) => {
  try {
    const { email, phone, companyId } = req.body;

    if (!companyId) {
      return res.status(400).json({ message: "companyId is required." });
    }

    if (!email && !phone) {
      return res.status(400).json({ message: "Either email or phone must be provided." });
    }

    const company = await prisma.company.findUnique({
      where: { id: companyId },
    });

    if (!company) {
      return res.status(404).json({ message: "Company not found." });
    }

    const isEmail = !!email;
    const normalizedValue = isEmail
      ? email.trim().toLowerCase()
      : phone.replace(/\D/g, "");

    if (!normalizedValue) {
      return res.status(400).json({ message: "Normalized value is empty." });
    }

    const suppressionItem = await prisma.suppressionList.upsert({
      where: {
        companyId_value: {
          companyId,
          value: normalizedValue,
        },
      },
      create: {
        companyId,
        value: normalizedValue,
        reason: "UNSUBSCRIBE",
      },
      update: {
        reason: "UNSUBSCRIBE",
      },
    });

    let leadsToUpdate = [];
    if (isEmail) {
      leadsToUpdate = await prisma.lead.findMany({
        where: {
          companyId,
          email: normalizedValue,
        },
      });

      if (leadsToUpdate.length > 0) {
        await prisma.lead.updateMany({
          where: {
            companyId,
            email: normalizedValue,
          },
          data: {
            emailOptIn: false,
            consentSource: "Unsubscribe Webhook",
            consentTimestamp: new Date(),
          },
        });
      }
    } else {
      leadsToUpdate = await prisma.lead.findMany({
        where: {
          companyId,
          phone: { contains: normalizedValue.slice(-10) },
        },
      });

      if (leadsToUpdate.length > 0) {
        await prisma.lead.updateMany({
          where: {
            companyId,
            phone: { contains: normalizedValue.slice(-10) },
          },
          data: {
            smsOptIn: false,
            consentSource: "Unsubscribe Webhook",
            consentTimestamp: new Date(),
          },
        });
      }
    }

    for (const lead of leadsToUpdate) {
      import("../lib/inngest.js")
        .then(({ inngest }) =>
          inngest.send({ name: "campaign.exit", data: { leadId: lead.id, reason: "UNSUBSCRIBE" } }),
        )
        .catch((e) =>
          console.error("[Unsubscribe Webhook] campaign.exit dispatch failed:", e?.message || e),
        );
    }

    return res.json({
      success: true,
      message: `Successfully processed unsubscribe webhook for ${isEmail ? "email" : "phone"}.`,
      leadsUpdated: leadsToUpdate.length,
      suppressedItem: suppressionItem,
    });
  } catch (error) {
    console.error("[Unsubscribe Webhook] Error:", error);
    return res.status(500).json({ message: error.message || "Internal server error" });
  }
};


function companyIdFromReplyAddress(to) {
  const addresses = Array.isArray(to) ? to : to ? [to] : [];
  for (const entry of addresses) {
    const address = typeof entry === "string" ? entry : entry?.Address;
    const match = /(?:^|<)\s*reply\+([A-Za-z0-9_-]+)@/i.exec(String(address || ""));
    if (match) return match[1];
  }
  return null;
}

async function copyReplyToTenant(companyId, lead, from, subject, body) {
  try {
    const company = await prisma.company.findUnique({ where: { id: companyId }, select: { name: true, email: true } });
    if (!company?.email) return;
    const name = `${lead.firstName || ""} ${lead.lastName || ""}`.trim() || from;
    await MailService.sendEmail({
      to: company.email,
      subject: `Lead reply from ${name}${subject ? `: ${subject}` : ""}`,
      html:
        `<p><strong>${escapeHtml(name)}</strong> (${escapeHtml(from)}) replied. Your AI agent is handling it.</p>` +
        `<blockquote style="border-left:3px solid #ccc;margin:0;padding-left:12px;white-space:pre-wrap">${escapeHtml(body || "")}</blockquote>`,
      fromName: company.name || undefined,
      replyTo: from,
      companyId,
      source: "inbound-copy",
    });
  } catch (e) {
    console.error("[Brevo Webhook] Tenant copy failed:", e.message);
  }
}

export const processBrevoInboundEmail = async (req, res) => {
  const { items } = req.body;
  if (!items || !Array.isArray(items)) {
    return res.status(400).json({ message: "Invalid payload format. Expected 'items' array." });
  }

  let processedCount = 0;

  for (const item of items) {
    const fromEmail = item.From?.Address;
    const textBody = item.RawTextBody || item.TextBody || item.ExtractedMarkdownMessage || "";
    const htmlBody = item.RawHtmlBody || item.HtmlBody || "";

    if (!fromEmail) {
      console.warn("[Brevo Webhook] Item is missing From.Address, skipping.");
      continue;
    }

    const normalizedEmail = fromEmail.trim().toLowerCase();

    // Reply to a platform (B2B) campaign: no agent on that side, hand it to the super admin.
    if (companyIdFromReplyAddress(item.To) === B2B_REPLY_TAG) {
      await handleB2BReply({ channel: "EMAIL", sender: normalizedEmail, body: textBody || htmlBody, subject: item.Subject, headers: item.Headers });
      processedCount++;
      continue;
    }

    let companyId =
      companyIdFromReplyAddress(item.To) ||
      req.query.companyId ||
      req.body.companyId ||
      null;

    if (!companyId) {
      const resolution = await resolveInboundCompany(normalizedEmail, "EMAIL");
      companyId = resolution.companyId;
      if (!companyId) {
        console.warn(
          `[Brevo Webhook] \u26a0 Could not attribute reply from ${normalizedEmail} ` +
            `(${resolution.reason}). Not routing it.`,
        );
        continue;
      }
      console.log(`[Brevo Webhook] attributed ${normalizedEmail} to ${companyId} (${resolution.reason}).`);
    }

    const leads = await prisma.lead.findMany({
      where: {
        companyId,
        email: normalizedEmail,
      },
    });

    if (leads.length === 0) {
      console.warn(`[Brevo Webhook] \u26a0 No lead with email ${normalizedEmail} in company ${companyId}.`);
    }

    if (leads.length) await copyReplyToTenant(companyId, leads[0], normalizedEmail, item.Subject, textBody || htmlBody);

    for (const lead of leads) {
      const replyContent = textBody || htmlBody || "No body content";
      const { inngest } = await import("../lib/inngest.js");
      await inngest.send({ name: "campaign.exit", data: { leadId: lead.id, reason: "REPLY" } });
      await inngest.send({
        name: "lead.reply.received",
        data: { leadId: lead.id, companyId, channel: "EMAIL", body: replyContent, sender: normalizedEmail },
      });
      await markLeadEngaged(lead.id);
      await triggerAutomation({ companyId, leadId: lead.id, event: "LEAD_REPLIED", context: { channel: "EMAIL" } });
    }

    processedCount++;
  }

  return res.json({
    success: true,
    processedItems: processedCount,
  });
};

const CONVERSATION_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const CONTENTION_WINDOW_MS = 24 * 60 * 60 * 1000;

function normalizeContactFor(channel, value) {
  return channel === "SMS"
    ? normalizePhone(value)
    : String(value || "").trim().toLowerCase();
}

async function resolveInboundCompany(sender, channel = "SMS") {
  const recipient = normalizeContactFor(channel, sender);
  if (!recipient) return { companyId: null, reason: "no-contact" };

  const since = new Date(Date.now() - CONVERSATION_WINDOW_MS);
  const outbound = await prisma.messageUsage
    .findMany({
      where: {
        channel,
        recipient,
        companyId: { not: null },
        outcome: "sent",
        createdAt: { gte: since },
        // A reply on the shared number answers a shared-number text, not one from a builder's own number.
        ...(channel === "SMS" && { fromNumber: null }),
      },
      select: { companyId: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 100,
    })
    .catch(() => []);

  if (outbound.length) {
    const distinct = [...new Set(outbound.map((r) => r.companyId))];
    if (distinct.length === 1) {
      return { companyId: distinct[0], reason: "last-conversation" };
    }

    const contentionSince = Date.now() - CONTENTION_WINDOW_MS;
    const recent = outbound.filter((r) => r.createdAt.getTime() >= contentionSince);
    const recentDistinct = [...new Set(recent.map((r) => r.companyId))];
    if (recentDistinct.length === 1) {
      return { companyId: recentDistinct[0], reason: "most-recent-conversation" };
    }
    return { companyId: null, reason: "ambiguous-conversation", candidates: distinct };
  }

  const leads = await prisma.lead
    .findMany({
      where:
        channel === "SMS"
          ? { phone: { contains: recipient.slice(-10) } }
          : { email: recipient },
      select: { companyId: true },
    })
    .catch(() => []);

  const leadCompanies = [...new Set(leads.map((l) => l.companyId))];
  if (leadCompanies.length === 1) return { companyId: leadCompanies[0], reason: "unique-lead" };
  if (leadCompanies.length > 1) {
    return { companyId: null, reason: "ambiguous-lead", candidates: leadCompanies };
  }

  return { companyId: null, reason: "unknown" };
}

// ---------- Shared number: ask who a reply is for ----------

export const SMS_ROUTE_TTL_MS = 24 * 60 * 60 * 1000;
export const smsRouteKey = (phone) => `sms.route.${normalizePhone(phone).slice(-10)}`;

/** "1 thanks" picks option 1; "10am works" or "2pm" are words, not a choice. */
export function pickRouteOption(body, options) {
  const match = String(body || "").trim().match(/^([1-9])(?!\d)(?![ap]m\b)/i);
  return (match && options[Number(match[1]) - 1]) || null;
}

async function askWhichSender(sender, body, owners) {
  const ids = owners.slice(0, 4).map((o) => o.owner);
  const companies = await prisma.company.findMany({ where: { id: { in: ids.filter((o) => o !== B2B_OWNER) } }, select: { id: true, name: true } });
  const options = ids.map((owner) => ({ owner, name: owner === B2B_OWNER ? "AI for Homebuilders" : companies.find((c) => c.id === owner)?.name || "a builder" }));
  const key = smsRouteKey(sender);
  const value = { options, body, askedAt: new Date().toISOString() };
  await prisma.platformSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
  await sendSms({ to: sender, body: `Thanks for your message! Which is it about? Reply ${options.map((o, i) => `${i + 1} for ${o.name}`).join(", ")}.`, source: "sms-route", brand: false });
  await inngest.send({ name: "sms.route.asked", data: { key, askedAt: value.askedAt } });
  console.log(`[SMS IN] ${sender} was texted by ${options.length} senders today — asked which one.`);
}

async function routeToOwner(owner, { sender, body, toNumber, provider }) {
  if (owner !== B2B_OWNER) return routeInboundSms({ companyId: owner, sender, body, toNumber, provider });
  if (await handleB2BReply({ channel: "SMS", sender, body })) return { b2b: true };
  await notifySuperAdmin(`SMS for AI for Homebuilders from ${sender}`, `<p>They picked AI for Homebuilders, but no B2B lead has this number.</p><blockquote>${escapeHtml(body)}</blockquote>`);
  return { unmatched: true };
}

/** No answer to the question within a day: a person reads it instead. */
export const smsRouteExpired = inngest.createFunction(
  { id: "sms-route-expired", triggers: [{ event: "sms.route.asked" }] },
  async ({ event, step }) => {
    await step.sleep("wait-for-answer", "24h");
    return step.run("hand-off", async () => {
      const { key, askedAt } = event.data;
      const pending = (await prisma.platformSetting.findUnique({ where: { key } }))?.value;
      if (pending?.askedAt !== askedAt) return { answered: true };
      await prisma.platformSetting.delete({ where: { key } }).catch(() => {});
      await notifySuperAdmin(
        `Unanswered SMS from ${key.slice("sms.route.".length)}`,
        `<p>Several senders texted this number, and they didn't say which one they meant. Possible senders: ${escapeHtml(pending.options.map((o) => o.name).join(", "))}.</p><blockquote style="white-space:pre-wrap">${escapeHtml(pending.body)}</blockquote>`,
      );
      return { handedOff: true };
    });
  },
);

async function routeInboundSms({ companyId, sender, body, toNumber, provider, ownNumber = null }) {
  console.log(`[SMS IN] ← inbound SMS (${provider}) | company=${companyId} from=${sender || "?"} to=${toNumber || "?"} | body="${(body || "").replace(/\s+/g, " ").slice(0, 160)}"`);

  if (!sender || !body) {
    console.warn("[SMS IN] Missing From/Body, skipping.");
    return {};
  }

  const normalizedContact = sender.replace(/\D/g, "");

  const result = await ComplianceService.handleInboundKeyword(companyId, sender, body, "SMS");

  if (result.isComplianceAction) {
    console.log(`[SMS IN] compliance keyword handled (${result.action || "opt-out/opt-in"}) — no agent trigger.`);
    return { complianceReply: result.replyText };
  }

  const lastOutbound = await prisma.messageUsage
    .findFirst({
      where: { channel: "SMS", recipient: normalizePhone(sender), outcome: "sent", fromNumber: ownNumber },
      orderBy: { createdAt: "desc" },
      select: { source: true },
    })
    .catch(() => null);
  if (lastOutbound?.source?.startsWith("warranty-")) {
    console.log(`[SMS IN] reply from ${sender} follows a warranty text (${lastOutbound.source}) — warranty SMS is no-reply, ignored.`);
    return { ignored: true, reason: "warranty-no-reply" };
  }

  if (!companyId) {
    // Answering our "which is it about?" question.
    const key = smsRouteKey(sender);
    const pending = (await prisma.platformSetting.findUnique({ where: { key } }))?.value;
    if (pending && Date.now() - new Date(pending.askedAt).getTime() < SMS_ROUTE_TTL_MS) {
      const choice = pickRouteOption(body, pending.options);
      if (!choice) {
        // More words, not a choice: keep them with the question still open.
        await prisma.platformSetting.update({ where: { key }, data: { value: { ...pending, body: `${pending.body}\n${body}` } } });
        return { asked: true };
      }
      await prisma.platformSetting.delete({ where: { key } }).catch(() => {});
      console.log(`[SMS IN] ${sender} picked ${choice.name}.`);
      return routeToOwner(choice.owner, { sender, body: pending.body, toNumber, provider });
    }
    const owners = await recentSmsOwners(sender, new Date(Date.now() - CONVERSATION_LOCK_MS));
    if (owners.length > 1) {
      await askWhichSender(sender, body, owners);
      return { asked: true };
    }
  }

  if (!companyId && lastOutbound?.source?.startsWith("b2b-") && (await handleB2BReply({ channel: "SMS", sender, body }))) {
    return { b2b: true };
  }

  let resolvedCompanyId = companyId;
  if (!resolvedCompanyId) {
    const resolution = await resolveInboundCompany(sender, "SMS");
    resolvedCompanyId = resolution.companyId;

    if (!resolvedCompanyId && (await handleB2BReply({ channel: "SMS", sender, body }))) {
      console.log(`[SMS IN] reply from ${sender} is a B2B lead — campaign stopped, forwarded to super admin.`);
      return { b2b: true };
    }

    if (!resolvedCompanyId) {
      console.warn(
        `[SMS IN] ⚠ Could not attribute reply from ${sender} to a tenant (${resolution.reason}` +
          `${resolution.candidates ? `, candidates: ${resolution.candidates.join(", ")}` : ""}). ` +
          `Not routing it — a reply sent to the wrong builder is worse than one left unrouted.`,
      );
      // Several builders this month: a person decides, so the reply isn't lost.
      if (resolution.reason.startsWith("ambiguous")) {
        await notifySuperAdmin(`Unrouted SMS from ${sender}`, `<p>More than one builder has texted this number, so the reply wasn't sent to any of them.</p><blockquote style="white-space:pre-wrap">${escapeHtml(body)}</blockquote>`);
      }
      return { unattributed: true, reason: resolution.reason };
    }

    console.log(`[SMS IN] attributed reply from ${sender} to company ${resolvedCompanyId} (${resolution.reason}).`);
  }

  const leads = await prisma.lead.findMany({
    where: {
      companyId: resolvedCompanyId,
      phone: { contains: normalizedContact.slice(-10) },
    },
  });

  if (leads.length === 0) {
    console.warn(`[SMS IN] ⚠ No lead with phone ${sender} in company ${resolvedCompanyId} — nothing to trigger.`);
    return { unmatched: true };
  }

  console.log(`[SMS IN] matched ${leads.length} lead(s) for ${sender} in company ${resolvedCompanyId}.`);

  for (const lead of leads) {
    const { inngest } = await import("../lib/inngest.js");
    await inngest.send({ name: "campaign.exit", data: { leadId: lead.id, reason: "REPLY" } });
    await inngest.send({
      name: "lead.reply.received",
      data: { leadId: lead.id, companyId: resolvedCompanyId, channel: "SMS", body, sender },
    });
    await markLeadEngaged(lead.id);
    await triggerAutomation({ companyId: resolvedCompanyId, leadId: lead.id, event: "LEAD_REPLIED", context: { channel: "SMS" } });
    console.log(`[SMS IN] → triggered AI agent (lead.reply.received) for lead=${lead.id} (${lead.firstName || ""} ${lead.lastName || ""})`);
  }

  return {};
}

export const processTelnyxInboundSms = async (req, res) => {
  try {
    const event = req.body?.data;
    const eventType = event?.event_type;
    // Delivery report for an SMS we sent; feeds campaign analytics.
    if (eventType === "message.finalized") {
      await recordTelnyxStatus(event.payload);
      return res.status(200).json({ received: true });
    }
    if (eventType !== "message.received") {
      console.log(`[SMS IN] Telnyx event "${eventType || "unknown"}" ignored.`);
      return res.status(200).json({ received: true });
    }

    const payload = event.payload || {};
    const toNumber = payload.to?.[0]?.phone_number || "";
    // Sent to a builder's own number: it's that builder's, no guessing (SRS SMS-07).
    const ownerId = await companyForSmsNumber(toNumber);
    const { complianceReply } = await routeInboundSms({
      companyId: ownerId || req.query.companyId || req.body?.companyId || null,
      ownNumber: ownerId ? toE164(toNumber) : null,
      sender: payload.from?.phone_number,
      body: payload.text || "",
      toNumber,
      provider: "TELNYX_SMS",
    });

    if (complianceReply) {
      console.log(`[SMS IN] Telnyx handles the keyword auto-reply — suppressed our own: "${complianceReply}"`);
    }

    return res.status(200).json({ received: true });
  } catch (error) {
    console.error("[Telnyx SMS Webhook] Error processing inbound SMS:", error);
    return res.status(200).json({ received: true });
  }
};
