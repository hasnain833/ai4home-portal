"use client";

import { useEffect, useState } from "react";
import { formatCredits } from "@/lib/utils";
import { ArrowUpCircle, Bot, Building2, CalendarPlus, CalendarRange, Cloud, Coins, FileText, FlaskConical, History, LifeBuoy, Loader2, MessageSquare, Newspaper, Receipt, ShieldCheck, SlidersHorizontal, ToggleRight, UserCog, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { pillButton, plainButton, tableHead } from "@/components/admin/companies/company-info";
import { api, errorMessage } from "@/lib/api";

interface Entry {
  id: string;
  companyName: string | null;
  actorEmail: string | null;
  action: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}
type HistoryPage = { page: number; more: boolean; entries: Entry[] };

const LABELS: Record<string, string> = {
  "company.credits_adjusted": "Credits changed",
  "company.trial_extended": "Trial extended",
  "company.limits_updated": "Limits changed",
  "company.plan_updated": "Plan changed",
  "company.setup_fee_updated": "Setup fee changed",
  "company.features_updated": "Features changed",
  "platform.ai_models_updated": "AI models changed",
  SUPPORT_LEAD_ACCESS: "Company leads opened for support",
};
const label = (action: string) => {
  const text = action.replace(/[._]/g, " ").toLowerCase();
  return LABELS[action] || text.charAt(0).toUpperCase() + text.slice(1);
};

const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}T/.test(value);
const words = (key: string) => key.replace(/Micros$/, "").replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " ").toLowerCase();
const LIMITS = new Set(["teamSeats", "kbDocuments", "nurturedLeads", "communities", "homes", "activeLeads", "campaigns", "csvImportRows"]);
function show(key: string, value: unknown): string {
  if (value === null || value === undefined) return LIMITS.has(key) ? "unlimited" : "none";
  if (typeof value === "boolean") return value ? "on" : "off";
  if (typeof value === "number" && key.endsWith("Micros")) return formatCredits(value);
  if (typeof value === "string") return isDate(value) ? new Date(value).toLocaleDateString() : value;
  if (typeof value !== "object") return String(value);
  const parts = Object.entries(value).map(([k, v]) => `${words(k)} ${show(k, v)}`);
  return parts.length ? parts.join(", ") : "none";
}
// Internal ids mean nothing to a reader.
const HIDDEN = new Set(["reference", "requestedMicros"]);
function details({ action, metadata }: Entry) {
  // The setup fee is stored in cents.
  const value = (k: string, v: unknown) => (action === "company.setup_fee_updated" && typeof v === "number" ? (v / 100).toLocaleString("en-US", { style: "currency", currency: "USD" }) : show(k, v));
  return Object.entries(metadata || {}).filter(([k]) => !HIDDEN.has(k)).map(([k, v]) => `${words(k)}: ${value(k, v)}`).join(" · ");
}

// First match wins.
const ICONS: [RegExp, LucideIcon][] = [
  [/support/i, LifeBuoy],
  [/credits/i, Coins],
  [/trial/i, CalendarPlus],
  [/limits/i, SlidersHorizontal],
  [/plan_updated/i, ArrowUpCircle],
  [/features|workspaces/i, ToggleRight],
  [/ai_models/i, Bot],
  [/prompt|help_agent|sales_coach/i, FlaskConical],
  [/salesforce/i, Cloud],
  [/calend/i, CalendarRange],
  [/setup_fee|invoic|pricing|enterprise/i, Receipt],
  [/super_staff|user_access/i, UserCog],
  [/sms|messaging/i, MessageSquare],
  [/privacy|verif/i, ShieldCheck],
  [/news|content/i, Newspaper],
  [/document/i, FileText],
  [/^company/i, Building2],
];
const iconFor = (action: string) => ICONS.find(([match]) => match.test(action))?.[1] || History;

function dayName(iso: string) {
  const date = new Date(iso);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return "Today";
  if (date.toDateString() === new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toDateString()) return "Yesterday";
  return date.toLocaleDateString("en-US", { month: "long", day: "numeric", ...(date.getFullYear() !== now.getFullYear() && { year: "numeric" }) });
}

