import { AsyncLocalStorage } from "node:async_hooks";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The kinds of appointment a buyer can book, stored in SalesAppointment.locationType. */
export const VISIT_TYPES = {
  ONSITE: { label: "On site", title: "Model Home Visit" },
  VIRTUAL: { label: "Virtual", title: "Model Home Visit" },
  PHONE: { label: "Phone call", title: "Phone Call" },
};
export const visitType = (value) => (Object.hasOwn(VISIT_TYPES, value) ? value : "ONSITE");

function getTimezoneOffsetMs(utcMs, tz) {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const parts = dtf.formatToParts(new Date(utcMs));
  const map = {};
  for (const p of parts) map[p.type] = p.value;
  const asUTC = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(map.hour),
    Number(map.minute),
    Number(map.second)
  );
  return asUTC - utcMs;
}

export function zonedTimeToUtc(year, month1, day, hour, minute, tz) {
  const wallAsUtc = Date.UTC(year, month1 - 1, day, hour, minute, 0);
  let offset = getTimezoneOffsetMs(wallAsUtc, tz);
  let result = wallAsUtc - offset;
  offset = getTimezoneOffsetMs(result, tz);
  result = wallAsUtc - offset;
  return new Date(result);
}

export function getZonedParts(date, tz) {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const map = {};
  for (const p of dtf.formatToParts(date)) map[p.type] = p.value;
  return {
    weekday: map.weekday,
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour),
    minute: Number(map.minute),
  };
}

export function formatSlotLabel(date, tz) {
  const day = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(date);
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZoneName: "short",
  }).format(date);
  return `${day} at ${time}`;
}

/** "this week", "next week" or "" for a slot, by Monday-to-Sunday weeks on the builder's clock. */
export function weekOf(iso, zone, now = new Date()) {
  const week = (d) => Math.floor((Date.parse(new Date(d).toLocaleDateString("en-CA", { timeZone: zone || "America/New_York" })) / 86_400_000 + 3) / 7);
  return ["this week", "next week"][week(iso) - week(now)] || "";
}

const requestZone = new AsyncLocalStorage();

const validZone = (zone) => {
  try {
    return zone && new Intl.DateTimeFormat("en-US", { timeZone: zone }) ? zone : "";
  } catch {
    return "";
  }
};

/** Keeps the browser's time zone for everything this request does. */
export function rememberTimezone(req, _res, next) {
  requestZone.run(validZone(req.get("x-timezone")), next);
}

export const userTimezone = () => requestZone.getStore() || "";

const clock = (zone) => new Date().toLocaleString("en-US", { dateStyle: "full", timeStyle: "short", timeZone: zone });

/** Date and time line for an agent's prompt: the user's own clock, else the given zone's. */
export function nowLine(timezone) {
  const user = userTimezone();
  const other = validZone(timezone);
  const zone = user || other || "America/New_York";
  return (
    (user ? `On the clock of the person you are talking to, right now it is ${clock(zone)} (${zone}).` : `Right now it is ${clock(zone)} (${zone}).`) +
    " This is live: if they ask the date or time, tell them this, and use it to work out days and how long ago something was." +
    (user && other && other !== user ? ` Visit and meeting times are in ${other}; name that zone when you give one.` : "")
  );
}

/** Slot labels marked by week, plus a note for the agent when nothing is open this week. */
export function labelWeeks(slots, zone) {
  const weeks = slots.map((s) => weekOf(s.iso, zone));
  return {
    labels: slots.map((s, i) => (weeks[i] ? `${s.label} (${weeks[i]})` : s.label)),
    note: slots.length && !weeks.includes("this week") ? "\nNone of these times is this week. If they asked for this week, say our first openings are later and give one. Never say this week is booked, full or busy: we don't know why." : "",
  };
}

const DATED_DAY = /\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)([a-z]*)(,? +)((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? +\d{1,2})\b/g;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Puts the right weekday on any open date the reply names: the model sometimes writes "Thu, Jan 4" for a Monday. */
export function fixWeekdays(message, slots = []) {
  const dayOf = (text) => text.slice(0, 3) + text.match(/\d+$/)[0];
  const real = new Map(slots.flatMap((s) => [...String(s.label).matchAll(DATED_DAY)].map((m) => [dayOf(m[4]), m[1]])));
  return String(message || "").replace(DATED_DAY, (all, day, rest, gap, date) => {
    const right = real.get(dayOf(date));
    return !right || right === day ? all : `${rest ? WEEKDAYS.find((d) => d.startsWith(right)) : right}${gap}${date}`;
  });
}

function parseHHMM(str, fallbackH, fallbackM) {
  if (!str || !/^\d{1,2}:\d{2}$/.test(str)) return [fallbackH, fallbackM];
  const [h, m] = str.split(":").map(Number);
  return [h, m];
}

export function generateDaySlots(dayAnchor, setting) {
  const tz = setting.timezone || "America/New_York";
  const { year, month, day, weekday } = getZonedParts(dayAnchor, tz);

  const workingDays = (setting.workingDays || "Mon,Tue,Wed,Thu,Fri")
    .split(",")
    .map((d) => d.trim().slice(0, 3).toLowerCase());
  if (!workingDays.includes(weekday.slice(0, 3).toLowerCase())) return [];

  const [startH, startM] = parseHHMM(setting.dayStart, 9, 0);
  const [endH, endM] = parseHHMM(setting.dayEnd, 17, 0);
  const duration = setting.slotDuration || 30;
  const buffer = setting.bufferMinutes || 0;
  const step = duration + buffer;

  const dayStartUtc = zonedTimeToUtc(year, month, day, startH, startM, tz);
  const dayEndUtc = zonedTimeToUtc(year, month, day, endH, endM, tz);

  const slots = [];
  for (
    let t = dayStartUtc.getTime();
    t + duration * 60000 <= dayEndUtc.getTime();
    t += step * 60000
  ) {
    slots.push(new Date(t));
  }
  return slots;
}

/** A few open times per day (first, middle, last), so the agent sees many days rather than one full morning. */
export function spreadSlots(slots, { perDay = 3, max = 60 } = {}) {
  const days = new Map();
  for (const s of slots) {
    const day = s.label.split(" at ")[0];
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(s);
  }
  return [...days.values()]
    .flatMap((d) =>
      d.length <= perDay ? d : Array.from({ length: perDay }, (_, i) => d[Math.round((i * (d.length - 1)) / (perDay - 1))]),
    )
    .slice(0, max);
}

export function computeAvailableSlots({ setting, from, days = 14, busy = [], limit = 100 }) {
  const duration = (setting.slotDuration || 30) * 60000;
  const out = [];
  const fromMs = from.getTime();

  const overlaps = (startMs) => {
    const endMs = startMs + duration;
    return busy.some((b) => startMs < b.end.getTime() && endMs > b.start.getTime());
  };

  for (let d = 0; d < days && out.length < limit; d++) {
    const anchor = new Date(from.getTime() + d * 24 * 60 * 60 * 1000);
    const daySlots = generateDaySlots(anchor, setting);
    for (const slot of daySlots) {
      if (slot.getTime() < fromMs) continue;
      if (overlaps(slot.getTime())) continue;
      out.push(slot);
      if (out.length >= limit) break;
    }
  }
  const seen = new Set();
  return out
    .filter((s) => {
      const k = s.getTime();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => a.getTime() - b.getTime())
    .slice(0, limit);
}

export { DAY_NAMES };
