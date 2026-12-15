import { Router } from "express";
import { requireRoles } from "../middlewares/auth.js";
import { createRateLimiter } from "../middlewares/rate-limit.js";
import * as coach from "../controllers/sales-coach.controller.js";

// Sales Coach for the builder's sales team. Mounted behind the sales guard and the "sales.coach" feature.
const router = Router();
const byUser = (req) => req.user.id;
// NFR-06: 15 role-plays per trainee per day; Ask is capped per hour.
const dailyCap = createRateLimiter({ windowMs: 24 * 60 * 60 * 1000, max: 15, label: "Sales Coach sessions", keyFn: byUser });
const askCap = createRateLimiter({ windowMs: 60 * 60 * 1000, max: 60, label: "Sales Coach ask", keyFn: byUser });

router.use(requireRoles(["ADMIN", "STAFF"]));
router.get("/home", coach.getHome);
router.post("/appointments/:id/prep", askCap, coach.prepAppointment);
router.get("/appointments/:id/debrief", coach.getDebrief);
router.post("/appointments/:id/debrief", askCap, coach.debriefAppointment);
router.get("/scenarios", coach.getScenarios);
router.get("/sessions", coach.getSessions);
router.post("/sessions", dailyCap, coach.startSession);
router.get("/sessions/:id", coach.getSessionDetail);
router.post("/sessions/:id/turn", coach.sendTurn);
router.post("/sessions/:id/hint", coach.getHint);
router.post("/sessions/:id/score", coach.scoreSession);
router.get("/team", coach.getTeam);
router.post("/ask", askCap, coach.askCoach);

export default router;
