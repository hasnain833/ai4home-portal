import prisma from "../lib/prisma.js";
import { MailService } from "../services/mail-service.js";
import { resolveDownloadUrl } from "../lib/storage.js";
import { Templates } from "../services/templates.js";
import { writeAuditLog } from "../lib/audit.js";
import { forgetCompanySuspension } from "../lib/company-suspension.js";
import { PLANS, getPlan } from "../lib/plans.js";
import { applyPayment } from "../lib/credits.js";
import { LIVE_STATUSES } from "../lib/billing.js";
import { leavingEnterprise } from "../lib/plan-limits.js";
import { FEATURES, cleanFeatureOverrides, resolveFeatures } from "../lib/features.js";
import { SMS_STATUS, forgetCompanySender, toE164 } from "../services/sms.service.js";

/** Company rows with this month's texts, cost and charges, and short-lived links to their documents. */
async function companyRows(where) {
const monthStart = new Date();
monthStart.setUTCDate(1);
monthStart.setUTCHours(0, 0, 0, 0);
const [companies, spend, smsCounts, sharedNumberSends] = await Promise.all([
  prisma.company.findMany({ where, orderBy: { createdAt: "desc" } }),
  prisma.messageUsage.groupBy({
    by: ["companyId"],
    where: { companyId: where?.id ?? { not: null }, createdAt: { gte: monthStart } },
    _sum: { costMicros: true, chargedMicros: true },
  }),
  prisma.messageUsage.groupBy({
    by: ["companyId"],
    where: { channel: "SMS", outcome: "sent", companyId: where?.id ?? { not: null }, createdAt: { gte: monthStart } },
    _count: { _all: true },
  }),
  prisma.messageUsage.groupBy({
    by: ["companyId"],
    where: { channel: "SMS", outcome: "sent", companyId: where?.id ?? { not: null }, fromNumber: null },
    _max: { createdAt: true },
  }),
]);
const spendOf = new Map(spend.map((row) => [row.companyId, row._sum]));
const smsThisMonth = new Map(smsCounts.map((row) => [row.companyId, row._count._all]));
const lastSharedSms = new Map(sharedNumberSends.map((row) => [row.companyId, row._max.createdAt]));
return Promise.all(
  companies.map(async (company) => ({
    ...company,
    monthCostMicros: spendOf.get(company.id)?.costMicros || 0,
    monthChargedMicros: spendOf.get(company.id)?.chargedMicros || 0,
    smsThisMonth: smsThisMonth.get(company.id) || 0,
    smsLastSharedAt: lastSharedSms.get(company.id) || null,
    verificationDocUrl: await resolveDownloadUrl(company.verificationDocUrl, {
      expiresIn: 900,
    }),
    agreementDocUrl: await resolveDownloadUrl(company.agreementDocUrl, {
      expiresIn: 900,
    }),
  })),
);
}

export const getCompanies = async (req, res) => {
  try {
    const session = req.user;

    if (!session || !(session.isSuperAdmin || req.adminAccess === true)) {
      return res.status(403).json({ message: "Unauthorized" });
    }
    return res.json(await companyRows());
  } catch (error) {
    console.error("Error fetching companies:", error);
    return res.status(500).json({ message: "Error fetching companies" });
  }
};

export const getCompanyRecord = async (req, res) => {
  const [company] = await companyRows({ id: req.params.companyId });
  return company ? res.json(company) : res.status(404).json({ message: "Company not found." });
};

const OVERVIEW_COMPANIES = 6;

/** Totals and newest tenants for the admin home, without signing every company's documents. */
export const getCompaniesOverview = async (req, res) => {
  try {
    const session = req.user;
    if (!session || !(session.isSuperAdmin || req.adminAccess === true)) {
      return res.status(403).json({ message: "Unauthorized" });
    }

    const [total, verified, warranty, sales, recent] = await Promise.all([
      prisma.company.count(),
      prisma.company.count({ where: { verificationStatus: "VERIFIED" } }),
      prisma.company.count({ where: { warrantyEnabled: true } }),
      prisma.company.count({ where: { salesEnabled: true } }),
      prisma.company.findMany({
        orderBy: { createdAt: "desc" },
        take: OVERVIEW_COMPANIES,
        select: {
          id: true,
          name: true,
          email: true,
          verificationStatus: true,
          warrantyEnabled: true,
          salesEnabled: true,
        },
      }),
    ]);

    return res.json({ total, verified, warranty, sales, recent });
  } catch (error) {
    console.error("Error fetching companies overview:", error);
    return res.status(500).json({ message: "Error fetching companies overview" });
  }
};

