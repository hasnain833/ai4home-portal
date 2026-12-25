import { Router } from "express";
import prisma from "../lib/prisma.js";
import { createCreditCheckout } from "../controllers/billing.controller.js";
import { RECHARGE_THRESHOLDS, getAutoRecharge, maybeAutoRecharge, saveAutoRecharge } from "../lib/auto-recharge.js";
import { requireAuth, requireCompany, requireRoles, requireFeature } from "../middlewares/auth.js";

// Paid credit packs arrive through the Stripe webhook at /api/billing/webhook.
const router = Router();

router.use(requireAuth, requireCompany, requireRoles(["ADMIN", "STAFF"]));
router.get("/", async (req, res) => {
  const id = req.user.companyId;
  const company = await prisma.company.findUniqueOrThrow({ where: { id }, select: { creditBalanceMicros: true } });
  const usage = await prisma.$queryRaw`SELECT to_char("createdAt", 'YYYY-MM-DD') AS day, channel, SUM("chargedMicros")::float8 AS micros FROM "MessageUsage" WHERE "companyId" = ${id} AND "createdAt" >= CURRENT_DATE - INTERVAL '29 days' GROUP BY 1,2 ORDER BY 1 DESC,2`;
  res.json({ balance: Number(company.creditBalanceMicros), usage, canBuy: req.user.role === "ADMIN" && req.user.features?.["account.creditTopUp"] === true });
});
router.post("/checkout", requireRoles(["ADMIN"]), requireFeature("account.creditTopUp"), createCreditCheckout);
router.get("/auto-recharge", async (req, res) => res.json({ ...(await getAutoRecharge(req.user.companyId)), thresholds: RECHARGE_THRESHOLDS }));
router.put("/auto-recharge", requireRoles(["ADMIN"]), requireFeature("account.creditTopUp"), async (req, res) => {
  const saved = await saveAutoRecharge(req.user.companyId, req.body || {});
  if (!saved) return res.status(400).json({ message: "Choose a supported pack and amount." });
  // Already below the line (or at 0, when no send would trigger it): top up now.
  if (saved.on) {
    const company = await prisma.company.findUnique({ where: { id: req.user.companyId }, select: { creditBalanceMicros: true } });
    await maybeAutoRecharge(req.user.companyId, Number(company.creditBalanceMicros));
  }
  res.json({ ...(await getAutoRecharge(req.user.companyId)), thresholds: RECHARGE_THRESHOLDS });
});
export default router;
