import { waitUntil } from "@vercel/functions";
import prisma from "../lib/prisma.js";
import { isLeadPhoneError } from "../lib/lead-phone.js";
import { triggerAutomation } from "../lib/automation-events.js";
import { findDuplicateLead, resolveMergedField } from "../lib/lead-dedup.js";
import { writeBackLeadToSalesforce, pushLeadToSalesforce } from "../services/salesforce-writeback.js";
import { DEFAULT_LEAD_STATUSES, LEAD_STATUS } from "../lib/lead-statuses.js";
import { roomInCommunity } from "../lib/communities.js";
import { createHomeownerAccount, passwordSetupLink } from "../lib/homeowner-account.js";
import { getAvailabilitySetting } from "../services/scheduling-service.js";
import { coverageTermFor } from "./properties.controller.js";
import { NON_PLUS_ONE_TAG, PHONE_ERROR, toE164, usablePhone } from "../services/sms.service.js";
import { MessagingService } from "../services/messaging-service.js";
import { Templates } from "../services/templates.js";
import { invalidateSalesSuggestions } from "../services/sales-suggestions.service.js";
import { recordHandoffFailure, resolveHandoffFailures } from "../lib/dead-letter.js";
import { checkPlanRoom, planRoom } from "../lib/plan-limits.js";

const LEADS_DEFAULT_PAGE_SIZE = 25;
const LEADS_MAX_PAGE_SIZE = 200;
const ALLOWED_LEAD_STATUSES = new Set(DEFAULT_LEAD_STATUSES);

function qs(value, fallback = "") {
  if (value === undefined || value === null) return fallback;
  return Array.isArray(value) ? String(value[0] ?? fallback) : String(value);
}

async function distinctLeadTags({ companyId, ownerId, includeArchived }) {
  const rows = await prisma.$queryRaw`
    SELECT DISTINCT unnest(tags) AS tag
    FROM "Lead"
    WHERE "companyId" = ${companyId}
      AND (${includeArchived}::boolean OR archived = false)
      AND (${ownerId}::text IS NULL OR "ownerId" = ${ownerId})
    ORDER BY tag ASC
  `;
  return rows.map((r) => r.tag).filter(Boolean);
}

/** The agent's scores and notes are for the sales team, so a homeowner looking at their own lead doesn't get them. */
function hideScores(lead, user) {
  if (user.role.toUpperCase() !== "HOMEOWNER" || !lead.customFields) return lead;
  return {
    ...lead,
    customFields: { ...lead.customFields, qualification: undefined, aiConversationSummary: undefined, trustOrHesitation: undefined },
  };
}

