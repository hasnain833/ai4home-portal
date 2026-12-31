import { WEBSITE_PROMPT_KEY, WEBSITE_DEFAULT_PROMPT } from "../prompts/content.js";
import { VISITOR_HELP_KEY, VISITOR_HELP_DEFAULT } from "../prompts/warranty-agent.js";
import { WEBSITE_PRODUCT_GUIDE } from "../prompts/help-agent.js";
import { deliverWebsiteInquiry } from "../services/website-inquiry-mail.js";
import prisma from "../lib/prisma.js";
import { writeAuditLog } from "../lib/audit.js";
import {
  buildDraftPromptForTesting,
  runDraftTurnForTesting,
  loadSalesKnowledge,
} from "../inngest/functions/appointment.js";
import { readOpenQuestion } from "../services/open-questions.service.js";
import { updateQualification } from "../lib/lead-qualification.js";
import { spreadSlots } from "../lib/scheduling.js";
import { getAvailableSlots, resolveAgentId, getAvailabilitySetting, BOOKING_WINDOW } from "../services/scheduling-service.js";
import { hasPlatformAi } from "../lib/ai-config.js";
import {
  PROMPT_DEFAULTS,
  PROMPT_PLACEHOLDERS,
  validatePromptDraft,
  listAgents,
  AGENT_TYPES,
} from "../prompts/index.js";
import { getLivePrompts, invalidateLivePrompts } from "../prompts/live.js";
import { denyUnlessAdminAccess } from "../middlewares/auth.js";


const MAX_TRANSCRIPT_TURNS = 40;

function normalizeDraft(body = {}) {
  return {
    systemTemplate: typeof body.systemTemplate === "string" ? body.systemTemplate : PROMPT_DEFAULTS.systemTemplate,
    toolDescription:
      typeof body.toolDescription === "string" ? body.toolDescription : PROMPT_DEFAULTS.toolDescription,
    kbEmptyText: typeof body.kbEmptyText === "string" ? body.kbEmptyText : PROMPT_DEFAULTS.kbEmptyText,
  };
}

export const getPromptLab = async (req, res) => {
  try {
    if (denyUnlessAdminAccess(req, res)) return;

    let versions = [];
    let tableReady = true;
    try {
      versions = await prisma.salesAgentPromptVersion.findMany({
        orderBy: { createdAt: "desc" },
        take: 50,
      });
    } catch {
      tableReady = false;
    }

    const liveRow = versions.find((v) => v.isLive) || null;
    const live = await getLivePrompts(AGENT_TYPES.SALES);

    const companies = await prisma.company.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });

    return res.json({
      companies,
      defaults: PROMPT_DEFAULTS,
      placeholders: PROMPT_PLACEHOLDERS,
      agents: listAgents(),
      versions,
      currentDraft: versions.find((v) => v.isActive) || null,
      live: {
        source: live.meta.source,
        versionId: liveRow?.id || null,
        label: liveRow?.label || null,
        setLiveAt: liveRow?.setLiveAt || null,
        setLiveByName: liveRow?.setLiveByName || null,
      },
      tableReady,
    });
  } catch (error) {
    console.error("[Prompt Lab] Failed to load:", error);
    return res.status(500).json({ message: "Failed to load the prompt lab" });
  }
};

export const savePromptVersion = async (req, res) => {
  try {
    if (denyUnlessAdminAccess(req, res)) return;

    const draft = normalizeDraft(req.body);
    const { errors, warnings } = validatePromptDraft(draft);
    if (errors.length) {
      return res.status(400).json({ message: errors[0], errors, warnings });
    }

    const label = typeof req.body?.label === "string" && req.body.label.trim() ? req.body.label.trim().slice(0, 120) : null;
    const notes = typeof req.body?.notes === "string" && req.body.notes.trim() ? req.body.notes.trim().slice(0, 2000) : null;

    const version = await prisma.$transaction(async (tx) => {
      await tx.salesAgentPromptVersion.updateMany({
        where: { isActive: true },
        data: { isActive: false },
      });
      return tx.salesAgentPromptVersion.create({
        data: {
          ...draft,
          label,
          notes,
          isActive: true,
          createdById: req.user?.id || null,
          createdByName: req.user?.name || req.user?.email || null,
        },
      });
    });

    await writeAuditLog({
      req,
      action: "sales_agent_prompt.version_saved",
      targetType: "SalesAgentPromptVersion",
      targetId: version.id,
      metadata: { label, warnings },
    });

    return res.status(201).json({ version, warnings });
  } catch (error) {
    console.error("[Prompt Lab] Failed to save version:", error);
    return res.status(500).json({ message: "Failed to save this version" });
  }
};


