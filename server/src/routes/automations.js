import { Router } from "express";
import { requireAuth, requireRoles, requirePermission } from "../middlewares/auth.js";
import {
  getAutomations,
  createAutomation,
  updateAutomation,
  toggleAutomation,
  deleteAutomation,
  setKillSwitch,
  getAutomationAnalytics,
} from "../controllers/automations.controller.js";

const router = Router();

const staff = requireRoles(["ADMIN", "STAFF"]);
const canManage = requirePermission("automations.manage");

router.get("/", requireAuth, staff, getAutomations);
router.get("/analytics", requireAuth, staff, getAutomationAnalytics);

router.post("/", requireAuth, staff, canManage, createAutomation);
router.patch("/:id", requireAuth, staff, canManage, updateAutomation);
// SW-AMK-002: activating a flow is the moment it starts messaging leads.
router.post("/:id/toggle", requireAuth, staff, canManage, toggleAutomation);
router.delete("/:id", requireAuth, staff, canManage, deleteAutomation);

router.post("/kill-switch", requireAuth, requireRoles(["ADMIN"]), setKillSwitch);

export default router;
