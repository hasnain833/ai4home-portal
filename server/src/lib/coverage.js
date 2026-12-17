export const COVERAGE = {
  VALID: "VALID",
  EXPIRED: "EXPIRED",
  UNKNOWN: "UNKNOWN",
};

export function startOfDay(value) {
  const d = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCHours(0, 0, 0, 0); // Dates are stored as UTC midnight; local time shifts them a day.
  return d;
}

export function getCoverageStatus(property, now = new Date()) {
  const end = property?.coverageTerm ? startOfDay(property.coverageTerm) : null;
  if (!end) {
    return { status: COVERAGE.UNKNOWN, endDate: null, daysRemaining: null };
  }

  const today = startOfDay(now);
  const msPerDay = 24 * 60 * 60 * 1000;
  const daysRemaining = Math.round((end.getTime() - today.getTime()) / msPerDay);

  return {
    status: end.getTime() >= today.getTime() ? COVERAGE.VALID : COVERAGE.EXPIRED,
    endDate: end,
    daysRemaining,
  };
}

export function formatCoverageDate(date) {
  if (!date) return null;
  return new Date(date).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

