"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertTriangle,
  Bookmark,
  BookmarkPlus,
  ListOrdered,
  Loader2,
  Mail,
  Megaphone,
  MessageSquare,
  Pause,
  Pencil,
  Play,
  Plus,
  Send,
  Sparkles,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { toast } from "sonner";
import { Panel, adminCard, chipClass, dangerText, pillButton, plainButton, primaryButton, tableHead, textLink } from "@/components/admin/companies/company-info";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { apiFetch, errorMessage } from "@/lib/api";
import { useDirty, useUnsavedChanges } from "@/lib/use-unsaved-changes";
import {
  B2B_API,
  B2B_LEAD_STATUSES,
  type B2BCampaign,
  type B2BCampaignTemplate,
  type B2BEnrollment,
  type B2BLeadStatus,
  type CampaignStep,
  sendJson,
  titleCase,
  useB2BCampaigns,
  useB2BLeadsLite,
  useB2BSegments,
  useB2BTemplates,
  matchesB2BSegment,
} from "@/lib/b2b-store";

const STATUS_STYLES: Record<B2BCampaign["status"], string> = {
  DRAFT: "bg-[#eef3f6] text-[#3d5468] dark:bg-white/10 dark:text-slate-300",
  ACTIVE: "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300",
  PAUSED: "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-950/40 dark:text-amber-300",
  COMPLETED: "bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]",
};

const EXIT_LABELS: Record<string, string> = {
  APPOINTMENT: "Booked a meeting",
  CONSULTATION_REQUEST: "Requested a consultation",
  REPLY: "Replied",
  UNSUBSCRIBE: "Unsubscribed",
  STATUS: "Marked signed/lost",
  MANUAL: "Removed",
  NOT_CONFIGURED: "Messaging not configured",
  BOUNCED: "Email bounced",
};

const newStep = (delayDays = 0): CampaignStep => ({ channel: "EMAIL", delayDays, sendTime: "10:00", subject: "", body: "" });
type Draft = { id?: string; name: string; steps: CampaignStep[]; template?: { id?: string; description: string } };

// Half-hour slots on the lead's clock. The last is 8:30pm so a send never lands after 9pm.
const SEND_TIMES = Array.from({ length: 26 }, (_, i) => {
  const hour = 8 + Math.floor(i / 2);
  const minute = i % 2 ? "30" : "00";
  return { value: `${String(hour).padStart(2, "0")}:${minute}`, label: `${hour % 12 || 12}:${minute} ${hour < 12 ? "AM" : "PM"}` };
});
const SEND_RIGHT_AWAY = "right-away";
const PLACEHOLDERS = ["{{firstName}}", "{{contactName}}", "{{companyName}}", "{{city}}", "{{bookingLink}}"];

const TILE = "flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]";
const iconButton = "h-[34px] w-[34px] rounded-[10px] bg-card p-0 text-muted-foreground hover:border-[#00b4d8] hover:text-[#00729e] dark:hover:text-[#90e0ef]";
const iconDanger = `${iconButton} hover:border-[#b42318]/50 hover:text-[#b42318] dark:hover:text-rose-300`;

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
/** "3 emails, 1 text · 9 days" */
function summary(c: B2BCampaign) {
  const emails = c.steps.filter((s) => s.channel === "EMAIL").length;
  const texts = c.steps.length - emails;
  const days = c.steps.reduce((sum, s) => sum + s.delayDays, 0);
  const parts = [emails && count(emails, "email"), texts && count(texts, "text")].filter(Boolean).join(", ") || "No steps";
  return `${parts} · ${c.status === "DRAFT" ? "not launched" : days ? count(days, "day") : "same day"}`;
}
/** When step `i` goes out, counted from the day the lead joins. */
function stepTiming(steps: CampaignStep[], i: number) {
  const day = steps.slice(0, i + 1).reduce((sum, s) => sum + s.delayDays, 0);
  const time = SEND_TIMES.find((t) => t.value === steps[i].sendTime)?.label ?? steps[i].sendTime;
  if (!day) return time ? `Same day at ${time}` : i ? "Same day" : "Right away";
  return `Day ${day}${time ? ` at ${time}` : ""}`;
}

