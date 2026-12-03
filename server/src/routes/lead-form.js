import express from "express";
import { createRateLimiter } from "../middlewares/rate-limit.js";
import { getLeadForm, submitLeadForm } from "../controllers/lead-form.controller.js";
import { requireCompanyFeature } from "../lib/features.js";

const router = express.Router();

const submitLimiter = createRateLimiter({ windowMs: 60_000, max: 5, label: "Lead form" });

const formOn = requireCompanyFeature("sales.leadForm");
router.get("/:companyId", formOn, getLeadForm);
router.post("/:companyId", formOn, submitLimiter, submitLeadForm);

export default router;
