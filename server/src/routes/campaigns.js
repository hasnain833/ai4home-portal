import { Router } from "express";
import { requireAuth, requirePermission, requireFeature } from "../middlewares/auth.js";
import {
  getCampaigns,
  getCampaignDetail,
  getCampaignAnalytics,
  createCampaign,
  updateCampaign,
  updateCampaignSteps,
  enrollCampaign,
  unenrollCampaign,
  deleteCampaign,
  generateCampaignCopy,
  createCampaignFromNews
} from "../controllers/campaigns.controller.js";
import {
  getAutoNurture,
  setAutoNurtureActive,
  updateAutoNurtureStep,
} from "../controllers/auto-nurture.controller.js";

const router = Router();

const canManage = requirePermission("campaigns.manage");

router.get("/", requireAuth, getCampaigns);
// The built-in 180-day workflow; registered before "/:id" so "auto" is not an id.
router.get("/auto", requireAuth, requireFeature("sales.nurture"), getAutoNurture);
router.put("/auto", requireAuth, requireFeature("sales.nurture"), canManage, setAutoNurtureActive);
router.patch("/auto/steps/:stepId", requireAuth, requireFeature("sales.nurture"), canManage, updateAutoNurtureStep);
router.get("/:id", requireAuth, getCampaignDetail);
router.get("/:id/analytics", requireAuth, requireFeature("sales.reportsLevel2"), getCampaignAnalytics);

router.post("/generate-copy", requireAuth, canManage, generateCampaignCopy);
router.post("/from-news", requireAuth, canManage, createCampaignFromNews);
router.post("/", requireAuth, canManage, createCampaign);
router.put("/:id", requireAuth, canManage, updateCampaign);
router.post("/:id/steps", requireAuth, canManage, updateCampaignSteps);
router.post("/:id/enroll", requireAuth, canManage, enrollCampaign);
router.post("/:id/unenroll", requireAuth, canManage, unenrollCampaign);
router.delete("/:id", requireAuth, canManage, deleteCampaign);

export default router;
