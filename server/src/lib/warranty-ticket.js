import prisma from "./prisma.js";
import { normalizePriority } from "./warranty-classify.js";
import { nextTicketNumber } from "./ticket-number.js";
import { syncTicketToERP } from "../services/erp-service.js";
import { MessagingService } from "../services/messaging-service.js";
import { notifyTicketCreated } from "../services/notification-service.js";
import { attachConversationPhotos } from "../services/warranty-photos.service.js";

const MAX_SUMMARY_TURNS = 14;
const MAX_SUMMARY_CHARS = 4000;

export function ticketUrlFor(ticketId) {
  const base = (process.env.NEXT_PUBLIC_URL || "").replace(/\/+$/, "");
  if (!base) return null;
  return `${base}/warranty/tickets/${ticketId}`;
}

function buildChatSummary(transcript, { maxTurns = MAX_SUMMARY_TURNS } = {}) {
  const turns = Array.isArray(transcript) ? transcript : [];
  if (turns.length === 0) return null;

  const recent = turns.slice(-maxTurns);
  const lines = recent.map((t) => {
    const who = t.role === "agent" ? "Assistant" : "Homeowner";
    const content = String(t.content || "").replace(/\s+/g, " ").trim();
    return `${who}: ${content}`;
  });

  const body = lines.join("\n");
  const elided = turns.length > recent.length
    ? `[earlier ${turns.length - recent.length} message(s) not shown]\n`
    : "";

  return `${elided}${body}`.slice(0, MAX_SUMMARY_CHARS);
}

function buildExtractedInfo({ classification, coverage, property }) {
  const info = {
    location: classification?.location || null,
    symptom: classification?.symptom || null,
    areaOfHome: property?.areaOfHome || null,
    propertyAddress: property?.address || null,
    coverageStatus: coverage?.status || null,
    coverageEndDate: coverage?.endDate ? new Date(coverage.endDate).toISOString() : null,
    classifiedBy: classification?.source || null,
    language: classification?.language || null,
  };

  const hasAny = Object.values(info).some((v) => v !== null && v !== "");
  return hasAny ? JSON.stringify(info) : null;
}

export function buildKbReferences(kbRefs) {
  const refs = Array.isArray(kbRefs) ? kbRefs : [];
  if (refs.length === 0) return null;

  const seen = new Map();
  for (const ref of refs) {
    if (!ref?.documentId || seen.has(ref.documentId)) continue;
    seen.set(ref.documentId, {
      documentId: ref.documentId,
      name: ref.name || "",
      category: ref.category || null,
      scope: ref.scope || null,
    });
  }

  return seen.size > 0 ? JSON.stringify([...seen.values()]) : null;
}