export const getLeads = async (req, res) => {
  const search = qs(req.query.search);
  const status = qs(req.query.status, "all");
  const tag = qs(req.query.tag, "all");
  const includeArchived = qs(req.query.includeArchived) === "true";
  const rawSize = parseInt(qs(req.query.pageSize) || qs(req.query.limit), 10);
  const pageSize = Math.min(
    Math.max(
      Number.isFinite(rawSize) && rawSize > 0
        ? rawSize
        : LEADS_DEFAULT_PAGE_SIZE,
      1,
    ),
    LEADS_MAX_PAGE_SIZE,
  );
  const rawPage = parseInt(qs(req.query.page), 10);
  const page = Math.max(Number.isFinite(rawPage) ? rawPage : 1, 1);

  const companyId = req.user.companyId;
  const where = { companyId };
  const now = new Date();
  if (!includeArchived) {
    where.archived = false;
  }

  // Homeowners only ever see their own leads; builders can ask for theirs with owner=me ("My leads").
  const ownerId =
    req.user.role.toUpperCase() === "HOMEOWNER" || qs(req.query.owner) === "me" ? req.user.id : null;
  if (ownerId) {
    where.ownerId = ownerId;
  }

  if (status !== "all") {
    where.status = status;
  }

  if (tag !== "all") {
    where.tags = { has: tag };
  }

  if (search) {
    where.OR = [
      { firstName: { contains: search, mode: "insensitive" } },
      { lastName: { contains: search, mode: "insensitive" } },
      { email: { contains: search, mode: "insensitive" } },
      { phone: { contains: search, mode: "insensitive" } },
    ];
  }

  const [leads, total, availableTags, { timezone }] = await Promise.all([
    prisma.lead.findMany({
      where,
      include: {
        owner: {
          select: { name: true, email: true },
        },
        appointments: {
          where: { status: { not: "CANCELLED" }, time: { gte: now } },
          orderBy: { time: "asc" },
          take: 1,
          select: {
            id: true,
            title: true,
            time: true,
            endTime: true,
            durationMinutes: true,
            status: true,
            agent: { select: { id: true, name: true, email: true, role: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.lead.count({ where }),
    distinctLeadTags({ companyId, ownerId, includeArchived }),
    getAvailabilitySetting(companyId),
  ]);

  return res.json({
    leads: leads.map(({ appointments, ...lead }) => ({
      ...hideScores(lead, req.user),
      upcomingAppointment: appointments[0] ? { ...appointments[0], timezone } : null,
    })),
    total,
    page,
    pageSize,
    totalPages: Math.max(Math.ceil(total / pageSize), 1),
    availableTags,
  });
};

export const getLead = async (req, res) => {
  const companyId = req.user.companyId;

  const lead = await prisma.lead.findFirst({
    where: { id: req.params.id, companyId },
    include: {
      owner: { select: { id: true, name: true, email: true } },
      appointments: {
        orderBy: { time: "asc" },
        select: {
          id: true,
          title: true,
          time: true,
          endTime: true,
          durationMinutes: true,
          status: true,
          locationType: true,
          notes: true,
        },
      },
      campaignEnrollments: {
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          status: true,
          createdAt: true,
          campaign: { select: { id: true, name: true } },
        },
      },
      schedulingConversations: {
        orderBy: { updatedAt: "desc" },
        take: 20,
        select: {
          id: true,
          channel: true,
          mode: true,
          status: true,
          turnCount: true,
          transcript: true,
          createdAt: true,
          updatedAt: true,
        },
      },
    },
  });

  if (!lead) {
    return res.status(404).json({ message: "Lead not found" });
  }

  if (req.user.role.toUpperCase() === "HOMEOWNER" && lead.ownerId !== req.user.id) {
    return res.status(404).json({ message: "Lead not found" });
  }

  const agents = await prisma.user.findMany({
    where: { companyId, role: { in: ["ADMIN", "STAFF"] } },
    select: { id: true, name: true, email: true },
    orderBy: { name: "asc" },
  });

  let sharedNumberOptOut = false;
  const digits = lead.phone ? lead.phone.replace(/\D/g, "") : "";
  if (digits) {
    const rows = await prisma.suppressionList.findMany({
      where: {
        OR: [{ companyId }, { companyId: null }],
        value: { equals: digits, mode: "insensitive" },
      },
      select: { companyId: true },
    });
    sharedNumberOptOut = rows.some((r) => r.companyId === null) && !rows.some((r) => r.companyId === companyId);
  }

  const { timezone } = await getAvailabilitySetting(companyId);
  return res.json({ lead: { ...hideScores(lead, req.user), timezone, sharedNumberOptOut }, agents, statuses: DEFAULT_LEAD_STATUSES });
};

export const createLead = async (req, res) => {
  const {
    firstName,
    lastName,
    email,
    phone,
    street,
    city,
    state,
    zipCode,
    status,
    tags,
    emailOptIn,
    smsOptIn,
    consentSource,
    customFields,
  } = req.body;

  if (!firstName || !lastName) {
    return res
      .status(400)
      .json({ message: "First name and last name are required." });
  }

  if (status && !ALLOWED_LEAD_STATUSES.has(status)) {
    return res.status(400).json({ message: "Invalid lead status." });
  }
  if (phone && !toE164(phone)) return res.status(400).json({ message: PHONE_ERROR });
  await checkPlanRoom(req.user.companyId, "activeLeads");

  const lead = await prisma.lead.create({
    data: {
      companyId: req.user.companyId,
      source: "MANUAL",
      firstName,
      lastName,
      email: email || null,
      phone: phone || null,
      street: street || null,
      city: city || null,
      state: state || null,
      zipCode: zipCode || null,
      status: status || LEAD_STATUS.NEW,
      ownerId: req.user.id,
      tags: tags || [],
      emailOptIn: !!emailOptIn,
      smsOptIn: !!smsOptIn,
      consentSource:
        consentSource || (emailOptIn || smsOptIn ? "Manual Form" : null),
      consentTimestamp: emailOptIn || smsOptIn ? new Date() : null,
      customFields: customFields || null,
    },
  });
  await triggerAutomation({
    companyId: lead.companyId,
    leadId: lead.id,
    event: "MANUAL_CREATION",
  });
  waitUntil(pushLeadToSalesforce(lead.companyId, lead.id));

  return res.json(lead);
};

async function afterStatusChange(companyId, leadId, status, previousStatus) {
  try {
    const { inngest } = await import("../lib/inngest.js");
    await inngest.send({
      name: "campaign.exit",
      data: { leadId, reason: "STATUS_CHANGE", newStatus: status },
    });
  } catch (e) {
    console.error(`[Lead Update] campaign.exit not queued for ${leadId}:`, e?.message || e);
  }

  try {
    await triggerAutomation({
      companyId,
      leadId,
      event: "STATUS_CHANGE",
      context: { newStatus: status, previousStatus },
    });
  } catch (e) {
    console.error(`[Lead Update] STATUS_CHANGE automation not triggered for ${leadId}:`, e?.message || e);
  }
}

export async function sendHomeownerWelcome(companyId, homeownerId) {
  const [company, homeowner] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { name: true, email: true } }),
    prisma.user.findFirst({
      where: { id: homeownerId, companyId, role: "HOMEOWNER" },
      select: { name: true, email: true, properties: { select: { address: true, coverageTerm: true }, take: 1 } },
    }),
  ]);
  if (!homeowner) throw new Error("Homeowner not found");
  const home = homeowner.properties[0];
  const link = await passwordSetupLink(homeowner.email);
  const r = await MessagingService.sendEmail({
    companyId,
    to: homeowner.email,
    subject: `Welcome home - your ${company?.name || "warranty"} account`,
    html: Templates.getHomeownerWelcomeEmail(
      {
        name: homeowner.name || "there",
        address: home?.address,
        coverageEnd: home?.coverageTerm?.toLocaleDateString("en-US", { dateStyle: "long" }),
      },
      link,
      company?.name || "Aiforhomebuilder",
    ),
    fromName: company?.name || undefined,
    fromEmail: company?.email || undefined,
    source: "homeowner-welcome",
  });
  if (!r.success) throw new Error(r.error || r.reason || "not delivered");
}

export async function runCloseWon(companyId, id, body = {}) {
  try {
    const { salesHomeId, communityId, address, closingDate } = body;

    const lead = await prisma.lead.findFirst({ where: { id, companyId } });
    if (!lead) return reply(404, { message: "Lead not found" });
    if (lead.status === LEAD_STATUS.CLOSED_WON) {
      return reply(400, { message: "This lead is already Closed Won." });
    }
    if (!lead.email) {
      return reply(400, { message: "Add an email address to this lead first. The homeowner signs in with it." });
    }

    const coeDate = closingDate ? new Date(closingDate) : new Date();
    if (Number.isNaN(coeDate.getTime())) return reply(400, { message: "Enter a valid closing date." });

    // Where they bought: a home from Sales > Homes, or a community + address.
    let home = null;
    let place;
    if (salesHomeId) {
      home = await prisma.salesHome.findFirst({ where: { id: salesHomeId, companyId } });
      if (!home) return reply(400, { message: "That home was not found." });
      if (home.status === "SOLD") return reply(400, { message: "That home is already sold." });
      place = { communityId: home.communityId, address: home.address, city: home.city, state: home.state, zipCode: home.zipCode };
    } else {
      if (!communityId || !String(address || "").trim()) {
        return reply(400, { message: "Choose the home, or a community and address." });
      }
      const community = await prisma.community.findFirst({ where: { id: communityId, companyId }, select: { id: true } });
      if (!community) return reply(400, { message: "That community was not found." });
      if ((await roomInCommunity(communityId)) <= 0) {
        return reply(400, { message: "That community is full." });
      }
      place = { communityId, address: String(address).trim(), city: lead.city, state: lead.state, zipCode: lead.zipCode };
    }
    await checkPlanRoom(companyId, "homes");

    // Reuse a homeowner already on file for this builder; refuse anyone else's account.
    const name = `${lead.firstName} ${lead.lastName === "-" ? "" : lead.lastName}`.trim();
    let homeowner = await prisma.user.findUnique({ where: { email: lead.email } });
    let created = false;
    if (homeowner) {
      if (homeowner.role !== "HOMEOWNER" || homeowner.companyId !== companyId) {
        return reply(400, { message: `${lead.email} already belongs to another account.` });
      }
      const owned = await prisma.property.findFirst({ where: { homeownerId: homeowner.id }, select: { address: true } });
      if (owned) {
        return reply(400, { message: `This homeowner already has a home registered (${owned.address}).` });
      }
    } else {
      try {
        homeowner = await createHomeownerAccount({
          name,
          email: lead.email,
          phone: toE164(lead.phone) || null,
          companyId,
        });
        created = true;
      } catch (err) {
        if (err.status === 400) return reply(400, { message: err.message });
        throw err;
      }
    }

    const coverageTerm = coverageTermFor(coeDate);
    const [property] = await prisma.$transaction([
      prisma.property.create({
        data: { ...place, coeDate, coverageTerm, homeownerId: homeowner.id, companyId },
      }),
      ...(home ? [prisma.salesHome.update({ where: { id: home.id }, data: { status: "SOLD" } })] : []),
      prisma.lead.update({ where: { id }, data: { status: LEAD_STATUS.CLOSED_WON } }),
    ]);

    await afterStatusChange(companyId, id, LEAD_STATUS.CLOSED_WON, lead.status);
    waitUntil(writeBackLeadToSalesforce(companyId, id, { status: LEAD_STATUS.CLOSED_WON }).catch((e) =>
      console.error("[Close Won] Salesforce write-back failed:", e?.message || e),
    ));
    if (home) invalidateSalesSuggestions(companyId);

    // The welcome is the homeowner's only way in, so say so when it fails.
    let notice = null;
    if (created) {
      try {
        await sendHomeownerWelcome(companyId, homeowner.id);
      } catch (e) {
        console.error(`[Close Won] Welcome email to ${lead.email} failed:`, e?.message || e);
        notice = "Closed Won, but the welcome email did not send. Ask the homeowner to use 'Forgot password' with their email to sign in.";
      }
    }

    return reply(200, { success: true, homeownerId: homeowner.id, propertyId: property.id, createdHomeowner: created, notice });
  } catch (error) {
    if (error.code === "PLAN_LIMIT_REACHED") return reply(403, { message: error.message });
    console.error("[Close Won] Error:", error);
    return reply(500, {
      message: "Could not complete the hand-off. Please try again.",
      detail: String(error?.message || error),
    });
  }
}

const reply = (status, body) => ({ status, body });

export const closeLeadWon = async (req, res) => {
  const companyId = req.user.companyId;
  const leadId = req.params.id;
  const body = req.body || {};
  const { status, body: out } = await runCloseWon(companyId, leadId, body);

  // Anything that did not fully work lands in Admin > Hand-off Issues.
  if (status >= 400 || out.notice) {
    await recordHandoffFailure({
      companyId,
      leadId,
      payload: {
        request: body,
        requestedBy: req.user.email || req.user.id,
        partial: status < 400,
        homeownerId: out.homeownerId || null,
      },
      error: out.notice || out.detail || out.message,
    });
  } else {
    await resolveHandoffFailures(companyId, leadId);
  }
  const { detail: _detail, ...visible } = out;
  return res.status(status).json(visible);
};

export const importLeads = async (req, res) => {
  const { leadsList, mergeStrategy, attested } = req.body;

  if (!attested) {
    return res.status(400).json({
      message:
        "You must attest that contacts have consented to be contacted.",
    });
  }

  if (!leadsList || !Array.isArray(leadsList)) {
    return res.status(400).json({ message: "Invalid lead list payload." });
  }

  // Check homeowner limits
  if (req.user.role.toUpperCase() === "HOMEOWNER") {
    const existingCount = await prisma.lead.count({
      where: { ownerId: req.user.id },
    });
    const limit = 500;
    if (existingCount + leadsList.length > limit) {
      return res.status(400).json({
        message: `Homeowner accounts are limited to a maximum of ${limit} leads total. You currently have ${existingCount} leads and are trying to import ${leadsList.length}.`,
      });
    }
  }

  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  const errors = [];
  let room = await planRoom(req.user.companyId, "activeLeads");

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  for (let i = 0; i < leadsList.length; i++) {
    const rowNum = i + 1;
    const rawLead = leadsList[i];
    const {
      firstName,
      lastName,
      email,
      phone: rawPhone,
      street,
      city,
      state,
      zipCode,
      tags: rawTags,
      emailOptIn,
      smsOptIn,
    } = rawLead;
    const phone = usablePhone(rawPhone);
    const tags = rawPhone && !phone ? [...(rawTags || []), NON_PLUS_ONE_TAG] : rawTags;

    if (!firstName || !lastName) {
      errors.push({
        row: rowNum,
        name: `${firstName || ""} ${lastName || ""}`,
        reason: "First name and last name are required.",
      });
      continue;
    }

    if (email && !emailRegex.test(email)) {
      errors.push({
        row: rowNum,
        name: `${firstName} ${lastName}`,
        reason: `Invalid email format: ${email}`,
      });
      continue;
    }

    try {
      const duplicateLead = await findDuplicateLead(
        req.user.companyId,
        email,
        phone,
      );

      const optInSource =
        emailOptIn || smsOptIn ? "CSV Import Opt-in Column" : null;
      const optInTimestamp = emailOptIn || smsOptIn ? new Date() : null;

      if (duplicateLead) {
        if (mergeStrategy === "skip") {
          skippedCount++;
          continue;
        } else if (mergeStrategy === "update") {
          const isCrmOwned = !!duplicateLead.externalId;
          await prisma.lead.update({
            where: { id: duplicateLead.id },
            data: {
              firstName: resolveMergedField(
                firstName,
                duplicateLead.firstName,
                isCrmOwned,
              ),
              lastName: resolveMergedField(
                lastName,
                duplicateLead.lastName,
                isCrmOwned,
              ),
              street: resolveMergedField(
                street,
                duplicateLead.street,
                isCrmOwned,
              ),
              city: resolveMergedField(city, duplicateLead.city, isCrmOwned),
              state: resolveMergedField(state, duplicateLead.state, isCrmOwned),
              zipCode: resolveMergedField(
                zipCode,
                duplicateLead.zipCode,
                isCrmOwned,
              ),
              tags: Array.from(
                new Set([...(duplicateLead.tags || []), ...(tags || [])]),
              ),
              emailOptIn:
                emailOptIn !== undefined
                  ? !!emailOptIn
                  : duplicateLead.emailOptIn,
              smsOptIn:
                smsOptIn !== undefined ? !!smsOptIn : duplicateLead.smsOptIn,
              consentSource: optInSource || duplicateLead.consentSource,
              consentTimestamp:
                optInTimestamp || duplicateLead.consentTimestamp,
            },
          });
          updatedCount++;
          continue;
        }
      }

      // Create new
      if (room <= 0) {
        errors.push({ row: rowNum, name: `${firstName} ${lastName}`, reason: "Your plan's limit of active leads is reached. Archive leads or upgrade to add more." });
        continue;
      }
      room--;
      await prisma.lead.create({
        data: {
          companyId: req.user.companyId,
          source: "CSV",
          firstName,
          lastName,
          email: email || null,
          phone: phone || null,
          street: street || null,
          city: city || null,
          state: state || null,
          zipCode: zipCode || null,
          status: LEAD_STATUS.NEW,
          ownerId: req.user.id,
          tags: tags || [],
          emailOptIn: !!emailOptIn,
          smsOptIn: !!smsOptIn,
          consentSource: optInSource,
          consentTimestamp: optInTimestamp,
        },
      });

      createdCount++;
    } catch (error) {
      if (!isLeadPhoneError(error)) throw error;
      errors.push({ row: rowNum, name: `${firstName} ${lastName}`, reason: error.message });
    }
  }

  return res.json({
    totalProcessed: leadsList.length,
    createdCount,
    updatedCount,
    skippedCount,
    errorsCount: errors.length,
    errors,
  });
};

export const deleteLead = async (req, res) => {
  const { id } = req.params;

  const lead = await prisma.lead.findUnique({
    where: { id },
  });

  if (!lead || lead.companyId !== req.user.companyId) {
    return res.status(404).json({ message: "Lead not found." });
  }

  if (
    req.user.role.toUpperCase() === "HOMEOWNER" &&
    lead.ownerId !== req.user.id
  ) {
    return res
      .status(403)
      .json({ message: "You do not have permission to delete this lead." });
  }

  await prisma.lead.delete({
    where: { id },
  });

  return res.json({ message: "Lead deleted successfully." });
};

export const updateLead = async (req, res) => {
  const { id } = req.params;

  const lead = await prisma.lead.findUnique({
    where: { id },
  });

  if (!lead || lead.companyId !== req.user.companyId) {
    return res.status(404).json({ message: "Lead not found." });
  }

  if (
    req.user.role.toUpperCase() === "HOMEOWNER" &&
    lead.ownerId !== req.user.id
  ) {
    return res
      .status(403)
      .json({ message: "You do not have permission to update this lead." });
  }

  const {
    firstName,
    lastName,
    email,
    phone,
    street,
    city,
    state,
    zipCode,
    status,
    ownerId,
    tags,
    emailOptIn,
    smsOptIn,
    consentSource,
    customFields,
  } = req.body;

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (email && !emailRegex.test(email)) {
    return res.status(400).json({ message: "Invalid email format." });
  }
  if (status !== undefined && !ALLOWED_LEAD_STATUSES.has(status)) {
    return res.status(400).json({ message: "Invalid lead status." });
  }
  // An older non-+1 number on file doesn't block edits to the rest of the lead.
  if (phone && phone !== lead.phone && !toE164(phone)) {
    return res.status(400).json({ message: PHONE_ERROR });
  }

  if (ownerId !== undefined && ownerId !== null) {
    if (req.user.role.toUpperCase() === "HOMEOWNER") {
      return res.status(403).json({ message: "You cannot reassign a lead." });
    }
    const agent = await prisma.user.findFirst({
      where: { id: ownerId, companyId: req.user.companyId, role: { in: ["ADMIN", "STAFF"] } },
      select: { id: true },
    });
    if (!agent) {
      return res.status(400).json({ message: "That agent is not part of this company." });
    }
  }

  const updateData = {};
  if (firstName !== undefined) updateData.firstName = firstName;
  if (lastName !== undefined) updateData.lastName = lastName;
  if (email !== undefined) updateData.email = email || null;
  if (phone !== undefined) updateData.phone = phone || null;
  if (street !== undefined) updateData.street = street || null;
  if (city !== undefined) updateData.city = city || null;
  if (state !== undefined) updateData.state = state || null;
  if (zipCode !== undefined) updateData.zipCode = zipCode || null;
  if (status !== undefined) updateData.status = status;
  if (ownerId !== undefined) updateData.ownerId = ownerId || null;
  if (tags !== undefined) updateData.tags = tags;
  if (emailOptIn !== undefined) updateData.emailOptIn = !!emailOptIn;
  if (smsOptIn !== undefined) updateData.smsOptIn = !!smsOptIn;
  if (consentSource !== undefined) updateData.consentSource = consentSource;
  if (customFields !== undefined) updateData.customFields = customFields;

  if (
    (emailOptIn !== undefined && !!emailOptIn !== lead.emailOptIn) ||
    (smsOptIn !== undefined && !!smsOptIn !== lead.smsOptIn)
  ) {
    updateData.consentTimestamp = new Date();
    if (!updateData.consentSource && !lead.consentSource) {
      updateData.consentSource = "Manual Update";
    }
  }

  const updatedLead = await prisma.lead.update({
    where: { id },
    data: updateData,
    include: {
      owner: {
        select: { name: true, email: true },
      },
    },
  });

  if (status !== undefined && status !== lead.status) {
    await afterStatusChange(req.user.companyId, id, status, lead.status);
  }
  const writeBack = {};
  if (status !== undefined && status !== lead.status)
    writeBack.status = status;
  if (emailOptIn !== undefined && !!emailOptIn !== lead.emailOptIn)
    writeBack.emailOptIn = !!emailOptIn;
  if (smsOptIn !== undefined && !!smsOptIn !== lead.smsOptIn)
    writeBack.smsOptIn = !!smsOptIn;
  if (Object.keys(writeBack).length > 0) {
    waitUntil(writeBackLeadToSalesforce(req.user.companyId, id, writeBack).catch((e) =>
      console.error(
        "[Lead Update] Salesforce write-back failed:",
        e?.message || e,
      ),
    ));
  }

  return res.json(updatedLead);
};

