import prisma from "../lib/prisma.js";
import { ticketRef } from "../lib/ticket-number.js";
import { MessagingService } from "./messaging-service.js";
import { Templates, SmsTemplates } from "./templates.js";
import { MailService } from "./mail-service.js";
import { homeownerWants } from "../lib/alert-prefs.js";


const portalUrl = () => process.env.NEXT_PUBLIC_URL || "";

const emailIsConfigured = () => MailService.hasPlatformSender();

export async function companyAdmins(companyId) {
  if (!companyId) return [];
  return prisma.user.findMany({
    where: { companyId, role: "ADMIN" },
    select: { id: true, email: true, name: true },
  });
}

export async function writeNotifications(rows) {
  if (!rows.length) return [];
  await prisma.notification.createMany({ data: rows });
  return rows;
}

export async function notifyTicketCreated(ticketId, { sendEmail = true } = {}) {
  try {
    const ticket = await prisma.ticket.findUnique({
      where: { id: ticketId },
      include: {
        homeowner: { include: { company: true } },
        property: { select: { address: true } },
      },
    });
    if (!ticket) return { ok: false, reason: "ticket not found" };

    const companyId = ticket.companyId || ticket.homeowner?.companyId || null;
    const company = ticket.homeowner?.company || null;
    const companyName = company?.name || "Aiforhomebuilder";
    const homeownerName = ticket.homeowner?.name || "Homeowner";
    const address = ticket.property?.address || null;
    const link = `/warranty/tickets/${ticket.id}`;

    const admins = await companyAdmins(companyId);

    const emailConfigured = emailIsConfigured();
    const emailReady = sendEmail && emailConfigured;
    const emailFallback = sendEmail && !emailConfigured;

    if (companyId && admins.length) {
      await writeNotifications(
        admins.map((a) => ({
          companyId,
          userId: a.id,
          workspace: "WARRANTY",
          type: "TICKET_CREATED",
          title: ticket.isEmergency
            ? `Emergency ticket ${ticketRef(ticket)}`
            : `New ticket ${ticketRef(ticket)}`,
          body: `${homeownerName} reported "${ticket.issueType}"${address ? ` at ${address}` : ""}.`,
          link,
          ticketId: ticket.id,
          emailFallback,
        })),
      );
    }

    if (!sendEmail) {
      console.info(
        `[Ticket Notify] #${ticket.id}: in-portal only — email suppressed by the creator.`,
      );
      return {
        ok: true,
        notified: admins.length,
        emailed: 0,
        emailConfigured: null,
        emailSkipped: true,
      };
    }

    // "Service request replies" switches (Profile → Alert settings) control this status update.
    if (homeownerWants(ticket.homeowner, "replies", "text")) {
      await MessagingService.sendWarrantySms({
        companyId,
        to: ticket.homeowner?.phone,
        body: SmsTemplates.getTicketCreatedSms(ticketRef(ticket), ticket.issueType, `${portalUrl()}${link}`),
        source: "ticket-created",
      });
    }

    if (!emailReady) {
      console.warn(
        `[Ticket Notify] #${ticket.id}: in-portal only — workspace has no email credentials configured.`,
      );
      return { ok: true, notified: admins.length, emailed: 0, emailConfigured: false };
    }

    let emailed = 0;

    if (ticket.homeowner?.email && homeownerWants(ticket.homeowner, "replies", "email")) {
      const result = await MessagingService.sendEmail({
        companyId,
        to: ticket.homeowner.email,
        source: "ticket-created-homeowner",
        subject: `We have received your warranty request — ticket ${ticketRef(ticket)}`,
        html: Templates.getTicketCreatedHomeownerEmail(
          homeownerName,
          ticket,
          ticket.issueType,
          portalUrl(),
          companyName,
        ),
        fromName: companyName,
        fromEmail: company?.email || undefined,
      });
      if (result.success) emailed++;
      else
        console.warn(
          `[Ticket Notify] #${ticket.id}: homeowner email not delivered — ${result.error || result.reason}`,
        );
    }

    for (const admin of admins) {
      if (!admin.email) continue;
      const result = await MessagingService.sendEmail({
        companyId,
        to: admin.email,
        source: "ticket-created-admin",
        subject: ticket.isEmergency
          ? `Emergency warranty ticket ${ticketRef(ticket)} — ${ticket.issueType}`
          : `New warranty ticket ${ticketRef(ticket)} — ${ticket.issueType}`,
        html: Templates.getTicketCreatedAdminEmail(
          ticket,
          ticket.issueType,
          ticket.priority,
          ticket.isEmergency,
          homeownerName,
          address,
          portalUrl(),
          companyName,
        ),
        fromName: companyName,
        fromEmail: company?.email || undefined,
      });
      if (result.success) emailed++;
      else
        console.warn(
          `[Ticket Notify] #${ticket.id}: admin email to ${admin.email} not delivered — ${result.error || result.reason}`,
        );
    }

    return { ok: true, notified: admins.length, emailed, emailConfigured: true };
  } catch (err) {
    console.error(`[Ticket Notify] notifyTicketCreated failed for #${ticketId}:`, err.message);
    return { ok: false, error: err.message };
  }
}

