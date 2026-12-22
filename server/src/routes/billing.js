import { Router } from "express";
import { requireAuth, requireCompany, requireRoles } from "../middlewares/auth.js";
import { getBilling, getInvoices, createCheckoutSession, createPortalSession, stripeWebhook } from "../controllers/billing.controller.js";

// Not behind feature or credit gates: a builder must always be able to pay.
const router = Router();

// Stripe calls this; the signature is the authentication. Events: see server/.env.example.
router.post("/webhook", stripeWebhook);

router.use(requireAuth, requireCompany, requireRoles(["ADMIN", "STAFF"]));
router.get("/", getBilling);
router.get("/invoices", requireRoles(["ADMIN"]), getInvoices);
router.post("/checkout", requireRoles(["ADMIN"]), createCheckoutSession);
router.post("/portal", requireRoles(["ADMIN"]), createPortalSession);

export default router;
