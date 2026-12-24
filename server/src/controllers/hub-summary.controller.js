import prisma from "../lib/prisma.js";
import { LEAD_STATUS } from "../lib/lead-statuses.js";

const AUTO_RESOLVED_TYPE = "AI Chat — Resolved in chat";
const DEFAULT_TZ = "America/New_York";

// Defaults from the AI4HB Builder Success Metric workbook and Financial Case v2.0.
export const DEFAULT_RATES = {
  warranty: {
    hourlyRate: 45,
    requestValue: 14.44,
    afterHoursValue: 60.1,
    nonEnglishValue: 14.19,
    agentResolvedHours: 0.25,
    escalatedHours: 0.4,
    wastedTripShare: 0.2,
    truckRoll: 470,
    reminderHours: 0.1,
    firstFixValue: 75.94,
  },
  sales: {
    hourlyRate: 55,
    engageHours: 1,
    followUpHours: 0.1,
    appointmentHours: 0.75,
    grossProfit: 100000,
    fteHours: 173,
    personAttempts: 2,
  },
};

// Built-in defaults, then the Super Admin's platform rates, then a company's own override.
const PLATFORM_KEY = "hubRates:platform";
const ratesKey = (companyId) => `hubRates:${companyId}`;
const readSetting = async (key) => (await prisma.platformSetting.findUnique({ where: { key } }))?.value || {};

async function platformRates() {
  const p = await readSetting(PLATFORM_KEY);
  return { warranty: { ...DEFAULT_RATES.warranty, ...p.warranty }, sales: { ...DEFAULT_RATES.sales, ...p.sales } };
}

async function loadRates(companyId, hub) {
  const [base, own] = await Promise.all([platformRates(), readSetting(ratesKey(companyId))]);
  return { ...base[hub], ...(own[hub] || {}) };
}

function rangeOf(query) {
  const year = query.range === "12m";
  const since = new Date();
  if (year) since.setMonth(since.getMonth() - 12);
  else since.setDate(since.getDate() - 30);
  return { range: year ? "12m" : "30d", since, days: Math.max(1, Math.round((Date.now() - since) / 86400000)) };
}

// Outside 9 am to 5 pm, or on a weekend, in the builder's time zone.
export function isAfterHours(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "numeric", hourCycle: "h23" }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === "hour").value);
  const day = parts.find((p) => p.type === "weekday").value;
  return day === "Sat" || day === "Sun" || hour < 9 || hour >= 17;
}

const languageOf = (info) => {
  try {
    return JSON.parse(info || "{}").language || null;
  } catch {
    return null;
  }
};

const row = (key, label, note, count, hours, value) => ({ key, label, note, count, hours, value });

export function warrantyModel(c, r) {
  const escalatedValue = r.escalatedHours * r.hourlyRate + r.wastedTripShare * r.truckRoll;
  const rows = [
    row("requests", "Requests handled", 1, c.issuesIn, 0, c.issuesIn * r.requestValue),
    row("afterHours", "After-hours requests", 2, c.afterHours, 0, c.afterHours * r.afterHoursValue),
    row("nonEnglish", "Non-English contacts", 3, c.nonEnglish, 0, c.nonEnglish * r.nonEnglishValue),
    row("agentResolved", "Resolved by agent", 4, c.agentResolved, c.agentResolved * r.agentResolvedHours, c.agentResolved * r.agentResolvedHours * r.hourlyRate),
    row("escalated", "Escalated with proper diagnosis", 5, c.escalated, c.escalated * r.escalatedHours, c.escalated * escalatedValue),
    row("dispatched", "Dispatched to subs", 6, c.dispatched, 0, 0),
    row("reminders", "Reminders sent", 7, c.reminders, c.reminders * r.reminderHours, c.reminders * r.reminderHours * r.hourlyRate),
    row("firstFixes", "First-time trade fixes", 8, c.firstTimeFixes, 0, c.firstTimeFixes * r.firstFixValue),
    row("subResolved", "Resolved by subs", 6, c.subResolved, 0, 0),
  ];
  return { rows, totalHours: rows.reduce((n, x) => n + x.hours, 0), totalValue: rows.reduce((n, x) => n + x.value, 0) };
}

