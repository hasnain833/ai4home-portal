import { randomUUID } from "crypto";
import { inngest } from "../../lib/inngest.js";
import prisma from "../../lib/prisma.js";
import { MailService, MAIL_OUTCOME, mailShouldPark } from "../../services/mail-service.js";
import { sendSms, smsSent, smsShouldPark, smsConversationHold } from "../../services/sms.service.js";
import { getLeadTimezone, getNextValidSendWindow } from "../../lib/timezone.js";
import { ComplianceService } from "../../services/compliance-service.js";
import { getSenderIdentity } from "../../lib/messaging-config.js";
import { deadLetter } from "../../lib/dead-letter.js";
import { deadLetterJob } from "../../lib/dead-letter.js";
import { renderMergeFields } from "../../lib/utils.js";
import { getOrCreateLeadBookingToken } from "../../lib/public-tokens.js";
import { LEAD_STATUS } from "../../lib/lead-statuses.js";
import { Templates } from "../../services/templates.js";
import { companyHasFeature } from "../../lib/features.js";

export function nextStepFrom(steps, currentPosition) {
  return (steps || []).find((s) => s.position >= currentPosition) || null;
}


export function resumePointAfter(step) {
  return step.position + 1;
}

// Helper function to calculate delay
const calculateDelayTime = (value, unit) => {
  const d = new Date();
  const cleanUnit = unit.toUpperCase();
  if (cleanUnit === "MINUTES" || cleanUnit === "MINUTE") {
    d.setMinutes(d.getMinutes() + value);
  } else if (cleanUnit === "HOURS" || cleanUnit === "HOUR") {
    d.setHours(d.getHours() + value);
  } else {
    d.setDate(d.getDate() + value);
  }
  return d;
};

const ALREADY_HANDLED = { status: "stopped", reason: "Another run already handled this step" };

// Only ever moves forward. False means another run for this enrollment is past
// this step, so sending it here would be a duplicate.
async function advancePast(enrollmentId, position) {
  const { count } = await prisma.campaignEnrollment.updateMany({
    where: { id: enrollmentId, status: "ACTIVE", currentStepPosition: { lte: position } },
    data: { currentStepPosition: position + 1 },
  });
  return count === 1;
}

// A run asleep until a send window is not stalled; a future nextRunAt tells the
// resume sweep to leave it alone.
const markWaitingUntil = (enrollmentId, when) =>
  prisma.campaignEnrollment.update({
    where: { id: enrollmentId },
    data: { nextRunAt: new Date(when) },
  });

const ENROLLMENT_SELECT = {
  id: true,
  status: true,
  currentStepPosition: true,
  lead: {
    select: {
      id: true,
      companyId: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      city: true,
      state: true,
      status: true,
      company: { select: { name: true, phone: true, email: true, address: true } },
    },
  },
  campaign: {
    select: {
      id: true,
      name: true,
      versionPolicy: true,
      steps: {
        orderBy: { position: "asc" },
        select: {
          id: true,
          position: true,
          type: true,
          delayValue: true,
          delayUnit: true,
          sendWindowDays: true,
          sendWindowStart: true,
          sendWindowEnd: true,
          subject: true,
          body: true,
          enabled: true,
        },
      },
    },
  },
};