/** Every company's changes, under one heading per day. */
function DayList({ entries, loading }: { entries: Entry[]; loading: boolean }) {
  if (!entries.length) {
    return <div className="py-12 text-center text-sm text-muted-foreground">{loading ? <Loader2 className="mx-auto h-5 w-5 animate-spin" /> : "No changes yet."}</div>;
  }
  const days: { name: string; entries: Entry[] }[] = [];
  for (const e of entries) {
    const name = dayName(e.createdAt);
    if (days.at(-1)?.name === name) days.at(-1)!.entries.push(e);
    else days.push({ name, entries: [e] });
  }
  return (
    <div className={`space-y-[22px] p-4 sm:p-[22px] ${loading ? "opacity-60" : ""}`}>
      {days.map((d) => (
        <section key={d.name}>
          <h2 className="mb-1.5 text-[11px] font-bold tracking-[.14em] text-[#00729e] uppercase dark:text-[#90e0ef]">{d.name}</h2>
          <ul className="divide-y">
            {d.entries.map((e) => {
              const Icon = iconFor(e.action);
              const about = details(e);
              return (
                <li key={e.id} className="flex items-start gap-3.5 py-3.5">
                  <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                    <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-x-4 gap-y-1.5 lg:flex-row lg:justify-between">
                    <div className="min-w-0 lg:flex-1">
                      <p className="wrap-break-word text-sm">
                        <span className="font-semibold">{label(e.action)}</span> <span className="text-muted-foreground">· {e.companyName || "Platform"}</span>
                      </p>
                      {about && <p className="mt-0.5 wrap-break-word text-[13px] text-muted-foreground">{about}</p>}
                    </div>
                    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 lg:block lg:max-w-60 lg:shrink-0 lg:text-right">
                      <time dateTime={e.createdAt} title={new Date(e.createdAt).toLocaleString()} className="text-[13px] font-semibold whitespace-nowrap">
                        {new Date(e.createdAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}
                      </time>
                      <p className="min-w-0 wrap-break-word text-[12.5px] text-muted-foreground">{e.actorEmail || "System"}</p>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** What the platform team changed, newest first: a list by day for every company, or a table on one company's page. Super Admin only. */
export function ChangeHistory({ companyId = "", group = "", showCompany = false }: { companyId?: string; group?: string; showCompany?: boolean }) {
  // The page number belongs to one filter, so a new filter starts at page 1.
  const filter = `${group}|${companyId}`;
  const [position, setPosition] = useState({ filter, page: 1 });
  const page = position.filter === filter ? position.page : 1;
  const [data, setData] = useState<HistoryPage | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on filter change
    setLoading(true);
    api.get<HistoryPage>(`/api/admin/history?${new URLSearchParams({ group, companyId, page: String(page) })}`)
      .then((next) => active && setData(next))
      .catch((e) => active && toast.error(errorMessage(e)))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [group, companyId, page]);

  const head = `h-12 ${tableHead}`;
  return (
    <>
      {showCompany ? (
        <DayList entries={data?.entries || []} loading={loading} />
      ) : (
        <div className={`overflow-x-auto ${loading && data ? "opacity-60" : ""}`}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className={`pl-6 ${head}`}>When</TableHead>
                <TableHead className={head}>Change</TableHead>
                <TableHead className={head}>By</TableHead>
                <TableHead className={`pr-6 ${head}`}>Details</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!data?.entries.length ? (
                <TableRow>
                  <TableCell colSpan={4} className="py-12 text-center text-muted-foreground">
                    {loading ? <Loader2 className="mx-auto h-5 w-5 animate-spin" /> : "No changes yet."}
                  </TableCell>
                </TableRow>
              ) : data.entries.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="whitespace-nowrap py-3.5 pl-6 text-[13px] text-muted-foreground">{new Date(e.createdAt).toLocaleString()}</TableCell>
                  <TableCell className="text-sm font-semibold">{label(e.action)}</TableCell>
                  <TableCell className="text-[13px] text-muted-foreground">{e.actorEmail || "System"}</TableCell>
                  <TableCell className="min-w-64 max-w-md whitespace-normal wrap-break-word pr-6 text-[13px] text-muted-foreground">{details(e) || "None"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {data && (page > 1 || data.more) && (
        <div className={`flex items-center gap-3 ${showCompany ? "justify-center px-4 pb-[22px]" : "justify-end border-t border-border px-6 py-3"}`}>
          <Button variant="outline" className={showCompany ? pillButton : plainButton} disabled={loading || page === 1} onClick={() => setPosition({ filter, page: page - 1 })}>Newer</Button>
          <span className="text-xs text-muted-foreground">Page {page}</span>
          <Button variant="outline" className={showCompany ? pillButton : plainButton} disabled={loading || !data.more} onClick={() => setPosition({ filter, page: page + 1 })}>Older</Button>
        </div>
      )}
    </>
  );
}