export const setCurrentPromptVersion = async (req, res) => {
  try {
    if (denyUnlessAdminAccess(req, res)) return;
    const { versionId } = req.params;

    const exists = await prisma.salesAgentPromptVersion.findUnique({ where: { id: versionId } });
    if (!exists) return res.status(404).json({ message: "Version not found" });

    const version = await prisma.$transaction(async (tx) => {
      await tx.salesAgentPromptVersion.updateMany({
        where: { isActive: true },
        data: { isActive: false },
      });
      return tx.salesAgentPromptVersion.update({
        where: { id: versionId },
        data: { isActive: true },
      });
    });

    await writeAuditLog({
      req,
      action: "sales_agent_prompt.version_set_current",
      targetType: "SalesAgentPromptVersion",
      targetId: version.id,
      metadata: { label: version.label },
    });

    return res.json({ version });
  } catch (error) {
    console.error("[Prompt Lab] Failed to activate version:", error);
    return res.status(500).json({ message: "Failed to activate this version" });
  }
};


export const setPromptVersionLive = async (req, res) => {
  try {
    if (denyUnlessAdminAccess(req, res)) return;
    const { versionId } = req.params;

    const target = await prisma.salesAgentPromptVersion.findUnique({ where: { id: versionId } });
    if (!target) return res.status(404).json({ message: "Version not found" });

    const { errors, warnings } = validatePromptDraft({
      systemTemplate: target.systemTemplate,
      toolDescription: target.toolDescription,
      kbEmptyText: target.kbEmptyText,
    });
    if (errors.length) {
      return res.status(400).json({
        message: "This version can't go live until its errors are fixed.",
        errors,
        warnings,
      });
    }
    if (warnings.length && !req.body?.acknowledgeWarnings) {
      return res.status(409).json({
        message: "This version goes live with warnings. Confirm to continue.",
        needsAcknowledgement: true,
        warnings,
      });
    }

    const previous = await prisma.salesAgentPromptVersion.findFirst({ where: { isLive: true } });

    const version = await prisma.$transaction(async (tx) => {
      await tx.salesAgentPromptVersion.updateMany({
        where: { isLive: true },
        data: { isLive: false },
      });
      return tx.salesAgentPromptVersion.update({
        where: { id: versionId },
        data: {
          isLive: true,
          setLiveAt: new Date(),
          setLiveById: req.user?.id || null,
          setLiveByName: req.user?.name || req.user?.email || null,
        },
      });
    });

    invalidateLivePrompts(AGENT_TYPES.SALES);

    await writeAuditLog({
      req,
      action: "sales_agent_prompt.set_live",
      targetType: "SalesAgentPromptVersion",
      targetId: version.id,
      metadata: {
        label: version.label,
        warnings,
        previousLiveId: previous?.id || null,
        previousLiveLabel: previous?.label || null,
      },
    });

    return res.json({ version, warnings, previousLiveId: previous?.id || null });
  } catch (error) {
    console.error("[Prompt Lab] Set live failed:", error);
    return res.status(500).json({ message: "Failed to put this version live" });
  }
};

