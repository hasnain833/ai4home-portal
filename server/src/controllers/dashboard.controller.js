import prisma from "../lib/prisma.js";
import { hasPlatformAi } from "../lib/ai-config.js";
import { ERP_LIVE_PLATFORMS } from "../services/erp-service.js";
import { resolveDownloadUrl } from "../lib/storage.js";

const ERP_LABELS = {
  BUILTOPIA: "Builtopia",
  BUILDERTREND: "Buildertrend",
  HYPHEN: "Hyphen",
};

/** A homeowner's own claim counts and latest claims. */
export const getHomeownerSummary = async (req, res) => {
  try {
    const session = req.user;
    if (session?.role !== "HOMEOWNER") {
      return res.status(403).json({ message: "Unauthorized" });
    }

    const where = { homeownerId: session.id };
    const ticketSelect = {
      id: true,
      issueType: true,
      ticketType: true,
      warrantyYear: true,
      priority: true,
      status: true,
      createdAt: true,
      property: { select: { address: true } },
    };
    const [statusCounts, recentTickets, openTickets, property, company] = await Promise.all([
      prisma.ticket.groupBy({ by: ["status"], where, _count: { _all: true } }),
      prisma.ticket.findMany({ where, take: 5, orderBy: { createdAt: "desc" }, select: ticketSelect }),
      prisma.ticket.findMany({
        where: { ...where, status: { not: "RESOLVED" } },
        take: 5,
        orderBy: { createdAt: "desc" },
        select: ticketSelect,
      }),
      prisma.property.findUnique({
        where: { homeownerId: session.id },
        select: {
          address: true, city: true, state: true, zipCode: true, coeDate: true, coverageTerm: true, photoUrl: true,
          community: { select: { name: true } },
        },
      }),
      session.companyId
        ? prisma.company.findUnique({ where: { id: session.companyId }, select: { name: true, phone: true } })
        : null,
    ]);

    const totalClaims = statusCounts.reduce((n, r) => n + r._count._all, 0);
    const resolvedClaims = statusCounts.find((r) => r.status === "RESOLVED")?._count._all ?? 0;

    // The homeowner's own home, with the house photo the builder uploaded (short-lived signed link).
    const home = property && {
      address: property.address,
      city: property.city,
      state: property.state,
      zipCode: property.zipCode,
      community: property.community?.name || null,
      coeDate: property.coeDate,
      coverageEnd: property.coverageTerm,
      photoUrl: await resolveDownloadUrl(property.photoUrl, { expiresIn: 60 * 60 }),
      builder: company?.name || null,
    };

    return res.json({
      totalClaims,
      resolvedClaims,
      activeClaims: totalClaims - resolvedClaims,
      recentTickets,
      openTickets,
      home,
      builderPhone: company?.phone || null,
    });
  } catch (error) {
    console.error("Homeowner summary error:", error);
    return res.status(500).json({ message: "Error fetching your claims" });
  }
};

