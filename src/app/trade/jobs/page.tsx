"use client";

import Link from "next/link";
import { useState } from "react";
import { Building2, CalendarClock, CheckCircle2, ChevronRight, MapPin, Wrench } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatVisit, jobStage, type TradeJob } from "@/components/trade/jobs";
import { useQuery } from "@/lib/use-query";

const card =
  "gap-0 overflow-hidden rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]";
const pill = "rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold whitespace-nowrap";

export default function TradeJobsPage() {
  const { data: jobs, error: loadError } = useQuery<TradeJob[]>("/api/trade/jobs");
  const error = loadError ? "Could not load your jobs." : "";
  const [tab, setTab] = useState<"open" | "closed">("open");

  const open = (jobs || []).filter((j) => j.status === "DISPATCHED");
  const closed = (jobs || []).filter((j) => j.status === "RESOLVED");
  const shown = tab === "open" ? open : closed;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">My Jobs</h1>
          <p className="mt-1.5 max-w-160 text-[15px] text-[#3d5468] dark:text-muted-foreground">Warranty jobs builders have sent you.</p>
        </div>
        <Tabs value={tab} onValueChange={(v) => setTab(v as "open" | "closed")}>
          <TabsList className="h-auto gap-1 rounded-[14px] bg-[#e4eef3] p-1 dark:bg-muted">
            <TabsTrigger value="open" className="rounded-[10px] px-3.5 py-2 text-[13px] font-semibold">Open ({open.length})</TabsTrigger>
            <TabsTrigger value="closed" className="rounded-[10px] px-3.5 py-2 text-[13px] font-semibold">Closed ({closed.length})</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}
      {!jobs && !error && (
        <div className="space-y-3">{[1, 2, 3].map((i) => <div key={i} className="h-24 rounded-[20px] bg-muted animate-pulse" />)}</div>
      )}

      {jobs && shown.length === 0 && (
        <div className="text-center py-16 text-muted-foreground">
          <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
            <Wrench className="h-5 w-5" />
          </span>
          <p className="font-semibold text-foreground">{tab === "open" ? "No open jobs" : "No closed jobs yet"}</p>
          {tab === "open" && <p className="text-sm mt-1">New jobs show here when a builder dispatches one to you.</p>}
        </div>
      )}

      {shown.length > 0 && (
        <Card className={card}>
          <div className="divide-y">
            {shown.map((job) => {
              const stage = jobStage(job);
              return (
                <Link
                  key={job.id}
                  href={`/trade/jobs/${job.id}`}
                  className="group flex items-center gap-3.5 px-4 py-3.5 transition-colors hover:bg-[#f7fbfd] md:px-[22px] md:py-4 dark:hover:bg-muted/40"
                >
                  <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                    <Wrench className="h-[18px] w-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-[#7890a3]">{job.ref}</span>
                      <span className="text-[15px] font-bold text-foreground">{job.issueType}</span>
                      {(job.isEmergency || job.priority === "URGENT") && (
                        <span className={`${pill} bg-[#fdecea] text-[#b42318] dark:bg-red-950/40 dark:text-red-300`}>Urgent</span>
                      )}
                      <span className={`${pill} ${stage.className}`}>{stage.label}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-[#7890a3] dark:text-muted-foreground">
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{job.address || "No address"}</span>
                      </span>
                      {job.companyName && (
                        <span className="inline-flex items-center gap-1.5"><Building2 className="h-3.5 w-3.5 shrink-0" />{job.companyName}</span>
                      )}
                      {job.nextVisit && (
                        <span className="inline-flex items-center gap-1.5"><CalendarClock className="h-3.5 w-3.5 shrink-0" />{formatVisit(job.nextVisit.scheduledAt)}</span>
                      )}
                      {job.workDoneAt && (
                        <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 shrink-0" />Done {new Date(job.workDoneAt).toLocaleDateString()}</span>
                      )}
                    </div>
                  </div>
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border bg-card text-[#7890a3] group-hover:border-[#00b4d8] group-hover:text-[#00729e]">
                    <ChevronRight className="h-4 w-4" />
                  </span>
                </Link>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
}