export const revertToCodeDefaults = async (req, res) => {
  try {
    if (denyUnlessAdminAccess(req, res)) return;

    const previous = await prisma.salesAgentPromptVersion.findFirst({ where: { isLive: true } });
    if (!previous) {
      return res.json({ message: "Already running the code defaults.", changed: false });
    }

    await prisma.salesAgentPromptVersion.updateMany({
      where: { isLive: true },
      data: { isLive: false },
    });

    invalidateLivePrompts(AGENT_TYPES.SALES);

    await writeAuditLog({
      req,
      action: "sales_agent_prompt.reverted_to_defaults",
      targetType: "SalesAgentPromptVersion",
      targetId: previous.id,
      metadata: { label: previous.label },
    });

    return res.json({ message: "Reverted to the code defaults.", changed: true });
  } catch (error) {
    console.error("[Prompt Lab] Revert failed:", error);
    return res.status(500).json({ message: "Failed to revert" });
  }
};

export const deletePromptVersion = async (req, res) => {
  try {
    if (denyUnlessAdminAccess(req, res)) return;
    const { versionId } = req.params;

    const existing = await prisma.salesAgentPromptVersion.findUnique({ where: { id: versionId } });
    if (!existing) return res.status(404).json({ message: "Version not found" });

    if (existing.isLive) {
      return res.status(409).json({
        message:
          "This version is live. Set another version live, or revert to the code defaults, before deleting it.",
      });
    }

    await prisma.salesAgentPromptVersion.delete({ where: { id: versionId } });

    await writeAuditLog({
      req,
      action: "sales_agent_prompt.version_deleted",
      targetType: "SalesAgentPromptVersion",
      targetId: versionId,
      metadata: { label: existing.label },
    });

    return res.json({ message: "Version deleted" });
  } catch (error) {
    console.error("[Prompt Lab] Failed to delete version:", error);
    return res.status(500).json({ message: "Failed to delete this version" });
  }
};



const TEST_CHANNELS = ["WEBCHAT", "SMS", "EMAIL"];

/** With a company: its own KB, homes and calendar. Without: the platform KB only, no builder data. */
async function resolveTestContext({ transcript, companyId, channel }) {
  const picked = typeof companyId === "string" && companyId ? companyId : null;
  const company = picked
    ? await prisma.company.findUnique({ where: { id: picked } })
    : await prisma.company.findFirst({ orderBy: { createdAt: "asc" } });

  if (!company) return { error: picked ? "That company no longer exists." : "No company exists to test against." };

  const kbChunks = await loadSalesKnowledge(picked, transcript);

  const setting = await getAvailabilitySetting(company.id).catch(() => null);
  const timezone = setting?.timezone || "America/Los_Angeles";

  let slots = [];
  try {
    const found = await getAvailableSlots({
      companyId: company.id,
      agentId: await resolveAgentId({ companyId: company.id, ownerId: null }),
      ...BOOKING_WINDOW,
      displayTz: timezone,
    });
    slots = spreadSlots(found || []).map((x) => ({ iso: x.iso, label: x.label }));
  } catch (e) {
    console.warn("[Prompt Lab] Slot lookup failed:", e.message);
  }

  return {
    company,
    kbChunks,
    timezone,
    slots,
    channel: TEST_CHANNELS.includes(channel) ? channel : "WEBCHAT",
  };
}


function describeChunks(chunks = []) {
  return chunks.map((c) => ({
    documentId: c.documentId,
    name: c.name || "",
    category: c.category || "General",
    scope: c.scope || "COMPANY",
    score: Number(c.score) || 0,
    excerpt: String(c.text || "").slice(0, 1200),
    truncated: String(c.text || "").length > 1200,
  }));
}

function mockLead(company, name) {
  const [firstName, ...rest] = (typeof name === "string" ? name : "").trim().split(/\s+/);
  return {
    id: "prompt-lab-lead",
    companyId: company.id,
    company,
    firstName: firstName || "Guest",
    lastName: rest.join(" ") || "Tester",
    email: "prompt-lab@example.com",
  };
}