export const getUsers = async (req, res) => {
  try {
    const session = req.user;
    if (!session || !(session.isSuperAdmin || req.adminAccess === true)) {
      return res.status(403).json({ message: "Unauthorized" });
    }

    const users = await prisma.user.findMany({
      include: {
        company: {
          select: {
            id: true,
            name: true,
            logo: true,
            warrantyEnabled: true,
            salesEnabled: true,
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    const payload = users.map((user) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      companyId: user.companyId,
      companyName: user.company?.name || "Global Super Admin",
      companyLogo: user.company?.logo || null,
      warrantyEnabled: user.company?.warrantyEnabled ?? true,
      salesEnabled: user.company?.salesEnabled ?? true,
      hasWarrantyAccess:
        user.role === "SUPER_ADMIN" ? true : user.hasWarrantyAccess,
      hasSalesAccess: user.role === "SUPER_ADMIN" ? true : user.hasSalesAccess,
      lastActiveWorkspace: user.lastActiveWorkspace,
      createdAt: user.createdAt,
      accountStatus:
        user.role === "SUPER_ADMIN"
          ? "Super Admin"
          : user.company
            ? user.company.warrantyEnabled || user.company.salesEnabled
              ? "Active"
              : "Paused"
            : "Unknown",
    }));

    return res.json(payload);
  } catch (error) {
    console.error("Error fetching users for Super Admin:", error);
    return res.status(500).json({ message: "Error fetching users" });
  }
};

export const updateCompanyWorkspaces = async (req, res) => {
  const session = req.user;
  if (!session || !(session.isSuperAdmin || req.adminAccess === true)) {
    return res.status(403).json({ message: "Unauthorized" });
  }

  const { companyId } = req.params;
  const { warrantyEnabled, salesEnabled } = req.body;

  if (warrantyEnabled === undefined && salesEnabled === undefined) {
    return res
      .status(400)
      .json({ message: "No workspace settings provided" });
  }

  const updateData = {};
  if (typeof warrantyEnabled === "boolean") {
    updateData.warrantyEnabled = warrantyEnabled;
  }
  if (typeof salesEnabled === "boolean") {
    updateData.salesEnabled = salesEnabled;
  }

  const company = await prisma.company.update({
    where: { id: companyId },
    data: updateData,
  });
  await writeAuditLog({ req, action: "COMPANY_WORKSPACES_UPDATED", companyId, targetType: "Company", targetId: companyId, metadata: updateData });

  return res.json(company);
};

// ---------- Per-company feature switches (lib/features.js) ----------

const featureState = (company) => ({
  catalog: FEATURES,
  plan: company.plan,
  plans: Object.entries(PLANS).map(([id, plan]) => ({ id, name: plan.name, limits: plan.limits })),
  defaults: getPlan(company.plan).features,
  overrides: cleanFeatureOverrides(company.features),
  resolved: resolveFeatures(company),
  workspaces: { warranty: company.warrantyEnabled !== false, sales: company.salesEnabled !== false },
  setupFee: { cents: company.setupFeeCents, paidAt: company.setupFeePaidAt },
  stripeLive: LIVE_STATUSES.has(company.subscriptionStatus),
});
const FEATURE_SELECT = { id: true, plan: true, features: true, warrantyEnabled: true, salesEnabled: true, setupFeeCents: true, setupFeePaidAt: true, subscriptionStatus: true };

/** Stripe keeps charging whatever we change here, so a change on a paying company needs an explicit yes. */
const needsStripeConfirm = (company, req) => LIVE_STATUSES.has(company.subscriptionStatus) && req.body?.confirm !== true;

/** Premium setup fee in whole dollars ($500–$1,500), or null for none. Charged once at Premium checkout. */
export const updateCompanySetupFee = async (req, res) => {
  const dollars = req.body?.dollars;
  if (dollars !== null && !(Number.isInteger(dollars) && dollars >= 500 && dollars <= 1500)) {
    return res.status(400).json({ message: "Enter a setup fee from $500 to $1,500, or clear it." });
  }
  const { companyId } = req.params;
  const before = await prisma.company.findUnique({ where: { id: companyId }, select: FEATURE_SELECT });
  if (!before) return res.status(404).json({ message: "Company not found." });
  if (before.setupFeePaidAt) return res.status(409).json({ message: "This company has already paid its setup fee." });
  const company = await prisma.company.update({
    where: { id: companyId }, data: { setupFeeCents: dollars === null ? null : dollars * 100 }, select: FEATURE_SELECT,
  });
  await writeAuditLog({
    req, action: "company.setup_fee_updated", companyId, targetType: "Company", targetId: companyId,
    metadata: { before: before.setupFeeCents, after: company.setupFeeCents },
  });
  return res.json(featureState(company));
};

export const updateCompanyPlan = async (req, res) => {
  const plan = req.body?.plan;
  if (typeof plan !== "string" || !Object.hasOwn(PLANS, plan)) {
    return res.status(400).json({ message: "Choose a valid company plan." });
  }
  const { companyId } = req.params;
  const before = await prisma.company.findUnique({ where: { id: companyId }, select: FEATURE_SELECT });
  if (!before) return res.status(404).json({ message: "Company not found." });
  if (plan !== before.plan && needsStripeConfirm(before, req)) {
    return res.status(409).json({ code: "STRIPE_LIVE", message: "This company pays through Stripe. Stripe keeps charging the old price, and its next update puts the old plan back. Confirm to change the plan anyway." });
  }
  await prisma.company.update({ where: { id: companyId }, data: { plan, ...leavingEnterprise(before.plan, plan) } });
  // Without a live Stripe subscription nothing else grants credits: start the plan's month now.
  // The daily billing job renews it each month after.
  // One grant a month: a switch inside the month waits for the daily job's next renewal.
  const now = new Date();
  const renewed = await prisma.company.findUnique({ where: { id: companyId }, select: { creditRenewedAt: true } });
  const grantedRecently = renewed?.creditRenewedAt && +renewed.creditRenewedAt > new Date(now).setMonth(now.getMonth() - 1);
  if (plan !== before.plan && !grantedRecently && !LIVE_STATUSES.has(before.subscriptionStatus) && getPlan(plan).limits.monthlyCreditsMicros) {
    try {
      await applyPayment(companyId, `plan:${companyId}:${now.toISOString()}`, 0, now);
    } catch (error) {
      // Put the old plan back, so a retry sees a plan change and grants the credits.
      await prisma.company.update({ where: { id: companyId }, data: { plan: before.plan } });
      console.error("[SuperAdmin] Plan credit grant failed", companyId, error.message);
      return res.status(500).json({ message: "Plan change failed while granting credits. Try again." });
    }
  }
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: FEATURE_SELECT });
  await writeAuditLog({
    req, action: "company.plan_updated", companyId, targetType: "Company", targetId: companyId,
    metadata: { before: before.plan, after: plan, ...(LIVE_STATUSES.has(before.subscriptionStatus) && { payingThroughStripe: true }) },
  });
  return res.json(featureState(company));
};

export const getCompanyFeatures = async (req, res) => {
  const company = await prisma.company.findUnique({ where: { id: req.params.companyId }, select: FEATURE_SELECT });
  if (!company) return res.status(404).json({ message: "Company not found." });
  return res.json(featureState(company));
};

/** Replaces explicit overrides; {} returns to plan defaults. */
export const updateCompanyFeatures = async (req, res) => {
  const { companyId } = req.params;
  const before = await prisma.company.findUnique({ where: { id: companyId }, select: FEATURE_SELECT });
  if (!before) return res.status(404).json({ message: "Company not found." });
  // Keep explicit true and false overrides above the plan defaults.
  const overrides = cleanFeatureOverrides(req.body?.overrides);
  const company = await prisma.company.update({
    where: { id: companyId },
    data: { features: Object.keys(overrides).length ? overrides : null },
    select: FEATURE_SELECT,
  });
  await writeAuditLog({
    req,
    action: "company.features_updated",
    companyId,
    targetType: "Company",
    targetId: companyId,
    metadata: { before: cleanFeatureOverrides(before.features), after: overrides },
  });
  return res.json(featureState(company));
};

export const verifyCompany = async (req, res) => {
  const session = req.user;
  if (!session || !(session.isSuperAdmin || req.adminAccess === true)) {
    return res.status(403).json({ message: "Unauthorized" });
  }

  const { companyId } = req.params;
  const { action } = req.body || {};
  // Only an explicit "approve" verifies; a typo must not activate a workspace.
  if (action !== "approve" && action !== "reject") {
    return res.status(400).json({ message: 'action must be "approve" or "reject"' });
  }

  const existing = await prisma.company.findUnique({ where: { id: companyId } });
  if (!existing) {
    return res.status(404).json({ message: "Company not found" });
  }

  if (action === "reject") {
    const company = await prisma.company.update({
      where: { id: companyId },
      data: {
        verificationStatus: "PENDING",
        verificationDocUrl: null,
        verificationSubmittedAt: null,
        verifiedAt: null,
        agreementDocUrl: null,
        agreementSubmittedAt: null,
        agreementVersion: null,
      },
    });
    await writeAuditLog({ req, action: "COMPANY_VERIFICATION_REJECTED", companyId, targetType: "Company", targetId: companyId, metadata: { name: company.name } });
    return res.json(company);
  }

  const company = await prisma.company.update({
    where: { id: companyId },
    data: {
      verificationStatus: "VERIFIED",
      verifiedAt: new Date(),
      warrantyEnabled: true,
      contractSignedAt: existing.contractSignedAt ?? new Date(),
    },
  });
  await writeAuditLog({ req, action: "COMPANY_VERIFIED", companyId, targetType: "Company", targetId: companyId, metadata: { name: company.name } });

  try {
    if (company.email) {
      const portalUrl = `${process.env.NEXT_PUBLIC_URL || ""}/warranty/dashboard`;
      await MailService.sendEmail({
        to: company.email,
        subject: "Your documents are verified – workspace active",
        html: Templates.getWorkspaceActiveEmail(company.name, portalUrl),
        companyId,
        source: "workspace-activated",
        noReply: true,
      });
    }
  } catch (mailErr) {
    console.error("[Verification] Failed to send activation email:", mailErr);
  }

  return res.json(company);
};

export const updateUserAccess = async (req, res) => {
  const session = req.user;
  if (!session || !(session.isSuperAdmin || req.adminAccess === true)) {
    return res.status(403).json({ message: "Unauthorized" });
  }

  const { userId } = req.params;
  const { hasWarrantyAccess, hasSalesAccess } = req.body;

  if (hasWarrantyAccess === undefined && hasSalesAccess === undefined) {
    return res
      .status(400)
      .json({ message: "No access settings provided" });
  }

  const updateData = {};
  if (typeof hasWarrantyAccess === "boolean") {
    updateData.hasWarrantyAccess = hasWarrantyAccess;
  }
  if (typeof hasSalesAccess === "boolean") {
    updateData.hasSalesAccess = hasSalesAccess;
  }

  const user = await prisma.user.update({
    where: { id: userId },
    data: updateData,
    // Never echo the password hash or email-change token back.
    select: { id: true, name: true, email: true, role: true, companyId: true, hasWarrantyAccess: true, hasSalesAccess: true },
  });
  await writeAuditLog({ req, action: "USER_ACCESS_UPDATED", companyId: user.companyId, targetType: "User", targetId: user.id, metadata: updateData });

  return res.json(user);
};

export const setCompanySuspension = async (req, res) => {
  try {
    if (!req.user?.isSuperAdmin && req.adminAccess !== true) return res.status(403).json({ message: "Unauthorized" });
    if (typeof req.body?.suspended !== "boolean") {
      return res.status(400).json({ message: "suspended must be true or false" });
    }
    const before = await prisma.company.findUnique({ where: { id: req.params.companyId }, select: { subscriptionStatus: true } });
    if (!before) return res.status(404).json({ message: "Company not found" });
    if (req.body.suspended && needsStripeConfirm(before, req)) {
      return res.status(409).json({ code: "STRIPE_LIVE", message: "This company pays through Stripe, and suspending does not stop the charges. Cancel the subscription in Stripe too, or confirm to suspend anyway." });
    }
    const company = await prisma.company.update({
      where: { id: req.params.companyId },
      data: { suspendedAt: req.body.suspended ? new Date() : null },
      select: { id: true, name: true, suspendedAt: true },
    });
    forgetCompanySuspension(company.id);
    await writeAuditLog({
      req,
      action: req.body.suspended ? "COMPANY_SUSPENDED" : "COMPANY_REACTIVATED",
      companyId: company.id,
      targetType: "Company",
      targetId: company.id,
      metadata: { name: company.name },
    });
    return res.json(company);
  } catch (error) {
    if (error?.code === "P2025") return res.status(404).json({ message: "Company not found" });
    console.error("Error updating company suspension:", error);
    return res.status(500).json({ message: "Could not update the company." });
  }
};

/** A builder's own texting number, registered in Telnyx; it sends only once APPROVED. */
export const updateCompanySms = async (req, res) => {
  try {
    if (!req.user?.isSuperAdmin && req.adminAccess !== true) return res.status(403).json({ message: "Unauthorized" });

    const data = {};
    if (req.body?.smsNumber !== undefined) {
      const number = toE164(req.body.smsNumber);
      if (number === undefined) return res.status(400).json({ message: "Enter a US or Canadian number, e.g. +1 555 123 4567." });
      if (number && number === toE164(process.env.TELNYX_FROM_NUMBER)) {
        return res.status(400).json({ message: "That's the shared AI4Home number. Each builder needs its own." });
      }
      data.smsNumber = number;
    }
    if (req.body?.smsStatus !== undefined) {
      if (!Object.values(SMS_STATUS).includes(req.body.smsStatus)) return res.status(400).json({ message: "Unknown status." });
      data.smsStatus = req.body.smsStatus;
      if (data.smsStatus !== SMS_STATUS.REJECTED) data.smsRejectReason = null;
    }

    const existing = await prisma.company.findUnique({ where: { id: req.params.companyId }, select: { smsNumber: true, smsStatus: true } });
    if (!existing) return res.status(404).json({ message: "Company not found" });
    const finalNumber = data.smsNumber !== undefined ? data.smsNumber : existing.smsNumber;
    const finalStatus = data.smsStatus ?? existing.smsStatus;
    if (finalStatus === SMS_STATUS.APPROVED && !finalNumber) {
      return res.status(400).json({ message: "Add the number before marking it approved." });
    }

    const company = await prisma.company.update({
      where: { id: req.params.companyId },
      data,
      select: { id: true, name: true, smsNumber: true, smsStatus: true, smsRejectReason: true },
    });
    forgetCompanySender(company.id);
    await writeAuditLog({
      req,
      action: "COMPANY_SMS_UPDATED",
      companyId: company.id,
      targetType: "Company",
      targetId: company.id,
      metadata: { smsNumber: company.smsNumber, smsStatus: company.smsStatus },
    });
    return res.json(company);
  } catch (error) {
    if (error?.code === "P2025") return res.status(404).json({ message: "Company not found" });
    if (error?.code === "P2002") return res.status(409).json({ message: "Another builder already has that number." });
    console.error("Error updating company SMS number:", error);
    return res.status(500).json({ message: "Could not update the texting number." });
  }
};

export const updateCompanyOnboarding = async (req, res) => {
  try {
    if (!req.user?.isSuperAdmin && req.adminAccess !== true) return res.status(403).json({ message: "Unauthorized" });

    const data = {};
    for (const field of ["contractSignedAt", "goLiveAt"]) {
      if (req.body?.[field] === undefined) continue;
      if (!req.body[field]) {
        data[field] = null;
        continue;
      }
      const date = new Date(req.body[field]);
      if (Number.isNaN(date.getTime())) return res.status(400).json({ message: `${field} is not a valid date` });
      data[field] = date;
    }

    const company = await prisma.company.update({
      where: { id: req.params.companyId },
      data,
      select: { id: true, contractSignedAt: true, goLiveAt: true },
    });
    await writeAuditLog({ req, action: "COMPANY_ONBOARDING_UPDATED", companyId: company.id, targetType: "Company", targetId: company.id, metadata: data });
    return res.json(company);
  } catch (error) {
    if (error?.code === "P2025") return res.status(404).json({ message: "Company not found" });
    console.error("Error updating onboarding dates:", error);
    return res.status(500).json({ message: "Error updating onboarding dates" });
  }
};
