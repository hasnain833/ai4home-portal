import express from "express";
import { requireAuth, requireAdmin, requireRoles } from "../middlewares/auth.js";
import { getHelpAgent, saveHelpAgent, helpChat } from "../admin/help-agent.controller.js";
import {
  getStaff,
  createStaff,
  updateStaff,
  deleteStaff,
} from "../controllers/admin.controller.js";
import {
  getCompanies,
  getCompanyRecord,
  getCompaniesOverview,
  getUsers,
  updateCompanyWorkspaces,
  updateUserAccess,
  verifyCompany,
  updateCompanyOnboarding,
  setCompanySuspension,
  updateCompanySms,
  getCompanyFeatures,
  updateCompanyFeatures,
  updateCompanyPlan,
  updateCompanySetupFee,
} from "../admin/superadmin.controller.js";
import * as companyBilling from "../admin/company-billing.controller.js";
import { acceptQuote, createDealAccount, getEnterprise, listEnterpriseRequests, quotePdf, remindCompanyInvoice, remindDealInvoice, sendQuote, stopInvoiceBilling, updateDeal, updateEnterprise } from "../admin/enterprise.controller.js";
import {
  getDefaultNewsSources,
  updateDefaultNewsSources,
  getSupportLeads,
  getSupportAccessLog,
  getSecurityPosture,
  getMessagingSpend,
  setMessagingPricing,
  getSupportContact,
  updateSupportContact,
} from "../admin/platform.controller.js";
import { getSalesAgentAppointments } from "../controllers/admin-sales-agent.controller.js";
import * as b2b from "../admin/b2b.controller.js";
import * as nurture from "../admin/b2b-auto-nurture.controller.js";
import * as b2bLab from "../admin/b2b-prompt-lab.controller.js";
import {
  listSuperStaff,
  inviteSuperStaff,
  updateSuperStaff,
  resendSuperStaffInvite,
  removeSuperStaff,
} from "../admin/super-staff.controller.js";
import * as adminCalendar from "../admin/admin-calendar.controller.js";
import { listHandoffIssues, retryHandoffIssue, resolveHandoffIssue } from "../admin/handoffs.controller.js";
import * as coach from "../controllers/sales-coach.controller.js";
import * as platformSalesforce from "../admin/platform-salesforce.controller.js";
import * as adminNews from "../admin/news.controller.js";
import * as adminContent from "../admin/content.controller.js";
import {
  getPromptLab,
  getWebsiteAgent,
  saveWebsiteAgent,
  retryWebsiteNotification,
  savePromptVersion,
  setCurrentPromptVersion,
  deletePromptVersion,
  previewPrompt,
  promptLabChat,
  setPromptVersionLive,
  revertToCodeDefaults,
} from "../admin/prompt-lab.controller.js";
import {
  listKbDocuments,
  uploadKbDocument,
  deleteKbDocument,
  reindexKbDocument,
  probeKb,
  getKbDocumentUrl,
} from "../admin/prompt-lab-kb.controller.js";
import {
  getWarrantyPromptLab,
  saveWarrantyPromptVersion,
  setCurrentWarrantyVersion,
  deleteWarrantyVersion,
  previewWarrantyPrompt,
  warrantyPromptLabChat,
  setWarrantyVersionLive,
  revertWarrantyToDefaults,
} from "../admin/warranty-prompt-lab.controller.js";
import { getWarrantyGuide, learnWarrantyGuide, reviewWarrantyGuideStep } from "../admin/warranty-guide.controller.js";
import { getFinance, setFixedCosts } from "../admin/finance.controller.js";
import { getPlatformRates, setPlatformRates, getCompanyRates, setCompanyRates } from "../controllers/hub-summary.controller.js";
import multer from "multer";
import { handleUploadErrors } from "../middlewares/upload.js";

const router = express.Router();

router.get("/messaging/spend", requireAuth, requireAdmin("costs"), getMessagingSpend);
router.patch("/messaging/pricing", requireAuth, requireAdmin("costs"), setMessagingPricing);
router.get("/finance", requireAuth, requireAdmin(), getFinance);
router.put("/finance/fixed-costs", requireAuth, requireAdmin(), setFixedCosts);
router.get("/companies/:companyId/finance", requireAuth, requireAdmin(), getFinance);
router.get("/hub-rates", requireAuth, requireAdmin(), getPlatformRates);
router.put("/hub-rates", requireAuth, requireAdmin(), setPlatformRates);
router.get("/companies/:companyId/hub-rates", requireAuth, requireAdmin(), getCompanyRates);
router.put("/companies/:companyId/hub-rates", requireAuth, requireAdmin(), setCompanyRates);