export const previewPrompt = async (req, res) => {
  try {
    if (denyUnlessAdminAccess(req, res)) return;

    const draft = normalizeDraft(req.body?.draft || req.body);
    const ctx = await resolveTestContext({ transcript: [{ role: "lead", content: String(req.body?.question || "") }], companyId: req.body?.companyId, channel: req.body?.channel });
    if (ctx.error) return res.status(400).json({ message: ctx.error });

    const { system, library, tool, slotList } = buildDraftPromptForTesting(
      {
        lead: mockLead(ctx.company, req.body?.leadFirstName),
        company: ctx.company,
        channel: ctx.channel,
        slots: ctx.slots,
        timezone: ctx.timezone,
        kbChunks: ctx.kbChunks,
      },
      draft,
    );

    return res.json({
      system: [library, system].filter(Boolean).join("\n\n"),
      toolDescription: tool.description,
      context: {
        companyId: ctx.company.id,
        companyName: ctx.company.name,
        channel: ctx.channel,
        timezone: ctx.timezone,
        slotCount: ctx.slots.length,
        slotList,
        kbChunkCount: ctx.kbChunks.length,
      },
      retrieved: describeChunks(ctx.kbChunks),
      validation: validatePromptDraft(draft),
    });
  } catch (error) {
    console.error("[Prompt Lab] Preview failed:", error);
    return res.status(500).json({ message: "Failed to render this prompt" });
  }
};

export const promptLabChat = async (req, res) => {
  try {
    if (denyUnlessAdminAccess(req, res)) return;

    const messages = Array.isArray(req.body?.messages) ? req.body.messages.slice(-MAX_TRANSCRIPT_TURNS) : [];
    if (!messages.length) {
      return res.status(400).json({ message: "Send at least one message to test with." });
    }

    const draft = normalizeDraft(req.body?.draft || {});
    const { errors } = validatePromptDraft(draft);
    if (errors.length) {
      return res.status(400).json({ message: errors[0], errors });
    }

    const ctx = await resolveTestContext({ transcript: messages, companyId: req.body?.companyId, channel: req.body?.channel });
    if (ctx.error) return res.status(400).json({ message: ctx.error });

    if (!(await hasPlatformAi())) {
      return res.status(503).json({
        message: "No platform AI key is set. Add one under Admin → AI Keys and the lab will use it.",
      });
    }

    const startedAt = Date.now();
    const response = await runDraftTurnForTesting(
      {
        lead: mockLead(ctx.company, req.body?.leadFirstName),
        company: ctx.company,
        channel: ctx.channel,
        transcript: messages,
        slots: ctx.slots,
        timezone: ctx.timezone,
        kbChunks: ctx.kbChunks,
      },
      draft,
    );

    return res.json({
      action: response.action,
      message: response.message,
      slot_iso: response.slot_iso || null,
      location_type: response.location_type || null,
      used_kb: response.used_kb ?? null,
      handoff_reason: response.handoff_reason || null,
      optout_request: response.optout_request ?? false,
      show_calendar: response.show_calendar ?? false,
      preferred_name: response.preferred_name || null,
      qualification: updateQualification(null, response),
      open_question: readOpenQuestion(response),
      diagnostics: {
        companyName: ctx.company.name,
        timezone: ctx.timezone,
        kbChunkCount: ctx.kbChunks.length,
        slotCount: ctx.slots.length,
        latencyMs: Date.now() - startedAt,
        characters: (response.message || "").length,
      },
      retrieved: describeChunks(ctx.kbChunks),
    });
  } catch (error) {
    console.error("[Prompt Lab] Chat failed:", error);
    return res.status(500).json({ message: "The agent could not complete this turn" });
  }
};


