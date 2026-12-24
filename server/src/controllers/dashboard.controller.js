import prisma from "../lib/prisma.js";
import { resolveDownloadUrl } from "../lib/storage.js";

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
