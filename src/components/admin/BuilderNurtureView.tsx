import { CalendarCheck, CircleCheck, CirclePause, Loader, Mail, MessageSquare, Pencil, RefreshCw, Reply, Sparkles, UserX, Users, type LucideIcon } from "lucide-react";
import { Kpi, Panel, StatusPill, plainButton, primaryButton } from "@/components/admin/companies/company-info";
import type { Touch, Workflow } from "@/components/sales/AutoNurtureWorkflow";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";

const TILE = "flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]";

/** Super Admin look of the 180-day builder nurture. Display only: AutoNurtureWorkflow owns the data and every action. */
export function BuilderNurtureView({ wf, title, description, steps, timing, bulk, toggling, onPersonalize, onToggleWorkflow, onToggleTouch, onEdit }: {
  wf: Workflow;
  title: string;
  description: string;
  steps: { icon: LucideIcon; title: string; text: string }[];
  timing: (at: number) => string;
  bulk: { done: number; total: number } | null;
  toggling: boolean;
  onPersonalize: () => void;
  onToggleWorkflow: () => void;
  onToggleTouch: (t: Touch) => void;
  onEdit: (t: Touch) => void;
}) {
  const StateIcon = wf.active ? CircleCheck : CirclePause;
  return (
    <div className="space-y-[22px]">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-[26px] leading-tight font-bold sm:text-[32px]">{title}</h1>
          <p className="mt-1.5 text-[15px] text-muted-foreground">{description}</p>
        </div>
        <Button className={`${primaryButton} self-start lg:self-auto`} onClick={onPersonalize} disabled={!!bulk}>
          {bulk ? <RefreshCw className="h-[18px] w-[18px] animate-spin" aria-hidden="true" /> : <Sparkles className="h-[18px] w-[18px]" aria-hidden="true" />}
          {bulk ? `Personalizing ${bulk.done}/${bulk.total}` : "Personalize with AI"}
        </Button>
      </div>

      <div
        className={`flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[14px] px-3.5 py-3 text-[13.5px] leading-normal ${
          wf.active ? "bg-[#e6f6ef] text-[#0a6445] dark:bg-emerald-950/40 dark:text-emerald-300" : "bg-[#fdf1dc] text-[#7a4505] dark:bg-amber-950/40 dark:text-amber-300"
        }`}
      >
        <div className="flex min-w-0 flex-1 basis-52 items-start gap-2.5">
          <StateIcon className="mt-px h-[18px] w-[18px] shrink-0" aria-hidden="true" />
          <p>
            {wf.active ? (
              <><b>The workflow is on.</b> New leads join by themselves. A reply or a booking ends the sequence.</>
            ) : (
              <><b>The workflow is off.</b> New leads don&apos;t join, and leads already in it receive no messages.</>
            )}
          </p>
        </div>
        <Button data-tour="nurture-toggle" variant={wf.active ? "outline" : "default"} className={wf.active ? `${plainButton} text-foreground` : primaryButton} disabled={toggling} onClick={onToggleWorkflow}>
          {wf.active ? "Turn off" : "Turn on"}
        </Button>
      </div>

      <div className="grid gap-3 min-[380px]:grid-cols-2 lg:grid-cols-3 lg:gap-[22px] xl:grid-cols-5 xl:gap-3.5">
        <Kpi icon={Users} label="Enrolled" value={wf.stats.enrolled.toLocaleString()} />
        <Kpi icon={Loader} label="In progress" value={wf.stats.active.toLocaleString()} />
        <Kpi icon={CalendarCheck} tone="green" label="Booked" value={wf.stats.booked.toLocaleString()} />
        <Kpi icon={Reply} label="Replied" value={wf.stats.replied.toLocaleString()} />
        <div className="min-w-0 *:h-full min-[380px]:col-span-2 xl:col-span-1">
          <Kpi icon={UserX} tone="red" label="Opted out" value={wf.stats.optedOut.toLocaleString()} />
        </div>
      </div>

      <section aria-label="How it works" className="grid gap-3 sm:grid-cols-2 lg:gap-[22px] xl:grid-cols-4 xl:gap-3.5">
        {steps.map(({ icon: Icon, title: step, text }) => (
          <div key={step} className="min-w-0 rounded-[14px] border bg-[#f7fbfd] p-4 dark:bg-white/[.03]">
            <div className="mb-2 flex items-center gap-3">
              <span className={TILE}><Icon className="h-[18px] w-[18px]" aria-hidden="true" /></span>
              <p className="min-w-0 text-sm font-semibold">{step}</p>
            </div>
            <p className="text-[13px] leading-normal text-muted-foreground">{text}</p>
          </div>
        ))}
      </section>

      <div className="grid gap-[22px] xl:grid-cols-2">
        {wf.phases.map((phase, i) => {
          const touches = wf.touches.filter((t) => t.phase === phase.id);
          return (
            <div key={phase.id} className={`min-w-0 *:h-full ${i === wf.phases.length - 1 && i % 2 === 0 ? "xl:col-span-2" : ""}`}>
              <Panel
                mark={phase.id}
                title={phase.name}
                hint={`${phase.range} · ${phase.goal}`}
                aside={<StatusPill tone="grey">{phase.activeLeads} lead{phase.activeLeads === 1 ? "" : "s"}</StatusPill>}
              >
                {touches.length > 0 && (
                  <ul className="divide-y divide-border">
                    {touches.map((t) => {
                      const Icon = t.type === "EMAIL" ? Mail : MessageSquare;
                      return (
                        <li key={t.id} className="flex items-center gap-3 py-3.5 first:pt-0 last:pb-0 sm:gap-3.5">
                          <div className={`flex min-w-0 flex-1 items-start gap-3 sm:gap-3.5 ${t.enabled ? "" : "opacity-55"}`}>
                            <span className={TILE} title={t.type === "EMAIL" ? "Email" : "Text"}><Icon className="h-[18px] w-[18px]" aria-hidden="true" /></span>
                            <div className="min-w-0 flex-1">
                              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold">
                                {t.theme}
                                {t.edited && <StatusPill tone="grey">Customized</StatusPill>}
                              </p>
                              <p className="mt-0.5 text-[12.5px] text-muted-foreground">{timing(t.at)} · {t.goal}</p>
                              <p className="truncate text-[12.5px] text-muted-foreground" title={t.body}>{t.subject || t.body}</p>
                              {t.sent !== undefined && (
                                <p className="text-[11.5px] text-muted-foreground tabular-nums">
                                  Sent {t.sent}{t.type === "EMAIL" && ` · Opened ${t.opened} · Clicked ${t.clicked}`}
                                </p>
                              )}
                            </div>
                          </div>
                          <Button variant="outline" title="Edit" aria-label={`Edit ${t.theme}`} onClick={() => onEdit(t)} className="h-[34px] w-[34px] rounded-[10px] bg-card p-0 text-muted-foreground hover:border-[#00b4d8] hover:text-[#00729e] dark:hover:text-[#90e0ef]">
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Switch checked={t.enabled} onCheckedChange={() => onToggleTouch(t)} aria-label={`Send ${t.theme}`} />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Panel>
            </div>
          );
        })}
      </div>
    </div>
  );
}