// Website Agent prompt and operational activity in Prompt Lab.
export async function getWebsiteAgent(req, res) {
  if (denyUnlessAdminAccess(req, res)) return;
  try {
    const [saved, savedWarranty, conversations, inquiries, events] = await Promise.all([
      prisma.platformSetting.findUnique({ where: { key: WEBSITE_PROMPT_KEY } }),
      prisma.platformSetting.findUnique({ where: { key: VISITOR_HELP_KEY } }),
      prisma.websiteConversation.findMany({ orderBy: { updatedAt: "desc" }, take: 40, select: { id: true, page: true, messages: true, draft: true, collecting: true, submittedAt: true, lastError: true, updatedAt: true } }),
      prisma.b2BInquiry.findMany({ orderBy: { createdAt: "desc" }, take: 40, select: { id: true, type: true, adminSentAt: true, visitorSentAt: true, adminSmsSentAt: true, visitorSmsSentAt: true, attempts: true, nextAttemptAt: true, processingUntil: true, lastError: true, createdAt: true, payload: true } }),
      prisma.auditLog.findMany({ where: { action: { startsWith: "website_agent." } }, orderBy: { createdAt: "desc" }, take: 60, select: { action: true, targetId: true, metadata: true, createdAt: true } }),
    ]);
    res.json({ prompt: saved?.value?.prompt || WEBSITE_DEFAULT_PROMPT, defaultPrompt: WEBSITE_DEFAULT_PROMPT, warrantyPrompt: savedWarranty?.value?.prompt || VISITOR_HELP_DEFAULT, warrantyDefaultPrompt: VISITOR_HELP_DEFAULT, productGuide: WEBSITE_PRODUCT_GUIDE, conversations, inquiries, events, configuration: { ai: !!process.env.ANTHROPIC_API_KEY, smtp: !!(process.env.SMTP_USER && process.env.SMTP_PASS), sms: !!(process.env.TELNYX_API_KEY && (process.env.TELNYX_FROM_NUMBER || process.env.TELNYX_MESSAGING_PROFILE_ID)), teamEmail: !!process.env.SUPERADMIN_EMAIL, teamPhone: !!process.env.SUPERADMIN_PHONE, integration: (process.env.WEBSITE_B2B_INTAKE_SECRET || "").length >= 32, retryWorker: !!(process.env.INNGEST_EVENT_KEY && process.env.INNGEST_SIGNING_KEY) } });
  } catch (error) {
    console.error("[Website Agent Admin] Load failed", error.message);
    res.status(503).json({ message: "Cannot load Website Agent activity. Check the WebsiteConversation migration and server database logs." });
  }
}

export async function saveWebsiteAgent(req, res) {
  if (denyUnlessAdminAccess(req, res)) return;
  if (req.body?.warrantyPrompt !== undefined && req.body?.prompt !== undefined) {
    return res.status(400).json({ message: "Save one prompt at a time." });
  }
  const warranty = req.body?.warrantyPrompt !== undefined;
  const prompt = warranty ? req.body.warrantyPrompt : req.body?.prompt;
  if (typeof prompt !== "string" || prompt.length > 20000) return res.status(400).json({ message: "Prompt must be text, at most 20,000 characters." });
  const key = warranty ? VISITOR_HELP_KEY : WEBSITE_PROMPT_KEY;
  const value = { prompt: prompt.trim() || (warranty ? VISITOR_HELP_DEFAULT : WEBSITE_DEFAULT_PROMPT) };
  try {
    await prisma.platformSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
    await writeAuditLog({ req, action: warranty ? "website_agent.warranty_prompt_saved" : "website_agent.prompt_saved", targetType: "PlatformSetting", targetId: key });
    res.json({ success: true });
  } catch { res.status(503).json({ message: "Unable to save the Website Agent prompt." }); }
}

export async function retryWebsiteNotification(req, res) {
  if (denyUnlessAdminAccess(req, res)) return;
  try {
    const inquiry = await prisma.b2BInquiry.findUnique({ where: { id: req.params.id } });
    if (!inquiry) return res.status(404).json({ message: "Inquiry not found." });
    if (inquiry.processingUntil && inquiry.processingUntil > new Date()) return res.status(409).json({ message: "A delivery attempt is already running." });
    await prisma.b2BInquiry.update({ where: { id: inquiry.id }, data: { nextAttemptAt: new Date() } });
    const result = await deliverWebsiteInquiry(inquiry.id, { retrySms: true });
    await writeAuditLog({ req, action: "website_agent.notification_retry", targetType: "B2BInquiry", targetId: inquiry.id, metadata: result });
    res.json(result);
  } catch { res.status(503).json({ message: "Retry failed. Check the inquiry error and server logs." }); }
}
