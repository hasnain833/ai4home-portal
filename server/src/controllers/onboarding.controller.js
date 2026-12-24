import prisma from "../lib/prisma.js";

// Checklist items an admin may tick by hand (ids match src/lib/onboarding.ts).
const ITEM_IDS = new Set([
  "brand", "train", "homeowners", "tickets", "embed", "x-trades", "x-comm", "x-team",
  "homes", "strain", "leads", "cal", "nurture", "x-scomm", "x-book", "x-sf", "x-leads", "x-ann", "x-coach",
]);
const manualKey = (companyId) => `setup:${companyId}`;
const manualIds = async (companyId) => {
  const row = await prisma.platformSetting.findUnique({ where: { key: manualKey(companyId) } });
  return Array.isArray(row?.value?.manual) ? row.value.manual : [];
};

// Setup checklist: each item is done when the real data exists (ids match src/lib/onboarding.ts).
export const getSetupStatus = async (req, res) => {
  const companyId = req.user.companyId;
  const where = { companyId };
  const has = (model, extra = {}) => prisma[model].count({ where: { ...where, ...extra }, take: 1 }).then((n) => n > 0);
  try {
    const [company, train, homeowners, tickets, trades, communities, team, announcement, homes, strain, leads, csvLeads, cal, nurture, salesforce, manual] = await Promise.all([
      prisma.company.findUnique({ where: { id: companyId }, select: { logo: true, phone: true, bookingNotificationEmail: true } }),
      has("warrantyKB"),
      has("property"),
      has("ticket", { status: { in: ["DISPATCHED", "RESOLVED"] } }),
      has("companyTrade"),
      has("community"),
      prisma.user.count({ where: { ...where, role: { in: ["ADMIN", "STAFF"] } } }).then((n) => n > 1),
      has("announcement"),
      has("salesHome"),
      has("salesKB"),
      has("lead"),
      has("lead", { source: "CSV" }),
      has("availabilitySetting"),
      has("campaign", { kind: "AUTO_180", status: "Active" }),
      has("salesforceConnection", { isActive: true }),
      manualIds(companyId),
    ]);
    const found = {
        brand: !!(company?.logo && company?.phone), train, homeowners, tickets,
        "x-trades": trades, "x-comm": communities, "x-team": team, "x-ann": announcement,
        homes, strain, leads, cal, nurture,
      "x-scomm": communities, "x-book": !!company?.bookingNotificationEmail, "x-sf": salesforce, "x-leads": csvLeads,
    };
    // Ticked by hand counts as done; real data always does.
    res.json({ done: { ...found, ...Object.fromEntries(manual.map((id) => [id, true])) }, manual });
  } catch (error) {
    console.error("[Setup] Status failed:", error.message);
    res.status(500).json({ message: "Couldn't load your setup progress." });
  }
};

/** Body: { done: boolean }. An admin ticks a checklist item as done by hand, or unticks it. */
export const setSetupItem = async (req, res) => {
  const { itemId } = req.params;
  if (!ITEM_IDS.has(itemId)) return res.status(400).json({ message: "Unknown setup item." });
  const companyId = req.user.companyId;
  const key = manualKey(companyId);
  const list = new Set(await manualIds(companyId));
  if (req.body?.done) list.add(itemId); else list.delete(itemId);
  const value = { manual: [...list] };
  await prisma.platformSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
  res.json({ manual: value.manual });
};
