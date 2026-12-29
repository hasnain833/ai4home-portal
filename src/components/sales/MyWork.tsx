"use client";

// "My work" on the sales dashboard: the signed-in team member's own leads and appointments.
// Reads GET /api/sales/dashboard/mine.
import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { ArrowRight, CalendarClock, CalendarDays, ChevronRight, Inbox, MessageCircleReply, UserPlus, UserRound, Users, type LucideIcon } from "lucide-react";

interface MyLead {
  id: string;
  firstName: string;
  lastName: string;
  status: string;
  createdAt: string;
}

interface MyAppointment {
  id: string;
  time: string;
  title: string;
  lead: { id: string; firstName: string; lastName: string } | null;
}

interface MyWorkData {
  openLeads: number;
  newLeads: number;
  engagedLeads: number;
  todayCount: number;
  leads: MyLead[];
  appointments: MyAppointment[];
}

// Design (Staff 01). Display only.
const card = "rounded-[20px] border border-[#dbe8ef] bg-card shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)] dark:border-white/10";
const TONE: Record<"info" | "warn" | "vio" | "ok", string> = {
  info: "bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]",
  warn: "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-500/15 dark:text-amber-300",
  vio: "bg-[#efecfc] text-[#6d5bd0] dark:bg-violet-500/15 dark:text-violet-300",
  ok: "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-500/15 dark:text-emerald-300",
};
const tile = "flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl";
const pillLink = "inline-flex items-center gap-1.5 rounded-full border border-[#dbe8ef] bg-card px-3 py-[5px] text-[12px] font-semibold text-[#00729e] hover:bg-[#f7fbfd] dark:border-white/10 dark:text-[#90e0ef] dark:hover:bg-white/5";
const DAY_MS = 86_400_000;

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

function when(iso: string, now: Date) {
  const d = new Date(iso);
  const t = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (sameDay(d, now)) return `Today, ${t}`;
  if (sameDay(d, new Date(now.getTime() + DAY_MS))) return `Tomorrow, ${t}`;
  return `${d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}, ${t}`;
}

