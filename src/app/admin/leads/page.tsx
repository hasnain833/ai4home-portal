"use client";

import { useEffect, useRef, useState } from "react";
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
import { BadgeCheck, BookmarkPlus, History, Inbox, Layers, Loader2, Mail, MailX, MessageSquare, MessageSquareOff, Pencil, PhoneOutgoing, Plus, Search, Star, Target, Trash2, UploadCloud, UserRoundSearch } from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Initials, Kpi, Panel, StatusPill, adminCard, pillButton, plainButton, primaryButton, tableHead, textLink } from "@/components/admin/companies/company-info";
import { parseCsv } from "@/lib/csv";
import { apiFetch, errorMessage } from "@/lib/api";
import { useDirty, useUnsavedChanges } from "@/lib/use-unsaved-changes";
import {
  B2B_API,
  B2B_AUTO_ID,
  B2B_LEAD_STATUSES,
  type B2BLead,
  type B2BLeadStatus,
  type B2BTimeline,
  sendJson,
  titleCase,
  useB2BLeads,
  useB2BSegments,
  matchesB2BSegment,
  type B2BSegment,
} from "@/lib/b2b-store";

const STATUS_STYLES: Record<B2BLeadStatus, string> = {
  NEW: "bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]",
  CONTACTED: "bg-[#eef3f6] text-[#3d5468] dark:bg-white/10 dark:text-slate-300",
  INTERESTED: "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-950/40 dark:text-amber-300",
  SIGNED: "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300",
  LOST: "bg-[#fdecea] text-[#b42318] dark:bg-rose-950/40 dark:text-rose-300",
};

// Wide screens: one table row. Smaller ones: the same cells stack into a card, so nothing scrolls sideways.
const COLUMNS = "xl:grid-cols-[minmax(0,2fr)_minmax(0,1.6fr)_8.25rem_minmax(0,1.6fr)_7.5rem] xl:gap-4";
const iconButton = "h-[34px] w-[34px] rounded-[10px] bg-card p-0 text-muted-foreground hover:border-[#00b4d8] hover:text-[#00729e] dark:hover:text-[#90e0ef]";
const toggleClass = (on: boolean) =>
  `${plainButton} ${on ? "border-[#0e2438] bg-[#0e2438] text-white hover:bg-[#0e2438]/90 hover:text-white dark:border-[#00b4d8] dark:bg-[#00b4d8] dark:text-[#050f1b] dark:hover:bg-[#00b4d8]/90 dark:hover:text-[#050f1b]" : ""}`;

function CellLabel({ children }: { children: React.ReactNode }) {
  return <span className="mb-1 block text-[10.5px] font-semibold tracking-[.08em] text-muted-foreground uppercase xl:hidden">{children}</span>;
}