export default function CampaignsView() {
  const confirm = useConfirm();
  const { items: campaigns, loading, reload } = useB2BCampaigns();
  const { items: leads, reload: reloadLeads } = useB2BLeadsLite();
  const { items: segments, reload: reloadSegments } = useB2BSegments();
  const { items: templates, reload: reloadTemplates } = useB2BTemplates();
  const [starting, setStarting] = useState(false);
  // Which campaign's steps are listed under the campaigns (display only).
  const [stepsFor, setStepsFor] = useState<string | null>(null);
  const [aiPrompt, setAiPrompt] = useState("");
  const [generating, setGenerating] = useState(false);
  const [testEmail, setTestEmail] = useState("");
  const [testPhone, setTestPhone] = useState("");
  const [testingStep, setTestingStep] = useState<number | null>(null);
  const [pickSegment, setPickSegment] = useState("all");
  const [wholeSegment, setWholeSegment] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const { dialog: draftGuard, confirmDiscard } = useUnsavedChanges({
    dirty: useDirty(draft, !!draft),
    itemName: draft?.name ? `"${draft.name}"` : draft?.template ? "this template" : "this campaign",
  });
  const closeDraft = async () => {
    if (await confirmDiscard()) setDraft(null);
  };
  const [busy, setBusy] = useState(false);
  const [writingStep, setWritingStep] = useState<number | null>(null);
  const [enrollFor, setEnrollFor] = useState<B2BCampaign | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [pickFilter, setPickFilter] = useState<B2BLeadStatus | "ALL">("NEW");
  const [progressFor, setProgressFor] = useState<B2BCampaign | null>(null);
  const [enrollments, setEnrollments] = useState<B2BEnrollment[] | null>(null);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) toast.success(ok);
      return true;
    } catch (e) {
      toast.error(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const updateStep = (i: number, patch: Partial<CampaignStep>) =>
    setDraft((d) => d && { ...d, steps: d.steps.map((s, idx) => (idx === i ? { ...s, ...patch } : s)) });

  // AI drafts one step into the editor; the admin reviews it and nothing is saved until Save.
  const writeStep = async (i: number) => {
    if (!draft) return;
    const step = draft.steps[i];
    setWritingStep(i);
    try {
      const out = await sendJson<{ subject: string; body: string; warning: string | null }>(
        `${B2B_API}/campaigns/generate-step`,
        "POST",
        {
          channel: step.channel,
          topic: step.topic,
          draft: step.body,
          campaignName: draft.name,
          stepNumber: i + 1,
          otherSteps: draft.steps
            .map((s, idx) => ({ stepNumber: idx + 1, channel: s.channel, subject: s.subject, body: s.body }))
            .filter((s, idx) => idx !== i && s.body.trim()),
        },
      );
      updateStep(i, { body: out.body, ...(step.channel === "EMAIL" ? { subject: out.subject } : {}) });
      if (out.warning) toast.warning(out.warning);
      else toast.success("Draft written. Review it before saving.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setWritingStep(null);
    }
  };

  const save = async () => {
    if (!draft) return;
    const { template } = draft;
    if (!draft.name.trim()) return toast.error(`Give the ${template ? "template" : "campaign"} a name.`);
    if (draft.steps.some((s) => !s.body.trim() || (s.channel === "EMAIL" && !s.subject.trim())))
      return toast.error("Every email needs a subject and a message; every SMS needs a message.");
    const ok = template
      ? await run(() => {
          const body = { name: draft.name, description: template.description, steps: draft.steps };
          return template.id ? sendJson(`${B2B_API}/templates/${template.id}`, "PUT", body) : sendJson(`${B2B_API}/templates`, "POST", body);
        }, "Template saved.")
      : await run(
          () => (draft.id ? sendJson(`${B2B_API}/campaigns/${draft.id}`, "PUT", draft) : sendJson(`${B2B_API}/campaigns`, "POST", draft)),
          "Campaign saved.",
        );
    if (ok) {
      setDraft(null);
      await (template ? reloadTemplates() : reload());
    }
  };

  const openStart = () => {
    setAiPrompt("");
    setStarting(true);
    void reloadTemplates();
  };

  // Each option opens the normal editor; nothing is saved until Save.
  const startFrom = (next: Draft) => {
    setStarting(false);
    setDraft(next);
  };

  const generateCampaign = async () => {
    setGenerating(true);
    try {
      const out = await sendJson<{ name: string; steps: CampaignStep[]; warning: string | null }>(
        `${B2B_API}/campaigns/generate`,
        "POST",
        { prompt: aiPrompt },
      );
      startFrom({ name: out.name, steps: out.steps });
      if (out.warning) toast.warning(out.warning);
      else toast.success("Campaign drafted. Review and edit it before saving.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setGenerating(false);
    }
  };

  const removeTemplate = async (t: B2BCampaignTemplate) => {
    const ok = await confirm({
      title: `Delete "${t.name}"?`,
      description: "Campaigns already made from this template are not affected. This can't be undone.",
      confirmText: "Delete template",
    });
    if (ok && (await run(() => sendJson(`${B2B_API}/templates/${t.id}`, "DELETE"), "Template deleted."))) await reloadTemplates();
  };

  const saveAsTemplate = async (c: B2BCampaign) => {
    if (await run(() => sendJson(`${B2B_API}/templates`, "POST", { name: c.name, description: "", steps: c.steps }), `Saved "${c.name}" as a template.`)) {
      await reloadTemplates();
    }
  };

  const sendTest = async (i: number) => {
    if (!draft) return;
    const step = draft.steps[i];
    const to = step.channel === "SMS" ? testPhone : testEmail;
    if (!to.trim()) return toast.error(`Enter your ${step.channel === "SMS" ? "phone number" : "email"} under "Send tests to" first.`);
    setTestingStep(i);
    try {
      const out = await sendJson<{ message: string }>(`${B2B_API}/campaigns/send-test`, "POST", { step, to });
      toast.success(out.message);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setTestingStep(null);
    }
  };

  const setStatus = async (c: B2BCampaign, status: "ACTIVE" | "PAUSED") => {
    if (status === "ACTIVE" && c.status === "DRAFT" && c.stats.enrolled === 0) {
      const ok = await confirm({
        title: "Launch without leads?",
        description: "No leads are enrolled yet. Leads you enroll later will start receiving messages right away.",
        confirmText: "Launch anyway",
        destructive: false,
      });
      if (!ok) return;
    }
    const verb = status === "PAUSED" ? "paused" : c.status === "DRAFT" ? "launched" : "resumed";
    if (await run(() => sendJson(`${B2B_API}/campaigns/${c.id}/status`, "PATCH", { status }), `Campaign ${verb}.`)) await reload();
  };

  const remove = async (c: B2BCampaign) => {
    const ok = await confirm({
      title: `Delete "${c.name}"?`,
      description:
        c.stats.active > 0
          ? `${c.stats.active} lead${c.stats.active === 1 ? " is" : "s are"} still in this campaign and will stop receiving messages. This can't be undone.`
          : "The campaign will be removed from this page. Each lead's timeline keeps what they were sent. This can't be undone.",
      confirmText: "Delete campaign",
    });
    if (!ok) return;
    if (await run(() => sendJson(`${B2B_API}/campaigns/${c.id}`, "DELETE"))) await reload();
  };

  const openEnroll = async (c: B2BCampaign) => {
    setPicked(new Set());
    setPickSegment("all");
    setWholeSegment(false);
    setPickFilter("NEW");
    setEnrollFor(c);
    try { await Promise.all([reloadLeads(), reloadSegments()]); }
    catch (error) { toast.error(errorMessage(error)); }
  };

  const enroll = async () => {
    if (!enrollFor || (!wholeSegment && !picked.size)) return;
    await run(async () => {
      const r = await sendJson<{
        enrolled: number;
        skipped: { closed: number; alreadyEnrolled: number; optedOut: number };
        startsOnLaunch: boolean;
      }>(`${B2B_API}/campaigns/${enrollFor.id}/enroll`, "POST", wholeSegment ? { segmentId: pickSegment } : { leadIds: [...picked] });
      const skipped = r.skipped.closed + r.skipped.alreadyEnrolled + r.skipped.optedOut;
      toast.success(
        `Enrolled ${r.enrolled} lead${r.enrolled === 1 ? "" : "s"}` +
          (skipped ? ` · skipped ${skipped} (already in it, signed/lost, opted out, or no SMS consent for an SMS-only campaign)` : "") +
          (r.startsOnLaunch && r.enrolled ? ". Messages start when you launch." : "."),
      );
      setEnrollFor(null);
      await reload();
    });
  };

  const openProgress = async (c: B2BCampaign) => {
    setProgressFor(c);
    setEnrollments(null);
    try {
      setEnrollments(await apiFetch<B2BEnrollment[]>(`${B2B_API}/campaigns/${c.id}/enrollments`));
    } catch (e) {
      toast.error(errorMessage(e));
      setEnrollments([]);
    }
  };

  const unenroll = async (e: B2BEnrollment) => {
    if (!progressFor) return;
    if (await run(() => sendJson(`${B2B_API}/campaigns/${progressFor.id}/unenroll`, "POST", { leadIds: [e.lead.id] }), "Lead removed.")) {
      await Promise.all([openProgress(progressFor), reload()]);
    }
  };

  const selectedSegment = segments.find((segment) => segment.id === pickSegment);
  const segmentLeads = selectedSegment ? leads.filter((lead) => matchesB2BSegment(lead, selectedSegment.filters)) : [];
  const pickable = segmentLeads.filter(
    (l) => !["SIGNED", "LOST"].includes(l.status) && (pickFilter === "ALL" || l.status === pickFilter),
  );
  const shown = campaigns.find((c) => c.id === stepsFor) ?? campaigns[0];
  const allPicked = pickable.length > 0 && pickable.every((l) => picked.has(l.id));

  return (
    <div className="space-y-[22px]">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-[26px] leading-tight font-bold sm:text-[32px]">Business Campaigns</h1>
          <p className="mt-1.5 text-[15px] text-muted-foreground">
            Email and text your <Link href="/admin/leads" className={textLink}>business leads</Link> until they book, reply or unsubscribe.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button variant="outline" className={plainButton} onClick={openStart}>
            <Bookmark className="h-[18px] w-[18px]" aria-hidden="true" /> Templates
          </Button>
          <Button className={primaryButton} onClick={openStart}>
            <Plus className="h-[18px] w-[18px]" aria-hidden="true" /> New campaign
          </Button>
        </div>
      </div>

      <Panel icon={Sparkles} title="Create with AI" hint="Describe it, then edit everything before you launch.">
        <form
          className="flex flex-col gap-3 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (!generating && aiPrompt.trim()) void generateCampaign();
          }}
        >
          <Input
            aria-label="Describe the campaign"
            value={starting ? "" : aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            maxLength={1000}
            placeholder="e.g. A 3-step campaign for warranty managers about fewer routine calls"
            className="h-[42px] min-w-0 rounded-xl bg-card sm:flex-1"
          />
          <Button type="submit" className={`${primaryButton} h-[42px]`} disabled={generating || !aiPrompt.trim()}>
            {generating ? <Loader2 className="h-[18px] w-[18px] animate-spin" aria-hidden="true" /> : <Sparkles className="h-[18px] w-[18px]" aria-hidden="true" />}
            {generating ? "Writing campaign…" : "Draft campaign"}
          </Button>
        </form>
      </Panel>

      {loading ? (
        <Loader2 className="mx-auto my-12 h-5 w-5 animate-spin text-muted-foreground" />
      ) : campaigns.length === 0 ? (
        <div className={adminCard}>
          <EmptyState
            icon={Send}
            title="No campaigns yet"
            description="Build an email and SMS sequence for your business leads, or start from a template."
            action={
              <Button className={primaryButton} onClick={openStart}>
                <Plus className="size-4" />
                New campaign
              </Button>
            }
          />
        </div>
      ) : (
        <>
          {campaigns.map((c) => (
            <section key={c.id} aria-label={c.name} className={`${adminCard} p-4 sm:p-[22px]`}>
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
                <div className="flex min-w-0 flex-1 items-start gap-3.5">
                  <span className={TILE}><Megaphone className="h-[18px] w-[18px]" aria-hidden="true" /></span>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-base leading-snug font-bold wrap-break-word">{c.name}</h2>
                    <p className="mt-0.5 text-[13px] text-muted-foreground">{summary(c)}</p>
                  </div>
                  <span className={`mt-0.5 shrink-0 rounded-full px-2.5 py-[3px] text-[11.5px] font-semibold ${STATUS_STYLES[c.status]}`}>{c.status.charAt(0) + c.status.slice(1).toLowerCase()}</span>
                </div>
                <dl className="grid shrink-0 grid-cols-4 gap-1 text-center lg:w-[320px]">
                  {(
                    [
                      ["Enrolled", c.stats.enrolled],
                      ["In progress", c.stats.active],
                      ["Booked", c.stats.booked],
                      ["Replied", c.stats.replied],
                    ] as const
                  ).map(([label, n]) => (
                    <div key={label} className="flex min-w-0 flex-col-reverse justify-end">
                      <dt className="text-xs text-muted-foreground">{label}</dt>
                      <dd className="text-[19px] leading-tight font-bold tabular-nums">{n}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-4">
                {c.status === "ACTIVE" ? (
                  <Button variant="outline" className={`${pillButton} gap-1.5`} disabled={busy} onClick={() => setStatus(c, "PAUSED")}>
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" /> Pause
                  </Button>
                ) : c.status !== "COMPLETED" ? (
                  <Button className={`${primaryButton} h-8 gap-1.5 rounded-full px-3 text-xs`} disabled={busy} onClick={() => setStatus(c, "ACTIVE")}>
                    <Play className="h-3.5 w-3.5" aria-hidden="true" /> {c.status === "DRAFT" ? "Launch" : "Resume"}
                  </Button>
                ) : null}
                <Button variant="outline" className={`${pillButton} gap-1.5`} onClick={() => openEnroll(c)}>
                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" /> Enroll leads
                </Button>
                <Button variant="outline" className={pillButton} onClick={() => openProgress(c)}>Progress</Button>
                {campaigns.length > 1 && (
                  <Button variant="outline" aria-pressed={shown?.id === c.id} className={`${pillButton} ${shown?.id === c.id ? "border-[#00b4d8]/50 bg-[#00b4d8]/10" : ""}`} onClick={() => setStepsFor(c.id)}>Steps</Button>
                )}
                {(c.stats.unsubscribed > 0 || c.stats.withIssues > 0) && (
                  <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                    {c.stats.unsubscribed > 0 && <span>{c.stats.unsubscribed} unsubscribed</span>}
                    {c.stats.withIssues > 0 && (
                      <span className="inline-flex items-center gap-1 font-medium text-[#a15c07] dark:text-amber-300">
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> {c.stats.withIssues} with send issues
                      </span>
                    )}
                  </p>
                )}
                <div className="ml-auto flex gap-2">
                  <Button variant="outline" className={iconButton} title="Edit" aria-label={`Edit ${c.name}`} onClick={() => setDraft({ id: c.id, name: c.name, steps: structuredClone(c.steps) })}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button variant="outline" className={iconButton} title="Save as template" aria-label={`Save ${c.name} as template`} disabled={busy} onClick={() => saveAsTemplate(c)}>
                    <BookmarkPlus className="h-4 w-4" />
                  </Button>
                  <Button variant="outline" className={iconDanger} title="Delete" aria-label={`Delete ${c.name}`} onClick={() => remove(c)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </section>
          ))}

          {shown && (
            <Panel icon={ListOrdered} title={shown.name} hint="Each step goes out in the lead's own time.">
              <ol className="divide-y divide-border">
                {shown.steps.map((step, i) => {
                  const Icon = step.channel === "EMAIL" ? Mail : MessageSquare;
                  return (
                    <li key={step.id ?? i} className="flex items-center gap-3.5 py-3.5 first:pt-0 last:pb-0">
                      <span className={TILE}><Icon className="h-[18px] w-[18px]" aria-hidden="true" /></span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold" title={step.channel === "EMAIL" ? step.subject : step.body}>{step.channel === "EMAIL" ? `Email · ${step.subject}` : `Text · ${step.body}`}</p>
                        <p className="mt-0.5 text-[12.5px] text-muted-foreground">{stepTiming(shown.steps, i)}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </Panel>
          )}
        </>
      )}

      {/* Start a campaign: blank, from AI, or from a template */}
      <Dialog open={starting} onOpenChange={setStarting}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>New campaign</DialogTitle>
            <DialogDescription>Start from a template, or have AI draft one. You can edit everything before saving, and nothing is sent until you launch.</DialogDescription>
          </DialogHeader>
          <div className="min-w-0 space-y-5">
            <div className="space-y-2">
              <Label htmlFor="campaign-ai-prompt" className="text-xs">Create with AI</Label>
              <Textarea
                id="campaign-ai-prompt"
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                maxLength={1000}
                rows={3}
                placeholder="e.g. A 3-step campaign for warranty managers about reducing routine homeowner calls, with one SMS"
                className="rounded-xl text-sm"
              />
              <Button
                type="button"
                className={primaryButton}
                disabled={generating || !aiPrompt.trim()}
                onClick={generateCampaign}
              >
                {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                {generating ? "Writing campaign…" : "Create with AI"}
              </Button>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs">Templates</Label>
                <Button
                  type="button"
                  variant="outline"
                  className={`${pillButton} gap-1`}
                  onClick={() => startFrom({ name: "", steps: [newStep()], template: { description: "" } })}
                >
                  <Plus className="h-3 w-3" /> New template
                </Button>
              </div>
              {templates.length === 0 ? (
                <EmptyState
                  size="sm"
                  className="rounded-[14px] border border-border"
                  title="No templates yet"
                  description="Save a campaign you reuse as a template to start new ones faster."
                />
              ) : (
                <ul className="space-y-2">
                  {templates.map((t) => {
                    const emails = t.steps.filter((s) => s.channel === "EMAIL").length;
                    const texts = t.steps.length - emails;
                    return (
                      <li key={t.id} className="flex flex-wrap items-center gap-2 rounded-[14px] border border-border p-3">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{t.name}</p>
                          {t.description && <p className="text-xs text-muted-foreground">{t.description}</p>}
                          <p className="mt-0.5 text-[11px] text-muted-foreground">{emails} email{emails === 1 ? "" : "s"} · {texts} SMS</p>
                        </div>
                        <Button type="button" variant="outline" className={pillButton} onClick={() => startFrom({ name: t.name, steps: structuredClone(t.steps) })}>
                          Use
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          className={iconButton}
                          title="Edit template"
                          aria-label={`Edit template ${t.name}`}
                          onClick={() => startFrom({ name: t.name, steps: structuredClone(t.steps), template: { id: t.id, description: t.description } })}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          className={iconDanger}
                          title="Delete template"
                          aria-label={`Delete template ${t.name}`}
                          disabled={busy}
                          onClick={() => removeTemplate(t)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" className={plainButton} onClick={() => startFrom({ name: "", steps: [newStep()] })}>Start blank</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create / edit */}
      {draftGuard}
      <Dialog open={!!draft} onOpenChange={(open) => !open && closeDraft()}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {draft?.template ? (draft.template.id ? "Edit template" : "New template") : draft?.id ? "Edit campaign" : "New campaign"}
            </DialogTitle>
            <DialogDescription>
              Messages go out in order; each step waits its delay after the previous one. Send times are 8am–9pm on each lead&apos;s
              local clock, for email and SMS. Every message includes the booking link and an opt-out.
            </DialogDescription>
          </DialogHeader>
          {draft && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label className="text-xs">Name</Label>
                <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Builder intro sequence" className="h-10 rounded-xl text-sm" />
              </div>
              {draft.template && (
                <div className="space-y-1.5">
                  <Label className="text-xs">Description</Label>
                  <Input
                    value={draft.template.description}
                    onChange={(e) => setDraft({ ...draft, template: { ...draft.template, description: e.target.value } })}
                    placeholder="When to use this template"
                    className="h-10 rounded-xl text-sm"
                  />
                </div>
              )}
              <div className="grid gap-2 rounded-[14px] border border-border bg-muted/30 p-3 sm:grid-cols-2">
                <p className="text-xs font-medium sm:col-span-2">Send tests to</p>
                <Input type="email" aria-label="Test email" value={testEmail} onChange={(e) => setTestEmail(e.target.value)} placeholder="you@example.com" className="h-9 rounded-xl bg-card text-xs" />
                <Input type="tel" aria-label="Test phone" value={testPhone} onChange={(e) => setTestPhone(e.target.value)} placeholder="+1 555 123 4567" className="h-9 rounded-xl bg-card text-xs" />
                <p className="text-[11px] text-muted-foreground sm:col-span-2">A test sends that step right away with sample details. No lead is enrolled.</p>
              </div>

              <div className="space-y-3">
                <Label className="text-xs">Steps</Label>
                {draft.steps.map((step, i) => (
                  <div key={i} className="space-y-2 rounded-[14px] border border-border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">Step {i + 1}</span>
                        <div className="flex gap-1">
                          {(["EMAIL", "SMS"] as const).map((ch) => (
                            <Button
                              key={ch}
                              type="button"
                              size="sm"
                              variant="outline"
                              aria-pressed={step.channel === ch}
                              className={`h-7 rounded-full px-3 text-xs font-semibold ${step.channel === ch ? "border-[#0e2438] bg-[#0e2438] text-white hover:bg-[#0e2438]/90 hover:text-white dark:border-[#00b4d8] dark:bg-[#00b4d8] dark:text-[#050f1b] dark:hover:bg-[#00b4d8]/90" : "bg-card text-muted-foreground"}`}
                              onClick={() => updateStep(i, { channel: ch })}
                            >
                              {ch === "EMAIL" ? "Email" : "SMS"}
                            </Button>
                          ))}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-muted-foreground">{i === 0 ? "Send after" : "Wait"}</span>
                        <Input
                          type="number"
                          min={0}
                          value={step.delayDays}
                          onChange={(e) => updateStep(i, { delayDays: Math.max(0, Number(e.target.value) || 0) })}
                          className="h-7 w-16 rounded-lg text-xs"
                        />
                        <span className="text-muted-foreground">days, at</span>
                        <Select
                          value={step.sendTime || SEND_RIGHT_AWAY}
                          onValueChange={(value) => updateStep(i, { sendTime: value === SEND_RIGHT_AWAY ? null : value })}
                        >
                          <SelectTrigger aria-label={`Step ${i + 1} send time`} className="h-7 w-28 rounded-lg text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value={SEND_RIGHT_AWAY}>When due</SelectItem>
                            {SEND_TIMES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                          </SelectContent>
                        </Select>
                        <span className="text-muted-foreground">lead&apos;s time</span>
                        {draft.steps.length > 1 && (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Remove step ${i + 1}`}
                            className={`h-7 w-7 ${dangerText}`}
                            onClick={() => setDraft({ ...draft, steps: draft.steps.filter((_, idx) => idx !== i) })}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Input
                        value={step.topic ?? ""}
                        onChange={(e) => updateStep(i, { topic: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && writingStep === null && (step.topic?.trim() || step.body.trim())) {
                            e.preventDefault();
                            void writeStep(i);
                          }
                        }}
                        placeholder={
                          step.body.trim()
                            ? "Optional: how to change it, e.g. shorter, focus on after-hours bookings"
                            : "What's this step about? e.g. cutting routine warranty calls"
                        }
                        className="h-10 min-w-0 basis-full rounded-xl text-sm sm:flex-1 sm:basis-40"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        className={`${plainButton} gap-1.5 px-3`}
                        disabled={writingStep !== null || (!step.topic?.trim() && !step.body.trim())}
                        onClick={() => writeStep(i)}
                      >
                        {writingStep === i ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                        {step.body.trim() ? "Rewrite with AI" : "Write with AI"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        className={`${plainButton} gap-1.5 px-3`}
                        disabled={testingStep !== null || !step.body.trim() || (step.channel === "EMAIL" && !step.subject.trim())}
                        onClick={() => sendTest(i)}
                      >
                        {testingStep === i ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                        Send test
                      </Button>
                    </div>
                    {step.channel === "EMAIL" && (
                      <Input value={step.subject} onChange={(e) => updateStep(i, { subject: e.target.value })} placeholder="Subject" className="h-10 rounded-xl text-sm" />
                    )}
                    <Textarea
                      value={step.body}
                      onChange={(e) => updateStep(i, { body: e.target.value })}
                      rows={step.channel === "SMS" ? 3 : 5}
                      aria-label={`Step ${i + 1} message`}
                      placeholder={
                        step.channel === "SMS"
                          ? "Hi {{firstName}}, quick note from AI4Home — want 15 min to see how we cut warranty calls? {{bookingLink}}"
                          : "Hi {{firstName}}, we help builders like {{companyName}}…"
                      }
                      className="rounded-xl text-sm"
                    />
                    {step.channel === "SMS" && (
                      <p className="text-[11px] text-muted-foreground">{step.body.length} characters · &quot;Reply STOP to opt out.&quot; is added automatically.</p>
                    )}
                  </div>
                ))}
                {draft.steps.length < 20 && (
                  <Button variant="outline" className={`${pillButton} gap-1.5`} onClick={() => setDraft({ ...draft, steps: [...draft.steps, newStep(3)] })}>
                    <Plus className="h-3.5 w-3.5" /> Add step
                  </Button>
                )}
                <p className="text-[11px] text-muted-foreground">
                  Placeholders: {PLACEHOLDERS.map((p) => <span key={p} className="mr-1.5 font-mono">{p}</span>)}— if a message has no{" "}
                  <span className="font-mono">{"{{bookingLink}}"}</span>, the link is added at the end.
                </p>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" className={plainButton} onClick={closeDraft}>Cancel</Button>
            <Button className={primaryButton} disabled={busy || writingStep !== null} onClick={save}>{draft?.template ? "Save template" : "Save campaign"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Enroll */}
      <Dialog open={!!enrollFor} onOpenChange={(open) => !open && setEnrollFor(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Enroll leads in &quot;{enrollFor?.name}&quot;</DialogTitle>
            <DialogDescription>
              {enrollFor?.status === "ACTIVE"
                ? "The campaign is running, so enrolled leads start right away."
                : "Enrolled leads start receiving messages when you launch the campaign."}{" "}
              Signed and lost leads can&apos;t be enrolled.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="campaign-segment">Lead segment</Label>
            <Select value={pickSegment} onValueChange={(value) => { setPickSegment(value); setPicked(new Set()); setPickFilter("ALL"); setWholeSegment(true); }}>
              <SelectTrigger id="campaign-segment" className="rounded-xl data-[size=default]:h-10"><SelectValue placeholder="Select a segment" /></SelectTrigger>
              <SelectContent align="start">{segments.map((segment) => <SelectItem key={segment.id} value={segment.id}>{segment.name} ({segment.count})</SelectItem>)}</SelectContent>
            </Select>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-[#00729e]" checked={wholeSegment} onChange={(event) => { setWholeSegment(event.target.checked); setPicked(new Set()); }} />Enroll the entire segment</label>
            <p className="text-xs text-muted-foreground">Membership is evaluated when you enroll. Future matches are not added automatically. Existing opt-outs still apply.</p>
          </div>
          {!wholeSegment && <>
          <div className="flex flex-wrap gap-1.5">
            {(["ALL", ...B2B_LEAD_STATUSES.filter((s) => s !== "SIGNED" && s !== "LOST")] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setPickFilter(s)}
                aria-pressed={pickFilter === s}
                className={chipClass(pickFilter === s)}
              >
                {s === "ALL" ? "All open" : titleCase(s)}
              </button>
            ))}
          </div>
          <div className="overflow-hidden rounded-[14px] border border-border">
            <label className="flex items-center gap-2 border-b border-border bg-muted/40 px-3 py-2 text-xs font-medium">
              <input
                type="checkbox"
                className="accent-[#00729e]"
                checked={allPicked}
                onChange={() =>
                  setPicked((prev) => {
                    const next = new Set(prev);
                    pickable.forEach((l) => (allPicked ? next.delete(l.id) : next.add(l.id)));
                    return next;
                  })
                }
              />
              Select all ({pickable.length})
            </label>
            <ul className="max-h-72 overflow-y-auto text-sm">
              {pickable.length === 0 && <li className="px-3 py-6 text-center text-xs text-muted-foreground">No leads here.</li>}
              {pickable.map((l) => {
                const inThis = l.activeCampaigns.some((c) => c.id === enrollFor?.id);
                return (
                  <li key={l.id} className="border-b border-border last:border-0">
                    <label className={`flex items-center gap-2 px-3 py-2 ${inThis ? "opacity-50" : ""}`}>
                      <input
                        type="checkbox"
                        className="accent-[#00729e]"
                        disabled={inThis}
                        checked={picked.has(l.id)}
                        onChange={() =>
                          setPicked((prev) => {
                            const next = new Set(prev);
                            if (next.has(l.id)) next.delete(l.id);
                            else next.add(l.id);
                            return next;
                          })
                        }
                      />
                      <span className="min-w-0 flex-1 truncate">
                        <span className="font-medium">{l.companyName}</span>
                        <span className="ml-2 text-xs text-muted-foreground">{l.email}</span>
                      </span>
                      <span className="text-[10px] uppercase text-muted-foreground">{inThis ? "Already in" : l.status}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
          </>}
          <DialogFooter>
            <Button variant="outline" className={plainButton} onClick={() => setEnrollFor(null)}>Cancel</Button>
            <Button className={primaryButton} disabled={busy || (wholeSegment ? !selectedSegment || !segmentLeads.length : !picked.size)} onClick={enroll}>
              {wholeSegment ? `Enroll segment (${segmentLeads.length})` : `Enroll ${picked.size || ""}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Progress */}
      <Dialog open={!!progressFor} onOpenChange={(open) => !open && setProgressFor(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl lg:max-w-5xl">
          <DialogHeader>
            <DialogTitle>{progressFor?.name}: lead progress</DialogTitle>
            <DialogDescription>Lead progress and send issues. Accepted means the provider accepted a message; delivery, opens and clicks are confirmed separately by provider receipts. Open counts are approximate. Refresh this view to see new receipts.</DialogDescription>
          </DialogHeader>
          {!enrollments ? (
            <Loader2 className="mx-auto my-8 h-5 w-5 animate-spin text-muted-foreground" />
          ) : enrollments.length === 0 ? (
            <EmptyState
              size="sm"
              icon={UserPlus}
              title="No leads enrolled yet"
              description="Enrol business leads in this campaign to start sending."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className={`whitespace-nowrap ${tableHead}`}>
                  <tr>
                    <th className="px-3 pb-2.5">Lead</th>
                    <th className="px-3 pb-2.5">Status</th>
                    <th className="px-3 pb-2.5">Step</th>
                    <th className="px-3 pb-2.5">Next send</th>
                    <th className="px-3 pb-2.5">Accepted</th>
                    <th className="px-3 pb-2.5">Latest email</th>
                    <th className="px-3 pb-2.5">Latest SMS delivery</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {enrollments.map((e) => (
                    <tr key={e.id}>
                      <td className="min-w-[190px] px-3 py-3">
                        <div className="font-medium">{e.lead.companyName}</div>
                        <div className="text-xs text-muted-foreground">{e.lead.email}</div>
                        {e.lastError && (
                          <div className={"mt-1 flex items-start gap-1 text-[11px] " + (/ (skipped: |waiting: )/.test(e.lastError) ? "text-muted-foreground" : "text-[#a15c07] dark:text-amber-300")}>
                            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {e.lastError}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-xs">
                        {e.status === "EXITED" ? EXIT_LABELS[e.exitedReason || ""] || "Exited" : titleCase(e.status)}
                      </td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">
                        {Math.min(e.currentStep, progressFor?.steps.length || 0)} / {progressFor?.steps.length}
                      </td>
                      <td className="px-3 py-3 text-xs text-muted-foreground whitespace-nowrap">
                        {e.status === "ACTIVE" && e.nextRunAt
                          ? progressFor?.status === "ACTIVE"
                            ? new Date(e.nextRunAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
                            : progressFor?.status === "PAUSED"
                              ? "Paused"
                              : "Waiting for launch"
                          : "—"}
                      </td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">
                        {e.sentCount}
                        {e.failedCount > 0 && <span className="text-[#b42318] dark:text-rose-300"> · {e.failedCount} failed</span>}
                      </td>
                      <td className="px-3 py-3 text-xs">
                        {e.emailDelivery?.status === "failed" ? <span className="text-[#b42318] dark:text-rose-300">Failed</span> :
                          e.emailDelivery?.status === "clicked" ? <span className="text-[#0f8a5f] dark:text-emerald-300">Clicked</span> :
                          e.emailDelivery?.status === "opened" ? <span className="text-[#0f8a5f] dark:text-emerald-300">Opened</span> :
                          e.emailDelivery?.status === "delivered" ? <span className="text-[#0f8a5f] dark:text-emerald-300">Delivered</span> :
                          e.emailDelivery ? "Not confirmed" : "Not tracked"}
                      </td>
                      <td className="px-3 py-3 text-xs" title={e.smsDelivery?.providerMessageId ? `Telnyx message: ${e.smsDelivery.providerMessageId}` : undefined}>
                        {e.smsDelivery?.status === "delivered" ? <span className="text-[#0f8a5f] dark:text-emerald-300">Delivered</span> :
                          e.smsDelivery?.status === "failed" ? <span className="text-[#b42318] dark:text-rose-300">Failed</span> :
                          e.smsDelivery ? "Not confirmed" : "Not tracked"}
                      </td>
                      <td className="px-3 py-3 text-right">
                        {e.status === "ACTIVE" && (
                          <Button variant="ghost" size="icon" className="h-7 w-7" title="Remove from campaign" aria-label={`Remove ${e.lead.companyName} from campaign`} disabled={busy} onClick={() => unenroll(e)}>
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
