import express from "express";
import {
  publicGetBooking,
  publicBook,
  publicGetManage,
  publicReschedule,
  publicCancel,
} from "../controllers/ticket-scheduling.controller.js";

const router = express.Router();

router.get("/public/:token", publicGetBooking);
router.post("/public/book", publicBook);
router.get("/public/manage/:token", publicGetManage);
router.post("/public/reschedule", publicReschedule);
router.post("/public/cancel", publicCancel);

export default router;
