// Homeowner alert settings (Profile page). Stored in User.alertPrefs; missing keys fall back to these.
// Read today by the "replies" senders only (ticket received / resolved). Booking links and visit
// notices always send: the homeowner must act on them, so a switch must not block them.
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

// Does this homeowner want alerts of `key` ("replies", ...) on `channel` ("email" | "text")?
// `homeowner` is a User row that includes alertPrefs.
export function homeownerWants(homeowner, key, channel) {
  return withAlertDefaults(homeowner?.alertPrefs)[key]?.[channel] !== false;
}
