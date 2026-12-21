import prisma from "../lib/prisma.js";
import { PLAYBOOK_NAME, REACTIVATION_START_KEY, playbookSteps } from "../lib/nurture-playbook.js";
import { resolveFeatures } from "../lib/features.js";
import { withCompanyPlan, assertPlanCapacity, PlanLimitError } from "../lib/plan-limits.js";

const AUTO_KIND = "AUTO_180";

/**
 * All automatic-nurture entry points use the same atomic company allowance.
 * olderLeads: leads imported from an older CRM start at the reactivation phase (days 91-180)
 * when the plan includes it; otherwise they start at the beginning like any new lead.
 */
export async function enrollAutomaticLead(campaign, lead, { olderLeads = false } = {}) {
  try {
    return await withCompanyPlan(lead.companyId, async (tx, plan, company) => {
      if (!resolveFeatures(company)["sales.nurture"]) return { skipped: "Automatic nurture is not included or is switched off." };
      const existing = await tx.campaignEnrollment.findUnique({
        where: { leadId_campaignId: { leadId: lead.id, campaignId: campaign.id } },
      });
      if (existing && ["ACTIVE", "PAUSED"].includes(existing.status)) return { skipped: "already enrolled" };
      await assertPlanCapacity(tx, lead.companyId, plan, "nurturedLeads");
      let start = 1;
      if (olderLeads && resolveFeatures(company)["sales.nurtureReactivation"]) {
        const step = await tx.campaignStep.findFirst({
          where: { campaignId: campaign.id, playbookKey: REACTIVATION_START_KEY },
          orderBy: { position: "asc" },
          select: { position: true },
        });
        start = step?.position ?? 1;
      }
      const enrollment = await tx.campaignEnrollment.upsert({
        where: { leadId_campaignId: { leadId: lead.id, campaignId: campaign.id } },
        create: { leadId: lead.id, campaignId: campaign.id, status: "ACTIVE", currentStepPosition: start },
        update: { status: "ACTIVE", currentStepPosition: start, exitedReason: null, nextRunAt: null },
      });
      return { enrollment };
    });
  } catch (error) {
    if (!(error instanceof PlanLimitError)) throw error;
    return { skipped: error.message, code: error.code, limit: error.limit };
  }
}

// Lead-creation triggers that start the 180-day nurture. A returning web-form
// submitter is already a lead, and a Salesforce sync is the CRM's lead, not ours.
export function isNewLeadEvent(triggerEvent, context = {}) {
  if (triggerEvent === "MANUAL_CREATION") return true;
  if (triggerEvent === "WEB_FORM") return !context?.returning;
  if (triggerEvent === "CRM_INGEST") return context?.source === "CSV";
  return false;
}

export async function ensureAutoCampaign(companyId) {
  const find = (db) =>
    db.campaign.findFirst({ where: { companyId, kind: AUTO_KIND }, orderBy: { createdAt: "asc" } });

  const existing = await find(prisma);
  if (existing) return existing;

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`auto-nurture:${companyId}`}))`;
    const raced = await find(tx);
    if (raced) return raced;
    return tx.campaign.create({
      data: {
        companyId,
        kind: AUTO_KIND,
        name: PLAYBOOK_NAME,
        description: "Runs automatically for every new lead from your website form, manual entry, or CSV import.",
        status: "Active",
        channel: "Email & SMS",
        steps: { create: playbookSteps() },
      },
    });
  });
}
