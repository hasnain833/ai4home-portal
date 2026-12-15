"use client";

// "My work" on the sales dashboard: the signed-in team member's own leads and appointments.
// Reads GET /api/sales/dashboard/mine.
import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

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

const card = "rounded-xl border bg-card shadow-xs";
const DAY_MS = 86_400_000;

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

function when(iso: string, now: Date) {
  const d = new Date(iso);
  const t = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (sameDay(d, now)) return `Today, ${t}`;
  if (sameDay(d, new Date(now.getTime() + DAY_MS))) return `Tomorrow, ${t}`;
  return `${d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}, ${t}`;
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
      <p role="alert" className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">
        Could not load your work. Refresh the page to try again.
      </p>
    );
  const now = new Date();

  const stats = data && [
    { label: "My open leads", value: data.openLeads },
    { label: "Replied, waiting on you", value: data.engagedLeads, highlight: data.engagedLeads > 0 },
    { label: "New, not contacted yet", value: data.newLeads },
    { label: "My appointments today", value: data.todayCount },
  ];

  return (
    <section aria-labelledby="my-work" className="space-y-4">
      <h2 id="my-work" className="text-lg font-bold text-foreground">My work</h2>

      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        {!stats
          ? [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-20 rounded-xl" />)
          : stats.map((s) => (
              <Link key={s.label} href="/sales/leads" className={cn(card, "block p-4 transition-colors hover:bg-muted/40")}>
                <p className="text-sm text-muted-foreground">{s.label}</p>
                <p className={cn("mt-1 text-2xl font-bold tabular-nums", s.highlight ? "text-primary dark:text-[#d4af6c]" : "text-foreground")}>
                  {s.value}
                </p>
              </Link>
            ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-5">
        <div className={cn(card, "xl:col-span-3")}>
          <div className="flex items-center justify-between border-b px-5 py-3">
            <h3 className="font-semibold text-foreground">Leads to follow up</h3>
            <Link href="/sales/leads" className="text-sm font-medium text-primary hover:underline dark:text-foreground">
              My leads
            </Link>
          </div>
          {!data ? (
            <div className="space-y-2 p-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-8" />)}</div>
          ) : data.leads.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-muted-foreground">No new or replied leads are waiting on you.</p>
          ) : (
            <ul>
              {data.leads.map((l) => (
                <li key={l.id} className="border-b last:border-0">
                  <Link href={`/sales/leads/${l.id}`} className="flex items-center justify-between gap-4 px-5 py-3 text-sm hover:bg-muted/40">
                    <span className="truncate font-medium text-foreground">
                      {l.firstName} {l.lastName}
                    </span>
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ring-1",
                        l.status === "Engaged"
                          ? "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/30 dark:text-amber-300 dark:ring-amber-900"
                          : "bg-slate-50 text-slate-600 ring-slate-200 dark:bg-slate-900/40 dark:text-slate-300 dark:ring-slate-800",
                      )}
                    >
                      {l.status === "Engaged" ? "Replied" : "New"}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className={cn(card, "self-start xl:col-span-2")}>
          <div className="flex items-center justify-between border-b px-5 py-3">
            <h3 className="font-semibold text-foreground">My appointments this week</h3>
            <Link href="/sales/scheduling" className="text-sm font-medium text-primary hover:underline dark:text-foreground">
              All
            </Link>
          </div>
          {!data ? (
            <div className="space-y-2 p-5">{[0, 1].map((i) => <Skeleton key={i} className="h-8" />)}</div>
          ) : data.appointments.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-muted-foreground">Nothing booked with you in the next 7 days.</p>
          ) : (
            <ul>
              {data.appointments.map((a) => (
                <li key={a.id} className="border-b px-5 py-3 text-sm last:border-0">
                  <p className="font-medium text-foreground tabular-nums">{when(a.time, now)}</p>
                  <p className="truncate text-muted-foreground">
                    {a.lead ? `${a.lead.firstName} ${a.lead.lastName}` : a.title}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
