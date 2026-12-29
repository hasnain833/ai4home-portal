"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import { useQuery } from "@/lib/use-query";
import { Skeleton } from "@/components/ui/skeleton";

type Range = "30d" | "12m";
type Rates = Record<string, number>;
type Row = { key: string; label: string; note: number | null; count: number; hours: number; value: number };
type Model = { rows: Row[]; totalHours: number; totalValue: number };

type WarrantySummary = {
  days: number;
  rates: Rates;
  counts: Record<
    | "issuesIn" | "afterHours" | "agentHandled" | "agentResolved" | "escalated" | "dispatched" | "reminders"
    | "visitsResolved" | "firstTimeFixes" | "subResolved" | "allResolved" | "nonEnglish" | "messages" | "communities",
    number
  >;
  model: Model;
  months: { name: string; agentResolved: number; escalated: number }[];
};

type SalesSummary = {
  days: number;
  rates: Rates;
  counts: Record<"leads" | "engaged" | "nurtured" | "followUps" | "crm" | "qualified" | "appointments" | "sales" | "stillNurturing", number>;
  model: Model & {
    grossProfit: number;
    staffValue: number;
    persistence: { agentAttempts: number; personAttempts: number; personFollowUps: number; personAppointments: number; personSales: number };
  };
};

// Colours read CSS variables; the fallbacks are the original colours, so a page that
// sets no variables looks exactly as before. Display only.
const C = {
  blue: "var(--hub-blue, #2f6fb3)",
  green: "var(--hub-green, #0f7b63)",
  gold: "var(--hub-gold, #a07726)",
  violet: "var(--hub-violet, #5b4cc4)",
  amber: "var(--hub-amber, #c99a3f)",
};

// The dashboards keep their own design; set on a wrapper, these swap only the colours
// to the portal scheme (ocean / cyan / navy). Display only.
export const HUB_COLORS = {
  "--hub-blue": "#00729e",
  "--hub-green": "#0f8a5f",
  "--hub-gold": "#a15c07",
  "--hub-violet": "#6d5bd0",
  "--hub-amber": "#00b4d8",
  "--hub-line": "#dbe8ef",
  "--hub-switch": "#e4eef3",
  "--hub-stage": "#00729e",
  "--hub-stage-dark": "#90e0ef",
  "--hub-stage-line": "#90e0ef",
  "--hub-total": "#0e2438",
  "--hub-band-blue": "#90e0ef",
  "--hub-band-green": "#a8e0c8",
  "--hub-band-gold": "#f3d9a4",
  "--hub-band-violet": "#c9c1f3",
  "--hub-check-line": "#90e0ef",
  "--hub-accent": "#00729e",
  "--hub-accent-track": "#e4eef3",
} as CSSProperties;

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const cents = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const whole = (n: number) => Math.round(n).toLocaleString("en-US");
const pct = (part: number, of: number) => (of > 0 ? `${Math.round((part / of) * 100)}%` : "–");
const perDay = (n: number, days: number) => {
  const v = n / days;
  return v > 0 && v < 0.1 ? v.toFixed(2) : v.toFixed(1);
};
const rangeLabel = (r: Range) => (r === "12m" ? "last 12 months" : "last 30 days");

const SHORT: Record<string, string> = {
  requests: "Requests", afterHours: "After hours", nonEnglish: "Non-English", agentResolved: "Agent resolved",
  escalated: "Escalated", dispatched: "Dispatched", reminders: "Reminders", firstFixes: "First-time fixes",
  subResolved: "Sub resolved", leads: "Leads received", engaged: "Engaged", followUps: "Follow-ups",
  crm: "Written to CRM", qualified: "Qualified", appointments: "Appointments", sales: "Sales closed",
};

function Panel({ title, children, className = "" }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`flex flex-col gap-4 rounded-2xl border border-[color:var(--hub-line,var(--border))] bg-card p-5 md:p-6 ${className}`}>
      {title && <h3 className="text-base font-bold">{title}</h3>}
      {children}
    </section>
  );
}

function Header({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0 flex-1">
        <h1 className="font-serif text-3xl font-bold leading-tight md:text-4xl">{title}</h1>
        <p className="mt-1.5 text-muted-foreground">{subtitle}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2.5 lg:justify-end">{children}</div>
    </div>
  );
}

