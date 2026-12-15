// Builder-side features the Super Admin can switch on or off per company.
// Plan entitlements are the defaults; Company.features stores explicit overrides.
// Turning a feature off hides it and pauses its jobs; its data is kept.
import prisma from "./prisma.js";
import { getPlan } from "./plans.js";

export const FEATURES = [
  { key: "warranty.aiAgent", workspace: "warranty", name: "Warranty AI agent", description: "The AI assistant chat and AI replies to homeowners." },
  { key: "warranty.widget", workspace: "warranty", name: "Website chat widget", description: "The warranty chat on the builder's own website." },
  { key: "warranty.properties", workspace: "warranty", name: "Homes & maintenance", description: "Homes, maintenance schedules and reminders." },
  { key: "warranty.communities", workspace: "warranty", name: "Communities", description: "Grouping homes by community." },
  { key: "warranty.homeowners", workspace: "warranty", name: "Homeowner accounts", description: "Homeowner logins and the homeowner list." },
  { key: "warranty.trades", workspace: "warranty", name: "Trades & trade portal", description: "Trade partners, dispatching tickets and the trade portal." },
  { key: "warranty.scheduling", workspace: "warranty", name: "Repair scheduling", description: "Booking repair appointments with homeowners and trades." },
  { key: "warranty.reminders", workspace: "warranty", name: "Ticket reminders", description: "Automatic reminders about open tickets." },
  { key: "warranty.knowledgeBase", workspace: "warranty", name: "Warranty knowledge base", description: "Documents the warranty AI answers from." },
  { key: "warranty.knowledgeBaseEdit", workspace: "warranty", name: "Edit warranty knowledge base", description: "Remove warranty documents; uploading is included in every plan." },
  { key: "warranty.integrations", workspace: "warranty", name: "Warranty integrations", description: "CRM/ERP connections and webhooks." },
  { key: "warranty.reports", workspace: "warranty", name: "Warranty reports", description: "Warranty reporting and exports." },
  { key: "warranty.reportsLevel2", workspace: "warranty", name: "Advanced warranty reports", description: "Warranty AI agent performance and credit usage analytics." },
  { key: "sales.aiAgent", workspace: "sales", name: "Sales AI assistant & agent", description: "The sales AI chat and the AI sales agent that answers leads." },
  { key: "sales.leadForm", workspace: "sales", name: "Website lead form", description: "The lead form for the builder's website." },
  { key: "sales.csvImport", workspace: "sales", name: "CSV lead import", description: "Importing leads from a spreadsheet." },
  { key: "sales.homes", workspace: "sales", name: "Homes inventory", description: "Homes for sale." },
  { key: "sales.communities", workspace: "sales", name: "Sales communities", description: "Communities in the sales workspace." },
  { key: "sales.campaigns", workspace: "sales", name: "Email & SMS campaigns", description: "Campaigns and their analytics." },
  { key: "sales.reportsLevel2", workspace: "sales", name: "Advanced sales reports", description: "Nurture and campaign delivery, reply and booking analytics." },
  { key: "sales.reports", workspace: "sales", name: "Standard sales reports", description: "Company-wide sales report exports." },
  { key: "sales.nurture", workspace: "sales", name: "Automatic nurture", description: "Automatic follow-up of new leads." },
  { key: "sales.nurtureReactivation", workspace: "sales", name: "Older-lead reactivation", description: "Leads imported from an older CRM start in the nurture's reactivation phase." },
  { key: "sales.automations", workspace: "sales", name: "Automations", description: "Rules that act on new leads and events." },
  { key: "sales.calendar", workspace: "sales", name: "Content calendar", description: "The content calendar and its ideas." },
  { key: "sales.appointments", workspace: "sales", name: "Appointments & booking", description: "Appointments, reminders and booking pages." },
  { key: "sales.announcements", workspace: "sales", name: "Announcements", description: "Announcements to leads." },
  { key: "sales.news", workspace: "sales", name: "News feed", description: "Industry news for the team." },
  { key: "sales.blog", workspace: "sales", name: "Blog", description: "Blog posts and the public blog." },
  { key: "sales.knowledgeBase", workspace: "sales", name: "Sales knowledge base", description: "Documents the sales AI answers from." },
  { key: "sales.salesforce", workspace: "sales", name: "Salesforce", description: "Connecting and syncing the builder's own Salesforce." },
  { key: "sales.coach", workspace: "sales", name: "Sales Coach", description: "Role-play practice selling homes to buyers, with scored feedback and Ask the Coach." },
  { key: "messaging.sms", workspace: null, name: "Text messages", description: "Sending SMS from either workspace." },
];

const KEYS = new Set(FEATURES.map((f) => f.key));
const WORKSPACE_ON = { warranty: (c) => c.warrantyEnabled !== false, sales: (c) => c.salesEnabled !== false };

/** On/off for every feature. No company (Super Admin, platform jobs) means everything on. */
export function resolveFeatures(company) {
  const overrides = company?.features && typeof company.features === "object" ? company.features : {};
  const defaults = getPlan(company?.plan).features;
  return Object.fromEntries(
    Object.keys(defaults).map((key) => {
      if (!company) return [key, true];
      const workspace = key.split(".")[0];
      const parentOn = WORKSPACE_ON[workspace] ? WORKSPACE_ON[workspace](company) : true;
      return [key, parentOn && (typeof overrides[key] === "boolean" ? overrides[key] : defaults[key])];
    }),
  );
}

/** A missing map or key counts as on, so old sessions and new features never lock anyone out. */
export const featureOn = (features, key) => features?.[key] !== false;

/** Whether a company has a feature, for jobs and public pages that have no signed-in user. */
export async function companyHasFeature(companyId, key) {
  if (!companyId) return true;
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { plan: true, features: true, warrantyEnabled: true, salesEnabled: true },
  });
  if (!company) return false;
  return featureOn(resolveFeatures(company), key);
}

/** Shared by protected API routes and the per-plan enforcement tests. */
export function requireFeature(key) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ message: "Unauthorized" });
    if (req.user.isSuperAdmin || req.user.isSuperStaff || featureOn(req.user.features, key)) return next();
    const upgradePlan = req.user.upgradePlans?.[key] || null;
    return res.status(403).json({
      code: "FEATURE_DISABLED", feature: key, upgradePlan,
      message: upgradePlan ? `Upgrade to ${upgradePlan} to use this feature.` : "This feature isn't switched on for your company.",
    });
  };
}

/**
 * Express guard for public pages that name their company (widget, lead form, public blog):
 * a company with `key` switched off gets "not available". No company id = let the route decide.
 */
export function requireCompanyFeature(key, pickCompanyId = (req) => req.params.companyId) {
  return async (req, res, next) => {
    try {
      const companyId = pickCompanyId(req);
      if (!companyId || (await companyHasFeature(String(companyId), key))) return next();
      return res.status(404).json({ code: "FEATURE_DISABLED", message: "This page isn't available." });
    } catch (e) {
      next(e);
    }
  };
}

/** Known keys with true/false only, as the Super Admin's switches are stored. */
export function cleanFeatureOverrides(input) {
  if (!input || typeof input !== "object") return {};
  return Object.fromEntries(Object.entries(input).filter(([k, v]) => KEYS.has(k) && typeof v === "boolean"));
}
