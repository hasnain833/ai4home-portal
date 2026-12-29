import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export type AgentMetric = {
  label: string;
  /** null = nothing to measure yet (e.g. a rate with no visits). */
  value: number | null;
  suffix?: string;
  hint: string;
};

/** The per-agent metrics the onboarding SOP reports on (Part C). */
export function AgentMetricsGrid({
  title,
  icon,
  metrics,
  action,
}: {
  title: string;
  icon: ReactNode;
  metrics: AgentMetric[];
  action?: ReactNode;
}) {
  return (
    <Card className="gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
      <CardHeader className="flex flex-row flex-wrap items-start gap-3 space-y-0 px-5 pt-5 pb-4 md:px-[22px] md:pt-[22px]">
        <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <CardTitle className="text-[18px] leading-[1.1] font-bold tracking-tight">{title}</CardTitle>
          <p className="mt-0.5 text-[13px] text-[#7890a3]">What the AI did for your homeowners and trades in this period.</p>
        </div>
        {action}
      </CardHeader>
      <CardContent className="grid grid-cols-2 gap-3 px-5 pb-5 md:grid-cols-3 md:px-[22px] md:pb-[22px] lg:grid-cols-5">
        {metrics.map((m) => (
          <div key={m.label} className="rounded-[14px] border border-[#dbe8ef] bg-[#f7fbfd] px-3.5 py-3 dark:border-white/10 dark:bg-white/5" title={m.hint}>
            <span className="block text-[10.5px] font-semibold tracking-[0.1em] text-[#7890a3] uppercase">{m.label}</span>
            <span className="text-[18px] font-bold tabular-nums text-foreground">
              {m.value === null ? "—" : `${m.value.toLocaleString()}${m.suffix || ""}`}
            </span>
            <span className="mt-1 block text-[11.5px] leading-snug text-[#7890a3]">{m.hint}</span>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