router.get("/companies", requireAuth, requireAdmin("companies.view", "support"), getCompanies);
router.get("/companies/:companyId", requireAuth, requireAdmin("companies.view"), getCompanyRecord);
router.get("/companies-overview", requireAuth, requireAdmin("companies.view", "support"), getCompaniesOverview);
router.get("/users", requireAuth, requireAdmin("companies.view"), getUsers);
router.patch(
  "/companies/:companyId/workspaces",
  requireAuth, requireAdmin("companies.manage"),
  updateCompanyWorkspaces,
);
router.patch("/users/:userId/access", requireAuth, requireAdmin("companies.manage"), updateUserAccess);
router.patch("/companies/:companyId/verify", requireAuth, requireAdmin("companies.manage"), verifyCompany);
router.get("/companies/:companyId/features", requireAuth, requireAdmin("companies.view", "companies.manage"), getCompanyFeatures);
router.put("/companies/:companyId/features", requireAuth, requireAdmin("companies.manage"), updateCompanyFeatures);
router.patch("/companies/:companyId/plan", requireAuth, requireAdmin("companies.manage"), updateCompanyPlan);
router.patch("/companies/:companyId/setup-fee", requireAuth, requireAdmin("companies.manage"), updateCompanySetupFee);
router.patch("/companies/:companyId/onboarding", requireAuth, requireAdmin("companies.manage"), updateCompanyOnboarding);
router.patch("/companies/:companyId/suspension", requireAuth, requireAdmin("companies.manage"), setCompanySuspension);
router.patch("/companies/:companyId/sms", requireAuth, requireAdmin("companies.manage"), updateCompanySms);
router.get("/companies/:companyId/billing", requireAuth, requireAdmin("companies.view", "companies.manage"), companyBilling.getCompanyBilling);
router.post("/companies/:companyId/credits", requireAuth, requireAdmin("companies.manage"), companyBilling.adjustCompanyCredits);
router.post("/companies/:companyId/trial", requireAuth, requireAdmin("companies.manage"), companyBilling.extendCompanyTrial);
router.put("/companies/:companyId/limits", requireAuth, requireAdmin("companies.manage"), companyBilling.updateCompanyLimits);
router.delete("/companies/:companyId/email-pause", requireAuth, requireAdmin("companies.manage"), companyBilling.resumeCompanyEmail);
router.get("/companies/:companyId/enterprise", requireAuth, requireAdmin("companies.view", "companies.manage"), getEnterprise);
router.put("/companies/:companyId/enterprise", requireAuth, requireAdmin("companies.manage"), updateEnterprise);
// Invoice billing charges real money: Super Admin only.
router.patch("/companies/:companyId/enterprise/invoicing", requireAuth, requireAdmin(), stopInvoiceBilling);
router.post("/companies/:companyId/enterprise/remind", requireAuth, requireAdmin(), remindCompanyInvoice);
router.get("/enterprise-requests", requireAuth, requireAdmin("companies.view", "companies.manage"), listEnterpriseRequests);
router.patch("/enterprise-requests/:requestId", requireAuth, requireAdmin("companies.manage"), updateDeal);
router.post("/enterprise-requests/:requestId/account", requireAuth, requireAdmin("companies.manage"), createDealAccount);
router.get("/enterprise-requests/:requestId/quote.pdf", requireAuth, requireAdmin("companies.view", "companies.manage"), quotePdf);
// Quotes and acceptance bill real money: Super Admin only.
router.post("/enterprise-requests/:requestId/quote", requireAuth, requireAdmin(), sendQuote);
router.post("/enterprise-requests/:requestId/accept", requireAuth, requireAdmin(), acceptQuote);
router.post("/enterprise-requests/:requestId/remind", requireAuth, requireAdmin(), remindDealInvoice);
// No area listed: Super Admin only.
router.get("/history", requireAuth, requireAdmin(), companyBilling.getAdminHistory);
router.get("/ai-models", requireAuth, requireAdmin(), companyBilling.getModels);
router.put("/ai-models", requireAuth, requireAdmin(), companyBilling.updateModels);
router.get("/news-defaults", requireAuth, requireAdmin("integrations"), getDefaultNewsSources);
router.put("/news-defaults", requireAuth, requireAdmin("integrations"), updateDefaultNewsSources);
router.get("/news", requireAuth, requireAdmin("integrations"), adminNews.listNews);
router.post("/news", requireAuth, requireAdmin("integrations"), adminNews.createNews);
router.post("/news/fetch", requireAuth, requireAdmin("integrations"), adminNews.fetchNews);
router.post("/news/combine", requireAuth, requireAdmin("integrations"), adminNews.combineNewsPosts);
router.patch("/news/:id", requireAuth, requireAdmin("integrations"), adminNews.updateNews);
router.delete("/news/:id", requireAuth, requireAdmin("integrations"), adminNews.deleteNews);
router.get("/content", requireAuth, requireAdmin("integrations"), adminContent.listContent);
router.post("/content", requireAuth, requireAdmin("integrations"), adminContent.createContent);
router.post("/content/generate", requireAuth, requireAdmin("integrations"), adminContent.generateContent);
router.patch("/content/:id", requireAuth, requireAdmin("integrations"), adminContent.updateContent);
router.delete("/content/:id", requireAuth, requireAdmin("integrations"), adminContent.deleteContent);
router.get("/support/leads/:companyId", requireAuth, requireAdmin("support"), getSupportLeads);
router.get("/support/access-log", requireAuth, requireAdmin("support"), getSupportAccessLog);
router.get("/handoff-issues", requireAuth, requireAdmin("handoffs"), listHandoffIssues);
router.post("/handoff-issues/:id/retry", requireAuth, requireAdmin("handoffs"), retryHandoffIssue);
router.post("/handoff-issues/:id/resolve", requireAuth, requireAdmin("handoffs"), resolveHandoffIssue);
router.get("/support-contact", requireAuth, getSupportContact);
router.put("/support-contact", requireAuth, requireAdmin("support"), updateSupportContact);
router.get("/help-agent", requireAuth, requireAdmin("prompt-lab"), getHelpAgent);
router.put("/help-agent", requireAuth, requireAdmin("prompt-lab"), saveHelpAgent);
router.post("/help-agent/chat", requireAuth, helpChat);
router.get("/security-posture", requireAuth, requireAdmin("integrations"), getSecurityPosture);
router.get("/staff", requireAuth, requireRoles(["ADMIN", "STAFF"]), getStaff);
router.post("/staff", requireAuth, requireRoles(["ADMIN"]), createStaff);
router.put("/staff", requireAuth, requireRoles(["ADMIN"]), updateStaff);
router.delete("/staff", requireAuth, requireRoles(["ADMIN"]), deleteStaff);
// Super Staff (AI4HB team): Super Admin only, enforced in the controller.
router.get("/super-staff", requireAuth, listSuperStaff);
router.post("/super-staff", requireAuth, inviteSuperStaff);
router.patch("/super-staff/:id", requireAuth, updateSuperStaff);
router.post("/super-staff/:id/invite", requireAuth, resendSuperStaffInvite);
router.delete("/super-staff/:id", requireAuth, removeSuperStaff);
router.get("/sales-agent-appointments", requireAuth, requireAdmin("appointments"), getSalesAgentAppointments);
router.patch("/sales-agent-appointments/:id/status", requireAuth, requireAdmin("appointments"), b2b.updateAppointmentStatus);
router.patch("/sales-agent-appointments/:id/assignee", requireAuth, requireAdmin("appointments"), b2b.updateAppointmentAssignee);
router.get("/calendar", requireAuth, requireAdmin("appointments"), adminCalendar.getCalendars);
router.post("/calendar/connect", requireAuth, requireAdmin("appointments"), adminCalendar.startCalendarConnect);
router.delete("/calendar", requireAuth, requireAdmin("appointments"), adminCalendar.removeCalendar);
router.get("/calendar/availability", requireAuth, requireAdmin("appointments"), adminCalendar.getAvailabilityProfiles);
router.put("/calendar/availability", requireAuth, requireAdmin("appointments"), adminCalendar.saveAvailabilityProfile);

