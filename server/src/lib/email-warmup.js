import prisma from "./prisma.js";
import { notifySuperAdmin } from "./b2b.js";

// Platform-wide limit on B2B campaign emails (manual campaigns and the 180-day nurture), so a
// burst from our domain doesn't land us in spam. Must-arrive mail and agent replies are not counted.
const KEY = "b2b.emailWarmup";
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** Emails per rolling 24 hours in warm-up week 1, 2, 3, then from week 4 on. */
export const WARMUP_STEPS = [30, 60, 120, 250];
/** The day's emails are spread over at least this many hours. */
const SPREAD_HOURS = 8;
// More than 5% of the last 7 days' emails bounced (once there are enough to judge): stop sending.
const BRAKE_RATE = 0.05;
const BRAKE_MIN_SENT = 20;

const SENT = { source: "b2b-campaign", channel: "EMAIL", outcome: "sent" };

export function warmupLimit(startedAt, now = Date.now()) {
  const week = Math.floor((now - new Date(startedAt).getTime()) / (7 * DAY_MS));
  return WARMUP_STEPS[Math.min(Math.max(week, 0), WARMUP_STEPS.length - 1)];
}

const save = (value) =>
  prisma.platformSetting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });

/** The warm-up starts the first time it is checked. Set `startedAt` in this setting to restart it. */
async function getState(now) {
  const row = await prisma.platformSetting.findUnique({ where: { key: KEY } });
  if (row?.value?.startedAt) return row.value;
  const value = { startedAt: new Date(now).toISOString() };
  await save(value);
  return value;
}

const jitter = (maxMs) => Math.floor(Math.random() * maxMs);

/**
 * Null when a B2B campaign email may go now. Otherwise `{ until, reason }`: wait, the step isn't lost.
 * ponytail: check-then-send, so up to 4 extra emails (the run's concurrency) can slip past a full window.
 */
export async function b2bEmailCapWait(now = Date.now()) {
  let state = await getState(now);
  const weekAgo = new Date(now - 7 * DAY_MS);
  const [sentWeek, bounced] = await Promise.all([
    prisma.messageUsage.count({ where: { ...SENT, createdAt: { gte: weekAgo } } }),
    prisma.messageUsage.count({ where: { ...SENT, createdAt: { gte: weekAgo }, failedAt: { not: null } } }),
  ]);

  if (sentWeek >= BRAKE_MIN_SENT && bounced / sentWeek > BRAKE_RATE) {
    if (!state.brakedAt) {
      await save({ ...state, brakedAt: new Date(now).toISOString() });
      await notifySuperAdmin(
        "B2B emails paused: too many bounces",
        `<p>${bounced} of the last ${sentWeek} B2B campaign emails bounced this week, so campaign emails are paused.</p>` +
          `<p>They start again on their own once the bounced ones are more than 7 days old, back at week 1 of the warm-up (${WARMUP_STEPS[0]} a day). Remove bad addresses from your lead lists before then.</p>`,
      ).catch((e) => console.error("[B2B warm-up] Could not notify:", e.message));
    }
    return { until: new Date(now + 6 * HOUR_MS + jitter(2 * HOUR_MS)), reason: `emails paused: ${bounced} of ${sentWeek} bounced this week` };
  }
  if (state.brakedAt) {
    // The pause is over: warm the domain up again from week 1.
    state = { startedAt: new Date(now).toISOString() };
    await save(state);
  }

  const daily = warmupLimit(state.startedAt, now);
  const hourly = Math.ceil(daily / SPREAD_HOURS);
  const windows = [
    { limit: daily, span: DAY_MS, spread: 2 * HOUR_MS, label: `daily email limit (${daily})` },
    { limit: hourly, span: HOUR_MS, spread: 15 * 60 * 1000, label: `hourly email limit (${hourly})` },
  ];
  for (const w of windows) {
    const since = new Date(now - w.span);
    const count = await prisma.messageUsage.count({ where: { ...SENT, createdAt: { gte: since } } });
    if (count < w.limit) continue;
    const oldest = await prisma.messageUsage.findFirst({
      where: { ...SENT, createdAt: { gte: since } },
      orderBy: { createdAt: "asc" },
      select: { createdAt: true },
    });
    // A slot frees when the oldest send leaves the window; the jitter keeps waiting leads from all waking at once.
    const free = (oldest ? new Date(oldest.createdAt).getTime() : now) + w.span;
    return { until: new Date(Math.max(free, now + 60_000) + jitter(w.spread)), reason: `the ${w.label} was reached` };
  }
  return null;
}