export async function createWarrantyTicket({
  companyId,
  homeownerId = null,
  email = null,
  propertyId = null,
  classification = null,
  description = "",
  transcript = null,
  kbRefs = null,
  coverage = null,
  ticketType = "AI Chat",
  conversationId = null,
  // "RESOLVED" records an issue the homeowner fixed during the chat: it is on
  // file and counted, but nobody needs to act on it.
  status = "OPEN",
}) {
  let homeowner = null;
  if (homeownerId) {
    homeowner = await prisma.user.findUnique({
      where: { id: homeownerId },
      include: { properties: true },
    });
  } else if (email) {
    homeowner = await prisma.user.findUnique({
      where: { email: String(email).toLowerCase().trim() },
      include: { properties: true },
    });
  }

  if (!homeowner) {
    console.warn("[Warranty Ticket] No homeowner resolved — refusing to file an unattributed ticket.");
    return null;
  }

  let selectedPropertyId = propertyId || null;
  if (!selectedPropertyId && homeowner.properties?.length === 1) {
    selectedPropertyId = homeowner.properties[0].id;
  }
  if (!selectedPropertyId && (homeowner.properties?.length || 0) > 1) {
    console.warn(
      `[Warranty Ticket] Homeowner ${homeowner.id} has ${homeowner.properties.length} properties and none was selected — filing without one.`,
    );
  }

  let property = null;
  if (selectedPropertyId) {
    property =
      homeowner.properties?.find((p) => p.id === selectedPropertyId) ||
      (await prisma.property.findUnique({ where: { id: selectedPropertyId } }).catch(() => null));
  }

  const resolvedInChat = status === "RESOLVED";
  const isEmergency = !!classification?.isEmergency;
  const priority = normalizePriority(classification?.priority, {
    isEmergency,
    text: String(description || classification?.summary || ""),
  });
  const issueType = String(classification?.issueType || "General Warranty").slice(0, 80);

  const ticketCompanyId = homeowner.companyId ?? companyId ?? null;
  // One ticket per conversation: the row lock makes a retry after a timeout, or
  // a double submit, find the first ticket instead of filing a second.
  let duplicateOf = null;
  const ticket = await prisma.$transaction(async (tx) => {
    if (conversationId) {
      const [row] = await tx.$queryRaw`SELECT "ticketId" FROM "WarrantyConversation" WHERE id = ${conversationId} FOR UPDATE`;
      if (row?.ticketId) {
        duplicateOf = await tx.ticket.findUnique({ where: { id: row.ticketId } });
        if (duplicateOf) return duplicateOf;
      }
    }
    const created = await tx.ticket.create({
    data: {
      // id is omitted — Supabase/Prisma auto-assigns a cuid
      number: await nextTicketNumber(tx, ticketCompanyId),
      issueType,
      ticketType,
      description: String(description || classification?.summary || "").slice(0, 5000) || null,
      chatSummary: buildChatSummary(transcript),
      extractedInfo: buildExtractedInfo({ classification, coverage, property }),
      kbReferences: buildKbReferences(kbRefs),
      propertyId: selectedPropertyId || null,
      homeownerId: homeowner.id,
      companyId: ticketCompanyId,
      isEmergency,
      priority,
      status: resolvedInChat ? "RESOLVED" : "OPEN",
      // A fixed issue must not open a work order in the builder's ERP.
      erpSyncStatus: resolvedInChat ? "SKIPPED" : "PENDING",
    },
    });
    if (conversationId) {
      await tx.warrantyConversation.update({ where: { id: conversationId }, data: { ticketId: created.id } });
    }
    return created;
  });

  if (duplicateOf) {
    console.log(`[Warranty Ticket] Conversation ${conversationId} already has #${ticket.id} — not filing again.`);
    return { ticket, ticketUrl: ticketUrlFor(ticket.id), duplicate: true };
  }

  if (!resolvedInChat) {
    try {
      await syncTicketToERP(ticket.id, { reason: isEmergency ? "escalation" : "creation" });
    } catch (err) {
      console.error(`[Warranty Ticket] ERP sync failed for #${ticket.id}:`, err.message);
    }
  }

  // Photos taken in the chat move onto the ticket before anyone is told about
  // it, so the notification and the ticket page both have them.
  const photos = await attachConversationPhotos(conversationId, ticket.id).catch((err) => {
    console.error(`[Warranty Ticket] Could not attach photos to #${ticket.id}:`, err.message);
    return 0;
  });

  if (!resolvedInChat) await notifyTicketCreated(ticket.id);

  console.log(
    `[Warranty Ticket] #${ticket.id} filed for ${homeowner.email} ` +
    `(${issueType}, ${priority}${isEmergency ? ", EMERGENCY" : ""}${photos ? `, ${photos} photo(s)` : ""}).`,
  );

  return { ticket, ticketUrl: ticketUrlFor(ticket.id) };
}

export async function escalateWarrantyTicket(ticketId, { reason = "Emergency detected." } = {}) {
  if (!ticketId) return null;

  const existing = await prisma.ticket.findUnique({ where: { id: ticketId } }).catch(() => null);
  if (!existing) return null;
  // An emergency on a resolved ticket reopens it: the team must see it in the open queue again.
  const reopen = existing.status === "RESOLVED";
  if (existing.isEmergency && !reopen) return existing;

  const ticket = await prisma.ticket.update({
    where: { id: ticketId },
    data: {
      isEmergency: true,
      priority: "URGENT",
      ...(reopen && { status: "OPEN" }),
      description: existing.description
        ? `${existing.description}\n\n[Escalated] ${reason}`.slice(0, 5000)
        : String(reason).slice(0, 5000),
    },
  });

  try {
    await syncTicketToERP(ticket.id, { reason: "escalation" });
  } catch (err) {
    console.error(`[Warranty Ticket] ERP escalation sync failed for #${ticket.id}:`, err.message);
  }

  {
    try {
      await MessagingService.notifyTicketStatusChange(ticket.id, ticket.status);
    } catch (err) {
      console.error(`[Warranty Ticket] Escalation notice failed for #${ticket.id}:`, err.message);
    }
  }

  return ticket;
}

/**
 * The homeowner says a resolved issue is back: the ticket returns to the open queue with their
 * words added, and the team is told. null when the ticket is not RESOLVED (nothing to reopen).
 */
export async function reopenWarrantyTicket(ticketId, note) {
  if (!ticketId) return null;
  const existing = await prisma.ticket.findUnique({ where: { id: ticketId } }).catch(() => null);
  if (!existing || existing.status !== "RESOLVED") return null;

  const ticket = await prisma.ticket.update({
    where: { id: ticketId },
    data: {
      status: "OPEN",
      description: `${existing.description || ""}\n\n[Reopened] Homeowner: ${String(note || "").trim()}`.trim().slice(0, 5000),
    },
  });
  try {
    await MessagingService.notifyTicketStatusChange(ticket.id, ticket.status);
  } catch (err) {
    console.error(`[Warranty Ticket] Reopen notice failed for #${ticket.id}:`, err.message);
  }
  return ticket;
}