export async function notifyTicketReminder(ticket, ageLabel) {
  try {
    const companyId = ticket.companyId || ticket.homeowner?.companyId || null;
    const company = ticket.homeowner?.company || null;
    const companyName = company?.name || "Aiforhomebuilder";
    const homeownerName = ticket.homeowner?.name || "Homeowner";
    const assignedStaff = ticket.assignedStaff || (ticket.assignedStaffId
      ? await prisma.user.findFirst({
          where: { id: ticket.assignedStaffId, companyId, role: "STAFF" },
          select: { id: true, email: true, name: true, phone: true },
        })
      : null);
    if (!assignedStaff) {
      return { ok: true, notified: 0, emailed: 0, attempted: 0 };
    }

    const emailReady = emailIsConfigured();

    await writeNotifications(
      [{
        companyId,
        userId: assignedStaff.id,
        workspace: "WARRANTY",
        type: "TICKET_REMINDER",
        title: `Ticket ${ticketRef(ticket)} still open`,
        body: `Open for ${ageLabel} with no action. ${homeownerName} reported "${ticket.issueType}".`,
        link: `/warranty/tickets/${ticket.id}`,
        ticketId: ticket.id,
        emailFallback: !emailReady,
      }],
    );

    await MessagingService.sendWarrantySms({
      companyId,
      to: assignedStaff.phone,
      body: SmsTemplates.getTicketOpenReminderSms(ticketRef(ticket), ageLabel, `${portalUrl()}/warranty/tickets/${ticket.id}`),
      source: "ticket-reminder",
    });

    if (!emailReady) {
      return { ok: true, notified: 1, emailed: 0, attempted: 0, emailConfigured: false };
    }

    let emailed = 0;
    let attempted = 0;
    if (assignedStaff.email) {
      const result = await MessagingService.sendEmail({
        companyId,
        to: assignedStaff.email,
        source: "ticket-reminder",
        subject: `Reminder: ticket ${ticketRef(ticket)} has been open for ${ageLabel}`,
        html: Templates.getTicketReminderEmail(
          ticket,
          ticket.issueType,
          ticket.priority,
          ticket.isEmergency,
          homeownerName,
          ageLabel,
          portalUrl(),
          companyName,
        ),
        fromName: companyName,
        fromEmail: company?.email || undefined,
      });
      if (result.success) emailed++;
      else
        console.warn(
          `[Ticket Notify] #${ticket.id}: reminder email to ${assignedStaff.email} not delivered - ${result.error || result.reason}`,
        );
      attempted++;
    }

    return { ok: true, notified: 1, emailed, attempted, emailConfigured: true };
  } catch (err) {
    console.error(`[Ticket Notify] notifyTicketReminder failed for #${ticket?.id}:`, err.message);
    return { ok: false, error: err.message };
  }
}

// --- Sales appointments ---

const SALES_NOTIFY = {
  BOOKED: { type: "SALES_APPOINTMENT_BOOKED", verb: "booked", subject: "New appointment" },
  ASSIGNED: { type: "SALES_APPOINTMENT_BOOKED", verb: "assigned", subject: "Appointment assigned" },
  RESCHEDULED: { type: "SALES_APPOINTMENT_RESCHEDULED", verb: "rescheduled", subject: "Appointment rescheduled" },
  CANCELLED: { type: "SALES_APPOINTMENT_CANCELLED", verb: "cancelled", subject: "Appointment cancelled" },
};

