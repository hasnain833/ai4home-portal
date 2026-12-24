import express from "express";
import { requireAuth, requireCompany, requireRoles } from "../middlewares/auth.js";
import multer from "multer";
import {
  getCompany,
  getCompanyPlan,
  updateCompany,
  getCompanyBranding,
  uploadCompanyLogo,
  submitVerificationDocument,
  submitAgreementDocument,
} from "../controllers/company.controller.js";
import { handleUploadErrors } from "../middlewares/upload.js";
import { getSetupStatus, setSetupItem } from "../controllers/onboarding.controller.js";

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});
const uploadFile = handleUploadErrors(upload.single("file"));

router.get("/", requireAuth, getCompany);
router.get("/plan", requireAuth, requireCompany, requireRoles(["ADMIN", "STAFF"]), getCompanyPlan);
router.get("/setup", requireAuth, requireCompany, requireRoles(["ADMIN"]), getSetupStatus);
router.put("/setup/:itemId", requireAuth, requireCompany, requireRoles(["ADMIN"]), setSetupItem);
router.put("/", requireAuth, requireCompany, requireRoles(["ADMIN", "STAFF"]), updateCompany);

router.get("/branding", getCompanyBranding);
router.options("/branding", (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  return res.status(204).end();
});

router.post("/logo", requireAuth, requireCompany, uploadFile, uploadCompanyLogo);
router.post("/verification", requireAuth, uploadFile, submitVerificationDocument);
router.post("/agreement", requireAuth, uploadFile, submitAgreementDocument);

export default router;