/** Whether we may email or text a lead. */
function Channel({ ok, icon: Icon, children }: { ok: boolean; icon: typeof Mail; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 ${ok ? "text-[#0f8a5f] dark:text-emerald-300" : "text-muted-foreground"}`}>
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" /> {children}
    </span>
  );
}

const segmentHint = (f: B2BSegment["filters"]) =>
  [f.status !== "ALL" && `Status is ${titleCase(f.status)}`, f.query.trim() && `Search: ${f.query.trim()}`, f.nurtureOnly && "Agreed to marketing"].filter(Boolean).join(" · ") || "Every lead";

/** CSV header -> lead field. */
const COLUMN_ALIASES: Record<string, string> = {
  company: "companyName",
  companyname: "companyName",
  business: "companyName",
  builder: "companyName",
  contact: "contactName",
  contactname: "contactName",
  name: "contactName",
  email: "email",
  phone: "phone",
  website: "website",
  url: "website",
  city: "city",
  location: "city",
  notes: "notes",
  smsconsent: "smsConsent",
};

const EMPTY_FORM = { companyName: "", contactName: "", email: "", phone: "", website: "", city: "", notes: "" };
type LeadForm = typeof EMPTY_FORM;
const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

export default function AdminLeadsPage() {
  const confirm = useConfirm();
  const [nurtureOnly, setNurtureOnly] = useState(false);
  const { items: leads, loading, reload } = useB2BLeads();
  const { items: segments, reload: reloadSegments } = useB2BSegments();
  const [segmentOpen, setSegmentOpen] = useState(false);
  const [segmentName, setSegmentName] = useState("");
  const [savingSegment, setSavingSegment] = useState(false);
  const [activeSegment, setActiveSegment] = useState("all");
  const [pagination, setPagination] = useState({ page: 1, filterKey: "" });
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<B2BLeadStatus | "ALL">("ALL");
  // null = closed, "" = adding, otherwise the id of the lead being edited.
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<LeadForm>(EMPTY_FORM);
  const { dialog: leadGuard, confirmDiscard } = useUnsavedChanges({
    dirty: useDirty(form, editing !== null),
    itemName: editing ? "this lead" : "the new lead",
  });
  const closeEditing = async () => {
    if (await confirmDiscard()) setEditing(null);
  };
  const [smsConsent, setSmsConsent] = useState(false);
  const [needsPerson, setNeedsPerson] = useState(false);
  const [timelineFor, setTimelineFor] = useState<B2BLead | null>(null);
  const [timeline, setTimeline] = useState<B2BTimeline | null>(null);
  const [saving, setSaving] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [preview, setPreview] = useState<{ rows: Partial<LeadForm>[]; skipped: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const openTimeline = async (lead: B2BLead) => {
    setTimelineFor(lead);
    setTimeline(null);
    try {
      setTimeline(await apiFetch<B2BTimeline>(`${B2B_API}/leads/${lead.id}/timeline`));
    } catch (e) {
      toast.error(errorMessage(e));
      setTimelineFor(null);
    }
  };

  // ?lead=<id> (the link Salesforce shows) opens that lead's timeline once the list is in.
  const linkedLead = useRef(typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("lead"));
  useEffect(() => {
    const id = linkedLead.current;
    if (!id || loading) return;
    linkedLead.current = null;
    const lead = leads.find((l) => l.id === id);
    if (lead) void openTimeline(lead);
    else toast.error("That lead wasn't found. It may have been deleted.");
  }, [loading, leads]);

  const inAutoNurture = !!timelineFor?.activeCampaigns.some((c) => c.id === B2B_AUTO_ID);
  const setAutoNurture = async (join: boolean) => {
    if (!timelineFor) return;
    try {
      const out = await sendJson<{ enrolled?: number }>(`${B2B_API}/campaigns/${B2B_AUTO_ID}/${join ? "enroll" : "unenroll"}`, "POST", { leadIds: [timelineFor.id] });
      if (join && !out.enrolled) toast.error("This lead can't join: it is closed or opted out.");
      else toast.success(join ? "Added to the 180-day nurture. It starts from the first touch." : "Removed from the 180-day nurture.");
      const fresh = await reload();
      setTimelineFor(fresh.find((l) => l.id === timelineFor.id) || timelineFor);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const setLeadPaused = async (paused: boolean, answerWaiting = false) => {
    if (!timelineFor) return;
    try {
      await sendJson(`${B2B_API}/leads/${timelineFor.id}/agent`, "POST", { paused, answerWaiting });
      toast.success(paused ? "AI paused for this lead." : "AI resumed for this lead.");
      await Promise.all([openTimeline(timelineFor), reload()]);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const openForm = (lead?: B2BLead) => {
    setForm(
      lead
        ? Object.fromEntries(Object.keys(EMPTY_FORM).map((k) => [k, (lead[k as keyof LeadForm] as string) || ""])) as LeadForm
        : EMPTY_FORM,
    );
    setSmsConsent(!!lead?.smsConsentAt);
    setEditing(lead?.id ?? "");
  };

  const saveLead = async () => {
    if (!form.companyName.trim()) return toast.error("Company name is required.");
    if (!isEmail(form.email.trim())) return toast.error("Enter a valid email.");
    setSaving(true);
    try {
      const body = { ...form, smsConsent };
      if (editing) await sendJson(`${B2B_API}/leads/${editing}`, "PATCH", body);
      else await sendJson(`${B2B_API}/leads`, "POST", body);
      toast.success(editing ? "Lead updated." : "Lead added.");
      setEditing(null);
      await reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const readCsv = async (file: File) => {
    let rows: Partial<LeadForm>[];
    try {
      rows = (await parseCsv(await file.text(), COLUMN_ALIASES)) as Partial<LeadForm>[];
    } catch (e) {
      toast.error(errorMessage(e));
      return;
    }
    const existing = new Set(leads.map((l) => l.email));
    const seen = new Set<string>();
    const valid = rows.filter((row) => {
      const email = (row.email ?? "").trim().toLowerCase();
      if (!row.companyName?.trim() || !isEmail(email) || existing.has(email) || seen.has(email)) return false;
      seen.add(email);
      return true;
    });
    setPreview({ rows: valid, skipped: rows.length - valid.length });
  };

  const confirmImport = async () => {
    if (!preview?.rows.length) return;
    setSaving(true);
    try {
      const r = await sendJson<{ imported: number; duplicates: number; invalid: number; errors?: { email: string; reason: string }[] }>(`${B2B_API}/leads/import`, "POST", {
        rows: preview.rows,
      });
      const extra = r.duplicates + r.invalid + (r.errors?.length || 0);
      toast.success(`Imported ${r.imported} lead${r.imported === 1 ? "" : "s"}${extra ? ` · ${extra} skipped` : ""}.`);
      if (r.errors?.length) {
        toast.warning(`${r.errors.length} lead${r.errors.length === 1 ? " was" : "s were"} skipped because of phone conflicts.`, {
          description: r.errors.slice(0, 3).map((error) => `${error.email}: ${error.reason}`).join("\n"),
        });
      }
      closeImport();
      await reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const closeImport = () => {
    setImportOpen(false);
    setPreview(null);
    if (fileRef.current) fileRef.current.value = "";
  };

  const setStatus = async (lead: B2BLead, status: B2BLeadStatus) => {
    try {
      await sendJson(`${B2B_API}/leads/${lead.id}`, "PATCH", { status });
      if (["SIGNED", "LOST"].includes(status) && lead.activeCampaigns.length) {
        toast.success(`Removed from ${lead.activeCampaigns.length} running campaign${lead.activeCampaigns.length === 1 ? "" : "s"}.`);
      }
      await reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const deleteLead = async (lead: B2BLead) => {
    const ok = await confirm({
      title: `Delete ${lead.companyName}?`,
      description: lead.activeCampaigns.length
        ? `They'll be removed from ${lead.activeCampaigns.map((c) => c.name).join(", ")} and stop receiving messages. This can't be undone.`
        : "This lead and its campaign history will be removed. This can't be undone.",
      confirmText: "Delete lead",
    });
    if (!ok) return;
    try {
      await sendJson(`${B2B_API}/leads/${lead.id}`, "DELETE");
      await reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const filters = { status: statusFilter, query, nurtureOnly };
  const visible = leads.filter((lead) => matchesB2BSegment(lead, filters) && (!needsPerson || !!lead.agentPausedAt));
  const needsPersonCount = leads.filter((lead) => lead.agentPausedAt).length;
  const filterKey = JSON.stringify({ ...filters, needsPerson });
  const totalPages = Math.max(1, Math.ceil(visible.length / 25));
  const currentPage = Math.min(pagination.filterKey === filterKey ? pagination.page : 1, totalPages);
  const pageLeads = visible.slice((currentPage - 1) * 25, currentPage * 25);
  const applySegment = (segment: B2BSegment) => {
    setActiveSegment(segment.id);
    setStatusFilter(segment.filters.status);
    setQuery(segment.filters.query);
    setNurtureOnly(segment.filters.nurtureOnly);
  };
  const saveSegment = async () => {
    if (!segmentName.trim()) return;
    setSavingSegment(true);
    try {
      const segment = await sendJson<B2BSegment>(`${B2B_API}/segments`, "POST", { name: segmentName, filters });
      await reloadSegments();
      setActiveSegment(segment.id);
      setSegmentOpen(false);
      setSegmentName("");
      toast.success("Segment saved. Membership updates as leads change.");
    } catch (error) { toast.error(errorMessage(error)); }
    finally { setSavingSegment(false); }
  };
  const deleteSegment = async (segment: B2BSegment) => {
    if (!await confirm({ title: `Delete segment "${segment.name}"?`, description: "Leads and existing campaign enrollments will remain.", confirmText: "Delete segment" })) return;
    try {
      await sendJson(`${B2B_API}/segments/${segment.id}`, "DELETE");
      if (activeSegment === segment.id && segments[0]) applySegment(segments[0]);
      await reloadSegments();
    } catch (error) { toast.error(errorMessage(error)); }
  };
  const counts = leads.reduce<Record<string, number>>((acc, l) => ({ ...acc, [l.status]: (acc[l.status] || 0) + 1 }), {});

  return (
    <div className="space-y-[22px]">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-[26px] leading-tight font-bold sm:text-[32px]">Business Leads</h1>
          <p className="mt-1.5 text-[15px] text-muted-foreground">
            Builders and businesses we want to bring onto the platform. Includes AI4HB website inquiries; tenant homebuyer leads stay separate.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button variant="outline" className={plainButton} onClick={() => setImportOpen(true)}>
            <UploadCloud className="h-[18px] w-[18px]" aria-hidden="true" /> Import CSV
          </Button>
          <Button className={primaryButton} onClick={() => openForm()}>
            <Plus className="h-[18px] w-[18px]" aria-hidden="true" /> Add lead
          </Button>
        </div>
      </div>

      <div className="grid gap-3 min-[380px]:grid-cols-2 lg:grid-cols-3 lg:gap-[22px] xl:grid-cols-5 xl:gap-3.5">
        <Kpi icon={Inbox} label="New" value={loading ? "–" : String(counts.NEW || 0)} />
        <Kpi icon={PhoneOutgoing} label="Contacted" value={loading ? "–" : String(counts.CONTACTED || 0)} />
        <Kpi icon={Star} label="Interested" value={loading ? "–" : String(counts.INTERESTED || 0)} />
        <Kpi icon={BadgeCheck} tone="green" label="Signed" value={loading ? "–" : String(counts.SIGNED || 0)} />
        <div className="min-w-0 *:h-full min-[380px]:col-span-2 xl:col-span-1">
          <Kpi icon={UserRoundSearch} tone="amber" label="Needs a person" value={loading ? "–" : String(needsPersonCount)} hint="AI is paused" />
        </div>
      </div>

      <Panel
        icon={Layers}
        title="Segments"
        hint="Saved groups that update on their own."
        aside={
          <Button variant="outline" className={`${pillButton} gap-1.5`} onClick={() => setSegmentOpen(true)}>
            <BookmarkPlus className="h-4 w-4" aria-hidden="true" /> Save current filters
          </Button>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {segments.map((segment) => {
            const on = activeSegment === segment.id;
            return (
              <div key={segment.id} className={`flex min-w-0 items-center rounded-[14px] border transition-colors ${on ? "border-[#00b4d8]/50 bg-[#00b4d8]/10" : "bg-[#f7fbfd] hover:border-[#00b4d8]/50 dark:bg-white/[.03]"}`}>
                <button type="button" aria-pressed={on} className="flex min-w-0 flex-1 items-center gap-3 rounded-[14px] px-3.5 py-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00b4d8]" onClick={() => applySegment(segment)}>
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm font-semibold wrap-break-word ${on ? "text-[#00729e] dark:text-[#90e0ef]" : ""}`}>{segment.name}</span>
                    <span className="block text-[12.5px] wrap-break-word text-muted-foreground">{segmentHint(segment.filters)}</span>
                  </span>
                  <span className="text-lg font-bold tabular-nums">{leads.filter((lead) => matchesB2BSegment(lead, segment.filters)).length}</span>
                </button>
                {!segment.builtIn && (
                  <button type="button" className="mr-2 rounded-lg p-2 text-muted-foreground hover:text-[#b42318] focus-visible:outline-2 focus-visible:outline-[#00b4d8] dark:hover:text-rose-300" aria-label={`Delete segment ${segment.name}`} onClick={() => deleteSegment(segment)}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </Panel>

      <section aria-label="Leads" className={`${adminCard} p-4 sm:p-[22px]`}>
        <div className="mb-4 flex flex-wrap items-center gap-2.5">
          <div className="relative w-full lg:w-auto lg:min-w-[220px] lg:flex-1">
            <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3.5 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground" />
            <Input type="search" aria-label="Search leads" value={query} maxLength={200} onChange={(e) => { setQuery(e.target.value); setActiveSegment(""); }} placeholder="Search leads" className="h-11 rounded-[14px] bg-card pl-10" />
          </div>
          <Select value={statusFilter} onValueChange={(s) => { setStatusFilter(s as B2BLeadStatus | "ALL"); setActiveSegment(""); }}>
            <SelectTrigger aria-label="Filter by status" className="w-auto rounded-xl bg-card px-4 font-semibold data-[size=default]:h-10"><SelectValue /></SelectTrigger>
            <SelectContent align="start">
              {(["ALL", ...B2B_LEAD_STATUSES] as const).map((s) => (
                <SelectItem key={s} value={s}>{s === "ALL" ? "All statuses" : titleCase(s)} ({s === "ALL" ? leads.length : counts[s] || 0})</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" aria-pressed={nurtureOnly} className={toggleClass(nurtureOnly)} onClick={() => { setNurtureOnly(!nurtureOnly); setActiveSegment(""); }}>
            Nurture opt-in only
          </Button>
          <Button variant="outline" aria-pressed={needsPerson} className={toggleClass(needsPerson)} onClick={() => setNeedsPerson(!needsPerson)}>
            Needs a person <span className="tabular-nums opacity-75">{needsPersonCount}</span>
          </Button>
        </div>

        <div className={`hidden px-3 pb-2.5 xl:grid ${tableHead} ${COLUMNS}`}>
          <span>Company and contact</span>
          <span>Email and phone</span>
          <span>Status</span>
          <span>Can we message?</span>
          <span>Actions</span>
        </div>
        {loading ? (
          <Loader2 className="mx-auto my-12 h-5 w-5 animate-spin text-muted-foreground" />
        ) : visible.length === 0 ? (
          <div className="border-t py-16 text-center text-muted-foreground">
            <Target className="mx-auto mb-3 h-11 w-11 text-[#00729e] opacity-30 dark:text-[#90e0ef]" aria-hidden="true" />
            <p className="text-sm font-semibold">{leads.length === 0 ? "No business leads yet." : "No leads match these filters."}</p>
            <p className="mt-1 text-xs">{leads.length === 0 ? "Add a lead or import a CSV to get started." : "Choose another segment or adjust your filters."}</p>
          </div>
        ) : pageLeads.map((lead) => (
          <div key={lead.id} onClick={() => openForm(lead)} className={`grid cursor-pointer grid-cols-1 gap-4 border-t px-1 py-4 transition-colors hover:bg-[#f7fbfd] sm:grid-cols-2 sm:px-3 xl:items-center xl:py-[13px] dark:hover:bg-white/[.03] ${COLUMNS}`}>
            <div className="flex min-w-0 items-start gap-3 sm:col-span-2 xl:col-span-1">
              <Initials name={lead.companyName || "?"} />
              <div className="min-w-0 flex-1">
                <button type="button" className="rounded text-left text-sm font-bold wrap-break-word hover:text-[#00729e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00b4d8] dark:hover:text-[#90e0ef]" onClick={(event) => { event.stopPropagation(); openForm(lead); }}>{lead.companyName || "Company not provided"}</button>
                <p className="text-[12.5px] wrap-break-word text-muted-foreground">{lead.contactName || "Contact not provided"}{lead.city ? " · " + lead.city : ""}</p>
                {lead.website && <a href={/^https?:\/\//.test(lead.website) ? lead.website : "https://" + lead.website} target="_blank" rel="noopener noreferrer" onClick={(event) => event.stopPropagation()} className={`block truncate text-xs ${textLink}`}>{lead.website}</a>}
                {lead.notes && <p className="truncate text-xs text-muted-foreground" title={lead.notes}>{lead.notes}</p>}
              </div>
            </div>
            <div className="min-w-0 text-sm">
              <CellLabel>Email and phone</CellLabel>
              <p className="wrap-break-word">{lead.email}</p>
              <p className="text-[12.5px] text-muted-foreground tabular-nums">{lead.phone || "No phone"}</p>
            </div>
            <div className="min-w-0 cursor-default" onClick={(event) => event.stopPropagation()}>
              <CellLabel>Status</CellLabel>
              <Select value={lead.status} onValueChange={(status) => setStatus(lead, status as B2BLeadStatus)}>
                <SelectTrigger size="sm" aria-label={"Status for " + lead.companyName} className={"w-auto rounded-full border-transparent text-xs font-semibold " + STATUS_STYLES[lead.status]}><SelectValue /></SelectTrigger>
                <SelectContent align="start">
                  {B2B_LEAD_STATUSES.map((status) => <SelectItem key={status} value={status}><span className={"inline-flex items-center gap-2 " + STATUS_STYLES[status].split(" ").filter((style) => !style.includes("bg-")).join(" ")}><span className="h-2 w-2 rounded-full bg-current" />{titleCase(status)}</span></SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="min-w-0 text-[13px]">
              <CellLabel>Can we message?</CellLabel>
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                <Channel ok={!lead.emailOptOut} icon={lead.emailOptOut ? MailX : Mail}>{lead.emailOptOut ? "Email opted out" : "Email"}</Channel>
                <Channel ok={!(lead.smsOptOut || !lead.phone || !lead.smsConsentAt)} icon={lead.smsOptOut || !lead.phone || !lead.smsConsentAt ? MessageSquareOff : MessageSquare}>{!lead.phone ? "No phone" : lead.smsOptOut ? "Text opted out" : !lead.smsConsentAt ? "No text consent" : "Text"}</Channel>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 empty:hidden">
                {lead.marketingOptIn && !lead.emailOptOut && <StatusPill tone="grey">Nurture opt-in</StatusPill>}
                {lead.source.startsWith("WEBSITE_") && !lead.marketingOptIn && <span className="text-xs text-muted-foreground">No marketing consent</span>}
                {lead.agentPausedAt && <span title={lead.agentPauseReason || undefined}><StatusPill tone={lead.agentPauseReason === "paused by the team" ? "amber" : "red"}>{lead.agentPauseReason === "paused by the team" ? "AI paused" : "AI paused: needs a person"}</StatusPill></span>}
              </div>
            </div>
            <div className="flex cursor-default items-end gap-2 xl:items-center" onClick={(event) => event.stopPropagation()}>
              <Button variant="outline" className={iconButton} title="Timeline" aria-label={"Timeline for " + lead.companyName} onClick={() => openTimeline(lead)}><History className="h-4 w-4" /></Button>
              <Button variant="outline" className={iconButton} title="Edit" aria-label={"Edit " + lead.companyName} onClick={() => openForm(lead)}><Pencil className="h-4 w-4" /></Button>
              <Button variant="outline" className={`${iconButton} hover:border-[#b42318]/50 hover:text-[#b42318] dark:hover:text-rose-300`} title="Delete" aria-label={"Delete " + lead.companyName} onClick={() => deleteLead(lead)}><Trash2 className="h-4 w-4" /></Button>
            </div>
          </div>
        ))}
        {!loading && visible.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3.5">
            <p className="text-[13px] text-muted-foreground">Showing {(currentPage - 1) * 25 + 1} to {Math.min(currentPage * 25, visible.length)} of {visible.length} leads</p>
            <div className="flex shrink-0 items-center gap-2">
              <span className="mr-1 text-xs text-muted-foreground">Page {currentPage} of {totalPages}</span>
              <Button variant="outline" className={pillButton} disabled={currentPage === 1} onClick={() => setPagination({ page: currentPage - 1, filterKey })}>Previous</Button>
              <Button variant="outline" className={pillButton} disabled={currentPage >= totalPages} onClick={() => setPagination({ page: currentPage + 1, filterKey })}>Next</Button>
            </div>
          </div>
        )}
      </section>

      <Dialog open={segmentOpen} onOpenChange={setSegmentOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Save segment</DialogTitle><DialogDescription>Leads join or leave this group automatically as they match these filters. Campaign enrollment uses the matches at that moment.</DialogDescription></DialogHeader>
          <div className="space-y-2"><Label htmlFor="segment-name">Segment name</Label><Input id="segment-name" className="h-10 rounded-xl" maxLength={80} value={segmentName} onChange={(event) => setSegmentName(event.target.value)} placeholder="Builders considering our services" /></div>
          <p className="text-sm text-muted-foreground">Status: {statusFilter === "ALL" ? "All" : titleCase(statusFilter)}; search: {query.trim() || "Any"}; nurture opt-in: {nurtureOnly ? "Required" : "Any"}. {visible.length} matching leads.</p>
          <DialogFooter><Button variant="outline" className={plainButton} onClick={() => setSegmentOpen(false)}>Cancel</Button><Button className={primaryButton} disabled={savingSegment || !segmentName.trim()} onClick={saveSegment}>{savingSegment ? "Saving…" : "Save segment"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Timeline */}
      <Dialog open={!!timelineFor} onOpenChange={(open) => !open && setTimelineFor(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{timelineFor?.companyName}: timeline</DialogTitle>
            <DialogDescription>Campaign messages, replies, AI answers and meetings, newest first.</DialogDescription>
          </DialogHeader>
          {!timeline ? (
            <Loader2 className="mx-auto my-8 h-5 w-5 animate-spin text-muted-foreground" />
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-border bg-muted/30 p-3 text-sm">
                <span className="min-w-0">
                  {timeline.agentPausedAt ? `AI is paused for this lead: ${timeline.agentPauseReason || "paused by the team"}.` : "AI answers this lead's replies automatically."}
                  {timeline.agentPausedUntil && ` It resumes on its own after ${new Date(timeline.agentPausedUntil).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}.`}
                  {timeline.waiting > 0 && ` ${timeline.waiting} unanswered message${timeline.waiting === 1 ? "" : "s"}.`}
                </span>
                <div className="flex flex-wrap gap-2">
                  {timeline.agentPausedAt && timeline.waiting > 0 && (
                    <Button variant="outline" className={pillButton} onClick={() => setLeadPaused(false, true)}>Resume and answer</Button>
                  )}
                  <Button variant="outline" className={pillButton} onClick={() => setLeadPaused(!timeline.agentPausedAt)}>
                    {timeline.agentPausedAt ? "Resume AI" : "Pause AI"}
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-border p-3 text-sm">
                <span className="min-w-0">{inAutoNurture ? "In the 180-day nurture." : "Not in the 180-day nurture."}</span>
                <Button variant="outline" className={pillButton} onClick={() => setAutoNurture(!inAutoNurture)}>
                  {inAutoNurture ? "Remove from nurture" : "Add to nurture"}
                </Button>
              </div>
              {timeline.profile && (
                <div className="rounded-[14px] border border-border p-3 text-sm">
                  <p className="font-medium">What the AI remembers</p>
                  <dl className="mt-1 grid gap-1 text-muted-foreground">
                    {Object.entries(timeline.profile).map(([key, value]) => (
                      <div key={key}><dt className="inline font-medium">{titleCase(key)}: </dt><dd className="inline">{value}</dd></div>
                    ))}
                  </dl>
                </div>
              )}
              {timeline.items.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">Nothing yet.</p>
              ) : (
                <ol className="space-y-2">
                  {timeline.items.map((item) => (
                    <li key={`${item.kind}-${item.id}`} className={"rounded-[14px] border p-3 text-sm " + (item.kind === "lead" ? "border-[#00b4d8]/40 bg-[#00b4d8]/5" : "border-border")}>
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-medium">{item.title}</span>
                        <span className="text-xs text-muted-foreground">
                          {item.status && <span className={item.status === "failed" ? "text-[#b42318] dark:text-rose-300" : ""}>{titleCase(item.status)} · </span>}
                          {new Date(item.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
                        </span>
                      </div>
                      {item.body && <p className="mt-1 whitespace-pre-wrap wrap-break-word text-muted-foreground">{item.body}</p>}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Add / edit lead */}
      {leadGuard}
      <Dialog open={editing !== null} onOpenChange={(open) => !open && closeEditing()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit business lead" : "Add business lead"}</DialogTitle>
            <DialogDescription>A builder or business we want to sign up.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                ["companyName", "Company name *", "Olson Homes"],
                ["contactName", "Contact person", "Jane Smith"],
                ["email", "Email *", "jane@olsonhomes.com"],
                ["phone", "Phone (+1)", "+1 (562) 596-4770"],
                ["website", "Website", "olsonhomes.com"],
                ["city", "City / State", "Long Beach, CA"],
              ] as const
            ).map(([key, label, placeholder]) => (
              <div key={key} className="space-y-1.5">
                <Label className="text-xs">{label}</Label>
                <Input
                  value={form[key]}
                  onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                  placeholder={placeholder}
                  type={key === "email" ? "email" : key === "phone" ? "tel" : "text"}
                  className="h-10 rounded-xl text-sm"
                />
              </div>
            ))}
            <div className="space-y-1.5 sm:col-span-2">
              <Label className="text-xs">Notes</Label>
              <Textarea value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} rows={3} className="rounded-xl text-sm" />
            </div>
            <label className="flex items-start gap-2 text-sm sm:col-span-2">
              <input type="checkbox" className="mt-1 accent-[#00729e]" checked={smsConsent} onChange={(e) => setSmsConsent(e.target.checked)} />
              <span>
                This person agreed to receive marketing texts
                <span className="block text-xs text-muted-foreground">Campaign SMS steps are skipped without this.</span>
              </span>
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" className={plainButton} onClick={closeEditing}>Cancel</Button>
            <Button className={primaryButton} disabled={saving} onClick={saveLead}>
              {editing ? "Save" : "Add lead"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* CSV import */}
      <Dialog open={importOpen} onOpenChange={(open) => (open ? setImportOpen(true) : closeImport())}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Import leads from CSV</DialogTitle>
            <DialogDescription>
              Columns: <span className="font-mono">company, contact, email, phone, website, city, notes, smsconsent</span>. Use yes in smsconsent only for people who agreed to marketing texts. Company and email are
              required; rows with a duplicate email are skipped.
            </DialogDescription>
          </DialogHeader>
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-[14px] border border-dashed border-border p-6 text-sm text-muted-foreground hover:border-[#00b4d8]">
            <UploadCloud className="h-6 w-6" />
            Choose a .csv file
            <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && readCsv(e.target.files[0])} />
          </label>
          {preview && (
            <div className="space-y-2 text-sm">
              <p>
                <span className="font-semibold text-[#0f8a5f] dark:text-emerald-300">{preview.rows.length} ready to import</span>
                {preview.skipped > 0 && <span className="text-muted-foreground"> · {preview.skipped} skipped (missing fields or duplicate)</span>}
              </p>
              {preview.rows.length > 0 && (
                <ul className="max-h-40 overflow-y-auto rounded-md border border-border text-xs">
                  {preview.rows.slice(0, 50).map((l) => (
                    <li key={l.email} className="flex justify-between gap-2 border-b border-border px-3 py-1.5 last:border-0">
                      <span className="truncate font-medium">{l.companyName}</span>
                      <span className="truncate text-muted-foreground">{l.email}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" className={plainButton} onClick={closeImport}>Cancel</Button>
            <Button className={primaryButton} disabled={!preview?.rows.length || saving} onClick={confirmImport}>
              Import {preview?.rows.length || ""}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