export const getDashboardStats = async (req, res) => {
  try {
    const session = req.user;

    const period = req.query.period || "7d";
    const days = period === "30d" ? 30 : period === "90d" ? 90 : 7;
    const sinceDate = new Date();
    sinceDate.setDate(sinceDate.getDate() - days);
    const periodCreatedAt = { createdAt: { gte: sinceDate } };
    const companyScope = { companyId: session.companyId };
    const periodScope = { ...companyScope, ...periodCreatedAt };
    const [
      statusCounts,
      escalatedTickets,
      resolvedTicketsData,
      recentTickets,
      activeIntegration,
      kbDocsCount,
      lastEscalationTicket,
      lastErpSync,
    ] = await Promise.all([
      prisma.ticket.groupBy({ by: ["status"], where: periodScope, _count: { _all: true } }),
      prisma.ticket.count({ where: { isEmergency: true, ...periodScope } }),
      prisma.ticket.findMany({
        where: { status: "RESOLVED", ...periodScope },
        select: { createdAt: true, updatedAt: true, workDoneAt: true }
      }),
      prisma.ticket.findMany({
        take: 5,
        orderBy: { createdAt: "desc" },
        where: periodScope,
        include: { 
          homeowner: { select: { name: true, email: true } },
          property: { select: { address: true } }
        }
      }),
      prisma.integration.findFirst({
        where: { companyId: session.companyId, isActive: true }
      }),
      prisma.warrantyKB.count({
        where: {
          scope: "COMPANY",
          companyId: session.companyId,
          isActive: true,
          status: "READY",
        },
      }),
      prisma.ticket.findFirst({
        where: {
          isEmergency: true,
          companyId: session.companyId,
        },
        orderBy: { updatedAt: "desc" },
      }),
      prisma.syncLog.findFirst({
        where: {
          companyId: session.companyId,
          action: { startsWith: "ERP_SYNC:" },
        },
        orderBy: { createdAt: "desc" },
        select: { status: true, createdAt: true },
      }),
    ]);

    const countByStatus = Object.fromEntries(
      statusCounts.map((r) => [r.status, r._count._all]),
    );
    const totalTickets = statusCounts.reduce((n, r) => n + r._count._all, 0);
    // Every card counts tickets created in the period, so the numbers agree with each other.
    // Dispatched tickets are still open: work has not been confirmed done.
    const inProgressTickets = countByStatus.DISPATCHED || 0;
    const openTickets = (countByStatus.OPEN || 0) + inProgressTickets;
    const resolvedTickets = countByStatus.RESOLVED || 0;
    let avgResolutionTimeStr = "0.0";
    if (resolvedTicketsData.length > 0) {
      const totalTime = resolvedTicketsData.reduce((acc, t) => {
        // Same rule as the reports page: the trade's "work done" time, else the last update.
        return acc + (new Date(t.workDoneAt || t.updatedAt).getTime() - new Date(t.createdAt).getTime());
      }, 0);
      const avgMs = totalTime / resolvedTicketsData.length;
      if (avgMs === 0) {
        avgResolutionTimeStr = "Instant";
      } else if (avgMs < 1000 * 60) {
        avgResolutionTimeStr = "< 1 min";
      } else if (avgMs < 1000 * 60 * 60) {
        const mins = Math.round(avgMs / (1000 * 60));
        avgResolutionTimeStr = `${mins} min${mins > 1 ? "s" : ""}`;
      } else if (avgMs < 1000 * 60 * 60 * 24) {
        const hours = (avgMs / (1000 * 60 * 60)).toFixed(1);
        avgResolutionTimeStr = `${hours} hour${parseFloat(hours) !== 1 ? "s" : ""}`;
      } else {
        const days = (avgMs / (1000 * 60 * 60 * 24)).toFixed(1);
        avgResolutionTimeStr = `${days} day${parseFloat(days) !== 1 ? "s" : ""}`;
      }
    }

    const timeAgo = (date) => {
      const seconds = Math.floor((new Date().getTime() - new Date(date).getTime()) / 1000);
      if (seconds < 10) return "Just now";
      if (seconds < 60) return `${seconds}s ago`;
      const minutes = Math.floor(seconds / 60);
      if (minutes < 60) return `${minutes}m ago`;
      const hours = Math.floor(minutes / 60);
      if (hours < 24) return `${hours}h ago`;
      const days = Math.floor(hours / 24);
      return `${days}d ago`;
    };

    const erpName = activeIntegration
      ? ERP_LABELS[activeIntegration.platform] || activeIntegration.platform
      : null;
    const erpLive = ERP_LIVE_PLATFORMS.length > 0;
    const erpHealthy = erpLive ? lastErpSync?.status === "SUCCESS" : null;
    const erpSync = !erpLive
      ? "Coming soon"
      : !activeIntegration
      ? "Not Connected"
      : !lastErpSync
        ? `${erpName} configured; no sync yet`
        : erpHealthy
          ? `${erpName} synced ${timeAgo(lastErpSync.createdAt)}`
          : `${erpName} sync failed ${timeAgo(lastErpSync.createdAt)}`;
    const agentHealthy = hasPlatformAi();

    const stats = {
      totalTickets,
      openTickets,
      inProgressTickets,
      escalatedTickets,
      resolvedThisPeriod: resolvedTickets,
      resolutionRate: totalTickets > 0 ? Math.round((resolvedTickets / totalTickets) * 100) : 0,
      avgResolutionTime: avgResolutionTimeStr,
      recentTickets: recentTickets.map(t => ({
        id: t.id,
        homeowner: { name: t.homeowner?.name || "Unknown", email: t.homeowner?.email || "" },
        property: t.property ? { address: t.property.address } : null,
        issueType: t.issueType,
        ticketType: t.ticketType || null,
        warrantyYear: t.warrantyYear,
        priority: t.priority,
        status: t.status,
        createdAt: t.createdAt
      })),
      systemHealth: {
        agentStatus: agentHealthy ? "Operational" : "Not Configured",
        agentHealthy,
        erpSync,
        erpHealthy,
        kbDocs: kbDocsCount > 0 ? `${kbDocsCount} Ready Document${kbDocsCount > 1 ? "s" : ""} Scoped` : "No Ready Documents",
        lastEscalation: lastEscalationTicket
          ? `${timeAgo(lastEscalationTicket.updatedAt)} - ${lastEscalationTicket.status === "RESOLVED" ? "resolved by staff" : "escalated to staff"}`
          : "No escalations yet"
      }
    };

    return res.json(stats);
  } catch (error) {
    console.error("Dashboard stats error:", error);
    return res.status(500).json({ message: "Error fetching stats" });
  }
};