// B2B prospecting: business leads, campaigns, platform availability.
router.get("/b2b/segments", requireAuth, requireAdmin("b2b"), b2b.listSegments);
router.post("/b2b/segments", requireAuth, requireAdmin("b2b"), b2b.createSegment);
router.delete("/b2b/segments/:id", requireAuth, requireAdmin("b2b"), b2b.deleteSegment);
router.get("/b2b/leads", requireAuth, requireAdmin("b2b"), b2b.listLeads);
router.post("/b2b/leads", requireAuth, requireAdmin("b2b"), b2b.createLead);
router.post("/b2b/leads/import", requireAuth, requireAdmin("b2b"), b2b.importLeads);
router.patch("/b2b/leads/:id", requireAuth, requireAdmin("b2b"), b2b.updateLead);
router.delete("/b2b/leads/:id", requireAuth, requireAdmin("b2b"), b2b.deleteLead);
router.get("/b2b/leads/:id/timeline", requireAuth, requireAdmin("b2b"), b2b.leadTimeline);
router.post("/b2b/leads/:id/agent", requireAuth, requireAdmin("b2b"), b2b.setLeadAgentPaused);
router.get("/b2b/nurture/auto", requireAuth, requireAdmin("b2b"), nurture.getAutoNurture);
router.put("/b2b/nurture/auto", requireAuth, requireAdmin("b2b"), nurture.setAutoNurtureActive);
router.patch("/b2b/nurture/auto/steps/:stepId", requireAuth, requireAdmin("b2b"), nurture.updateAutoNurtureStep);
router.get("/b2b/campaigns", requireAuth, requireAdmin("b2b"), b2b.listCampaigns);
router.post("/b2b/campaigns", requireAuth, requireAdmin("b2b"), b2b.createCampaign);
router.post("/b2b/campaigns/generate-step", requireAuth, requireAdmin("b2b"), b2b.generateStep);
router.post("/b2b/campaigns/generate", requireAuth, requireAdmin("b2b"), b2b.generateCampaign);
router.post("/b2b/campaigns/send-test", requireAuth, requireAdmin("b2b"), b2b.sendTestStep);
router.get("/b2b/templates", requireAuth, requireAdmin("b2b"), b2b.listTemplates);
router.post("/b2b/templates", requireAuth, requireAdmin("b2b"), b2b.createTemplate);
router.put("/b2b/templates/:id", requireAuth, requireAdmin("b2b"), b2b.updateTemplate);
router.delete("/b2b/templates/:id", requireAuth, requireAdmin("b2b"), b2b.deleteTemplate);
router.put("/b2b/campaigns/:id", requireAuth, requireAdmin("b2b"), b2b.updateCampaign);
router.patch("/b2b/campaigns/:id/status", requireAuth, requireAdmin("b2b"), b2b.setCampaignStatus);
router.delete("/b2b/campaigns/:id", requireAuth, requireAdmin("b2b"), b2b.deleteCampaign);
router.get("/b2b/campaigns/:id/enrollments", requireAuth, requireAdmin("b2b"), b2b.listEnrollments);
router.post("/b2b/campaigns/:id/enroll", requireAuth, requireAdmin("b2b"), b2b.enrollLeads);
router.post("/b2b/campaigns/:id/unenroll", requireAuth, requireAdmin("b2b"), b2b.unenrollLeads);
router.get("/b2b/availability", requireAuth, requireAdmin("appointments", "b2b"), b2b.getAvailability);
router.put("/b2b/availability", requireAuth, requireAdmin("appointments", "b2b"), b2b.updateAvailability);

