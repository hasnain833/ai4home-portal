import { Router } from "express";
import { requireAuth, requireRoles, requireFeature } from "../middlewares/auth.js";
import { getDashboardStats, exportDashboardCsv, getAgentPerformance, getMyWork } from "../controllers/sales-dashboard.controller.js";

const router = Router();

router.get("/", requireAuth, getDashboardStats);
router.get("/mine", requireAuth, requireRoles(["ADMIN", "STAFF"]), getMyWork);
router.get("/agent-performance", requireAuth, requireFeature("sales.reportsLevel2"), requireRoles(["ADMIN", "STAFF"]), getAgentPerformance);
// The CSV exporters are company-wide by construction, so they must not be
// reachable by a homeowner, whose view is limited to their own leads.
router.get("/export", requireAuth, requireFeature("sales.reports"), requireRoles(["ADMIN", "STAFF"]), exportDashboardCsv);

export default router;
