import "dotenv/config";
import express from "express";
import {
  requireAuth,
  requireWorkspace,
  requireCompany,
  requireVerifiedCompany,
  requireFeature,
} from "./middlewares/auth.js";
import { requireCompanyFeature } from "./lib/features.js";
import { auditMutations } from "./lib/audit.js";
import { createRateLimiter } from "./middlewares/rate-limit.js";
import { assertEncryptionKeyOnBoot } from "./lib/crypto.js";
import { assertWebhookSecretOnBoot } from "./middlewares/webhook-auth.js";
import authRouter from "./routes/auth.js";
import leadsRouter from "./routes/leads.js";
import complianceRouter from "./routes/compliance.js";
import salesforceRouter from "./routes/salesforce.js";
import campaignsRouter from "./routes/campaigns.js";
import calendarRouter from "./routes/calendar.js";
import kbRouter from "./routes/kb.js";
import appointmentsRouter from "./routes/appointments.js";
import segmentsRouter from "./routes/segments.js";
import csvRouter from "./routes/csv.js";
import { parseCsvRows } from "./controllers/csv.controller.js";
import salesDashboardRouter from "./routes/sales-dashboard.js";
import messagingSettingsRouter from "./routes/messaging-settings.js";
import schedulingRouter from "./routes/scheduling.js";
import newsRouter from "./routes/news.js";
import announcementsRouter from "./routes/announcements.js";
import automationsRouter from "./routes/automations.js";
import blogRouter from "./routes/blog.js";
import publicBlogRouter from "./routes/public-blog.js";
import leadFormRouter from "./routes/lead-form.js";
import dashboardRouter from "./routes/dashboard.js";
import reportsRouter from "./routes/reports.js";
import ticketsRouter from "./routes/tickets.js";
import propertiesRouter from "./routes/properties.js";
import creditsRouter from "./routes/credits.js";
import billingRouter from "./routes/billing.js";
import { publicPlans } from "./controllers/billing.controller.js";
import { createEnterpriseRequest } from "./admin/enterprise.controller.js";
import { yearlyMonthlyCredits, expireCredits, financeAlerts, dealFollowUps, trialReminders } from "./inngest/functions/billing.js";
import companyRouter from "./routes/company.js";
import knowledgeBaseRouter from "./routes/knowledge-base.js";
import integrationsRouter from "./routes/integrations.js";
import adminRouter from "./routes/admin.js";
import communitiesRouter from "./routes/communities.js";
import homeownersRouter from "./routes/homeowners.js";
import usersRouter from "./routes/users.js";
import notificationsRouter from "./routes/notifications.js";
import { scopeNotifications } from "./controllers/notifications.controller.js";
import salesHomesRouter from "./routes/sales-homes.js";
import salesChatRouter from "./routes/sales-chat.js";
import salesCoachRouter from "./routes/sales-coach.js";
import ticketAppointmentsRouter from "./routes/ticket-appointments.js";
import { tradesRouter, tradePortalRouter } from "./routes/trades.js";
import { calendlyCallback } from "./controllers/trades.controller.js";
import { calendlyWebhook } from "./controllers/calendly-webhooks.controller.js";
import { adminCalendarCallback } from "./admin/admin-calendar.controller.js";
import { adminCalendarSync } from "./inngest/functions/admin-calendar.js";
import ticketSchedulingRouter from "./routes/ticket-scheduling.js";
import deadLetterRouter from "./routes/dead-letter.js";
import privacyRouter from "./routes/privacy.js";
import salesAgentRouter from "./routes/sales-agent.js";
import publicB2BRouter from "./routes/public-b2b.js";
import warrantyChatRouter, {
  publicWarrantyChatRouter,
} from "./routes/warranty-chat.js";
import warrantyWebhooksRouter from "./routes/warranty-webhooks.js";

import { serve } from "inngest/express";
import { inngest } from "./lib/inngest.js";
import {
  runNurtureCampaign,
  handleCampaignExit,
  resumeStalledEnrollments,
} from "./inngest/functions/nurture.js";
import { handleCsvImport } from "./inngest/functions/csv-import.js";
import {
  appointmentSchedulingAgent,
  appointmentReminders,
} from "./inngest/functions/appointment.js";
import { scheduleCalendarItem } from "./inngest/functions/calendar.js";
import { scrapeNews } from "./inngest/functions/news-scraper.js";
import { sendAnnouncement } from "./inngest/functions/announcement.js";
import { ingestKbDocument } from "./inngest/functions/kb-ingest.js";
import { ingestWarrantyKbDocument } from "./inngest/functions/warranty-kb-ingest.js";
import {
  runAutomationRules,
  automationDateTriggers,
} from "./inngest/functions/automation.js";
import { salesforceSyncCron, platformSalesforceSync } from "./inngest/functions/salesforce-cron.js";
import { ticketReminders } from "./inngest/functions/ticket-reminders.js";
import { warrantyConversationRetention } from "./inngest/functions/warranty-conversation-retention.js";
import { ticketAppointmentReminders } from "./inngest/functions/appointment-reminders.js";
import { bookingNudges } from "./inngest/functions/booking-nudges.js";
import { runB2BCampaign, resumeStalledB2BEnrollments } from "./inngest/functions/b2b-campaign.js";
import { runB2BAgent, resumeB2BAgentPauses } from "./inngest/functions/b2b-agent.js";
import { b2bAutoNurtureSweep, b2bMeetingReminders } from "./inngest/functions/b2b-journey.js";
import { smsRouteExpired } from "./controllers/compliance.controller.js";
import { registerBuilderSms } from "./services/sms-registration.js";