// AI4Home's own Salesforce org: Business Leads, meetings and conversations.
router.get("/salesforce", requireAuth, requireAdmin("salesforce"), platformSalesforce.getPlatformSalesforce);
router.post("/salesforce/connect", requireAuth, requireAdmin("salesforce"), platformSalesforce.connectPlatformSalesforce);
router.delete("/salesforce", requireAuth, requireAdmin("salesforce"), platformSalesforce.disconnectPlatformSalesforce);
router.get("/salesforce/access", requireAuth, requireAdmin("salesforce"), platformSalesforce.checkPlatformSalesforceAccess);
router.put("/salesforce/settings", requireAuth, requireAdmin("salesforce"), platformSalesforce.updatePlatformSalesforceSettings);
router.post("/salesforce/sync", requireAuth, requireAdmin("salesforce"), platformSalesforce.syncPlatformSalesforceNow);
router.post("/salesforce/resync", requireAuth, requireAdmin("salesforce"), platformSalesforce.resyncPlatformSalesforce);
const promptLabUpload = multer({
  defParamCharset: "utf8",
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});
const uploadKbFile = handleUploadErrors(promptLabUpload.single("file"));

router.get("/prompt-lab", requireAuth, requireAdmin("prompt-lab"), getPromptLab);
router.get("/prompt-lab/website-agent", requireAuth, requireAdmin("prompt-lab"), getWebsiteAgent);
router.put("/prompt-lab/website-agent", requireAuth, requireAdmin("prompt-lab"), saveWebsiteAgent);
router.post("/prompt-lab/website-agent/inquiries/:id/retry", requireAuth, requireAdmin("prompt-lab"), retryWebsiteNotification);
router.post("/prompt-lab/versions", requireAuth, requireAdmin("prompt-lab"), savePromptVersion);
router.post(
  "/prompt-lab/versions/:versionId/set-current",
  requireAuth, requireAdmin("prompt-lab"),
  setCurrentPromptVersion,
);
router.post(
  "/prompt-lab/versions/:versionId/set-live",
  requireAuth, requireAdmin("prompt-lab"),
  setPromptVersionLive,
);
router.post(
  "/prompt-lab/revert-to-defaults",
  requireAuth, requireAdmin("prompt-lab"),
  revertToCodeDefaults,
);
router.delete(
  "/prompt-lab/versions/:versionId",
  requireAuth, requireAdmin("prompt-lab"),
  deletePromptVersion,
);
router.post("/prompt-lab/preview", requireAuth, requireAdmin("prompt-lab"), previewPrompt);
router.post("/prompt-lab/chat", requireAuth, requireAdmin("prompt-lab"), promptLabChat);
router.get("/prompt-lab/kb", requireAuth, requireAdmin("prompt-lab"), listKbDocuments);
router.post(
  "/prompt-lab/kb/upload",
  requireAuth, requireAdmin("prompt-lab"),
  uploadKbFile,
  uploadKbDocument,
);
router.post("/prompt-lab/kb/probe", requireAuth, requireAdmin("prompt-lab"), probeKb);
router.get("/prompt-lab/kb/:documentId/url", requireAuth, requireAdmin("prompt-lab"), getKbDocumentUrl);
router.post(
  "/prompt-lab/kb/:documentId/reindex",
  requireAuth, requireAdmin("prompt-lab"),
  reindexKbDocument,
);
router.delete("/prompt-lab/kb/:documentId", requireAuth, requireAdmin("prompt-lab"), deleteKbDocument);

