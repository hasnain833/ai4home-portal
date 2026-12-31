import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// 1 credit = 1,000 micros.
export const formatCredits = (micros: number) => `${Math.trunc(micros / 1000).toLocaleString("en-US")} credits`;

// Mirrors server/src/lib/ticket-number.js — the readable per-company number.
export function ticketRef(ticket: { id: string; number?: number | null }) {
  return ticket.number ? `WC-${ticket.number}` : `#${ticket.id.slice(-6).toUpperCase()}`;
}

const relativeTime = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 31_536_000],
  ["month", 2_592_000],
  ["week", 604_800],
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60],
];

/** "5 minutes ago", "yesterday", "in 2 hours". */
export function timeAgo(date: string | number | Date) {
  const seconds = (new Date(date).getTime() - Date.now()) / 1000;
  for (const [unit, size] of RELATIVE_UNITS) {
    if (Math.abs(seconds) >= size) return relativeTime.format(Math.round(seconds / size), unit);
  }
  return relativeTime.format(Math.round(seconds), "second");
}

/** "Mon, Jan 4, 9:00 AM EST": a visit on the builder's clock, whatever clock the viewer is on. */
export function formatVisitTime(iso: string, timeZone?: string) {
  return new Date(iso).toLocaleString("en-US", {
    weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone, timeZoneName: "short",
  });
}