export const runNurtureCampaign = inngest.createFunction(
  {
    id: "run-nurture-campaign-v4",
    concurrency: [
      { limit: 3 },
      { key: "event.data.enrollmentId", limit: 1 },
    ],
    triggers: [{ event: "campaign.enrollment.started" }],
    onFailure: async ({ event, error }) =>
      deadLetterJob({ functionId: "run-nurture-campaign-v4", event, error }),
  },
  async ({ event, step }) => {
    const { leadId, campaignId, enrollmentId } = event.data;
    console.log(`[Nurture] === START === event received for lead=${leadId}, campaign=${campaignId}, enrollment=${enrollmentId}`);
    const e = await step.run("load-enrollment", async () =>
      prisma.campaignEnrollment.findUnique({
        where: { id: enrollmentId },
        select: ENROLLMENT_SELECT,
      }),
    );

    const lead = e?.lead;
    const campaign = e?.campaign;
    const enrollment = e;

    if (!enrollment || enrollment.status !== "ACTIVE") {
      console.log(`[Nurture] SKIPPED: enrollment status=${enrollment?.status || 'NOT FOUND'}`);
      return { status: "skipped", reason: "Enrollment not active or not found" };
    }

    const migrate = (campaign.versionPolicy || "FINISH_OLD") === "MIGRATE";
    let workingSteps = campaign.steps;
    console.log(`[Nurture] Processing ${workingSteps.length} steps (versionPolicy=${campaign.versionPolicy || "FINISH_OLD"}). currentStepPosition=${enrollment.currentStepPosition}`);
    let currentPosition = enrollment.currentStepPosition || 1;

    while (true) {
      if (migrate) {
        workingSteps = await step.run(`reload-steps-${currentPosition}`, async () =>
          prisma.campaignStep.findMany({
            where: { campaignId },
            orderBy: { position: "asc" },
            select: ENROLLMENT_SELECT.campaign.select.steps.select,
          }),
        );
      }
      const currentStep = nextStepFrom(workingSteps, currentPosition);
      if (!currentStep) break;
      console.log(`[Nurture] Executing step position=${currentStep.position}, type=${currentStep.type}`);

      const nextPosition = resumePointAfter(currentStep);

      if (currentStep.type === "DELAY") {
        const nextTime = await step.run(`calc-delay-${currentStep.position}`, async () => {
          const delayValue = currentStep.delayValue || 0;
          const delayUnit = currentStep.delayUnit || "DAYS";

          let t = calculateDelayTime(delayValue, delayUnit);

          if (currentStep.sendWindowDays && currentStep.sendWindowStart && currentStep.sendWindowEnd) {
            const tz = getLeadTimezone(lead.state);
            t = getNextValidSendWindow(t, tz, currentStep.sendWindowDays, currentStep.sendWindowStart, currentStep.sendWindowEnd);
          }

          const { count } = await prisma.campaignEnrollment.updateMany({
            where: { id: enrollment.id, currentStepPosition: { lte: currentStep.position } },
            data: { currentStepPosition: nextPosition, nextRunAt: t },
          });

          return count === 1 ? new Date(t).toISOString() : null;
        });
        if (!nextTime) return ALREADY_HANDLED;

        await step.sleepUntil(`wait-for-delay-${currentStep.position}`, nextTime);

        currentPosition = nextPosition;
        continue;
      }

      if (currentStep.enabled === false) {
        await step.run(`skip-disabled-${currentStep.position}`, async () =>
          advancePast(enrollment.id, currentStep.position),
        );
        currentPosition = nextPosition;
        continue;
      }

      // Campaigns switched off for this builder: hold the step (nothing sent, nothing skipped) and check daily.
      // ponytail: one check a day; a run held for years would hit Inngest's step limit — fine for an on/off switch.
      for (let hold = 0; ; hold++) {
        const on = await step.run(`feature-check-${currentStep.position}-${hold}`, () =>
          companyHasFeature(lead.companyId, campaign.kind === "AUTO_180" ? "sales.nurture" : "sales.campaigns"),
        );
        if (on) break;
        const until = await step.run(`feature-hold-${currentStep.position}-${hold}`, async () => {
          const t = new Date(Date.now() + 24 * 60 * 60 * 1000);
          await markWaitingUntil(enrollment.id, t);
          return t.toISOString();
        });
        await step.sleepUntil(`feature-off-${currentStep.position}-${hold}`, until);
      }
      if (currentStep.sendWindowDays && currentStep.sendWindowStart && currentStep.sendWindowEnd) {
        const windowTarget = await step.run(`calc-window-${currentStep.position}`, async () => {
          const tz = getLeadTimezone(lead.state);
          const nextValidTime = getNextValidSendWindow(new Date(), tz, currentStep.sendWindowDays, currentStep.sendWindowStart, currentStep.sendWindowEnd);
          if (new Date(nextValidTime).getTime() > Date.now() + 60000) {
            await markWaitingUntil(enrollment.id, nextValidTime);
            return new Date(nextValidTime).toISOString();
          }
          return null;
        });
        if (windowTarget) {
          await step.sleepUntil(`wait-for-window-${currentStep.position}`, windowTarget);
        }
      }

      // Shared number: while another builder or B2B is texting this phone, wait so the reply has
      // one owner. Before the quiet-hours check, so a hold that ends at night still waits for morning.
      if (currentStep.type === "SMS" && lead.phone) {
        for (let round = 0; ; round++) {
          const heldUntil = await step.run(`sms-hold-${currentStep.position}-${round}`, async () => {
            const until = await smsConversationHold(lead.phone, lead.companyId);
            if (until) await markWaitingUntil(enrollment.id, until);
            return until ? until.toISOString() : null;
          });
          if (!heldUntil) break;
          await step.sleepUntil(`wait-for-sms-hold-${currentStep.position}-${round}`, heldUntil);
        }
      }

      let complianceCheck;
      let quietHoursAttempts = 0;
      while (true) {
        complianceCheck = await step.run(
          `compliance-${currentStep.position}-${quietHoursAttempts}`,
          async () => ComplianceService.validateOutboundMessage(lead.id, currentStep.type),
        );
        console.log(`[Nurture] Compliance check result: allowed=${complianceCheck.allowed}, reason=${complianceCheck.reason || 'none'}`);

        if (complianceCheck.allowed || !complianceCheck.reason?.includes("Quiet Hours")) {
          break;
        }

        quietHoursAttempts += 1;
        const resumeAt = await step.run(`calc-quiet-hours-${currentStep.position}-${quietHoursAttempts}`, async () => {
          const tz = getLeadTimezone(lead.state, lead.phone);
          const target = getNextValidSendWindow(new Date(Date.now() + 60000), tz, "Mon,Tue,Wed,Thu,Fri,Sat,Sun", "08:00", "21:00");
          await markWaitingUntil(enrollment.id, target);
          return new Date(target).toISOString();
        });
        await step.sleepUntil(`wait-for-quiet-hours-${currentStep.position}-${quietHoursAttempts}`, resumeAt);
      }

      if (!complianceCheck.allowed) {
        await step.run(`skip-step-${currentStep.position}`, async () =>
          advancePast(enrollment.id, currentStep.position),
        );
        currentPosition = nextPosition;
        continue;
      }

      // The run can sleep for days between steps; a reply, a booking or a paused
      // campaign in the meantime must stop it before anything else goes out.
      const stillActive = await step.run(`still-active-${currentStep.position}`, async () => {
        const row = await prisma.campaignEnrollment.findUnique({
          where: { id: enrollment.id },
          select: { status: true, campaign: { select: { status: true, company: { select: { suspendedAt: true } } } } },
        });
        // A suspended company pauses like a paused campaign: the enrollment stays
        // ACTIVE and the stalled-run sweep resumes it after reactivation.
        return row?.status === "ACTIVE" && row.campaign.status === "Active" && !row.campaign.company?.suspendedAt;
      });
      if (!stillActive) {
        console.log(`[Nurture] Stopping before step ${currentStep.position}: enrollment exited or campaign paused.`);
        return { status: "stopped", reason: "Enrollment no longer active or campaign paused" };
      }

      // Its own step, so a retry of the send below keeps this run's claim. A run
      // lost after claiming skips the message, which beats sending it twice.
      const claimed = await step.run(`claim-step-${currentStep.position}`, async () =>
        advancePast(enrollment.id, currentStep.position),
      );
      if (!claimed) return ALREADY_HANDLED;

      const sendResult = await step.run(`send-step-${currentStep.position}`, async () => {
        // Credentials are read here, not once per run: they stay out of the job
        // engine's persisted step state, and a mid-campaign rotation is picked up.
        const { replyTo } = await getSenderIdentity(lead.companyId);

        if (lead.status === LEAD_STATUS.NEW) {
          // A cosmetic status write must never be what stops a campaign.
          await prisma.lead
            .update({ where: { id: lead.id }, data: { status: LEAD_STATUS.NURTURING } })
            .catch((err) => console.error(`[Nurture] Could not mark lead nurturing: ${err.message}`));
        }
        const bookingToken = await getOrCreateLeadBookingToken(lead.id);
        const bookingLink = `${process.env.NEXT_PUBLIC_URL || "http://localhost:3000"}/book/${bookingToken}`;
        const variables = {
          firstName: lead.firstName || "",
          lastName: lead.lastName || "",
          email: lead.email || "",
          phone: lead.phone || "",
          city: lead.city || "",
          companyName: lead.company?.name || "",
          campaignName: campaign.name || "",
          bookingLink,
        };
        const renderText = (templateText, html = false) =>
          renderMergeFields(templateText, variables, {
            html,
            raw: new Set(["bookingLink"]),
          });

        console.log(`[Nurture] Step type=${currentStep.type}, lead.email=${lead.email}, lead.phone=${lead.phone}`);

        if (currentStep.type === "EMAIL" && lead.email) {
          const subject = renderText(currentStep.subject || "Outreach Update");
          const body = renderText(currentStep.body || "", true);
          console.log(`[Nurture] Sending EMAIL to ${lead.email}, subject="${subject}"`);
          const trackId = randomUUID();

          const finalHtml = Templates.getNurtureEmail(body.replace(/\n/g, "<br />"), {
            companyName: lead.company?.name || "Warranty Care Portal",
            phone: lead.company?.phone,
            email: lead.company?.email,
            address: lead.company?.address,
            unsubscribeUrl: `${process.env.NEXT_PUBLIC_URL || "http://localhost:3000"}/unsubscribe/${lead.id}`,
          });

          const emailResult = await MailService.sendEmail({
            to: lead.email,
            subject,
            html: finalHtml,
            fromName: lead.company?.name || undefined,
            replyTo,
            companyId: lead.companyId,
            source: "nurture",
            // Brevo echoes X-Mailin-custom back on every webhook event; it is
            // how an open or click finds this send's usage row.
            headers: { "X-Mailin-Tag": currentStep.id, "X-Mailin-custom": trackId },
            track: { leadId: lead.id, campaignId: campaign.id, stepId: currentStep.id, providerMessageId: trackId },
          });
          // Only a real failure is worth parking — a workspace with no SMTP
          // config has nothing to replay, so it is skipped with a reason.
          if (mailShouldPark(emailResult)) {
            await deadLetter({
              companyId: lead.companyId,
              source: "CAMPAIGN",
              channel: "EMAIL",
              leadId: lead.id,
              refId: campaign.id,
              payload: {
                to: lead.email,
                subject,
                html: finalHtml,
                fromName: lead.company?.name || null,
              },
              error: emailResult.error || "Unknown error",
            });
          }

          return {
            channel: "EMAIL",
            attempted: true,
            outcome: emailResult.outcome || (emailResult.success ? MAIL_OUTCOME.SENT : MAIL_OUTCOME.FAILED),
            success: !!emailResult.success,
            messageId: emailResult.messageId || null,
            error: emailResult.success ? null : (emailResult.error || "Unknown error"),
            subject,
            body,
          };
        } else if (currentStep.type === "SMS" && lead.phone) {
          const rawBody = renderText(currentStep.body || "");
          const finalBody = ComplianceService.addSmsOptOutSuffix(rawBody);

          console.log(`[Nurture] Step ${currentStep.position}: Triggering sendSms to ${lead.phone}...`);
          const smsResult = await sendSms({
            to: lead.phone,
            body: finalBody,
            tag: currentStep.id,
            companyId: lead.companyId,
            source: "nurture",
            track: { leadId: lead.id, campaignId: campaign.id, stepId: currentStep.id },
          });

          // SW-ANN-002: park the failed step SMS for inspection/replay.
          if (smsShouldPark(smsResult)) {
            await deadLetter({
              companyId: lead.companyId,
              source: "CAMPAIGN",
              channel: "SMS",
              leadId: lead.id,
              refId: campaign.id,
              payload: { to: lead.phone, body: finalBody },
              error: smsResult.error || "Unknown error",
            });
          }

          return {
            channel: "SMS",
            attempted: true,
            outcome: smsResult.outcome,
            success: smsSent(smsResult),
            error: smsSent(smsResult) ? null : (smsResult.error || "Unknown error"),
            body: finalBody,
          };
        }
        return { channel: currentStep.type, attempted: false };
      });

      if (sendResult.attempted && sendResult.outcome === "not_configured") {
        const exited = await step.run(`exit-not-configured-${currentStep.position}`, async () => {
          await prisma.campaignEnrollment.update({
            where: { id: enrollment.id },
            data: { status: "EXITED", exitedReason: "NOT_CONFIGURED" },
          });
          console.warn(
            `[Nurture] Step ${currentStep.position}: ${sendResult.channel} not configured — enrollment ${enrollment.id} exited.`,
          );
          return { status: "exited", reason: "NOT_CONFIGURED" };
        });
        return exited;
      }

      await step.run(`record-step-${currentStep.position}`, async () => {
        if (sendResult.attempted && sendResult.success) {
          console.log(`[Nurture] Step ${currentStep.position}: ${sendResult.channel} sent successfully.`);
        } else if (sendResult.attempted) {
          console.warn(
            `[Nurture] Step ${currentStep.position}: ${sendResult.channel} failed (${sendResult.outcome}) — ${sendResult.error}`,
          );
        } else {
          console.log(`[Nurture] Step ${currentStep.position}: no ${currentStep.type} contact channel on lead; nothing sent.`);
        }
      });

      currentPosition = nextPosition;
    }

    // Finished all steps
    console.log(`[Nurture] All steps processed. Completing campaign.`);
    await step.run(`complete-campaign-${campaignId}-${enrollment.id}`, async () => {
      await prisma.campaignEnrollment.update({
        where: { id: enrollment.id },
        data: { status: "COMPLETED", nextRunAt: null },
      });

      const activeCount = await prisma.campaignEnrollment.count({
        where: { campaignId, status: { in: ["ACTIVE", "PAUSED"] } }
      });
      if (activeCount === 0) {
        await prisma.campaign.updateMany({ where: { id: campaignId, status: "Active", kind: "MANUAL" }, data: { status: "Completed" } });
      }
    });

    return { status: "completed" };
  }
);