const BOOKED_VIA_LABELS = {
  AI_AGENT: "AI agent (SMS / email)",
  AI_CHAT: "AI Assistant (portal chat)",
  SELF: "Booking page",
  STAFF: "Staff",
  CTA: "Staff",
};

export async function notifySalesAppointment(kind, appointment, { previousTime = null, assignedOnly = false } = {}) {
  const meta = SALES_NOTIFY[kind];
  try {
    if (!meta || !appointment) return { ok: false, reason: "nothing to notify" };

    const lead =
      appointment.lead?.companyId
        ? appointment.lead
        : await prisma.lead.findUnique({
            where: { id: appointment.leadId },
            include: { company: true },
          });
    if (!lead?.companyId) return { ok: false, reason: "lead not found" };

    const companyId = lead.companyId;
    const company = lead.company || (await prisma.company.findUnique({ where: { id: companyId } }));
    const companyName = company?.name || "Aiforhomebuilder";
    const setting = await prisma.availabilitySetting.findUnique({
      where: { companyId },
      select: { timezone: true },
    });
    const tz = setting?.timezone || appointment.leadTimezone || "America/New_York";
    const { formatSlotLabel } = await import("../lib/scheduling.js");
    const when = formatSlotLabel(new Date(appointment.time), tz);
    const previousWhen = previousTime ? formatSlotLabel(new Date(previousTime), tz) : null;

    const leadName = [lead.firstName, lead.lastName].filter(Boolean).join(" ") || "A lead";
    const title = appointment.title || "Sales Appointment";
    const body =
      kind === "RESCHEDULED" && previousWhen
        ? `${leadName} — ${title} moved from ${previousWhen} to ${when}.`
        : `${leadName} — ${title}, ${when}.`;

    const [admins, assignedAgent] = await Promise.all([
      companyAdmins(companyId),
      appointment.agentId
        ? prisma.user.findFirst({
            where: { id: appointment.agentId, companyId },
            select: { id: true, email: true, name: true },
          })
        : null,
    ]);
    const recipients = [...new Map(
      [...(assignedOnly ? [] : admins), assignedAgent].filter(Boolean).map((user) => [user.id, user]),
    ).values()];
    const emailReady = emailIsConfigured();

    if (recipients.length) {
      await writeNotifications(
        recipients.map((recipient) => ({
          companyId,
          userId: recipient.id,
          workspace: "SALES",
          type: meta.type,
          title: `Appointment ${meta.verb}: ${leadName}`,
          body,
          link: "/sales/scheduling",
          leadId: lead.id,
          emailFallback: !emailReady,
        })),
      );
    }

    if (!emailReady) {
      console.warn(`[Sales Notify] ${kind} for lead=${lead.id}: in-portal only — no email sender configured.`);
      return { ok: true, notified: recipients.length, emailed: 0, emailConfigured: false };
    }

    const html = Templates.getSalesAppointmentAdminEmail(
      kind,
      {
        leadName,
        contact: [lead.email, lead.phone].filter(Boolean).join(" · "),
        title,
        when,
        previousWhen,
        locationType: appointment.locationType,
        notes: appointment.notes || null,
        bookedVia: BOOKED_VIA_LABELS[appointment.bookedVia] || appointment.bookedVia || null,
      },
      portalUrl(),
      companyName,
    );

    const addresses = new Set(recipients.map(recipient => recipient.email?.trim().toLowerCase()).filter(Boolean));
    if (kind === "BOOKED" && company?.bookingNotificationEmail) addresses.add(company.bookingNotificationEmail);
    let emailed = 0;
    for (const address of addresses) {
      const result = await MessagingService.sendEmail({
        companyId,
        to: address,
        source: "sales-appointment",
        subject: `${meta.subject}: ${leadName} — ${when}`,
        html,
        fromName: companyName,
        fromEmail: company?.email || undefined,
      });
      if (result.success) emailed++;
      else
        console.warn(
          `[Sales Notify] ${kind} email to ${address} not delivered — ${result.error || result.reason}`,
        );
    }

    return { ok: true, notified: recipients.length, emailed, emailConfigured: true };
  } catch (err) {
    console.error(`[Sales Notify] notifySalesAppointment(${kind}) failed:`, err.message);
    return { ok: false, error: err.message };
  }
}
