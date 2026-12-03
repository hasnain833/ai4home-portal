// Super Admin / Super Staff booking profiles: each member's own hours and public link (/demo/<slug>).
// Meeting length, buffer and the default meeting link stay team-wide in b2b.availability.
import prisma from "./prisma.js";

const TIME_RE = /^\d{1,2}:\d{2}$/;
const minutes = (t) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

/** Link names that would clash with the app's own paths. */
export const RESERVED_SLUGS = ["admin", "api", "team", "book", "demo", "meet", "new", "settings"];

export function normalizeSlug(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
}

/** Working days, hours and timezone, checked the same way as the team availability. */
export function parseHours(b = {}) {
  if (!TIME_RE.test(b.dayStart || "") || !TIME_RE.test(b.dayEnd || "")) {
    return { ok: false, message: "Start and end must be HH:mm." };
  }
  if (minutes(b.dayStart) >= minutes(b.dayEnd)) return { ok: false, message: "End time must be after start time." };
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: b.timezone });
  } catch {
    return { ok: false, message: "Unknown timezone." };
  }
  const days = String(b.workingDays || "").split(",").map((d) => d.trim()).filter(Boolean);
  if (!days.length) return { ok: false, message: "Pick at least one working day." };
  return { ok: true, value: { dayStart: b.dayStart, dayEnd: b.dayEnd, timezone: b.timezone, workingDays: days.join(",") } };
}

/** The slot setting for one member: their hours on top of the team's length, buffer and link. */
export function memberSetting(team, profile) {
  return {
    ...team,
    workingDays: profile.workingDays,
    dayStart: profile.dayStart,
    dayEnd: profile.dayEnd,
    timezone: profile.timezone,
    meetingLink: profile.meetingLink || team.meetingLink,
  };
}

const fail = (status, message) => Object.assign(new Error(message), { status });

export const getProfile = (userId) => prisma.staffBookingProfile.findUnique({ where: { userId } });
export const getProfileBySlug = (slug) => prisma.staffBookingProfile.findUnique({ where: { slug: normalizeSlug(slug) } });
export const listProfiles = () => prisma.staffBookingProfile.findMany({ orderBy: { createdAt: "asc" } });
export const listBookableMembers = () => prisma.staffBookingProfile.findMany({ where: { active: true }, orderBy: { createdAt: "asc" } });

/** Creates or updates a member's profile. Throws { status, message } for input the member can fix. */
export async function saveProfile(userId, input = {}, { displayName } = {}) {
  const hours = parseHours(input);
  if (!hours.ok) throw fail(400, hours.message);
  const name = String(input.displayName || displayName || "").trim().slice(0, 80);
  if (!name) throw fail(400, "Add the name bookers will see.");
  const slug = normalizeSlug(input.slug || name);
  if (!slug) throw fail(400, "Choose a link name with letters or numbers.");
  if (RESERVED_SLUGS.includes(slug)) throw fail(400, "That link name is reserved.");
  // /meet/<uuid> is a lead's booking link, so a link name may not look like one.
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(slug)) throw fail(400, "That link name is reserved.");
  const link = String(input.meetingLink || "").trim();
  const data = {
    ...hours.value,
    slug,
    displayName: name,
    active: input.active !== false,
    meetingLink: link.startsWith("https://") ? link : "",
  };
  const owner = await prisma.staffBookingProfile.findUnique({ where: { slug }, select: { userId: true } });
  if (owner && owner.userId !== userId) throw fail(409, "That link name is taken.");
  try {
    return await prisma.staffBookingProfile.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  } catch (e) {
    if (e?.code === "P2002") throw fail(409, "That link name is taken."); // lost a race for the slug
    throw e;
  }
}