// Display only: the small date tile beside an appointment and the age of a lead.
function dayTile(iso: string, now: Date) {
  const d = new Date(iso);
  return { top: sameDay(d, now) ? "Today" : d.toLocaleDateString("en-US", { weekday: "short" }), day: d.getDate(), today: sameDay(d, now) };
}
function age(iso: string, now: Date) {
  const d = new Date(iso);
  if (sameDay(d, now)) return "Today";
  if (sameDay(d, new Date(now.getTime() - DAY_MS))) return "Yesterday";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function MyWork() {
  const [data, setData] = useState<MyWorkData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api
      .get<MyWorkData>(`/api/sales/dashboard/mine?from=${encodeURIComponent(new Date(new Date().setHours(0, 0, 0, 0)).toISOString())}`)
      .then(setData)
      .catch(() => setFailed(true));
  }, []);

  if (failed)
    return (
      <p role="alert" className="rounded-[20px] border border-[#dbe8ef] bg-card p-5 text-sm text-[#7890a3] dark:border-white/10">
        Could not load your work. Refresh the page to try again.
      </p>
    );
  const now = new Date();

  const stats: { label: string; value: number; highlight?: boolean; icon: LucideIcon; tone: keyof typeof TONE; sub?: string }[] | null = data && [
    { label: "My open leads", value: data.openLeads, icon: Users, tone: "info", sub: "Assigned to you" },
    { label: "Replied, waiting on you", value: data.engagedLeads, highlight: data.engagedLeads > 0, icon: MessageCircleReply, tone: "warn", sub: "Reply first" },
    { label: "New, not contacted yet", value: data.newLeads, icon: UserPlus, tone: "vio" },
    { label: "My appointments today", value: data.todayCount, icon: CalendarClock, tone: "ok" },
  ];

  return (
    <section aria-labelledby="my-work" className="space-y-4">
      <h2 id="my-work" className="text-[20px] font-bold tracking-tight text-foreground">My work</h2>

      <div className="grid gap-3 grid-cols-2 md:gap-[22px] lg:grid-cols-4">
        {!stats
          ? [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[100px] rounded-[20px]" />)
          : stats.map((s) => (
              <Link key={s.label} href="/sales/leads" className={cn(card, "flex items-center gap-3 p-4 transition-shadow hover:shadow-[0_1px_2px_rgba(14,36,56,.06),0_10px_24px_-12px_rgba(14,36,56,.22)] md:p-[22px]")}>
                <span className={cn(tile, TONE[s.tone])}>
                  <s.icon className="h-[18px] w-[18px]" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[12.5px] text-[#7890a3]">{s.label}</span>
                  <span className={cn("block text-[24px] leading-[1.1] font-bold tabular-nums", s.highlight ? "text-[#00729e] dark:text-[#90e0ef]" : "text-foreground")}>
                    {s.value}
                  </span>
                  {s.sub && <span className="block text-[11.5px] text-[#7890a3]">{s.sub}</span>}
                </span>
              </Link>
            ))}
      </div>

      <div className="grid gap-[22px] xl:grid-cols-5">
        <div className={cn(card, "xl:col-span-3")}>
          <div className="flex flex-wrap items-start gap-3 px-5 pt-5 pb-2 md:px-[22px] md:pt-[22px]">
            <span className={cn(tile, TONE.info)}>
              <Inbox className="h-[18px] w-[18px]" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-[18px] leading-[1.1] font-bold tracking-tight text-foreground">Leads to follow up</h3>
              <p className="mt-0.5 text-[13px] text-[#7890a3]">New or replied leads waiting on you</p>
            </div>
            <Link href="/sales/leads" className={pillLink}>
              My leads <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {!data ? (
            <div className="space-y-2 px-5 pb-5 md:px-[22px]">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</div>
          ) : data.leads.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-[#7890a3]">No new or replied leads are waiting on you.</p>
          ) : (
            <ul className="divide-y divide-[#dbe8ef] px-5 pb-3 md:px-[22px] dark:divide-white/10">
              {data.leads.map((l) => (
                <li key={l.id}>
                  <Link href={`/sales/leads/${l.id}`} className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-3 text-sm hover:bg-[#f7fbfd] dark:hover:bg-white/5">
                    <span className={cn(tile, TONE.info)}>
                      <UserRound className="h-[18px] w-[18px]" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold text-foreground">
                        {l.firstName} {l.lastName}
                      </span>
                      <span className="block text-[12px] text-[#7890a3]">{age(l.createdAt, now)}</span>
                    </span>
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2.5 py-[3px] text-[11.5px] font-semibold ring-1",
                        l.status === "Engaged"
                          ? "bg-[#fdf1dc] text-[#a15c07] ring-transparent dark:bg-amber-500/15 dark:text-amber-300 dark:ring-transparent"
                          : "bg-[#eef3f6] text-[#3d5468] ring-transparent dark:bg-white/10 dark:text-slate-300 dark:ring-transparent",
                      )}
                    >
                      {l.status === "Engaged" ? "Replied" : "New"}
                    </span>
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[#dbe8ef] bg-card text-[#7890a3] dark:border-white/10">
                      <ChevronRight className="h-[15px] w-[15px]" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className={cn(card, "self-start xl:col-span-2")}>
          <div className="flex flex-wrap items-start gap-3 px-5 pt-5 pb-2 md:px-[22px] md:pt-[22px]">
            <span className={cn(tile, TONE.ok)}>
              <CalendarDays className="h-[18px] w-[18px]" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-[18px] leading-[1.1] font-bold tracking-tight text-foreground">My appointments this week</h3>
              <p className="mt-0.5 text-[13px] text-[#7890a3]">Booked with you in the next 7 days</p>
            </div>
            <Link href="/sales/scheduling" className={pillLink}>
              All <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {!data ? (
            <div className="space-y-2 px-5 pb-5 md:px-[22px]">{[0, 1].map((i) => <Skeleton key={i} className="h-12" />)}</div>
          ) : data.appointments.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-[#7890a3]">Nothing booked with you in the next 7 days.</p>
          ) : (
            <ul className="divide-y divide-[#dbe8ef] px-5 pb-3 md:px-[22px] dark:divide-white/10">
              {data.appointments.map((a) => {
                const t = dayTile(a.time, now);
                return (
                  <li key={a.id} className="flex items-center gap-3 py-3 text-sm">
                    <span
                      className={cn(
                        "w-11 shrink-0 rounded-xl py-1.5 text-center leading-[1.05]",
                        t.today ? "bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white" : "bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]",
                      )}
                    >
                      <span className="block text-[10px] font-bold tracking-[0.08em] uppercase">{t.top}</span>
                      <span className="block text-[17px] font-bold tabular-nums">{t.day}</span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold text-foreground tabular-nums">{when(a.time, now)}</span>
                      <span className="block truncate text-[#3d5468] dark:text-muted-foreground">
                        {a.lead ? `${a.lead.firstName} ${a.lead.lastName}` : a.title}
                      </span>
                      {a.lead && a.title && <span className="block truncate text-[11.5px] text-[#7890a3]">{a.title}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