const STALE_AFTER_MS = 30 * 60 * 1000;
const RESUME_BATCH = 200;

export const resumeStalledEnrollments = inngest.createFunction(
  { id: "resume-stalled-enrollments", triggers: [{ cron: "*/15 * * * *" }] },
  async ({ step }) => {
    const stalled = await step.run("find-stalled-enrollments", async () => {
      const cutoff = new Date(Date.now() - STALE_AFTER_MS);
      const rows = await prisma.campaignEnrollment.findMany({
        where: {
          status: "ACTIVE",
          updatedAt: { lt: cutoff },
          OR: [{ nextRunAt: null }, { nextRunAt: { lt: cutoff } }],
          campaign: { status: "Active", company: { suspendedAt: null } },
        },
        select: {
          id: true,
          leadId: true,
          campaignId: true,
          lead: { select: { companyId: true } },
        },
        take: RESUME_BATCH,
      });
      return rows.map((r) => ({
        enrollmentId: r.id,
        leadId: r.leadId,
        campaignId: r.campaignId,
        companyId: r.lead?.companyId || null,
      }));
    });

    if (stalled.length === 0) return { resumed: 0 };

    console.warn(`[Nurture] Resuming ${stalled.length} stalled enrollment(s).`);
    await step.sendEvent(
      "resume-stalled-enrollments",
      stalled.map((data) => ({ name: "campaign.enrollment.started", data })),
    );

    return { resumed: stalled.length };
  },
);

