import prisma from "./prisma.js";
import { LIVE_STATUSES, stripe, stripeConfigured } from "./billing.js";
import { applyPayment } from "./credits.js";
import { companyHasFeature } from "./features.js";
import { CREDIT_PACK_MICROS } from "../controllers/billing.controller.js";

const DEFAULTS = { on: false, pack: 25, belowCredits: 500 };
export const RECHARGE_THRESHOLDS = [250, 500, 1_000, 2_000];
const key = (companyId) => `autoRecharge:${companyId}`;
const WINDOW_MS = 10 * 60_000;

export async function getAutoRecharge(companyId) {
  const row = await prisma.platformSetting.findUnique({ where: { key: key(companyId) } });
  return { ...DEFAULTS, ...(row?.value || {}) };
}

/** Saves the builder's choice; turning it on clears the last error. Returns null when invalid. */
export async function saveAutoRecharge(companyId, { on, pack, belowCredits }) {
  if (typeof on !== "boolean" || !CREDIT_PACK_MICROS[pack] || !RECHARGE_THRESHOLDS.includes(belowCredits)) return null;
  const value = { ...(await getAutoRecharge(companyId)), on, pack, belowCredits, ...(on && { lastError: null }) };
  await prisma.platformSetting.upsert({ where: { key: key(companyId) }, create: { key: key(companyId), value }, update: { value } });
  return value;
}

async function stop(companyId, setting, reason) {
  await prisma.platformSetting.update({ where: { key: key(companyId) }, data: { value: { ...setting, on: false, lastError: reason, lastErrorAt: new Date().toISOString() } } });
  try {
    const { MailService } = await import("../services/mail-service.js");
    const admins = await prisma.user.findMany({ where: { companyId, role: "ADMIN" }, select: { email: true } });
    for (const { email } of admins) {
      await MailService.sendEmail({ to: email, subject: "Automatic credit top-up was turned off", html: `<p>We could not charge your card for a credit pack: ${String(reason).replace(/[<>&]/g, "")}</p><p>Open Billing in your portal to update your card and turn it on again.</p>`, source: "credit-alert" });
    }
  } catch (error) {
    console.error("[AutoRecharge] Alert failed", companyId, error.message);
  }
}

/** Buys the chosen pack with the saved card when the balance drops below the line. Never throws. */
export async function maybeAutoRecharge(companyId, balanceMicros) {
  try {
    const setting = await getAutoRecharge(companyId);
    if (!setting.on || balanceMicros >= setting.belowCredits * 1_000 || !stripeConfigured()) return;
    const company = await prisma.company.findUnique({ where: { id: companyId }, select: { stripeCustomerId: true, subscriptionStatus: true } });
    if (!company?.stripeCustomerId || !LIVE_STATUSES.has(company.subscriptionStatus) || !(await companyHasFeature(companyId, "account.creditTopUp"))) return;

    const customer = await stripe().customers.retrieve(company.stripeCustomerId);
    let card = customer.invoice_settings?.default_payment_method;
    card = typeof card === "string" ? card : card?.id;
    if (!card) card = (await stripe().paymentMethods.list({ customer: company.stripeCustomerId, type: "card", limit: 1 })).data[0]?.id;
    if (!card) return stop(companyId, setting, "there is no saved card.");

    // One charge per 10 minutes at most, however many sends cross the line at once: the first claims the window.
    const lock = `autoRechargeLock:${companyId}`;
    await prisma.platformSetting.deleteMany({ where: { key: lock, updatedAt: { lt: new Date(Date.now() - WINDOW_MS) } } });
    const claim = await prisma.platformSetting.create({ data: { key: lock, value: { at: Date.now() } } }).catch(() => null);
    if (!claim) return;

    try {
      const intent = await stripe().paymentIntents.create({
        amount: setting.pack * 100, currency: "usd", customer: company.stripeCustomerId, payment_method: card,
        off_session: true, confirm: true,
        description: `Automatic top-up — ${(CREDIT_PACK_MICROS[setting.pack] / 1_000).toLocaleString("en-US")} credits`,
        metadata: { purpose: "auto_recharge", companyId, pack: String(setting.pack) },
      }, { idempotencyKey: `auto-recharge:${companyId}:${claim.value.at}` });
      if (intent.status === "succeeded") await autoRechargePaid(intent);
    } catch (error) {
      // Free the window so a fixed card can be tried again at once.
      await prisma.platformSetting.deleteMany({ where: { key: lock } });
      if (error.type === "StripeCardError") await stop(companyId, setting, error.message || "the card was declined.");
      else console.error("[AutoRecharge] Charge failed", companyId, error.message);
    }
  } catch (error) {
    console.error("[AutoRecharge] Failed", companyId, error.message);
  }
}

/** Adds the credits once; called after the charge and again from the webhook. */
export async function autoRechargePaid(intent) {
  const pack = Number(intent.metadata?.pack);
  if (intent.metadata?.purpose !== "auto_recharge" || !CREDIT_PACK_MICROS[pack] || intent.amount_received !== pack * 100 || intent.currency !== "usd") return;
  const company = await prisma.company.findUnique({ where: { stripeCustomerId: intent.customer }, select: { id: true } });
  if (!company || company.id !== intent.metadata.companyId) return;
  await applyPayment(company.id, "pi:" + intent.id, CREDIT_PACK_MICROS[pack], null);
}
