import { Router } from "express";
import { getPublicBlogList, getPublicBlogPost } from "../controllers/blog.controller.js";
import { requireCompanyFeature } from "../lib/features.js";

const router = Router();

const blogOn = requireCompanyFeature("sales.blog");
router.get("/:companyId", blogOn, getPublicBlogList);
router.get("/:companyId/:slug", blogOn, getPublicBlogPost);

export default router;