function shouldExitCampaign(reason, exitConditions, newStatus) {
  const cfg = exitConditions || {};
  switch (reason) {
    case "REPLY":
      return cfg.onReply !== false;
    case "APPOINTMENT":
      return true;
    case "STATUS_CHANGE":
      return !!cfg.onStatusChange && cfg.onStatusChange === newStatus;
    default:
      return true;
  }
}

export const handleCampaignExit = inngest.createFunction(
  { id: "handle-campaign-exit", triggers: [{ event: "campaign.exit" }] },
  async ({ event, step }) => {
    const { leadId, reason, newStatus } = event.data;

    // Last-touch attribution for analytics: the reply or booking is credited to
    // the newest campaign message the lead received, whether or not they exit.
    const creditField = reason === "REPLY" ? "repliedAt" : reason === "APPOINTMENT" ? "bookedAt" : null;
    if (creditField) {
      await step.run("credit-last-touch", async () => {
        const last = await prisma.messageUsage.findFirst({
          where: { leadId, campaignId: { not: null }, outcome: "sent" },
          orderBy: { createdAt: "desc" },
          select: { id: true, repliedAt: true, bookedAt: true },
        });
        if (last && !last[creditField]) {
          await prisma.messageUsage.update({ where: { id: last.id }, data: { [creditField]: new Date() } });
        }
      });
    }

    const result = await step.run("update-enrollments-exited", async () => {
      const enrollments = await prisma.campaignEnrollment.findMany({
        where: { leadId, status: { in: ["ACTIVE", "PAUSED"] } },
        include: { campaign: true }
      });

      let exited = 0;
      for (const enrollment of enrollments) {
        if (!shouldExitCampaign(reason, enrollment.campaign.exitConditions, newStatus)) {
          continue;
        }

        await prisma.campaignEnrollment.update({
          where: { id: enrollment.id },
          data: { status: "EXITED", exitedReason: reason },
        });

        const activeCount = await prisma.campaignEnrollment.count({
          where: { campaignId: enrollment.campaignId, status: { in: ["ACTIVE", "PAUSED"] } }
        });
        if (activeCount === 0) {
          await prisma.campaign.updateMany({ where: { id: enrollment.campaignId, status: "Active", kind: "MANUAL" }, data: { status: "Completed" } });
        }
        exited += 1;
      }
      return { exited };
    });
    return result;
  }
);
