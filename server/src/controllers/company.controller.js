import prisma from "../lib/prisma.js";
import { MailService } from "../services/mail-service.js";
import { assertUploadSafe, buildStorageKey, UploadRejected } from "../lib/file-security.js";
import { BUCKETS, resolveDownloadUrl, uploadObject } from "../lib/storage.js";
import { Templates } from "../services/templates.js";
import { hasSalesPermission } from "../lib/permissions.js";
import { featureOn, resolveFeatures } from "../lib/features.js";
import { PLANS, getPlan } from "../lib/plans.js";
import { companyLimits } from "../lib/plan-limits.js";

export const getCompanyPlan = async (req, res) => {
  const company = await prisma.company.findUnique({ where: { id: req.user.companyId }, select: { plan: true, limits: true } });
  if (!company) return res.status(404).json({ message: "Company not found." });
  const [teamSeats, warrantyDocs, salesDocs, nurturedLeads] = await Promise.all([
    prisma.user.count({ where: { companyId: req.user.companyId, role: { in: ["ADMIN", "STAFF"] } } }),
    prisma.warrantyKB.count({ where: { companyId: req.user.companyId, scope: "COMPANY", isActive: true } }),
    prisma.salesKB.count({ where: { companyId: req.user.companyId, scope: "COMPANY", isDeleted: false } }),
    prisma.campaignEnrollment.count({ where: { campaign: { companyId: req.user.companyId, kind: "AUTO_180" }, status: { in: ["ACTIVE", "PAUSED"] } } }),
  ]);
  return res.json({
    plan: company.plan, name: getPlan(company.plan).name, limits: companyLimits(company),
    usage: { teamSeats, kbDocuments: warrantyDocs + salesDocs, nurturedLeads },
    plans: Object.entries(PLANS).map(([id, plan]) => ({ id, name: plan.name, limits: plan.limits, initialCreditsMicros: plan.initialCreditsMicros })),
  });
};

const AGREEMENT_VERSION = "1.0";
const HOMEOWNER_COMPANY_SELECT = {
  id: true,
  name: true,
  logo: true,
  email: true,
  phone: true,
  address: true,
  botColor: true,
};

export const getCompany = async (req, res) => {
  try {
    const session = req.user;
    if (!session) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    // Super admins have no company; they get an empty profile, as before.
    if (!session.companyId) return res.json({});

    const company = await prisma.company.findUnique({
      where: { id: session.companyId },
      ...(session.role === "HOMEOWNER" && { select: HOMEOWNER_COMPANY_SELECT }),
    });

    return res.json({ ...(company || {}) });
  } catch (error) {
    console.error("Error fetching company details:", error);
    return res.status(500).json({ message: "Error fetching company" });
  }
};