import { websiteInquiryDelivery } from "./inngest/functions/website-inquiry.js";

assertEncryptionKeyOnBoot();
assertWebhookSecretOnBoot();

if (process.env.NODE_ENV === "production") {
  if (process.env.INNGEST_DEV) {
    throw new Error(
      "[Server] Refusing to start: INNGEST_DEV is set in production, which disables signature verification on /api/inngest.",
    );
  }
  if (!process.env.INNGEST_SIGNING_KEY) {
    throw new Error(
      "[Server] Refusing to start: INNGEST_SIGNING_KEY is not set, so /api/inngest would accept unsigned invocations.",
    );
  }
}

const app = express();
const port = process.env.PORT || 5000;

app.use(
  express.json({
    limit: "10mb",
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

app.use("/api/auth", authRouter);
// Stateless, and shared by importers in different workspaces and the admin portal.
app.post("/api/csv/parse", requireAuth, parseCsvRows);

const salesGuard = [
  requireAuth,
  requireWorkspace("sales"),
  requireCompany,
  auditMutations("sales"),
];
app.use("/api/sales/leads", ...salesGuard, leadsRouter);
app.use("/api/sales/compliance", complianceRouter);
app.use("/api/sales/salesforce", salesforceRouter);
app.use("/api/sales/campaigns", ...salesGuard, requireFeature("sales.campaigns"), campaignsRouter);
app.use("/api/sales/calendar", ...salesGuard, requireFeature("sales.calendar"), calendarRouter);
app.use("/api/sales/kb", ...salesGuard, requireFeature("sales.knowledgeBase"), kbRouter);
app.use("/api/sales/appointments", ...salesGuard, requireFeature("sales.appointments"), appointmentsRouter);
app.use("/api/sales/scheduling", schedulingRouter);
app.use("/api/sales/segments", ...salesGuard, segmentsRouter);
app.use("/api/sales/csv", ...salesGuard, requireFeature("sales.csvImport"), csvRouter);
app.use("/api/sales/dashboard", ...salesGuard, salesDashboardRouter);
app.use(
  "/api/sales/settings/messaging",
  ...salesGuard,
  messagingSettingsRouter,
);
app.use("/api/sales/news", ...salesGuard, requireFeature("sales.news"), newsRouter);
app.use("/api/sales/announcements", ...salesGuard, requireFeature("sales.announcements"), announcementsRouter);
app.use("/api/sales/dead-letters", ...salesGuard, deadLetterRouter);
app.use("/api/sales/automations", ...salesGuard, requireFeature("sales.automations"), automationsRouter);
app.use("/api/sales/blog", ...salesGuard, requireFeature("sales.blog"), blogRouter);
app.use("/api/sales/privacy", ...salesGuard, privacyRouter);
app.use("/api/sales/homes", ...salesGuard, requireFeature("sales.homes"), salesHomesRouter);
app.use("/api/sales/chat", ...salesGuard, requireFeature("sales.aiAgent"), salesChatRouter);
app.use("/api/sales/coach", ...salesGuard, requireFeature("sales.coach"), salesCoachRouter);
app.use("/api/sales/communities", ...salesGuard, requireFeature("sales.communities"), communitiesRouter);
app.use(
  "/api/sales/notifications",
  ...salesGuard,
  scopeNotifications("SALES"),
  notificationsRouter,
);
app.get("/api/public/plans", publicPlans);
app.post("/api/public/enterprise-request", createRateLimiter({ max: 3, windowMs: 600_000, failClosed: true, label: "Enterprise request" }), createEnterpriseRequest);
app.use("/api/public/blog", publicBlogRouter);
app.use("/api/public/lead-form", leadFormRouter);
app.use("/api/public/sales-agent", salesAgentRouter);
app.use("/api/public/b2b", publicB2BRouter);

const warrantyChatLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 20,
  label: "Warranty chat",
});
app.use(
  "/api/public/warranty/chat",
  warrantyChatLimiter,
  // The website widget names its company; a builder without the widget or the AI agent gets "not available".
  requireCompanyFeature("warranty.widget", (req) => req.body?.companyId),
  requireCompanyFeature("warranty.aiAgent", (req) => req.body?.companyId),
  publicWarrantyChatRouter,
);

const warrantyGuard = [
  requireAuth,
  requireWorkspace("warranty"),
  requireCompany,
  requireVerifiedCompany,
  auditMutations("warranty"),
];
app.use("/api/dashboard", ...warrantyGuard, dashboardRouter);
app.use("/api/reports", ...warrantyGuard, requireFeature("warranty.reports"), reportsRouter);
app.use("/api/tickets", ...warrantyGuard, ticketsRouter);
app.use("/api/properties", ...warrantyGuard, requireFeature("warranty.properties"), propertiesRouter);
app.use("/api/credits", creditsRouter);
app.use("/api/billing", billingRouter);
app.use("/api/company", companyRouter);
app.use("/api/knowledge-base", ...warrantyGuard, requireFeature("warranty.knowledgeBase"), knowledgeBaseRouter);
// OAuth returns without a tenant session; signed state identifies the owner.
// Register this exact path before the company-only integrations router.
app.get("/api/integrations/calendly/callback", calendlyCallback);
app.get("/api/integrations/admin-calendar/callback/:provider", adminCalendarCallback);
app.use("/api/integrations", requireAuth, requireWorkspace("warranty"), requireCompany, requireVerifiedCompany, integrationsRouter);
app.use("/api/admin", adminRouter);
app.use("/api/communities", ...warrantyGuard, requireFeature("warranty.communities"), communitiesRouter);
app.use("/api/homeowners", ...warrantyGuard, requireFeature("warranty.homeowners"), homeownersRouter);
app.use("/api/warranty/chat", ...warrantyGuard, requireFeature("warranty.aiAgent"), warrantyChatRouter);
app.use("/api/webhooks/warranty", warrantyWebhooksRouter);
app.use("/api/users", requireAuth, requireCompany, usersRouter);
app.use(
  "/api/notifications",
  ...warrantyGuard,
  scopeNotifications("WARRANTY"),
  notificationsRouter,
);
app.use("/api/ticket-appointments", ...warrantyGuard, requireFeature("warranty.scheduling"), ticketAppointmentsRouter);
app.use("/api/trades", ...warrantyGuard, requireFeature("warranty.trades"), tradesRouter);
app.use("/api/trade", tradePortalRouter);
app.post("/api/webhooks/calendly", calendlyWebhook);
app.use("/api/ticket-scheduling", ticketSchedulingRouter);
app.use(
  "/api/inngest",
  serve({
    client: inngest,
    signingKey: process.env.INNGEST_SIGNING_KEY,
    functions: [
      runNurtureCampaign,
      handleCampaignExit,
      resumeStalledEnrollments,
      handleCsvImport,
      appointmentSchedulingAgent,
      appointmentReminders,
      scheduleCalendarItem,
      scrapeNews,
      sendAnnouncement,
      ingestKbDocument,
      ingestWarrantyKbDocument,
      runAutomationRules,
      automationDateTriggers,
      salesforceSyncCron,
      adminCalendarSync,
      platformSalesforceSync,
      ticketReminders,
      ticketAppointmentReminders,
      bookingNudges,
      warrantyConversationRetention,
      runB2BCampaign,
      resumeStalledB2BEnrollments,
      runB2BAgent,
      resumeB2BAgentPauses,
      b2bAutoNurtureSweep,
      b2bMeetingReminders,
      smsRouteExpired,
      registerBuilderSms,
      websiteInquiryDelivery,
      yearlyMonthlyCredits,
      expireCredits,
      financeAlerts,
      dealFollowUps,
      trialReminders,
    ],
  }),
);

app.get("/api/health", (req, res) => {
  res.json({ status: "healthy", timestamp: new Date() });
});

// Express 5 sends anything a route throws (async included) here, so routes need no try/catch
// just to answer 500. Only errors marked safe to show (bad JSON, body too large) keep their 4xx.
app.use((err, req, res, _next) => {
  const status = err.expose && err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error(`[API] ${req.method} ${req.originalUrl} failed:`, err);
  if (res.headersSent) return;
  res.status(status).json({ message: status === 500 ? "Internal server error" : err.message });
});

let httpServer = null;

if (process.env.VERCEL || process.env.NODE_ENV === "test") {
  console.log(
    "[Server] Running in Vercel/Test environment. Bypassing app.listen().",
  );
} else {
  httpServer = app.listen(port, () => {
    console.log(`[Server] Standalone backend running on port ${port}`);
  });

  httpServer.on("error", (error) => {
    console.error(`[Server] Failed to listen on port ${port}:`, error);
  });
}

export { httpServer };
export default app;