export function salesModel(c, r) {
  const rows = [
    row("leads", "Leads received", null, c.leads, 0, 0),
    row("engaged", "Engaged", 1, c.engaged, c.engaged * r.engageHours, c.engaged * r.engageHours * r.hourlyRate),
    row("followUps", "Nurture follow-ups", 2, c.followUps, c.followUps * r.followUpHours, c.followUps * r.followUpHours * r.hourlyRate),
    row("crm", "Written to the CRM", 3, c.crm, 0, 0),
    row("qualified", "Qualified", 4, c.qualified, 0, 0),
    row("appointments", "Appointments booked", 5, c.appointments, c.appointments * r.appointmentHours, c.appointments * r.appointmentHours * r.hourlyRate),
    row("sales", "Sales closed", 6, c.sales, 0, c.sales * r.grossProfit),
  ];
  const totalHours = rows.reduce((n, x) => n + x.hours, 0);
  const totalValue = rows.reduce((n, x) => n + x.value, 0);
  const grossProfit = c.sales * r.grossProfit;
  const agentAttempts = c.leads ? c.followUps / c.leads : 0;
  // Appointments are assumed to fall in proportion to attempts.
  const ratio = agentAttempts ? Math.min(1, r.personAttempts / agentAttempts) : 0;
  return {
    rows,
    totalHours,
    totalValue,
    grossProfit,
    staffValue: totalValue - grossProfit,
    persistence: { agentAttempts, personAttempts: r.personAttempts, personFollowUps: c.leads * r.personAttempts, personAppointments: c.appointments * ratio, personSales: c.sales * ratio },
  };
}

export const getWarrantySummary = async (req, res) => {
  try {
    const { companyId } = req.user;
    const { range, since, days } = rangeOf(req.query);
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    monthStart.setMonth(monthStart.getMonth() - 11);
    const from = since < monthStart ? since : monthStart;

    // ponytail: a year of tickets scanned in memory; move to SQL counts if a builder passes ~50k a year.
    const [company, tickets, messages, communities, rates] = await Promise.all([
      prisma.company.findUnique({ where: { id: companyId }, select: { quietHoursTimezone: true } }),
      prisma.ticket.findMany({
        where: { companyId, createdAt: { gte: from } },
        select: {
          createdAt: true, ticketType: true, status: true, workDoneAt: true, extractedInfo: true, reminderCount: true,
          appointments: { select: { status: true, remindersSent: true } },
        },
      }),
      prisma.warrantyConversation.aggregate({ where: { companyId, createdAt: { gte: since } }, _sum: { turnCount: true } }),
      prisma.community.count({ where: { companyId } }),
      loadRates(companyId, "warranty"),
    ]);

    const tz = company?.quietHoursTimezone || DEFAULT_TZ;
    const inRange = tickets.filter((t) => t.createdAt >= since);
    const count = (fn) => inRange.filter(fn).length;
    const auto = (t) => t.ticketType === AUTO_RESOLVED_TYPE;
    const agent = (t) => t.ticketType?.startsWith("AI Chat");
    const visits = (t) => t.appointments.filter((a) => a.status !== "CANCELLED");

    const counts = {
      issuesIn: inRange.length,
      afterHours: count((t) => isAfterHours(t.createdAt, tz)),
      agentHandled: count(agent),
      agentResolved: count(auto),
      escalated: count((t) => agent(t) && !auto(t)),
      dispatched: count((t) => !auto(t) && t.status !== "OPEN"),
      reminders: inRange.reduce((n, t) => n + t.reminderCount + t.appointments.reduce((m, a) => m + a.remindersSent.length, 0), 0),
      visitsResolved: count((t) => t.status === "RESOLVED" && t.appointments.some((a) => a.status === "COMPLETED")),
      firstTimeFixes: count((t) => t.status === "RESOLVED" && visits(t).length === 1 && visits(t)[0].status === "COMPLETED"),
      subResolved: count((t) => t.workDoneAt),
      allResolved: count((t) => t.status === "RESOLVED"),
      nonEnglish: count((t) => {
        const lang = languageOf(t.extractedInfo);
        return lang && !lang.toLowerCase().startsWith("en");
      }),
      messages: messages._sum.turnCount || 0,
      communities,
    };

    const months = Array.from({ length: 12 }, (_, i) => {
      const start = new Date(monthStart);
      start.setMonth(start.getMonth() + i);
      const end = new Date(start);
      end.setMonth(end.getMonth() + 1);
      const inMonth = tickets.filter((t) => t.createdAt >= start && t.createdAt < end);
      const agentResolved = inMonth.filter(auto).length;
      return { name: start.toLocaleString("en-US", { month: "short" }), agentResolved, escalated: inMonth.length - agentResolved };
    });

    res.json({ range, days, timeZone: tz, rates, counts, model: warrantyModel(counts, rates), months });
  } catch (err) {
    console.error("[Hub Summary] Warranty failed:", err);
    res.status(500).json({ message: "Could not load the dashboard." });
  }
};

