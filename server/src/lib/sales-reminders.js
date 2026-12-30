import { formatSlotLabel, getZonedParts, zonedTimeToUtc } from "./scheduling.js";

const HOUR = 60 * 60 * 1000;
const MORNING_HOUR = 8;

// Card IP-6 in the sales knowledge base. The flag names of the last two are older than
// this schedule: reminder24Sent holds the pre-visit message, reminder1Sent the morning-of one.
const REMINDERS = [
  { kind: "48h", flag: "reminder48Sent", opensAt: (time) => new Date(time.getTime() - 48 * HOUR) },
  { kind: "previsit", flag: "reminder24Sent", opensAt: (time) => new Date(time.getTime() - 24 * HOUR) },
  {
    kind: "morning",
    flag: "reminder1Sent",
    opensAt: (time, tz) => {
      const { year, month, day } = getZonedParts(time, tz);
      return zonedTimeToUtc(year, month, day, MORNING_HOUR, 0, tz);
    },
  },
];

/** Every reminder flag, true when its moment has passed. Set at booking so a late booking isn't chased right after its confirmation. */
export function passedReminderFlags(time, tz, now = new Date()) {
  return Object.fromEntries(REMINDERS.map((r) => [r.flag, r.opensAt(time, tz) <= now]));
}

/** The one reminder to send now, or null. If several were missed, only the latest goes out. */
export function dueReminder(appt, tz, now = new Date()) {
  if (appt.time <= now) return null;
  const open = REMINDERS.filter((r) => r.opensAt(appt.time, tz) <= now);
  const latest = open[open.length - 1];
  return latest && !appt[latest.flag] ? latest.kind : null;
}

/** No sales offers in any of these (Card IP-6). */
export function reminderText(kind, { name, companyName, time, tz, isCall, phone, manageUrl }) {
  const when = formatSlotLabel(time, tz);
  const clock = when.split(" at ")[1];
  const hi = name ? `Hi ${name}, ` : "Hi, ";
  const what = `${isCall ? "phone call" : "visit"}${companyName ? ` with ${companyName}` : ""}`;
  if (kind === "48h") return `${hi}a reminder that your ${what} is ${when}. If you need a different time: ${manageUrl}`;
  if (kind === "morning") {
    const today = isCall ? `we'll call you today at ${clock}${phone ? ` on ${phone}` : ""}` : `see you today at ${clock}`;
    return `${hi}${today}. If something changed: ${manageUrl}`;
  }
  return `${hi}we're looking forward to your ${what} on ${when}. Reply with anything you'd like us to have ready for you.`;
}
