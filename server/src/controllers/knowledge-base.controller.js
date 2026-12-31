import { waitUntil } from "@vercel/functions";
import prisma from "../lib/prisma.js";
import { createWithPlanLimit, checkPlanCapacity, PlanLimitError, planLimitResponse } from "../lib/plan-limits.js";
import { BUCKETS, deleteObject, uploadObject } from "../lib/storage.js";
import { assertUploadSafe, buildStorageKey, UploadRejected } from "../lib/file-security.js";
import { deleteDocument } from "../services/warranty-vector.service.js";
import { inngest } from "../lib/inngest.js";
import { formatFileSize } from "../lib/utils.js";


export const getKnowledgeBaseDocs = async (req, res) => {
  try {
    const session = req.user;

    const docs = await prisma.warrantyKB.findMany({
      where: { scope: "COMPANY", companyId: session.companyId, isActive: true },
      orderBy: { createdAt: "desc" },
      include: { community: { select: { id: true, name: true, color: true } } },
    });
    return res.json(docs);
  } catch (error) {
    console.error("Error fetching knowledge-base docs:", error);
    return res.status(500).json({ message: "Error fetching documents" });
  }
};

export const uploadKnowledgeBaseDoc = async (req, res) => {
  try {
    const session = req.user;

    const file = req.file;

    if (!file) {
      return res.status(400).json({ message: "No file provided" });
    }

    const companyId = session.companyId;
    await checkPlanCapacity(companyId, "kbDocuments");

    await assertUploadSafe(file, "kbDocument");
    const originalName = file.originalname || "document";
    const size = formatFileSize(file.size);

    const rawCommunity = typeof req.body?.communityId === "string" ? req.body.communityId.trim() : "";
    let communityId = rawCommunity && rawCommunity !== "shared" ? rawCommunity : null;

    if (communityId) {
      const community = await prisma.community.findFirst({
        where: { id: communityId, companyId },
        select: { id: true },
      });
      // A community from another company must not silently scope this document.
      if (!community) {
        return res.status(400).json({ message: "That community does not exist." });
      }
    }

    const category =
      typeof req.body?.category === "string" && req.body.category.trim()
        ? req.body.category.trim()
        : "General";

    const { ref: url } = await uploadObject({
      bucket: BUCKETS.warrantyKb,
      key: buildStorageKey(companyId, originalName, "document"),
      buffer: file.buffer,
      contentType: file.mimetype,
    });
    const doc = await createWithPlanLimit(req.user.companyId, "kbDocuments", (tx) => tx.warrantyKB.create({
      data: {
        name: originalName,
        size,
        url,
        companyId,
        scope: "COMPANY",
        communityId,
        category,
        status: "PENDING",
      },
      include: { community: { select: { id: true, name: true, color: true } } },
    })).catch(async (error) => {
      await deleteObject(url);
      throw error;
    });

    try {
      await inngest.send({
        name: "warranty.kb.ingest",
        data: { documentId: doc.id, companyId },
      });
    } catch (e) {
      console.warn("[Warranty KB] Inngest unavailable, ingesting in-process:", e?.message || e);
      const { runWarrantyKbIngestion } = await import("../inngest/functions/warranty-kb-ingest.js");
      waitUntil(runWarrantyKbIngestion(doc.id, companyId).catch(async (err) => {
        console.error("[Warranty KB] Ingestion failed:", err?.message || err);
        await prisma.warrantyKB
          .update({
            where: { id: doc.id },
            data: { status: "FAILED", error: String(err?.message || err).slice(0, 500) },
          })
          .catch(() => {});
      }));
    }

    return res.json(doc);
  } catch (error) {
    if (error instanceof UploadRejected) return res.status(error.status).json({ message: error.message, code: error.code });
    if (error instanceof PlanLimitError) return res.status(403).json(planLimitResponse(error));
    console.error("Error creating knowledge-base doc:", error);
    return res.status(500).json({ message: "Error creating document" });
  }
};

export const deleteKnowledgeBaseDoc = async (req, res) => {
  try {
    const session = req.user;

    const id = req.query.id;

    if (!id) return res.status(400).json({ message: "ID required" });

    // Verify document belongs to company
    const doc = await prisma.warrantyKB.findFirst({
      where: { id, scope: "COMPANY", companyId: session.companyId },
    });

    if (!doc) {
      return res.status(404).json({ message: "Document not found" });
    }

    await deleteDocument(session.companyId, id);
    await prisma.warrantyKB.delete({ where: { id } });
    await deleteObject(doc.url);

    return res.json({ success: true });
  } catch (error) {
    console.error("Error deleting knowledge-base doc:", error);
    return res.status(500).json({ message: "Error deleting document" });
  }
};
