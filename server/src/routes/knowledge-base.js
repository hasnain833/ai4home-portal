import express from "express";
import { requireAuth, requireRoles, requireFeature } from "../middlewares/auth.js";
import { handleUploadErrors } from "../middlewares/upload.js";
import multer from "multer";
import {
  getKnowledgeBaseDocs,
  uploadKnowledgeBaseDoc,
  deleteKnowledgeBaseDoc
} from "../controllers/knowledge-base.controller.js";

const router = express.Router();
const upload = multer({ defParamCharset: "utf8", storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

router.get("/", requireAuth, requireRoles(["ADMIN", "STAFF"]), getKnowledgeBaseDocs);
router.post("/", requireAuth, requireRoles(["ADMIN", "STAFF"]), handleUploadErrors(upload.single("file")), uploadKnowledgeBaseDoc);
router.delete("/", requireAuth, requireRoles(["ADMIN", "STAFF"]), requireFeature("warranty.knowledgeBaseEdit"), deleteKnowledgeBaseDoc);

export default router;
