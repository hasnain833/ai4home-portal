import { Router } from "express";
import { requireAuth, requireRoles, requireFeature } from "../middlewares/auth.js";
import { getDashboardStats, exportDashboardCsv, getMyWork } from "../controllers/sales-dashboard.controller.js";
import { getSalesSummary } from "../controllers/hub-summary.controller.js";

const router = Router();

router.get("/summary", requireAuth, requireRoles(["ADMIN", "STAFF"]), getSalesSummary);

router.get("/", requireAuth, getDashboardStats);
router.get("/mine", requireAuth, requireRoles(["ADMIN", "STAFF"]), getMyWork);
router.get("/export", requireAuth, requireFeature("sales.reports"), requireRoles(["ADMIN", "STAFF"]), exportDashboardCsv);

export default router;
