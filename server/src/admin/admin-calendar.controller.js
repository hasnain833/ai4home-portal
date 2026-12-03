// Super Admin → Appointments: each Super Admin / Super Staff member connects their own Google or Outlook calendar.
import prisma from "../lib/prisma.js";
import { adminHandler } from "../middlewares/auth.js";
import { writeAuditLog } from "../lib/audit.js";
import {
  authorizeUrl,
  calendarProviders,
  connectCalendar,
  disconnectCalendar,
  listCalendarConnections,
  verifyState,
} from "../services/admin-calendar.service.js";
import { getB2BAvailability } from "../lib/b2b.js";
import { getProfile, listProfiles, saveProfile } from "../lib/staff-booking.js";

const wrap = adminHandler("Admin calendar");
const PAGE = "/admin/sales-agent-appointments";
const person = (c) => ({ userId: c.userId, name: c.userName, provider: c.provider, email: c.email, error: c.lastError });

export const getCalendars = wrap("Loading calendars", async (req, res) => {
  const [team, profiles] = await Promise.all([listCalendarConnections(), listProfiles()]);
  const me = team.find((c) => c.userId === req.user.id);
  // Everyone a meeting can go to: connected calendars and members with their own hours.
  const people = [
    ...profiles.map((p) => ({ userId: p.userId, name: p.displayName })),
    ...team.filter((c) => !profiles.some((p) => p.userId === c.userId)).map((c) => ({ userId: c.userId, name: c.userName || c.email })),
  ];
  res.json({ providers: calendarProviders(), me: me ? person(me) : null, team: team.map(person), people });
});

export const startCalendarConnect = wrap("Connecting the calendar", async (req, res) => {
  const provider = String(req.body?.provider || "").toUpperCase();
  if (!["GOOGLE", "OUTLOOK"].includes(provider)) return res.status(400).json({ message: "Choose Google or Outlook." });
  try {
    res.json({ url: authorizeUrl(provider, req.user.id) });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    throw error;
  }
});

export const removeCalendar = wrap("Disconnecting the calendar", async (req, res) => {
  await disconnectCalendar(req.user.id);
  await writeAuditLog({ req, action: "admin_calendar.disconnected", targetType: "AdminCalendarConnection", targetId: req.user.id });
  res.json({ ok: true });
});

// ---------- Own booking hours (StaffBookingProfile) ----------

const ENV_SUPERADMIN_ID = "env-superadmin";

/** Everyone who can take meetings: the Super Admin and every Super Staff member. */
async function teamMembers(req) {
  const staff = await prisma.user.findMany({
    where: { role: { in: ["SUPER_ADMIN", "SUPER_STAFF"] } },
    select: { id: true, name: true, email: true, role: true },
    orderBy: { createdAt: "asc" },
  });
  const people = staff.map((u) => ({ userId: u.id, name: u.name || u.email, email: u.email, isSuperAdmin: u.role === "SUPER_ADMIN" }));
  if (req.user.id === ENV_SUPERADMIN_ID && !people.some((p) => p.userId === ENV_SUPERADMIN_ID)) {
    people.unshift({ userId: ENV_SUPERADMIN_ID, name: req.user.name || "Super Admin", email: req.user.email, isSuperAdmin: true });
  }
  return people;
}

export const getAvailabilityProfiles = wrap("Loading availability", async (req, res) => {
  const [team, me] = await Promise.all([getB2BAvailability(), getProfile(req.user.id)]);
  if (!req.user.isSuperAdmin) return res.json({ team, me });
  const [people, profiles] = await Promise.all([teamMembers(req), listProfiles()]);
  const members = people.map((p) => ({ ...p, profile: profiles.find((x) => x.userId === p.userId) || null }));
  res.json({ team, me, members });
});

/** Saves the caller's own hours; the Super Admin may pass `userId` to save someone else's. */
export const saveAvailabilityProfile = wrap("Saving availability", async (req, res) => {
  const body = req.body || {};
  const forOther = req.user.isSuperAdmin && body.userId && body.userId !== req.user.id;
  let target = { userId: req.user.id, name: req.user.name || req.user.email || "Super Admin" };
  if (forOther) {
    const person = (await teamMembers(req)).find((p) => p.userId === String(body.userId));
    if (!person) return res.status(404).json({ message: "That team member wasn't found." });
    target = { userId: person.userId, name: person.name };
  }
  try {
    const profile = await saveProfile(target.userId, body, { displayName: target.name });
    await writeAuditLog({ req, action: "admin_calendar.availability_saved", targetType: "StaffBookingProfile", targetId: target.userId });
    res.json(profile);
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    throw error;
  }
});

/** Public OAuth callback: the signed state says who is connecting. */
export async function adminCalendarCallback(req, res) {
  const back = (result) => res.redirect(`${process.env.NEXT_PUBLIC_URL || ""}${PAGE}?calendar=${result}`);
  const state = verifyState(req.query.state);
  if (!state || state.provider !== String(req.params.provider || "").toUpperCase() || !req.query.code) {
    return back(req.query.error ? "cancelled" : "failed");
  }
  try {
    // The env Super Admin login has no User row.
    const user = await prisma.user.findUnique({ where: { id: state.userId }, select: { name: true, email: true, role: true } });
    if (user && !["SUPER_ADMIN", "SUPER_STAFF"].includes(user.role)) return back("failed");
    await connectCalendar({ ...state, userName: user?.name || user?.email || "Super Admin", code: String(req.query.code) });
    return back("connected");
  } catch (error) {
    console.error("[Admin calendar] connect failed:", error.message);
    return back("failed");
  }
}