// Warranty Prompt Lab
router.get("/b2b-prompt-lab", requireAuth, requireAdmin("prompt-lab"), b2bLab.getB2BPromptLab);
router.post("/b2b-prompt-lab/versions", requireAuth, requireAdmin("prompt-lab"), b2bLab.saveB2BPromptVersion);
router.post("/b2b-prompt-lab/versions/:versionId/set-current", requireAuth, requireAdmin("prompt-lab"), b2bLab.setCurrentB2BVersion);
router.post("/b2b-prompt-lab/versions/:versionId/set-live", requireAuth, requireAdmin("prompt-lab"), b2bLab.setB2BVersionLive);
router.post("/b2b-prompt-lab/revert-to-defaults", requireAuth, requireAdmin("prompt-lab"), b2bLab.revertB2BToDefaults);
router.delete("/b2b-prompt-lab/versions/:versionId", requireAuth, requireAdmin("prompt-lab"), b2bLab.deleteB2BVersion);
router.post("/b2b-prompt-lab/preview", requireAuth, requireAdmin("prompt-lab"), b2bLab.previewB2BPrompt);
router.post("/b2b-prompt-lab/chat", requireAuth, requireAdmin("prompt-lab"), b2bLab.b2bPromptLabChat);

router.get("/warranty-prompt-lab", requireAuth, requireAdmin("prompt-lab"), getWarrantyPromptLab);
router.post("/warranty-prompt-lab/versions", requireAuth, requireAdmin("prompt-lab"), saveWarrantyPromptVersion);
router.post("/warranty-prompt-lab/versions/:versionId/set-current", requireAuth, requireAdmin("prompt-lab"), setCurrentWarrantyVersion);
router.post("/warranty-prompt-lab/versions/:versionId/set-live", requireAuth, requireAdmin("prompt-lab"), setWarrantyVersionLive);
router.post("/warranty-prompt-lab/revert-to-defaults", requireAuth, requireAdmin("prompt-lab"), revertWarrantyToDefaults);
router.delete("/warranty-prompt-lab/versions/:versionId", requireAuth, requireAdmin("prompt-lab"), deleteWarrantyVersion);
router.post("/warranty-prompt-lab/preview", requireAuth, requireAdmin("prompt-lab"), previewWarrantyPrompt);
router.get("/warranty-guide", requireAuth, requireAdmin("prompt-lab"), getWarrantyGuide);
router.post("/warranty-guide/learn", requireAuth, requireAdmin("prompt-lab"), learnWarrantyGuide);
router.post("/warranty-guide/:id/review", requireAuth, requireAdmin("prompt-lab"), reviewWarrantyGuideStep);
router.post("/warranty-prompt-lab/chat", requireAuth, requireAdmin("prompt-lab"), warrantyPromptLabChat);

// Sales Coach prompts (Prompt Lab). The coach itself is on the builder side: routes/sales-coach.js.
router.get("/sales-coach/prompts", requireAuth, requireAdmin("prompt-lab"), coach.getCoachPrompts);
router.put("/sales-coach/prompts", requireAuth, requireAdmin("prompt-lab"), coach.saveCoachPrompts);

export default router;
