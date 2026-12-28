export const ALERT_DEFAULTS = {
  announcements: { email: true, text: false },
  schedule: { email: true, text: false },
  maintenance: { email: true, text: false },
  replies: { email: true, text: true },
};

export const withAlertDefaults = (saved) =>
  Object.fromEntries(
    Object.entries(ALERT_DEFAULTS).map(([key, def]) => [key, { ...def, ...(saved?.[key] || {}) }]),
  );

export function homeownerWants(homeowner, key, channel) {
  return withAlertDefaults(homeowner?.alertPrefs)[key]?.[channel] !== false;
}