export const updateCompany = async (req, res) => {
  try {
    const session = req.user;

    const companyId = session.companyId;
    const SETTINGS_FIELDS = [
      "defaultLeadOwner",
      "voiceProfile",
      "campaignExitConditions",
      "campaignVersionPolicy",
    ];

    const COMPLIANCE_FIELDS = [
      "bookingNotificationEmail",
      "setupStep",
      "complianceOptInRequired",
      "smsQuietHoursEnabled",
      "quietHoursStart",
      "quietHoursEnd",
      "quietHoursTimezone",
    ];

    const isAdmin = String(session.role).toUpperCase() === "ADMIN" || session.isSuperAdmin === true;
    const canManageSettings = hasSalesPermission(session, "settings.manage");

    // The company profile and warranty policy are the admin's: staff can view them, not change them.
    // botColor stays open: staff set the chat widget color from the AI Assistant page.
    const PROFILE_FIELDS = ["name", "logo", "email", "phone", "address", "warrantyPolicy"];

    const sent = (fields) => fields.filter((f) => req.body[f] !== undefined);
    const refusedSettings = canManageSettings ? [] : sent(SETTINGS_FIELDS);
    const refusedCompliance = isAdmin ? [] : sent(COMPLIANCE_FIELDS);
    const refusedProfile = isAdmin ? [] : sent(PROFILE_FIELDS);
    // Named explicitly so a caller can tell which field was refused rather than
    // guessing why the whole request failed.
    const refused = [...refusedSettings, ...refusedCompliance, ...refusedProfile];
    if (refused.length) {
      return res.status(403).json({
        message: `You do not have permission to change: ${refused.join(", ")}.`,
        fields: refused,
      });
    }

    const ALLOWED_FIELDS = [
      "bookingNotificationEmail",
      "setupStep",
      "name",
      "logo",
      "email",
      "phone",
      "address",
      "warrantyPolicy",
      "botColor",
      "defaultLeadOwner",
      "voiceProfile",
      "complianceOptInRequired",
      "campaignExitConditions",
      "campaignVersionPolicy",
      "smsQuietHoursEnabled",
      "quietHoursStart",
      "quietHoursEnd",
      "quietHoursTimezone",
    ];
    const data = {};
    for (const key of ALLOWED_FIELDS) {
      if (req.body[key] !== undefined) data[key] = req.body[key];
    }

    if (data.bookingNotificationEmail !== undefined && data.bookingNotificationEmail !== null) {
      const email = data.bookingNotificationEmail;
      if (typeof email !== "string" || email.length > 254 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email.trim())) {
        return res.status(400).json({ message: "Enter a valid booking email address." });
      }
      data.bookingNotificationEmail = email.trim().toLowerCase();
    }
    // Onboarding tour progress: 1..n = step to resume, 99 = finished or skipped (src/lib/onboarding.ts).
    if (data.setupStep !== undefined && (!Number.isInteger(data.setupStep) || data.setupStep < 1 || data.setupStep > 99)) {
      return res.status(400).json({ message: "Unknown setup step." });
    }

    // Leads get assigned to this user: it must be a builder admin or staff of this company.
    if (data.defaultLeadOwner) {
      const owner = await prisma.user.findFirst({
        where: { id: String(data.defaultLeadOwner), companyId, role: { in: ["ADMIN", "STAFF"] } },
        select: { id: true },
      });
      if (!owner) return res.status(400).json({ message: "Choose a lead owner from your team." });
    }

    const clampHour = (v, fallback) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.min(24, Math.max(0, Math.round(n))) : fallback;
    };
    if (data.quietHoursStart !== undefined) data.quietHoursStart = clampHour(data.quietHoursStart, 8);
    if (data.quietHoursEnd !== undefined) data.quietHoursEnd = clampHour(data.quietHoursEnd, 21);
    if (data.smsQuietHoursEnabled !== undefined) data.smsQuietHoursEnabled = !!data.smsQuietHoursEnabled;
    if (data.quietHoursTimezone !== undefined) {
      const tz = String(data.quietHoursTimezone || "").trim();
      data.quietHoursTimezone = tz || null;
    }

    const company = await prisma.company.update({
      where: { id: companyId },
      data,
    });

    if (
      data.campaignExitConditions !== undefined ||
      data.campaignVersionPolicy !== undefined
    ) {
      const campaignSync = {};
      if (data.campaignExitConditions !== undefined) {
        campaignSync.exitConditions = data.campaignExitConditions;
      }
      if (data.campaignVersionPolicy !== undefined) {
        campaignSync.versionPolicy = data.campaignVersionPolicy;
      }
      await prisma.campaign.updateMany({
        where: { companyId },
        data: campaignSync,
      });
    }

    if (session.role === "ADMIN" && data.name) {
      await prisma.user.updateMany({
        where: { email: session.email },
        data: { name: data.name }
      });
    }

    return res.json(company);
  } catch (error) {
    console.error("Error updating company details:", error);
    return res.status(500).json({ message: "Error updating company" });
  }
};
export const getCompanyBranding = async (req, res) => {
  const id = req.query.id;

  if (!id) {
    return res.status(400).json({ message: "Missing company id" });
  }

  const company = await prisma.company.findUnique({
    where: { id: id },
    select: {
      name: true,
      logo: true,
      botColor: true,
      plan: true,
      features: true,
      warrantyEnabled: true,
      salesEnabled: true,
    }
  });

  if (!company) {
    return res.status(404).json({ message: "Company not found" });
  }

  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");

  // The website widget needs both switches; widget.js and /widget stop when this is false.
  const features = resolveFeatures(company);
  return res.json({
    name: company.name,
    logo: company.logo,
    botColor: company.botColor,
    widgetEnabled: featureOn(features, "warranty.widget") && featureOn(features, "warranty.aiAgent"),
  });
};

function nextVerificationStatus(current, { verificationDocUrl, agreementDocUrl }) {
  if (current === "VERIFIED") return "VERIFIED";
  return verificationDocUrl && agreementDocUrl ? "SUBMITTED" : "PENDING";
}

