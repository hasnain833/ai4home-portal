import prisma from "../lib/prisma.js";
import {
  COMMUNITY_TYPES,
  COUNTED_HOMES,
  MAX_HOMES_PER_COMMUNITY,
  homeTotal,
  isCommunityType,
} from "../lib/communities.js";
import { createWithPlanLimit, PlanLimitError, planLimitResponse } from "../lib/plan-limits.js";
import { writeAuditLog } from "../lib/audit.js";
import { removePhotoObjects } from "./sales-homes.controller.js";
import { invalidateSalesSuggestions } from "../services/sales-suggestions.service.js";

const MANAGE_ROLES = ["ADMIN", "STAFF"];

const canManage = (session) => session && MANAGE_ROLES.includes(session.role);

const COUNTS = { _count: { select: { ...COUNTED_HOMES, warrantyKBs: true } } };

const withCounts = ({ _count, ...c }) => ({
  ...c,
  homeCount: homeTotal(_count),
  propertyCount: _count.properties,
  salesHomeCount: _count.salesHomes,
  kbCount: _count.warrantyKBs,
  isFull: homeTotal(_count) >= MAX_HOMES_PER_COMMUNITY,
});

export const getCommunities = async (req, res) => {
  try {
    const session = req.user;
    if (!canManage(session)) {
      return res.status(403).json({ message: "Unauthorized" });
    }

    const [communities, sold] = await Promise.all([
      prisma.community.findMany({
        where: { companyId: session.companyId },
        include: COUNTS,
        orderBy: { name: "asc" },
      }),
      prisma.salesHome.groupBy({
        by: ["communityId"],
        where: { companyId: session.companyId, status: "SOLD" },
        _count: { _all: true },
      }),
    ]);
    const soldIn = new Map(sold.map((s) => [s.communityId, s._count._all]));

    return res.json({
      communities: communities.map((c) => ({ ...withCounts(c), soldSalesHomeCount: soldIn.get(c.id) || 0 })),
      types: COMMUNITY_TYPES,
      maxHomes: MAX_HOMES_PER_COMMUNITY,
    });
  } catch (error) {
    console.error("Error fetching communities:", error);
    return res.status(500).json({ message: "Error fetching communities" });
  }
};

export const createCommunity = async (req, res) => {
  try {
    const session = req.user;
    if (!canManage(session)) {
      return res.status(403).json({ message: "Unauthorized" });
    }

    const { name, color, type } = req.body;
    const trimmed = String(name || "").trim();
    if (!trimmed) {
      return res.status(400).json({ message: "Name is required" });
    }
    if (type !== undefined && !isCommunityType(type)) {
      return res
        .status(400)
        .json({ message: `Type must be one of: ${COMMUNITY_TYPES.join(", ")}` });
    }

    const companyId = session.companyId;

    const clash = await prisma.community.findFirst({
      where: { companyId, name: { equals: trimmed, mode: "insensitive" } },
      select: { id: true },
    });
    if (clash) {
      return res.status(400).json({ message: "A community with that name already exists." });
    }

    const community = await createWithPlanLimit(companyId, "communities", (tx) => tx.community.create({
      data: {
        name: trimmed,
        type: type || "UNIT_HOMES",
        color: color || "#0F3B3D",
        companyId,
      },
    }));

    return res.json({
      ...community,
      homeCount: 0,
      propertyCount: 0,
      salesHomeCount: 0,
      kbCount: 0,
      isFull: false,
    });
  } catch (error) {
    if (error instanceof PlanLimitError) return res.status(403).json(planLimitResponse(error));
    console.error("Error creating community:", error);
    return res.status(500).json({ message: "Error creating community" });
  }
};

export const updateCommunity = async (req, res) => {
  try {
    const session = req.user;
    if (!canManage(session)) {
      return res.status(403).json({ message: "Unauthorized" });
    }

    const { id } = req.params;
    const { name, color, type } = req.body;
    const companyId = session.companyId;

    const existing = await prisma.community.findFirst({
      where: { id, companyId },
      select: { id: true },
    });
    if (!existing) {
      return res.status(404).json({ message: "Community not found" });
    }

    if (type !== undefined && !isCommunityType(type)) {
      return res
        .status(400)
        .json({ message: `Type must be one of: ${COMMUNITY_TYPES.join(", ")}` });
    }

    const data = {};
    if (name !== undefined) {
      const trimmed = String(name).trim();
      if (!trimmed) return res.status(400).json({ message: "Name is required" });

      const clash = await prisma.community.findFirst({
        where: {
          companyId,
          id: { not: id },
          name: { equals: trimmed, mode: "insensitive" },
        },
        select: { id: true },
      });
      if (clash) {
        return res.status(400).json({ message: "A community with that name already exists." });
      }
      data.name = trimmed;
    }
    if (type !== undefined) data.type = type;
    if (color !== undefined) data.color = color;

    const community = await prisma.community.update({
      where: { id },
      data,
      include: COUNTS,
    });

    return res.json(withCounts(community));
  } catch (error) {
    console.error("Error updating community:", error);
    return res.status(500).json({ message: "Error updating community" });
  }
};

export const deleteCommunity = async (req, res) => {
  try {
    const session = req.user;
    if (!canManage(session)) {
      return res.status(403).json({ message: "Unauthorized" });
    }

    const id = req.params.id || req.query.id;
    if (!id) return res.status(400).json({ message: "ID required" });

    const community = await prisma.community.findFirst({
      where: { id, companyId: session.companyId },
      include: { _count: { select: { properties: true, salesHomes: true, warrantyKBs: true } } },
    });

    if (!community) {
      return res.status(404).json({ message: "Community not found" });
    }

    if (community._count.warrantyKBs > 0) {
      return res.status(400).json({
        message:
          `${community.name} still has ${community._count.warrantyKBs} knowledge base document` +
          `${community._count.warrantyKBs === 1 ? "" : "s"}. Delete or move them first.`,
      });
    }

    // Homes are kept without a community. Sales homes, sold ones included, are deleted only when the
    // user asked for it, and only as many as they were shown.
    const deleteHomes = req.query.salesHomes !== undefined;
    const homeCount = deleteHomes ? community._count.salesHomes : 0;
    if (deleteHomes && Number(req.query.salesHomes) !== homeCount) {
      return res.status(409).json({
        message:
          `${community.name} has ${homeCount} sales home${homeCount === 1 ? "" : "s"}, sold ones included. ` +
          "Refresh the page and confirm again to delete them with the community.",
      });
    }

    const homesInside = { communityId: id, companyId: session.companyId };
    const photos = homeCount
      ? await prisma.salesHomePhoto.findMany({ where: { home: homesInside }, select: { url: true } })
      : [];
    await prisma.$transaction([
      ...(deleteHomes ? [prisma.salesHome.deleteMany({ where: homesInside })] : []),
      prisma.community.delete({ where: { id } }),
    ]);

    if (homeCount) await removePhotoObjects(photos.map((p) => p.url));
    invalidateSalesSuggestions(session.companyId);
    await writeAuditLog({
      req,
      action: "community.deleted",
      targetType: "Community",
      targetId: id,
      metadata: {
        name: community.name,
        salesHomesDeleted: homeCount,
        homesKept: community._count.properties + community._count.salesHomes - homeCount,
      },
    });

    return res.json({ success: true });
  } catch (error) {
    console.error("Error deleting community:", error);
    return res.status(500).json({ message: "Error deleting community" });
  }
};
