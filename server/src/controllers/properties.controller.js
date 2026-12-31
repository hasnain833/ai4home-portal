import { waitUntil } from "@vercel/functions";
import prisma from "../lib/prisma.js";
import { createHomeownerAccount } from "../lib/homeowner-account.js";
import { PHONE_ERROR, toE164 } from "../services/sms.service.js";
import { sendHomeownerWelcome } from "./leads.controller.js";
import { checkPlanRoom } from "../lib/plan-limits.js";
import {
  COUNTED_HOMES,
  MAX_HOMES_PER_COMMUNITY,
  homeTotal,
  roomInCommunity,
} from "../lib/communities.js";

const COVERAGE_YEARS = 1;

export function coverageTermFor(coeDate) {
  if (!coeDate) return null;
  const coe = new Date(coeDate);
  if (Number.isNaN(coe.getTime())) return null;
  const end = new Date(coe.getTime());
  end.setFullYear(end.getFullYear() + COVERAGE_YEARS);
  return end;
}

function parseUnits(value) {
  if (value === undefined || value === null || value === "") return null;
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

const COMMUNITY_SELECT = { select: { id: true, name: true, type: true, color: true } };

async function checkCommunity(communityId, companyId, excludePropertyId = null) {
  if (!communityId) return { error: "Please choose a community for this home." };

  const community = await prisma.community.findFirst({
    where: { id: communityId, companyId },
    select: { id: true, name: true },
  });
  if (!community) return { error: "That community does not belong to this company." };

  if ((await roomInCommunity(communityId, { excludePropertyId })) <= 0) {
    return {
      error: `${community.name} is full — a community can hold at most ${MAX_HOMES_PER_COMMUNITY} homes.`,
    };
  }
  return { community };
}


async function checkHomeownerFree(homeownerId, excludePropertyId = null) {
  const existing = await prisma.property.findFirst({
    where: {
      homeownerId,
      ...(excludePropertyId ? { id: { not: excludePropertyId } } : {}),
    },
    select: { address: true },
  });
  if (existing) {
    return {
      error: `That homeowner already has a home registered (${existing.address}). A homeowner can only have one.`,
    };
  }
  return {};
}

const homeownerInCompany = (homeownerId, companyId) =>
  prisma.user.findFirst({
    where: { id: homeownerId, companyId, role: "HOMEOWNER" },
    select: { id: true },
  });

export const getProperties = async (req, res) => {
  const session = req.user;
  if (!session) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  if (session.role === "HOMEOWNER") {
    const properties = await prisma.property.findMany({
      where: { homeownerId: session.id },
      include: { community: COMMUNITY_SELECT },
      orderBy: { createdAt: "desc" },
    });
    return res.json(properties);
  } else {
    const properties = await prisma.property.findMany({
      where: {
        homeowner: {
          companyId: session.companyId || undefined,
        },
      },
      include: {
        homeowner: { select: { name: true, email: true } },
        community: COMMUNITY_SELECT,
        _count: {
          select: { tickets: { where: { status: { not: "RESOLVED" } } } },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const orphans = await prisma.ticket.groupBy({
      by: ["homeownerId"],
      where: {
        propertyId: null,
        status: { not: "RESOLVED" },
        homeowner: { companyId: session.companyId || undefined },
      },
      _count: { _all: true },
    });
    const orphansByHomeowner = new Map(
      orphans.map((o) => [o.homeownerId, o._count._all]),
    );

    return res.json(
      properties.map(({ _count, ...property }) => ({
        ...property,
        openTicketCount:
          (_count?.tickets ?? 0) +
          (orphansByHomeowner.get(property.homeownerId) ?? 0),
      })),
    );
  }
};

export const createProperty = async (req, res) => {
  const session = req.user;
  if (!session) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  const { address, city, state, zipCode, coeDate, areaOfHome, units, homeownerId, communityId } =
    req.body;

  if (!address) {
    return res.status(400).json({ message: "Address is required" });
  }

  let assignedHomeownerId;

  if (session.role === "HOMEOWNER") {
    assignedHomeownerId = session.id;
  } else if (session.role === "ADMIN" || session.role === "STAFF") {
    if (!homeownerId) {
      return res.status(400).json({ message: "Homeowner is required" });
    }
    assignedHomeownerId = homeownerId;
  } else {
    return res.status(403).json({ message: "Forbidden" });
  }

  const companyId = session.companyId;
  if (session.role !== "HOMEOWNER" && !(await homeownerInCompany(assignedHomeownerId, companyId))) {
    return res.status(404).json({ message: "Homeowner not found" });
  }

  const free = await checkHomeownerFree(assignedHomeownerId);
  if (free.error) return res.status(400).json({ message: free.error });

  const community = await checkCommunity(communityId, companyId);
  if (community.error) return res.status(400).json({ message: community.error });

  // Coverage runs from the closing date, so only the builder's staff set it.
  const closingDate = session.role === "HOMEOWNER" ? null : coeDate;
  // A homeowner adding their own home is the builder's customer: never refused.
  if (session.role !== "HOMEOWNER") await checkPlanRoom(companyId, "homes");

  const property = await prisma.property.create({
    data: {
      address,
      communityId,
      city: city || null,
      state: state || null,
      zipCode: zipCode || null,
      areaOfHome: areaOfHome || null,
      units: parseUnits(units),
      coeDate: closingDate ? new Date(closingDate) : null,
      coverageTerm: coverageTermFor(closingDate),
      homeownerId: assignedHomeownerId,
      companyId,
    },
    include: {
      homeowner: { select: { name: true, email: true } },
      community: COMMUNITY_SELECT,
    },
  });

  return res.json(property);
};

export const updateProperty = async (req, res) => {
  const { id } = req.params;
  const session = req.user;
  if (!session || (session.role !== "ADMIN" && session.role !== "STAFF")) {
    return res.status(403).json({ message: "Forbidden" });
  }

  const { address, city, state, zipCode, coeDate, areaOfHome, units, homeownerId, communityId } =
    req.body;

  // Scoped by company: without this, any id from another tenant was editable.
  const existing = await prisma.property.findFirst({
    where: { id, homeowner: { companyId: session.companyId } },
    select: { id: true, communityId: true, homeownerId: true, companyId: true },
  });
  if (!existing) {
    return res.status(404).json({ message: "Property not found" });
  }

  if (homeownerId && homeownerId !== existing.homeownerId) {
    if (!(await homeownerInCompany(homeownerId, session.companyId))) {
      return res.status(404).json({ message: "Homeowner not found" });
    }
    const free = await checkHomeownerFree(homeownerId, id);
    if (free.error) return res.status(400).json({ message: free.error });
  }

  if (communityId && communityId !== existing.communityId) {
    const community = await checkCommunity(communityId, existing.companyId ?? session.companyId, id);
    if (community.error) return res.status(400).json({ message: community.error });
  }

  const property = await prisma.property.update({
    where: { id },
    data: {
      address,
      city: city || null,
      state: state || null,
      zipCode: zipCode || null,
      areaOfHome: areaOfHome || null,
      units: parseUnits(units),
      coeDate: coeDate ? new Date(coeDate) : null,
      coverageTerm: coverageTermFor(coeDate),
      ...(homeownerId && { homeownerId }),
      ...(communityId && { communityId }),
    },
    include: {
      homeowner: { select: { name: true, email: true } },
      community: COMMUNITY_SELECT,
    },
  });

  return res.json(property);
};

export const deleteProperty = async (req, res) => {
  const { id } = req.params;
  const session = req.user;
  if (!session || (session.role !== "ADMIN" && session.role !== "STAFF")) {
    return res.status(403).json({ message: "Forbidden" });
  }

  const existing = await prisma.property.findFirst({
    where: { id, homeowner: { companyId: session.companyId } },
    select: { id: true },
  });
  if (!existing) {
    return res.status(404).json({ message: "Property not found" });
  }

  await prisma.property.delete({ where: { id } });

  return res.json({ message: "Property deleted" });
};


const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_NEW_HOMEOWNERS = 100;

/** Runs fn over items five at a time; one failure never stops the rest. */
async function inBatches(items, fn) {
  const results = [];
  for (let i = 0; i < items.length; i += 5) results.push(...(await Promise.allSettled(items.slice(i, i + 5).map(fn))));
  return results;
}

export const importProperties = async (req, res) => {
  const session = req.user;

  const { rows } = req.body;
  if (!Array.isArray(rows) || rows.length === 0) {
    return res.status(400).json({ message: "No rows to import." });
  }
  if (rows.length > 500) {
    return res.status(400).json({ message: "Please import at most 500 rows at a time." });
  }

  const companyId = session.companyId;

  const emails = [...new Set(rows.map((r) => String(r.homeownerEmail || "").trim().toLowerCase()).filter(Boolean))];
  const [homeowners, communities, taken] = await Promise.all([
    prisma.user.findMany({
      where: { companyId, role: "HOMEOWNER" },
      select: { id: true, email: true, properties: { select: { id: true } } },
    }),
    prisma.community.findMany({
      where: { companyId },
      select: { id: true, name: true, _count: { select: COUNTED_HOMES } },
    }),
    prisma.user.findMany({ where: { email: { in: emails, mode: "insensitive" } }, select: { email: true } }),
  ]);

  const takenEmails = new Set(taken.map((u) => u.email.toLowerCase()));
  const ownerByEmail = new Map(homeowners.map((h) => [h.email.toLowerCase(), h]));
  const communityByName = new Map(communities.map((c) => [c.name.toLowerCase(), c]));

  const roomLeft = new Map(
    communities.map((c) => [c.id, MAX_HOMES_PER_COMMUNITY - homeTotal(c._count)]),
  );
  const claimedOwners = new Set();

  const errors = [];
  const prepared = [];
  const newOwners = [];

  rows.forEach((row, index) => {
    const line = index + 2;
    const address = String(row.address || "").trim();
    const email = String(row.homeownerEmail || "").trim().toLowerCase();
    const communityName = String(row.community || "").trim();

    if (!address) {
      errors.push({ line, message: "Address is required." });
      return;
    }
    if (!email) {
      errors.push({ line, message: "A homeowner email is required." });
      return;
    }

    const owner = ownerByEmail.get(email);
    if (!owner && !EMAIL_RE.test(email)) {
      errors.push({ line, message: `${email} is not a valid email address.` });
      return;
    }
    if (!owner && takenEmails.has(email)) {
      errors.push({ line, message: `${email} is already used by another account.` });
      return;
    }
    const phone = owner ? null : toE164(row.homeownerPhone);
    if (phone === undefined) {
      errors.push({ line, message: PHONE_ERROR });
      return;
    }
    if (owner?.properties.length > 0) {
      errors.push({ line, message: `${email} already has a home registered.` });
      return;
    }
    if (claimedOwners.has(email)) {
      errors.push({ line, message: `${email} appears more than once in this file.` });
      return;
    }

    if (!communityName) {
      errors.push({ line, message: "A community is required." });
      return;
    }
    const community = communityByName.get(communityName.toLowerCase());
    if (!community) {
      errors.push({ line, message: `No community named "${communityName}".` });
      return;
    }
    if ((roomLeft.get(community.id) ?? 0) <= 0) {
      errors.push({
        line,
        message: `${community.name} would go over ${MAX_HOMES_PER_COMMUNITY} homes.`,
      });
      return;
    }

    claimedOwners.add(email);
    roomLeft.set(community.id, roomLeft.get(community.id) - 1);

    const coeDate = row.coeDate ? new Date(row.coeDate) : null;
    if (!owner) newOwners.push({ line, email, phone, name: String(row.homeownerName || "").trim() || email.split("@")[0] });
    prepared.push({
      email,
      address,
      city: String(row.city || "").trim() || null,
      state: String(row.state || "").trim() || null,
      zipCode: String(row.zipCode || "").trim() || null,
      units: parseUnits(row.units),
      coeDate: coeDate && !Number.isNaN(coeDate.getTime()) ? coeDate : null,
      coverageTerm: coverageTermFor(row.coeDate),
      homeownerId: owner?.id,
      communityId: community.id,
      companyId,
    });
  });

  if (newOwners.length > MAX_NEW_HOMEOWNERS) {
    return res.status(400).json({ message: `Please import at most ${MAX_NEW_HOMEOWNERS} new homeowners at a time.` });
  }
  if (errors.length > 0) {
    return res.status(400).json({
      message: `${errors.length} row${errors.length === 1 ? "" : "s"} could not be imported. Nothing was saved.`,
      errors: errors.slice(0, 50),
      totalRows: rows.length,
    });
  }

  await checkPlanRoom(companyId, "homes", prepared.length);
  const accounts = await inBatches(newOwners, ({ name, email, phone }) => createHomeownerAccount({ name, email, phone, companyId }));
  const idByEmail = new Map();
  accounts.forEach((r, i) => {
    if (r.status === "fulfilled") idByEmail.set(newOwners[i].email, r.value.id);
    else {
      console.error("[Properties] Homeowner not created on import:", r.reason?.message);
      errors.push({ line: newOwners[i].line, message: `Couldn't create an account for ${newOwners[i].email}.` });
    }
  });
  const data = prepared
    .map(({ email, homeownerId, ...home }) => ({ ...home, homeownerId: homeownerId || idByEmail.get(email) }))
    .filter((home) => home.homeownerId);
  const created = await prisma.property.createMany({ data });

  // After the homes are saved: the welcome email names the address.
  waitUntil(
    inBatches([...idByEmail.values()], (id) => sendHomeownerWelcome(companyId, id)).then((sent) => {
      const failed = sent.filter((r) => r.status === "rejected");
      if (failed.length) console.error(`[Properties] ${failed.length} welcome emails failed:`, failed[0].reason?.message);
    }),
  );

  return res.json({ created: created.count, invited: idByEmail.size, errors, totalRows: rows.length });
};
