import prisma from "../lib/prisma.js";
import { writeAuditLog } from "../lib/audit.js";
import { learnFromTickets, reviewStep } from "../lib/warranty-guide.js";
import { denyUnlessAdminAccess } from "../middlewares/auth.js";

export const getWarrantyGuide = async (req, res) => {
  try {
    if (denyUnlessAdminAccess(req, res)) return;
    const steps = await prisma.warrantyGuideStep.findMany({
      where: { status: { in: ["GUIDE", "PENDING", "APPROVED"] } },
      orderBy: { updatedAt: "desc" },
      take: 500,
    });
    return res.json({ steps });
  } catch (error) {
    console.error("[Warranty Guide] load failed:", error);
    return res.status(500).json({ message: "Failed to load the guide results" });
  }
};

export const learnWarrantyGuide = async (req, res) => {
  try {
    if (denyUnlessAdminAccess(req, res)) return;
    const result = await learnFromTickets();
    if (result.error) return res.status(400).json({ message: result.error });
    return res.json(result);
  } catch (error) {
    console.error("[Warranty Guide] learning failed:", error);
    return res.status(500).json({ message: "Failed to read the solved tickets" });
  }
};

export const reviewWarrantyGuideStep = async (req, res) => {
  try {
    if (denyUnlessAdminAccess(req, res)) return;
    const approve = req.body?.approve === true;
    const step = String(req.body?.step || "").trim();
    if (approve && (step.length < 10 || step.length > 600)) {
      return res.status(400).json({ message: "A step needs 10 to 600 characters" });
    }
    const found = await prisma.warrantyGuideStep.findFirst({ where: { id: req.params.id, status: { in: ["PENDING", "APPROVED"] } } });
    if (!found) return res.status(404).json({ message: "Step not found" });

    const row = await reviewStep({ id: found.id, approve, step, reviewer: req.user?.name || null });
    await writeAuditLog({
      req, action: approve ? "warranty_guide.step_approved" : "warranty_guide.step_rejected",
      targetType: "WarrantyGuideStep", targetId: row.id, metadata: { topicId: row.topicId },
    });
    return res.json({ step: row });
  } catch (error) {
    if (error.code === "P2002") return res.status(400).json({ message: "This topic already has that step" });
    console.error("[Warranty Guide] review failed:", error);
    return res.status(500).json({ message: "Failed to save your decision" });
  }
};