export const getSalesSummary = async (req, res) => {
  try {
    const { companyId } = req.user;
    const { range, since, days } = rangeOf(req.query);
    const created = { gte: since };

    const [leads, followUps, appointments, rates] = await Promise.all([
      prisma.lead.findMany({
        where: { companyId, createdAt: created },
        select: {
          status: true, externalId: true,
          _count: { select: { campaignEnrollments: true, schedulingConversations: true } },
        },
      }),
      prisma.messageUsage.count({ where: { companyId, leadId: { not: null }, outcome: "sent", createdAt: created } }),
      prisma.salesAppointment.count({ where: { lead: { companyId }, createdAt: created } }),
      loadRates(companyId, "sales"),
    ]);

    const count = (fn) => leads.filter(fn).length;
    const qualified = [LEAD_STATUS.QUALIFIED, LEAD_STATUS.APPOINTMENT_SET, LEAD_STATUS.CLOSED_WON];
    const open = [LEAD_STATUS.NEW, LEAD_STATUS.NURTURING, LEAD_STATUS.ENGAGED];
    const counts = {
      leads: leads.length,
      engaged: count((l) => l.status !== LEAD_STATUS.NEW || l._count.campaignEnrollments || l._count.schedulingConversations),
      nurtured: count((l) => l._count.campaignEnrollments),
      followUps,
      crm: count((l) => l.externalId),
      qualified: count((l) => qualified.includes(l.status)),
      appointments,
      sales: count((l) => l.status === LEAD_STATUS.CLOSED_WON),
      stillNurturing: count((l) => open.includes(l.status)),
    };

    res.json({ range, days, rates, counts, model: salesModel(counts, rates) });
  } catch (err) {
    console.error("[Hub Summary] Sales failed:", err);
    res.status(500).json({ message: "Could not load the dashboard." });
  }
};

// Keeps only valid rates that differ from the base, so a company follows later platform changes.
export function cleanRates(input, base) {
  const out = {};
  for (const hub of Object.keys(DEFAULT_RATES)) {
    out[hub] = {};
    for (const key of Object.keys(DEFAULT_RATES[hub])) {
      const raw = input?.[hub]?.[key];
      if (raw === undefined || raw === "") continue;
      const n = Number(raw);
      const max = key.endsWith("Share") ? 1 : 10_000_000;
      if (!Number.isFinite(n) || n < 0 || n > max) return { error: `Check the value for ${key}.` };
      if (n !== base[hub][key]) out[hub][key] = n;
    }
  }
  return { rates: out };
}

const saveSetting = (key, value) => prisma.platformSetting.upsert({ where: { key }, create: { key, value }, update: { value } });

export const getPlatformRates = async (req, res) => {
  res.json({ rates: await platformRates(), base: DEFAULT_RATES });
};

export const setPlatformRates = async (req, res) => {
  const { rates, error } = cleanRates(req.body?.rates, DEFAULT_RATES);
  if (error) return res.status(400).json({ message: error });
  await saveSetting(PLATFORM_KEY, rates);
  res.json({ rates: await platformRates(), base: DEFAULT_RATES });
};

async function companyRates(companyId) {
  const [base, own] = await Promise.all([platformRates(), readSetting(ratesKey(companyId))]);
  const merge = (hub) => ({ ...base[hub], ...(own[hub] || {}) });
  const changed = (hub) => Object.keys(own[hub] || {}).length > 0;
  return { rates: { warranty: merge("warranty"), sales: merge("sales") }, base, overridden: { warranty: changed("warranty"), sales: changed("sales") } };
}

export const getCompanyRates = async (req, res) => {
  res.json(await companyRates(req.params.companyId));
};

export const setCompanyRates = async (req, res) => {
  const { rates, error } = cleanRates(req.body?.rates, await platformRates());
  if (error) return res.status(400).json({ message: error });
  await saveSetting(ratesKey(req.params.companyId), rates);
  res.json(await companyRates(req.params.companyId));
};
