"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Building2, CalendarCheck, CalendarClock, CalendarDays, CheckCircle2, ChevronRight, Clock, MapPin, Wrench } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { type TradeJob } from "@/components/trade/jobs";
import { api } from "@/lib/api";
import { useQuery } from "@/lib/use-query";

const card =
  "gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]";
const TONE = {
  info: "bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]",
  ok: "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300",
  warn: "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-950/40 dark:text-amber-300",
  vio: "bg-[#efecfc] text-[#6d5bd0] dark:bg-violet-950/40 dark:text-violet-300",
};
const tile = "flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl";

/** Display only: the day tile and time for a visit. */
const visitDay = (iso: string) => {
  const d = new Date(iso);
  return {
    weekday: d.toLocaleDateString("en-US", { weekday: "short" }),
    day: d.getDate(),
    time: d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }),
    today: d.toDateString() === new Date().toDateString(),
  };
};

export default function TradeOverviewPage() {
  const { user } = useAuth();
  const { data: jobs, error: loadError, refresh } = useQuery<TradeJob[]>("/api/trade/jobs");
  // What the trade still has to do in Calendly: connect it, or pick the event type.
  const [calendlyTodo, setCalendlyTodo] = useState<"connect" | "event-type" | null>(null);

  useEffect(() => {
    api.get<{ available?: boolean; connected?: boolean; eventType?: unknown } | null>("/api/trade/calendly")
      .then((s) =>
        setCalendlyTodo(!s?.available ? null : !s.connected ? "connect" : !s.eventType ? "event-type" : null),
      )
      .catch(() => {});
  }, []);

  const open = (jobs || []).filter((j) => j.status === "DISPATCHED");
  const upcoming = open
    .filter((j) => j.nextVisit && !j.workDoneAt)
    .sort((a, b) => a.nextVisit!.scheduledAt.localeCompare(b.nextVisit!.scheduledAt));
  const stats = [
    { label: "Open jobs", value: open.length, icon: Wrench, tone: TONE.info, sub: "Sent to you by builders" },
    { label: "Visits booked", value: upcoming.length, icon: CalendarClock, tone: TONE.ok, sub: "Homeowner picked a time" },
    { label: "Waiting for homeowner", value: open.filter((j) => !j.nextVisit && !j.workDoneAt).length, icon: Clock, tone: TONE.warn, sub: "No time picked yet" },
    { label: "Awaiting sign-off", value: open.filter((j) => j.workDoneAt).length, icon: CheckCircle2, tone: TONE.vio, sub: "Builder will close it" },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">
          Welcome{user?.name ? `, ${user.name.split(" ")[0]}` : ""}
        </h1>
        <p className="mt-1.5 max-w-160 text-[15px] text-[#3d5468] dark:text-muted-foreground">Your warranty jobs across every builder you work with.</p>
      </div>

      {calendlyTodo && (
        <div className="flex flex-col gap-3 rounded-[14px] bg-[#00b4d8]/10 px-4 py-3.5 text-[13px] text-[#005f84] sm:flex-row sm:items-center dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
          <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center">
            <CalendarCheck className="h-[18px] w-[18px] shrink-0" />
            <div className="min-w-0">
              <p className="font-bold text-[#0e2438] dark:text-white">
                {calendlyTodo === "connect" ? "Connect your Calendly" : "Pick your Calendly event type"}
              </p>
              <p>
                {calendlyTodo === "connect"
                  ? "So homeowners book your visits from your real openings."
                  : "Pick which Calendly event type homeowners book. Until you do, they book from the builder's hours, not your Calendly."}
              </p>
            </div>
          </div>
          <Button
            asChild
            className="shrink-0 rounded-xl border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] font-semibold text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95"
          >
            <Link href="/trade/settings">{calendlyTodo === "connect" ? "Connect Calendly" : "Pick event type"}</Link>
          </Button>
        </div>
      )}

      {loadError && !jobs && (
        <ErrorState
          className="rounded-xl border bg-card"
          error={loadError}
          title="Your jobs couldn't be loaded"
          onRetry={refresh}
        />
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-[22px]">
        {stats.map((s) => (
          <Card key={s.label} className={card}>
            <CardContent className="flex items-center gap-3 p-4 md:p-[22px]">
              <span className={`${tile} ${s.tone}`}>
                <s.icon className="h-[18px] w-[18px]" />
              </span>
              <div className="min-w-0">
                <p className="text-[12.5px] text-[#7890a3] dark:text-muted-foreground">{s.label}</p>
                <p className="text-2xl leading-[1.1] font-bold tabular-nums text-foreground">{jobs ? s.value : "–"}</p>
                <p className="text-[11.5px] text-[#7890a3] dark:text-muted-foreground">{s.sub}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className={card}>
        <CardContent className="p-[18px] md:p-[22px]">
          <div className="mb-2 flex flex-wrap items-start gap-3">
            <span className={`${tile} ${TONE.ok}`}>
              <CalendarDays className="h-[18px] w-[18px]" />
            </span>
            <div className="min-w-[60%] flex-1">
              <h2 className="text-lg leading-[1.1] font-bold tracking-tight text-foreground">Upcoming visits</h2>
              <p className="mt-0.5 text-[13px] text-[#7890a3] dark:text-muted-foreground">Booked by homeowners, soonest first</p>
            </div>
            <Link
              href="/trade/jobs"
              className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1.5 text-xs font-semibold text-[#00729e] hover:border-[#00b4d8] dark:text-[#90e0ef]"
            >
              All jobs <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {jobs && upcoming.length === 0 && (
            <EmptyState
              size="sm"
              icon={CalendarClock}
              title="No visits booked yet"
              description="When a builder sends you a warranty job, the homeowner picks a time and the visit appears here."
            />
          )}
          <div className="divide-y">
            {upcoming.slice(0, 5).map((job) => {
              const v = visitDay(job.nextVisit!.scheduledAt);
              return (
                <Link key={job.id} href={`/trade/jobs/${job.id}`} className="group flex items-center gap-3.5 py-3.5">
                  <span
                    className={`w-12 shrink-0 rounded-xl py-1.5 text-center leading-[1.05] ${
                      v.today
                        ? "bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white"
                        : "bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]"
                    }`}
                  >
                    <small className="block text-[10px] font-bold tracking-[.08em] uppercase">{v.weekday}</small>
                    <b className="text-[17px]">{v.day}</b>
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-foreground">
                      <span className="font-bold tabular-nums">{v.time}</span> · <span className="font-semibold">{job.issueType}</span>
                    </p>
                    <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-[#7890a3] dark:text-muted-foreground">
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{job.address || "No address"}</span>
                      </span>
                      {job.companyName && (
                        <span className="inline-flex items-center gap-1.5">
                          <Building2 className="h-3.5 w-3.5 shrink-0" />
                          {job.companyName}
                        </span>
                      )}
                    </p>
                  </div>
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border bg-card text-[#7890a3] group-hover:border-[#00b4d8] group-hover:text-[#00729e]">
                    <ChevronRight className="h-4 w-4" />
                  </span>
                </Link>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