function RangeSwitch({ range, onChange }: { range: Range; onChange: (r: Range) => void }) {
  return (
    <div role="group" aria-label="Period" className="flex gap-1 rounded-lg bg-[color:var(--hub-switch,var(--muted))] p-1">
      {(["30d", "12m"] as const).map((r) => (
        <button
          key={r}
          type="button"
          aria-pressed={range === r}
          onClick={() => onChange(r)}
          className={`min-h-9 rounded-md px-4 text-sm font-semibold ${range === r ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"}`}>
          {r === "30d" ? "30 days" : "12 months"}
        </button>
      ))}
    </div>
  );
}

type Node = { label: string; value: number; sub: string; left: number; top: number; width: number; color: string };

function Funnel({ stages, paths, nodes }: { stages: [string, number, number][]; paths: [string, string, number][]; nodes: Node[] }) {
  return (
    <div className="overflow-x-auto">
      <div className="flex min-w-[1060px] flex-col gap-3.5">
        <div className="relative h-[22px] text-[13px] font-semibold text-[color:var(--hub-stage,#8a6a2a)] dark:text-[color:var(--hub-stage-dark,#d4af6c)]">
          {stages.map(([label, left, width]) => (
            <div key={label} className="absolute top-0 border-t border-[color:var(--hub-stage-line,#d8c7a0)] pt-1.5" style={{ left: `${left}%`, width: `${width}%` }}>
              {label}
            </div>
          ))}
        </div>
        <div className="relative h-[320px]">
          <svg viewBox="0 0 1000 290" preserveAspectRatio="none" aria-hidden="true" className="absolute left-0 top-0 h-[290px] w-full">
            {paths.map(([d, stroke, w]) => (
              <path key={d} d={d} fill="none" style={{ stroke }} strokeWidth={w} vectorEffect="non-scaling-stroke" />
            ))}
          </svg>
          {/* Each card hangs below its band, so the band stays visible along the card's top. */}
          {nodes.map((n) => (
            <div
              key={n.label}
              className="absolute pb-1 pl-3 pr-2 pt-6.5"
              style={{ left: `${n.left}%`, top: n.top, width: `${n.width}%`, borderLeft: `4px solid ${n.color}` }}>
              <div className="text-[13px] font-medium">{n.label}</div>
              <div className="text-[34px] font-bold leading-tight">{whole(n.value)}</div>
              <div className="text-[13px] font-semibold">{n.sub}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Stats({ items }: { items: [string, string][] }) {
  return (
    <div className="flex flex-wrap items-end gap-x-12 gap-y-6 border-t border-border pt-5">
      {items.map(([label, value], i) => (
        <div key={label} className={i === 0 ? "flex-[2_1_260px]" : "flex-[1_1_140px]"}>
          <div className="text-[13px] text-muted-foreground">{label}</div>
          <div className={i === 0 ? "text-5xl font-bold leading-none tracking-tight md:text-6xl" : "text-[34px] font-bold"}>{value}</div>
        </div>
      ))}
    </div>
  );
}

function Bars({ rows, thick = false }: { rows: [string, number, string][]; thick?: boolean }) {
  const max = Math.max(1e-9, ...rows.map((r) => r[1]));
  if (!rows.length) return <p className="text-sm text-muted-foreground">Nothing yet in this period.</p>;
  return (
    <div className="flex flex-col gap-2.5">
      {rows.map(([label, v, shown]) => (
        <div key={label} className="grid grid-cols-[110px_1fr_64px] items-center gap-3 text-[13px]">
          <span>{label}</span>
          <div className={`rounded bg-muted ${thick ? "h-4" : "h-2.5"}`}>
            <div className={`rounded ${thick ? "h-4" : "h-2.5"}`} style={{ width: `${Math.max(1, (v / max) * 100)}%`, background: C.blue }} />
          </div>
          <span className="text-right font-bold">{shown}</span>
        </div>
      ))}
    </div>
  );
}

function Donut({ parts, center, label }: { parts: [string, number, string, string][]; center: string; label: string }) {
  const total = parts.reduce((n, p) => n + p[1], 0);
  const circ = 2 * Math.PI * 60;
  const first = total ? (parts[0][1] / total) * circ : 0;
  return (
    <div className="flex items-center gap-6">
      <div className="relative h-[150px] w-[150px] flex-none">
        <svg viewBox="0 0 160 160" role="img" aria-label={label} className="h-[150px] w-[150px] -rotate-90">
          <circle cx="80" cy="80" r="60" fill="none" style={{ stroke: total ? parts[1][2] : "var(--muted)" }} strokeWidth="24" />
          {total > 0 && <circle cx="80" cy="80" r="60" fill="none" style={{ stroke: parts[0][2] }} strokeWidth="24" strokeDasharray={`${first} ${circ}`} />}
        </svg>
        <div className="absolute inset-0 flex items-center justify-center text-2xl font-bold">{center}</div>
      </div>
      <div className="flex flex-col gap-3.5">
        {parts.map(([name, , color, shown]) => (
          <div key={name}>
            <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />
              {name}
            </div>
            <div className="text-2xl font-bold">{shown}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Tally({ title, model, days, base, shareKeys, shareLabel, totalLabel }: {
  title: string; model: Model; days: number; base: number; shareKeys: string[]; shareLabel: string; totalLabel: string;
}) {
  const cell = "px-3 py-2.5 border-b border-border/60";
  return (
    <div className="overflow-x-auto">
      <h3 className="mb-3 text-base font-bold">{title}</h3>
      <table className="w-full min-w-[760px] border-collapse text-sm">
        <thead>
          <tr className="text-right text-[13px] text-muted-foreground">
            {["Step", "Count", "Average per day", shareLabel, "Hours saved", "Value modeled"].map((h, i) => (
              <th key={h} className={`border-b border-border px-3 py-2.5 font-semibold ${i === 0 ? "text-left" : ""}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {model.rows.map((r) => (
            <tr key={r.key} className="text-right">
              <td className={`${cell} text-left`}>
                {r.label} {r.note && <sup className="text-muted-foreground">{r.note}</sup>}
              </td>
              <td className={cell}>{whole(r.count)}</td>
              <td className={cell}>{perDay(r.count, days)}</td>
              <td className={cell}>{shareKeys.includes(r.key) ? pct(r.count, base) : "–"}</td>
              <td className={cell}>{r.hours ? r.hours.toFixed(2) : "–"}</td>
              <td className={`${cell} font-bold`}>{r.value ? money(r.value) : "–"}</td>
            </tr>
          ))}
          <tr className="bg-[color:var(--hub-total,#0e1623)] text-right font-bold text-white">
            <td className="rounded-l-lg px-3 py-3.5 text-left">{totalLabel}</td>
            <td />
            <td />
            <td />
            <td className="px-3 py-3.5">{model.totalHours.toFixed(2)}</td>
            <td className="rounded-r-lg px-3 py-3.5">{money(model.totalValue)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function Notes({ items, footer }: { items: [string, string][]; footer: string }) {
  return (
    <>
      <ol className="list-decimal columns-1 gap-10 pl-5 text-[12.5px] leading-relaxed text-muted-foreground md:columns-2">
        {items.map(([lead, rest]) => (
          <li key={lead} className="mb-1 break-inside-avoid">
            <strong className="text-foreground">{lead}</strong> {rest}
          </li>
        ))}
      </ol>
      <p className="text-[12.5px] text-muted-foreground">{footer}</p>
    </>
  );
}

function Loading() {
  return (
    <div className="flex flex-col gap-6">
      <Skeleton className="h-[420px] rounded-2xl" />
      <div className="grid gap-5 md:grid-cols-3">
        <Skeleton className="h-52 rounded-2xl" />
        <Skeleton className="h-52 rounded-2xl" />
        <Skeleton className="h-52 rounded-2xl" />
      </div>
    </div>
  );
}

export function WarrantyHub() {
  const [range, setRange] = useState<Range>("30d");
  const { data, loading } = useQuery<WarrantySummary>(`/api/dashboard/summary?range=${range}`);

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6">
      <Header title="Dashboard" subtitle="Welcome back! Here's your warranty performance.">
        <RangeSwitch range={range} onChange={setRange} />
      </Header>
      {!data ? (loading ? <Loading /> : <p className="text-muted-foreground">The dashboard could not load. Try again in a moment.</p>) : <WarrantyBody data={data} range={range} />}
    </div>
  );
}

function WarrantyBody({ data, range }: { data: WarrantySummary; range: Range }) {
  const { counts: c, model, days, rates: r, months } = data;
  const sorted = (pick: (x: Row) => number, fmt: (n: number) => string) =>
    model.rows.filter((x) => pick(x) > 0 && x.key !== "subResolved").sort((a, b) => pick(b) - pick(a)).map((x) => [SHORT[x.key], pick(x), fmt(pick(x))] as [string, number, string]);
  const activity: [string, number, string][] = [
    ["Messages", c.messages / days, perDay(c.messages, days)] as [string, number, string],
    ...model.rows.filter((x) => x.count > 0).map((x) => [SHORT[x.key], x.count / days, perDay(x.count, days)] as [string, number, string]),
  ].filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]);
  const peak = Math.max(1, ...months.map((m) => m.agentResolved + m.escalated));
  const others = Math.max(0, c.allResolved - c.agentResolved);

  return (
    <>
      <section className="flex flex-col gap-6 rounded-2xl border border-border bg-card p-5 md:p-7">
        <h2 className="font-serif text-2xl font-bold md:text-[28px]">Warranty claims, {rangeLabel(range)}</h2>
        <Funnel
          stages={[["1. Agent", 0, 45], ["2. Subs", 48, 34], ["3. Resolved", 85, 15]]}
          paths={[
            ["M0 108 L235 108", "var(--hub-band-blue, #9dc0e8)", 16],
            ["M235 103 C258 103 258 16 280 16 L860 16 C880 16 880 103 900 103 L1000 103", "var(--hub-band-green, #9fd3c4)", 6],
            ["M235 113 C258 113 258 196 280 196 L495 196", "var(--hub-band-gold, #e8d3a6)", 12],
            ["M495 196 L860 196 C880 196 880 112 900 112 L1000 112", "var(--hub-band-violet, #c4bcf0)", 10],
          ]}
          nodes={[
            { label: "Issues in", value: c.issuesIn, sub: `${whole(c.afterHours)} after hours`, left: 0, top: 100, width: 11, color: C.blue },
            { label: "Agent handled", value: c.agentHandled, sub: pct(c.agentHandled, c.issuesIn), left: 11, top: 100, width: 11, color: C.blue },
            { label: "Agent resolved", value: c.agentResolved, sub: pct(c.agentResolved, c.issuesIn), left: 28, top: 13, width: 30, color: C.green },
            { label: "Escalated with proper diagnosis", value: c.escalated, sub: pct(c.escalated, c.issuesIn), left: 28, top: 190, width: 21.5, color: C.gold },
            { label: "Dispatched", value: c.dispatched, sub: pct(c.dispatched, c.issuesIn), left: 49.5, top: 190, width: 10, color: C.violet },
            { label: "Reminders", value: c.reminders, sub: "sent", left: 59.5, top: 190, width: 10, color: C.violet },
            { label: "First-time fixes", value: c.firstTimeFixes, sub: `${pct(c.firstTimeFixes, c.visitsResolved)} of visits`, left: 69.5, top: 190, width: 10, color: C.violet },
            { label: "Sub resolved", value: c.subResolved, sub: pct(c.subResolved, c.issuesIn), left: 79.5, top: 190, width: 10, color: C.violet },
            { label: "All resolved", value: c.allResolved, sub: pct(c.allResolved, c.issuesIn), left: 90, top: 100, width: 10, color: C.green },
          ]}
        />
        <Stats
          items={[
            ["Savings modeled", money(model.totalValue)],
            ["Staff hours saved", model.totalHours.toFixed(1)],
            ["Claims resolved", pct(c.allResolved, c.issuesIn)],
            ["Active communities", whole(c.communities)],
          ]}
        />
      </section>

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        <Panel title="Who resolved it">
          <Donut
            label={`Agent ${pct(c.agentResolved, c.allResolved)}, subs ${pct(others, c.allResolved)}`}
            center={whole(c.allResolved)}
            parts={[
              ["Agent", c.agentResolved, C.green, pct(c.agentResolved, c.allResolved)],
              ["Subs", others, C.violet, pct(others, c.allResolved)],
            ]}
          />
        </Panel>
        <Panel title="Staff hours saved">
          <Bars thick rows={sorted((x) => x.hours, (n) => n.toFixed(1))} />
        </Panel>
        <Panel title="Average activity per day">
          <Bars rows={activity} />
        </Panel>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Savings modeled by step">
          <Bars thick rows={sorted((x) => x.value, money)} />
        </Panel>
        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-bold">Total tickets by month</h3>
            <div className="flex gap-4 text-[13px] text-muted-foreground">
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: C.green }} />Agent resolved</span>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: C.amber }} />Escalated</span>
            </div>
          </div>
          <div className="flex h-[200px] items-end gap-2 pt-2">
            {months.map((m) => (
              <div key={m.name} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                <span className="text-[11px] font-semibold">{m.agentResolved + m.escalated}</span>
                <div className="flex w-full max-w-[34px] flex-col">
                  <div className="rounded-t-[3px]" style={{ height: (m.agentResolved / peak) * 150, background: C.green }} />
                  <div style={{ height: (m.escalated / peak) * 150, background: C.amber }} />
                </div>
                <span className="text-xs text-muted-foreground">{m.name}</span>
              </div>
            ))}
          </div>
        </Panel>
      </div>

      <Panel>
        <Tally
          title={`The tally, ${rangeLabel(range)}`}
          model={model}
          days={days}
          base={c.issuesIn}
          shareKeys={["requests", "afterHours", "nonEnglish", "agentResolved", "escalated", "dispatched", "firstFixes", "subResolved"]}
          shareLabel="Share of requests"
          totalLabel="Total"
        />
        <Notes
          items={[
            [`Requests handled, ${cents(r.requestValue)} each.`, "Covers research and lookup on a share of requests, plus courtesy giveaways avoided."],
            [`After-hours requests, ${cents(r.afterHoursValue)} each.`, "After hours means outside 9 am to 5 pm or on a weekend, in your time zone."],
            [`Non-English contacts, ${cents(r.nonEnglishValue)} each.`, "The agent records the homeowner's language when it files the claim. No value is claimed for other messages."],
            [`Resolved by agent, ${cents(r.agentResolvedHours * r.hourlyRate)} each.`, `${r.agentResolvedHours} hours at ${cents(r.hourlyRate)} an hour.`],
            [`Escalated with proper diagnosis, ${cents(r.escalatedHours * r.hourlyRate + r.wastedTripShare * r.truckRoll)} each.`, `The agent writes the ticket: ${r.escalatedHours} hours at ${cents(r.hourlyRate)} an hour. The right trade is sent with the right part, avoiding a wasted trip on ${Math.round(r.wastedTripShare * 100)}% of dispatches at ${money(r.truckRoll)} per truck roll.`],
            ["Dispatched and resolved by subs.", "Savings are counted once, in notes 5 and 8. Resolved by subs counts tickets a trade marked as done."],
            [`Reminders, ${cents(r.reminderHours * r.hourlyRate)} each.`, `${r.reminderHours} hours at ${cents(r.hourlyRate)} an hour. Only reminders actually sent are counted.`],
            [`First-time trade fixes, ${cents(r.firstFixValue)} each.`, "Counted only when a ticket is resolved after one completed visit. Avoids a return trip and a repeat contact from the homeowner."],
          ]}
          footer="Savings are modeled, not guaranteed. Default hours and labor rates come from the AI4HB Builder Success Metric workbook, other rates from the AI4HB Financial Case v2.0. AI4HB can set rates that fit your business on request."
        />
      </Panel>
    </>
  );
}

export function SalesHub({ controls, children }: { controls: ReactNode; children?: ReactNode }) {
  const [range, setRange] = useState<Range>("30d");
  const { data, loading } = useQuery<SalesSummary>(children ? null : `/api/sales/dashboard/summary?range=${range}`);

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6">
      <Header title="Sales Hub Dashboard" subtitle="Manage, nurture, and automate outreach to your homebuilder prospects.">
        {controls}
        {!children && <RangeSwitch range={range} onChange={setRange} />}
      </Header>
      {children ?? (!data ? (loading ? <Loading /> : <p className="text-muted-foreground">The dashboard could not load. Try again in a moment.</p>) : <SalesBody data={data} range={range} />)}
    </div>
  );
}

function SalesBody({ data, range }: { data: SalesSummary; range: Range }) {
  const { counts: c, model, days, rates: r } = data;
  const p = model.persistence;
  const by = Object.fromEntries(model.rows.map((x) => [x.key, x]));
  const months = days / 30.4;
  const fte = model.totalHours / (r.fteHours * months);
  const activity = model.rows
    .filter((x) => x.count > 0)
    .map((x) => [SHORT[x.key], x.count / days, perDay(x.count, days)] as [string, number, string])
    .sort((a, b) => b[1] - a[1]);
  const big = (n: number) => (n >= 1000 ? `$${Math.round(n / 1000)}K` : money(n));
  const one = (n: number) => (Number.isInteger(n) ? whole(n) : n.toFixed(1));

  return (
    <>
      <section className="flex flex-col gap-6 rounded-2xl border border-border bg-card p-5 md:p-7">
        <h2 className="font-serif text-2xl font-bold md:text-[28px]">Sales leads, {rangeLabel(range)}</h2>
        <Funnel
          stages={[["1. Engage", 0, 24], ["2. Nurture", 26, 25], ["3. Convert", 54, 46]]}
          paths={[
            ["M0 108 L260 108", "var(--hub-band-blue, #9dc0e8)", 16],
            ["M260 108 L490 108", "var(--hub-band-violet, #c4bcf0)", 16],
            ["M490 103 C515 103 515 16 545 16 L1000 16", "var(--hub-band-green, #9fd3c4)", 6],
            ["M490 112 C515 112 515 196 545 196 L1000 196", "var(--hub-band-violet, #c4bcf0)", 12],
          ]}
          nodes={[
            { label: "Leads received", value: c.leads, sub: c.leads ? "100%" : "–", left: 0, top: 100, width: 13, color: C.blue },
            { label: "Engaged", value: c.engaged, sub: pct(c.engaged, c.leads), left: 13, top: 100, width: 13, color: C.blue },
            { label: "Nurtured", value: c.nurtured, sub: `${whole(c.followUps)} follow-ups`, left: 26, top: 100, width: 12.5, color: C.violet },
            { label: "Written to CRM", value: c.crm, sub: pct(c.crm, c.leads), left: 38.5, top: 100, width: 12, color: C.violet },
            { label: "Qualified", value: c.qualified, sub: pct(c.qualified, c.leads), left: 55, top: 13, width: 15, color: C.green },
            { label: "Appointments", value: c.appointments, sub: `${pct(c.appointments, c.qualified)} of qualified`, left: 70, top: 13, width: 15, color: C.green },
            { label: "Sales closed", value: c.sales, sub: `${pct(c.sales, c.appointments)} of appointments`, left: 85, top: 13, width: 15, color: C.green },
            { label: "Still being nurtured", value: c.stillNurturing, sub: pct(c.stillNurturing, c.leads), left: 55, top: 190, width: 20, color: C.violet },
          ]}
        />
        <Stats
          items={[
            ["Value modeled", money(model.totalValue)],
            ["Gross profit on sales", money(model.grossProfit)],
            ["Staff cost saved", money(model.staffValue)],
            ["Staff hours saved", whole(model.totalHours)],
          ]}
        />
      </section>

      <Panel title="What this work would cost with a person">
        <div className="flex flex-wrap items-start gap-x-5 gap-y-3">
          {([
            [whole(by.engaged.hours), "hours to engage, qualify, enter in CRM"],
            "+",
            [whole(by.followUps.hours), `hours for ${one(p.agentAttempts)} follow-ups a lead`],
            "+",
            [whole(by.appointments.hours), "hours booking"],
            "=",
            [whole(model.totalHours), "staff hours"],
            "×",
            [money(r.hourlyRate), "an hour"],
            "=",
            [money(model.staffValue), "staff cost saved"],
          ] as ([string, string] | string)[]).map((x, i) =>
            typeof x === "string" ? (
              <div key={i} className="pt-1.5 text-2xl text-muted-foreground">{x}</div>
            ) : (
              <div key={i}>
                <div className={`text-[34px] font-bold ${i === 10 ? "text-[color:var(--hub-green,#0f7b63)]" : ""}`}>{x[0]}</div>
                <div className="max-w-[170px] text-[13px] text-muted-foreground">{x[1]}</div>
              </div>
            ),
          )}
        </div>
        <p className="text-sm">
          That is the work of <strong>{fte.toFixed(1)} full-time salespeople</strong> <sup className="text-muted-foreground">7</sup>
        </p>
      </Panel>

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        <Panel title="Persistence books more">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="text-[13px] text-muted-foreground">
                <th className="border-b border-border py-1.5 text-left font-semibold"><span className="sr-only">Measure</span></th>
                <th className="border-b border-border py-1.5 text-right font-semibold">Salesperson</th>
                <th className="border-b border-border py-1.5 text-right font-semibold">AI4HB Agent</th>
              </tr>
            </thead>
            <tbody>
              {([
                ["Attempts per lead", one(p.personAttempts), one(p.agentAttempts)],
                ["Follow-ups", whole(p.personFollowUps), whole(c.followUps)],
                ["Leads to appointments", pct(p.personAppointments, c.leads), pct(c.appointments, c.leads)],
                ["Appointments", one(p.personAppointments), whole(c.appointments)],
                ["Sales", one(p.personSales), whole(c.sales)],
              ] as const).map(([label, person, agent]) => (
                <tr key={label}>
                  <td className="border-b border-border/60 py-2">{label}</td>
                  <td className="border-b border-border/60 py-2 text-right">{person}</td>
                  <td className="border-b border-border/60 py-2 text-right font-bold">{agent}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-muted-foreground">Salesperson results are an estimate <sup>8</sup></p>
        </Panel>
        <Panel title="Where the value comes from">
          <Donut
            label={`Gross profit on sales ${money(model.grossProfit)}, staff cost saved ${money(model.staffValue)}`}
            center={big(model.totalValue)}
            parts={[
              ["Gross profit on sales", model.grossProfit, C.green, money(model.grossProfit)],
              ["Staff cost saved", model.staffValue, C.violet, money(model.staffValue)],
            ]}
          />
        </Panel>
        <Panel title="Average activity per day">
          <Bars rows={activity} />
        </Panel>
      </div>

      <Panel>
        <Tally
          title={`The tally, ${rangeLabel(range)}`}
          model={model}
          days={days}
          base={c.leads}
          shareKeys={["leads", "engaged", "crm", "qualified", "appointments", "sales"]}
          shareLabel="Share of leads"
          totalLabel="Total value modeled"
        />
        <Notes
          items={[
            [`Engaged, ${cents(r.engageHours * r.hourlyRate)} per lead.`, `A salesperson takes ${r.engageHours} hours to engage a lead, qualify it and enter it in the CRM, at ${cents(r.hourlyRate)} an hour.`],
            [`Nurture, ${cents(r.followUpHours * r.hourlyRate)} per follow-up.`, `Done by a person, each follow-up is a ${Math.round(r.followUpHours * 60)}-minute call at ${cents(r.hourlyRate)} an hour. Only messages actually sent to leads are counted.`],
            ["Written to the CRM.", "Counted in note 1."],
            ["Qualified.", "Leads marked Qualified, Appointment Set or Closed Won. The time is counted in note 1."],
            [`Appointments booked, ${cents(r.appointmentHours * r.hourlyRate)} each.`, `${r.appointmentHours} hours of booking time at ${cents(r.hourlyRate)} an hour.`],
            [`Sales closed, ${money(r.grossProfit)} each.`, "Gross profit per home, for leads from this period marked Closed Won."],
            ["Full-time salespeople.", `Based on ${whole(r.fteHours)} working hours a month.`],
            ["Salesperson estimate.", `A salesperson makes ${one(r.personAttempts)} attempts per lead. The estimate assumes appointments fall in proportion to attempts, with the same close rate.`],
          ]}
          footer="Value is modeled, not guaranteed. The default rate and booking time come from the AI4HB Builder Success Metric workbook, and the gross profit from the AI4HB Financial Case v2.0. AI4HB can set rates that fit your business on request."
        />
      </Panel>
    </>
  );
}