async function notifySuperAdminOfSubmission(company) {
  try {
    const superAdminEmail = process.env.SUPERADMIN_EMAIL;
    if (!superAdminEmail) return;
    const adminUrl = `${process.env.NEXT_PUBLIC_URL || ""}/admin/verifications`;
    await MailService.sendEmail({
      to: superAdminEmail,
      subject: `Onboarding documents submitted: ${company.name}`,
      html: Templates.getAdminVerificationDocEmail(company.name, adminUrl),
      companyId: company.id,
      source: "verification-submitted",
      noReply: true,
    });
  } catch (mailErr) {
    console.error("[Verification] Failed to notify super admin of submission:", mailErr);
  }
}

async function storeOnboardingDocument(req, res, { profile, bucket, fallbackName, columnsFor, errorLabel }) {
  try {
    const session = req.user;

    if (!session || session.role !== "ADMIN") {
      return res.status(403).json({ message: "Unauthorized" });
    }

    if (!session.companyId) {
      return res.status(400).json({ message: "No company associated with this account" });
    }

    const file = req.file;
    if (!file) {
      return res.status(400).json({ message: "No file provided" });
    }

    const companyId = session.companyId;
    await assertUploadSafe(file, profile);

    const existing = await prisma.company.findUnique({
      where: { id: companyId },
      select: { verificationStatus: true, verificationDocUrl: true, agreementDocUrl: true },
    });
    if (!existing) {
      return res.status(404).json({ message: "Company not found" });
    }

    const originalName = file.originalname || fallbackName;
    const { ref: url } = await uploadObject({
      bucket,
      key: buildStorageKey(companyId, originalName, fallbackName),
      buffer: file.buffer,
      contentType: file.mimetype,
      isPublic: false,
    });

    const columns = columnsFor(url);
    const merged = { ...existing, ...columns };
    const status = nextVerificationStatus(existing.verificationStatus, merged);

    const company = await prisma.company.update({
      where: { id: companyId },
      data: { ...columns, verificationStatus: status },
    });

    // Only worth the Super Admin's attention once there is a complete set to review.
    if (status === "SUBMITTED" && existing.verificationStatus !== "SUBMITTED") {
      await notifySuperAdminOfSubmission(company);
    }

    return res.json({
      verificationStatus: company.verificationStatus,
      verificationDocUrl: await resolveDownloadUrl(company.verificationDocUrl),
      agreementDocUrl: await resolveDownloadUrl(company.agreementDocUrl),
      agreementVersion: company.agreementVersion,
    });
  } catch (error) {
    if (error instanceof UploadRejected) {
      return res.status(error.status).json({ message: error.message, code: error.code });
    }
    console.error(`Error submitting ${errorLabel}:`, error);
    return res
      .status(error?.status || 500)
      .json({ message: error?.status ? error.message : `Error submitting ${errorLabel}` });
  }
}

export const submitVerificationDocument = (req, res) =>
  storeOnboardingDocument(req, res, {
    profile: "verificationDoc",
    bucket: BUCKETS.verificationDocs,
    fallbackName: "document.png",
    columnsFor: (url) => ({
      verificationDocUrl: url,
      verificationSubmittedAt: new Date(),
    }),
    errorLabel: "verification document",
  });

export const submitAgreementDocument = (req, res) =>
  storeOnboardingDocument(req, res, {
    profile: "agreementDoc",
    bucket: BUCKETS.agreementDocs,
    fallbackName: "signed-agreement.pdf",
    columnsFor: (url) => ({
      agreementDocUrl: url,
      agreementSubmittedAt: new Date(),
      agreementVersion: AGREEMENT_VERSION,
    }),
    errorLabel: "signed agreement",
  });

export const uploadCompanyLogo = async (req, res) => {
  try {
    const session = req.user;

    // Admin only, like the rest of the company profile.
    if (!session || (session.role !== "ADMIN" && session.isSuperAdmin !== true)) {
      return res.status(403).json({ message: "Only your company admin can change the logo." });
    }

    const file = req.file;

    if (!file) {
      return res.status(400).json({ message: "No file provided" });
    }

    const companyId = session.companyId;
    await assertUploadSafe(file, "image");

    const { publicUrl } = await uploadObject({
      bucket: BUCKETS.companyLogos,
      key: buildStorageKey(companyId, file.originalname, "logo.png"),
      buffer: file.buffer,
      contentType: file.mimetype,
      isPublic: true,
    });

    await prisma.company.update({
      where: { id: companyId },
      data: { logo: publicUrl },
    });

    return res.json({ url: publicUrl });
  } catch (error) {
    if (error instanceof UploadRejected) {
      return res.status(error.status).json({ message: error.message, code: error.code });
    }
    console.error("Error uploading logo:", error);
    return res
      .status(error?.status || 500)
      .json({ message: error?.status ? error.message : "Error uploading logo" });
  }
};

