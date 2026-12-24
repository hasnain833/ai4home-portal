import express from "express";
import { requireAuth, requireRoles } from "../middlewares/auth.js";
import { getHomeownerSummary } from "../controllers/dashboard.controller.js";
import { getWarrantySummary } from "../controllers/hub-summary.controller.js";

const router = express.Router();

router.get("/summary", requireAuth, requireRoles(["ADMIN", "STAFF"]), getWarrantySummary);
router.get("/homeowner", requireAuth, getHomeownerSummary);

export default router;
