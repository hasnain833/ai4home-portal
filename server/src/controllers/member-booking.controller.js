// Public /demo/<slug>: book a meeting with one Super Admin / Super Staff member.
import { adminHandler } from "../middlewares/auth.js";
import { getB2BAvailability } from "../lib/b2b.js";
import { escapeHtml } from "../lib/utils.js";
import { getProfileBySlug } from "../lib/staff-booking.js";
import { bookMemberMeeting, getPlatformSlots, parseSalesBooking } from "../services/website-sales.js";
import { sendMeetingConfirmation } from "../admin/b2b.controller.js";

const wrap = adminHandler("Member booking");
const NOT_FOUND = "This booking link is no longer valid.";
const inactiveMessage = (profile) => `${profile.displayName} isn't taking bookings right now.`;

export const getMemberBooking = wrap("Loading the booking page", async (req, res) => {
  const profile = await getProfileBySlug(req.params.slug);
  if (!profile) return res.status(404).json({ message: NOT_FOUND });
  const team = await getB2BAvailability();
  const slots = profile.active ? await getPlatformSlots(team, undefined, { onlyUserId: profile.userId }) : [];
  res.json({
    member: { displayName: profile.displayName, active: profile.active },
    slotDuration: team.slotDuration,
    timezone: profile.timezone,
    slots: slots.map((s) => s.toISOString()),
  });
}, { admin: false });

export const bookWithMember = wrap("Booking the meeting", async (req, res) => {
  let contact;
  try {
    contact = parseSalesBooking(req.body);
  } catch (error) {
    return res.status(error.status || 400).json({ message: error.message });
  }
  const start = new Date(contact.startTime);
  const booked = await bookMemberMeeting({ slug: req.params.slug, start, contact });
  if (booked.notFound) return res.status(404).json({ message: NOT_FOUND });
  if (booked.inactive) return res.status(409).json({ message: inactiveMessage(booked.profile) });
  if (booked.alreadyBooked) return res.status(409).json({ message: "A meeting is already booked for this email. Reply to your confirmation email to change it." });
  if (booked.taken) return res.status(409).json({ message: "Sorry, that time is no longer available. Please pick another." });
  const { lead, label, setting, profile } = booked;
  const email = await sendMeetingConfirmation({
    lead,
    start,
    label,
    setting,
    bookedVia: ` with ${escapeHtml(profile.displayName)} from their booking page`,
  });
  res.status(201).json({ label, confirmationEmailSent: !!email?.success });
}, { admin: false });
