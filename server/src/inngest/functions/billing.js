import { inngest } from "../../lib/inngest.js";
import prisma from "../../lib/prisma.js";
import { applyPayment, expireGrants, warnExpiringCredits } from "../../lib/credits.js";
import { PLANS } from "../../lib/plans.js";
import { checkFinanceAlerts } from "../../admin/finance.controller.js";
import { sendFollowUpDigest } from "../../admin/enterprise.controller.js";
import { LIVE_STATUSES, appUrl } from "../../lib/billing.js";

const MONTHLY_PLANS = Object.keys(PLANS).filter((id) => PLANS[id].limits.monthlyCreditsMicros > 0);

/**
 * Monthly credits that no Stripe invoice grants:
 * - Yearly subscribers are invoiced once a year; the invoice grants month 1 (billing webhook), this grants
 *   months 2-12. Each date is counted back from the period end, so month ends never drift
 *   (period end Jan 31 gives Feb 28, Mar 31, Apr 30 ...).
 * - Plans the Super Admin set without a Stripe subscription renew one month after the last grant.
 * Each run grants at most one month per company, so a missed day catches up the next day.
 */
export const yearlyMonthlyCredits = inngest.createFunction(
  { id: "billing-yearly-monthly-credits", triggers: [{ cron: "0 6 * * *" }] },
  async ({ step }) =>
    step.run("grant-due-monthly-credits", async () => {
      const yearly = await prisma.$queryRaw`
        SELECT DISTINCT ON (c.id) c.id, g.at AS next
        FROM "Company" c
        CROSS JOIN LATERAL (
          SELECT c."currentPeriodEnd" - make_interval(months => 12 - n) AS at FROM generate_series(1, 11) AS n
        ) g
        WHERE c."billingInterval" = 'year'
          AND c."subscriptionStatus" IN ('active', 'past_due')
          AND c."creditRenewedAt" IS NOT NULL
          AND g.at > c."creditRenewedAt"
          AND g.at <= NOW()
        ORDER BY c.id, g.at`;
      const manual = await prisma.$queryRaw`
        SELECT id, ("creditRenewedAt" + INTERVAL '1 month') AS next
        FROM "Company"
        WHERE plan::text = ANY(${MONTHLY_PLANS})
          AND ("subscriptionStatus" IS NULL OR "subscriptionStatus" NOT IN ('active', 'trialing', 'past_due'))
          AND "creditRenewedAt" IS NOT NULL
          AND "creditRenewedAt" + INTERVAL '1 month' <= NOW()`;
      for (const { id, next } of [...yearly, ...manual]) {
        await applyPayment(id, `monthly:${id}:${next.toISOString()}`, 0, next);
      }
      return { yearly: yearly.length, manual: manual.length };
    }),
);

export const financeAlerts = inngest.createFunction(
  { id: "billing-finance-alerts", triggers: [{ cron: "0 7 * * *" }] },
  async ({ step }) => step.run("check-finance-alerts", () => checkFinanceAlerts()),
);

export const expireCredits = inngest.createFunction(
  { id: "billing-expire-credits", triggers: [{ cron: "0 5 * * *" }] },
  async ({ step }) => {
    const expired = await step.run("expire-credit-grants", () => expireGrants());
    const warned = await step.run("warn-expiring-credits", () => warnExpiringCredits());
    return { expired, warned };
  },
);

const DAY = 86_400_000;

/** Emails trial admins 3 days before the trial ends and on the day it ends. */
export async function sendTrialReminders(now = new Date()) {
  const windows = [
    { from: new Date(+now + 2 * DAY), to: new Date(+now + 3 * DAY), subject: "Your free trial ends in 3 days", body: "Your free trial ends in 3 days. Choose a plan to keep your AI agents answering leads and homeowners." },
    { from: new Date(+now - DAY), to: now, subject: "Your free trial has ended", body: "Your free trial has ended and your portal is now read-only. Your data is kept. Choose a plan to turn everything back on." },
  ];
  const { MailService } = await import("../../services/mail-service.js");
  let sent = 0;
  for (const w of windows) {
    const companies = await prisma.company.findMany({
      // stripeSubscriptionId null: a real trial, not a paid plan that ended.
      where: { plan: "trial", stripeSubscriptionId: null, trialEndsAt: { gt: w.from, lte: w.to }, OR: [{ subscriptionStatus: null }, { subscriptionStatus: { notIn: [...LIVE_STATUSES] } }] },
      select: { id: true, salesEnabled: true, users: { where: { role: "ADMIN" }, select: { email: true } } },
    });
    for (const c of companies) {
      const link = `${appUrl()}/${c.salesEnabled ? "sales" : "warranty"}/billing`;
      for (const { email } of c.users) {
        const r = await MailService.sendEmail({ to: email, subject: w.subject, html: `<p>${w.body}</p><p><a href="${link}">Choose a plan</a></p>`, source: "credit-alert" });
        if (r.success) sent++;
      }
    }
  }
  return sent;
}

export const trialReminders = inngest.createFunction(
  { id: "billing-trial-reminders", triggers: [{ cron: "0 9 * * *" }] },
  async ({ step }) => step.run("email-trial-reminders", () => sendTrialReminders()),
);

export const dealFollowUps = inngest.createFunction(
  { id: "enterprise-deal-follow-ups", triggers: [{ cron: "0 8 * * *" }] },
  async ({ step }) => step.run("email-due-follow-ups", () => sendFollowUpDigest()),
);
