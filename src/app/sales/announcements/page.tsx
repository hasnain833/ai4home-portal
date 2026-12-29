"use client";

import { useState, useEffect, useCallback } from "react";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useQuery, QUERY_KEYS } from "@/lib/use-query";
import { useMessagingCapabilities } from "@/lib/use-messaging-capabilities";
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { SALES_PERMISSION } from "@/lib/sales-permissions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Send,
  Mail,
  X,
  Loader2,
  AlertTriangle,
  RefreshCw,
  Save,
  Pencil,
  Clock,
  History,
  Plus,
  Plug,
  Megaphone,
} from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import RichTextEditor from "@/components/sales/RichTextEditor";
import { describeSmsCost } from "@/lib/sms-segments";
import { useAuth } from "@/contexts/AuthContext";
import { api, errorMessage } from "@/lib/api";
import { useDirty, useUnsavedChanges } from "@/lib/use-unsaved-changes";

type Announcement = {
  id: string;
  title: string;
  subject: string;
  channel: string;
  status: string;
  audienceType: string;
  segmentId: string | null;
  scheduledAt: string | null;
  sentAt: string | null;
  audienceCount: number;
  failedCount?: number;
  createdAt: string;
};

type Segment = { id: string; name: string };

type Failure = {
  id: string;
  leadId: string;
  name: string;
  contact: string;
  channel: string;
  error: string;
  failedAt: string;
};

/** Mirrors normalizeChannel/channelIncludesEmail in the announcements controller. */
function channelIncludesEmail(channel: string): boolean {
  const c = String(channel || "EMAIL").toUpperCase();
  return c === "EMAIL" || c === "BOTH";
}

// Design (Sales Hub 09). Display only.
const designCard =
  "rounded-[20px] border bg-card shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]";
const iconTile =
  "flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]";
const pillBase = "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-[3px] text-[11.5px] font-semibold whitespace-nowrap";
const th = "px-3 pt-4 pb-2.5 text-[10.5px] font-semibold tracking-[0.1em] whitespace-nowrap text-[#7890a3] uppercase";
const fieldLabel = "text-xs font-semibold text-[#7890a3]";
const fieldInput = "h-11 rounded-xl";
const rowBtn = "h-7 gap-1 rounded-full px-3 text-xs font-semibold";
const tabBtn = (on: boolean) =>
  `inline-flex items-center gap-1.5 rounded-[10px] px-3.5 py-2 text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#00b4d8] ${
    on ? "bg-card text-foreground shadow-[0_1px_3px_rgba(14,36,56,.12)]" : "text-[#3d5468] hover:text-foreground dark:text-muted-foreground"
  }`;
const CHANNEL_LABEL: Record<string, string> = { EMAIL: "Email", SMS: "SMS", BOTH: "Email + SMS" };

const statusStyles: Record<string, string> = {
  Sent: "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300",
  Queued: "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-950/40 dark:text-amber-300",
  Sending: "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-950/40 dark:text-amber-300",
  Scheduled: "bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]",
  Draft: "bg-[#eef3f6] text-[#3d5468] dark:bg-muted dark:text-muted-foreground",
  Cancelled: "bg-[#eef3f6] text-[#7890a3] line-through dark:bg-muted dark:text-muted-foreground",
  Failed: "bg-[#fdecea] text-[#b42318] dark:bg-red-950/40 dark:text-red-300",
};

export default function AnnouncementsPage() {
  const { user } = useAuth();
  const companyName = user?.companyName || null;
  const { emailConfigured, smsConfigured } = useMessagingCapabilities();
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  // Segments come straight from the shared query cache — see below.
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const confirm = useConfirm();
  const [activeTab, setActiveTab] = useState<"past" | "create">("past");

  // Set when the composer is editing an existing Draft/Scheduled announcement
  // rather than authoring a new one.
  const [editingId, setEditingId] = useState<string | null>(null);

  // SW-ANN dead-letter queue: inspect + retry failed recipients.
  const [failuresOpen, setFailuresOpen] = useState(false);
  const [failuresFor, setFailuresFor] = useState<Announcement | null>(null);
  const [failures, setFailures] = useState<Failure[]>([]);
  const [loadingFailures, setLoadingFailures] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const [form, setForm] = useState({
    title: "",
    subject: "",
    channel: "EMAIL",
    segment: "all",
    body: "",
    ctaLink: "",
    scheduleDate: "",
  });

  const loadAnnouncements = useCallback(async () => {
    try {
      setAnnouncements(await api.get<Announcement[]>("/api/sales/announcements"));
    } catch {
      // silent — surfaced via toast on actions
    } finally {
      setLoading(false);
    }
  }, []);

  const { data: cachedSegments } = useQuery<Segment[]>(QUERY_KEYS.segments);
  const segments: Segment[] = Array.isArray(cachedSegments) ? cachedSegments : [];

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount/change
    loadAnnouncements();
  }, [loadAnnouncements]);

  // Bumped whenever the composer is cleared or loaded, which makes its contents the new "saved" baseline.
  const [formVersion, setFormVersion] = useState(0);
  const { dialog: composerGuard, confirmDiscard } = useUnsavedChanges({
    dirty: useDirty(form, true, formVersion),
    itemName: form.title.trim() ? `"${form.title.trim()}"` : "this announcement",
  });

  const resetForm = () => {
    setForm({ title: "", subject: "", channel: "EMAIL", segment: "all", body: "", ctaLink: "", scheduleDate: "" });
    setEditingId(null);
    setFormVersion((v) => v + 1);
  };

  /** Load an existing Draft/Scheduled announcement back into the composer. */
  const handleEdit = async (a: Announcement) => {
    if (!(await confirmDiscard())) return;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const full = await api.get<any>(`/api/sales/announcements/${a.id}`);
      setForm({
        title: full.title || "",
        subject: full.subject || "",
        channel: full.channel || "EMAIL",
        segment: full.audienceType === "SEGMENT" && full.segmentId ? full.segmentId : "all",
        body: full.body || "",
        ctaLink: full.ctaLink || "",
        scheduleDate: full.scheduledAt
          ? new Date(full.scheduledAt).toISOString().slice(0, 16)
          : "",
      });
      setEditingId(a.id);
      setFormVersion((v) => v + 1);
      setActiveTab("create");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

 
  const submitAnnouncement = async (mode: "save" | "send") => {
    if (submitting) return;

    // Rich-text body: validate on the stripped text, not the HTML markup.
    const bodyText = form.body.replace(/<[^>]*>/g, "").replace(/&nbsp;/gi, " ").trim();
    if (!bodyText) {
      toast.error("Message body is required");
      return;
    }
    if (!form.title.trim()) {
      toast.error("Title is required");
      return;
    }

    const scheduling = !!form.scheduleDate;
    if (mode === "send" && channelIncludesEmail(form.channel) && !form.subject.trim()) {
      toast.error("Subject is required to send an email announcement");
      return;
    }

    setSubmitting(true);
    const core = {
      title: form.title,
      subject: form.subject,
      channel: form.channel,
      body: form.body,
      ctaLink: form.ctaLink || null,
      audienceType: form.segment === "all" ? "ALL" : "SEGMENT",
      segmentId: form.segment === "all" ? null : form.segment,
    };

    try {
      // Editing an existing draft -> PATCH first so the saved copy is current.
      if (editingId) {
        await api.patch(`/api/sales/announcements/${editingId}`, core);
        if (mode === "save") {
          toast.success("Draft saved. Nothing has been sent.");
          resetForm();
          setActiveTab("past");
          loadAnnouncements();
          return;
        }
        // Explicit send of the draft we just saved.
        await api.post(`/api/sales/announcements/${editingId}/send`, {
          action: scheduling ? "schedule" : "send",
          scheduledAt: scheduling ? new Date(form.scheduleDate).toISOString() : null,
        });
        toast.success(
          scheduling
            ? "Announcement scheduled — it will be sent at the set time."
            : "Announcement queued — fanning out to your leads now.",
        );
        resetForm();
        setActiveTab("past");
        loadAnnouncements();
        return;
      }

      // New announcement.
      await api.post("/api/sales/announcements", {
        ...core,
        action: mode === "save" ? "draft" : scheduling ? "schedule" : "send",
        scheduledAt: mode === "send" && scheduling ? new Date(form.scheduleDate).toISOString() : null,
      });
      toast.success(
        mode === "save"
          ? "Draft saved. Edit it any time, then send when you're ready."
          : scheduling
          ? "Announcement scheduled — it will be sent at the set time."
          : "Announcement queued — fanning out to your leads now.",
      );
      resetForm();
      setActiveTab("past");
      loadAnnouncements();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  /** Send an existing Draft straight from the list. */
  const handleSendDraft = async (a: Announcement) => {
    const ok = await confirm({
      title: `Send "${a.title}"?`,
      description:
        "This dispatches the announcement to every targeted lead right now. It cannot be unsent.",
      confirmText: "Send now",
    });
    if (!ok) return;
    try {
      await api.post(`/api/sales/announcements/${a.id}/send`, { action: "send" });
      toast.success("Announcement queued — fanning out to your leads now.");
      loadAnnouncements();
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const handleCancel = async (id: string) => {
    try {
      await api.post(`/api/sales/announcements/${id}/cancel`);
      toast.success("Scheduled announcement cancelled");
      loadAnnouncements();
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const openFailures = async (a: Announcement) => {
    setFailuresFor(a);
    setFailures([]);
    setFailuresOpen(true);
    setLoadingFailures(true);
    try {
      const data = await api.get<{ failures?: typeof failures }>(`/api/sales/announcements/${a.id}/failures`);
      setFailures(Array.isArray(data?.failures) ? data.failures : []);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setLoadingFailures(false);
    }
  };

  const handleRetry = async () => {
    if (!failuresFor) return;
    setRetrying(true);
    try {
      await api.post(`/api/sales/announcements/${failuresFor.id}/retry`);
      toast.success("Retrying failed sends — check back shortly.");
      setFailuresOpen(false);
      loadAnnouncements();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setRetrying(false);
    }
  };


  return (
    <ProtectedRoute allowedRoles={["admin", "staff"]} requiredPermission={SALES_PERMISSION.announcementsPublish}>
      <PortalLayout workspace="sales">
        {composerGuard}
        <div className="mx-auto max-w-7xl space-y-[22px]">
          {/* Header */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-[28px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">
                Broadcast Announcements
              </h1>
              <p className="mt-1.5 flex max-w-160 items-center gap-1.5 text-[15px] text-[#3d5468] dark:text-muted-foreground">
                <Mail className="h-4 w-4 shrink-0" />
                Email &amp; SMS broadcasts sent to your leads through the compliance layer.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link href="/sales/settings" className="inline-flex h-10 items-center gap-2 rounded-xl px-3 text-[13.5px] font-semibold text-[#00729e] hover:bg-[#00b4d8]/10 focus-visible:outline-2 focus-visible:outline-[#00b4d8] dark:text-[#90e0ef]">
                <Plug className="h-4 w-4" /> Integrations &rarr; Email, SMS &amp; News
              </Link>
              <div className="inline-flex flex-wrap gap-1 rounded-[14px] bg-[#e4eef3] p-1 dark:bg-muted">
                <button type="button" onClick={() => setActiveTab("past")} aria-pressed={activeTab === "past"} className={tabBtn(activeTab === "past")}>
                  <History className="h-[15px] w-[15px]" /> Past Sends
                </button>
                <button type="button" data-tour="ann-create" onClick={() => setActiveTab("create")} aria-pressed={activeTab === "create"} className={tabBtn(activeTab === "create")}>
                  <Plus className="h-[15px] w-[15px]" /> Create Broadcast
                </button>
              </div>
            </div>
          </div>

          {(!emailConfigured || !smsConfigured) && (
            <div className="flex items-start gap-2.5 rounded-[14px] bg-[#fdf1dc] px-4 py-3 text-[13px] text-[#7a4505] dark:bg-amber-950/30 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <strong>
                  {!emailConfigured && !smsConfigured
                    ? "Email and SMS are temporarily unavailable."
                    : !smsConfigured
                      ? "SMS is temporarily unavailable."
                      : "Email is temporarily unavailable."}
                </strong>{" "}
                Broadcasts on that channel cannot be sent. Set it up in{" "}
                <a href="/sales/settings" className="font-semibold underline underline-offset-2">
                  Integrations &rarr; Email, SMS &amp; News
                </a>
                .
              </span>
            </div>
          )}

          {activeTab === "past" ? (
            <div>
              {/* History list */}
              <div>
                <section className={`${designCard} overflow-hidden`}>
                  <div className="flex items-start gap-3 px-5 pt-[18px] pb-1.5 md:px-[22px]">
                    <span className={iconTile}><History className="h-[18px] w-[18px]" aria-hidden="true" /></span>
                    <div className="min-w-0">
                      <h2 className="text-lg leading-tight font-bold tracking-tight text-foreground">Send History</h2>
                      <p className="mt-0.5 text-[13px] text-[#7890a3]">Every broadcast and where it stands.</p>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    {loading ? (
                      <div className="py-16 flex justify-center text-muted-foreground">
                        <Loader2 className="h-5 w-5 animate-spin" />
                      </div>
                    ) : announcements.length === 0 ? (
                      <div className="mx-5 mb-5 mt-3 rounded-[14px] border border-dashed py-14 text-center text-sm text-[#7890a3] md:mx-[22px]">
                        No announcements yet. Click <span className={fieldLabel}>Create Broadcast</span> to send your first one.
                      </div>
                    ) : (
                      <table className="w-full min-w-180 text-left text-sm">
                        <thead>
                          <tr>
                            <th className={`${th} pl-5 md:pl-[22px]`}>Subject / Topic</th>
                            <th className={th}>Status</th>
                            <th className={th}>Audience</th>
                            <th className={th}>Date</th>
                            <th className={`${th} pr-5 md:pr-[22px]`}><span className="sr-only">Actions</span></th>
                          </tr>
                        </thead>
                        <tbody>
                          {announcements.map((a) => (
                            <tr key={a.id} className="border-t transition-colors hover:bg-[#f7fbfd] dark:hover:bg-muted/30">
                              <td className="py-3 pr-3 pl-5 md:pl-[22px]">
                                <p className="font-bold text-foreground">{a.title}</p>
                                <p className="mt-0.5 text-xs text-[#7890a3]">
                                  {[a.subject, CHANNEL_LABEL[String(a.channel || "").toUpperCase()] || a.channel].filter(Boolean).join(" · ")}
                                </p>
                              </td>
                              <td className="px-3 py-3">
                                <span className={`${pillBase} ${statusStyles[a.status] || statusStyles.Draft}`}>{a.status}</span>
                                {!!a.failedCount && (
                                  <button
                                    type="button"
                                    onClick={(e) => { e.stopPropagation(); openFailures(a); }}
                                    className="mt-1 flex items-center gap-1 text-[11.5px] font-semibold text-[#b42318] hover:underline"
                                    title="See who didn't get it, and retry"
                                  >
                                    <AlertTriangle className="h-3 w-3" />
                                    {a.failedCount} failed
                                  </button>
                                )}
                              </td>
                              <td className="px-3 py-3 text-[#3d5468] tabular-nums dark:text-muted-foreground">{a.audienceCount || "—"}</td>

                              <td className="px-3 py-3 whitespace-nowrap text-[#3d5468] tabular-nums dark:text-muted-foreground">
                                {a.sentAt
                                  ? new Date(a.sentAt).toLocaleDateString()
                                  : a.scheduledAt
                                  ? `⏱ ${new Date(a.scheduledAt).toLocaleString()}`
                                  : new Date(a.createdAt).toLocaleDateString()}
                              </td>
                              <td className="py-3 pr-5 pl-3 md:pr-[22px]">
                                <div className="flex items-center justify-end gap-1.5">
                                  {/* Editable only while nothing has gone out --
                                      matches updateAnnouncement's Draft/Scheduled guard. */}
                                  {(a.status === "Draft" || a.status === "Scheduled") && (
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      className={`${rowBtn} text-[#00729e] dark:text-[#90e0ef]`}
                                      onClick={() => handleEdit(a)}
                                    >
                                      <Pencil className="h-3 w-3" /> Edit
                                    </Button>
                                  )}
                                  {a.status === "Draft" && (
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      className={`${rowBtn} text-[#0f8a5f] hover:bg-[#e6f6ef] hover:text-[#0f8a5f]`}
                                      onClick={() => handleSendDraft(a)}
                                    >
                                      <Send className="h-3 w-3" /> Send
                                    </Button>
                                  )}
                                  {a.status === "Scheduled" && (
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      className={`${rowBtn} text-[#b42318] hover:bg-[#fdecea] hover:text-[#b42318]`}
                                      onClick={() => handleCancel(a.id)}
                                    >
                                      <X className="h-3 w-3" /> Cancel
                                    </Button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </section>
              </div>
            </div>
          ) : (
            <section className={`${designCard} max-w-3xl p-5 md:p-[22px]`}>
              <div className="mb-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-[60%] flex-1 items-start gap-3">
                    <span className={iconTile}><Megaphone className="h-[18px] w-[18px]" aria-hidden="true" /></span>
                    <div className="min-w-0">
                      <h2 className="text-lg leading-tight font-bold tracking-tight text-foreground">
                        {editingId ? "Edit Draft Announcement" : "Create Broadcast"}
                      </h2>
                      <p className="mt-0.5 text-[13px] text-[#7890a3]">
                        Broadcast to every targeted lead by email and/or SMS. Opted-out, suppressed, and (for SMS) quiet-hours contacts are skipped automatically by the compliance layer.
                      </p>
                    </div>
                  </div>
                  {editingId && (
                    <Button
                      variant="outline"
                      size="sm"
                      className={`${rowBtn} shrink-0`}
                      onClick={async () => {
                        if (!(await confirmDiscard())) return;
                        resetForm();
                        setActiveTab("past");
                      }}
                    >
                      <X className="h-3 w-3" /> Discard edit
                    </Button>
                  )}
                </div>
              </div>
              <div>
                <form
                  onSubmit={(e) => {
                    // Nothing sends on a bare submit (e.g. Enter in a text field);
                    // dispatching requires the explicit Send button.
                    e.preventDefault();
                  }}
                  className="space-y-3"
                >
                  <div className="space-y-1.5">
                    <Label htmlFor="title" className={fieldLabel}>Title / Internal Name</Label>
                    <Input
                      id="title" className={fieldInput}
                      placeholder="e.g. Rate Drop Alert or Community update"
                      value={form.title}
                      onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                      required
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label className={fieldLabel}>Channel</Label>
                      <Select value={form.channel} onValueChange={(val) => setForm((f) => ({ ...f, channel: val }))}>
                        <SelectTrigger className="h-11 w-full rounded-xl"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="EMAIL" disabled={!emailConfigured}>
                            {emailConfigured ? "Email only" : "Email only — unavailable"}
                          </SelectItem>
                          <SelectItem value="SMS" disabled={!smsConfigured}>
                            {smsConfigured ? "SMS only" : "SMS only — unavailable"}
                          </SelectItem>
                          <SelectItem value="BOTH" disabled={!emailConfigured || !smsConfigured}>
                            {emailConfigured && smsConfigured
                              ? "Email & SMS"
                              : "Email & SMS — needs both configured"}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label className={fieldLabel}>Target Audience</Label>
                      <Select value={form.segment} onValueChange={(val) => setForm((f) => ({ ...f, segment: val }))}>
                        <SelectTrigger className="h-11 w-full rounded-xl"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">All Leads (opt-in only)</SelectItem>
                          {segments.map((s) => (
                            <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {form.channel !== "SMS" && (
                    <div className="space-y-1.5">
                      <Label htmlFor="subject" className={fieldLabel}>Email Subject Line</Label>
                      <Input
                        id="subject" className={fieldInput}
                        placeholder="What recipients see in their inbox"
                        value={form.subject}
                        onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))}
                        required={form.channel !== "SMS"}
                      />
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <Label htmlFor="body" className={fieldLabel}>Message Body</Label>
                    <RichTextEditor
                      id="body"
                      value={form.body}
                      onChange={(html) => setForm((f) => ({ ...f, body: html }))}
                      placeholder="Input message content here. Merge tags like {firstName} or {companyName} are supported."
                    />
                    <p className="text-[11.5px] text-[#7890a3]">
                      Formatting is used for email. SMS recipients receive a plain-text version automatically.
                    </p>
                    {(form.channel === "SMS" || form.channel === "BOTH") && (() => {
                      const plain = form.body
                        .replace(/<[^>]*>/g, "")
                        .replace(/&nbsp;/gi, " ")
                        .trim();
                      if (!plain) return null;
                      const cost = describeSmsCost(plain, companyName);
                      return (
                        <p
                          className={`text-[11px] ${
                            cost.segments > 1 ? "text-amber-600 font-medium" : "text-muted-foreground"
                          }`}
                        >
                          SMS: {cost.characters} characters &rarr;{" "}
                          <strong>
                            {cost.segments} segment{cost.segments === 1 ? "" : "s"}
                          </strong>
                          {cost.segments > 1 && " — this costs " + cost.segments + "x a single message"}
                          {cost.segments === 1 && ` · ${cost.remaining} left before a second segment`}
                          {cost.overhead > 0 &&
                            ` (includes ${cost.overhead} chars added automatically for your company name and the opt-out line)`}
                          {cost.unicode && " · contains non-standard characters, which halves the per-segment limit"}
                        </p>
                      );
                    })()}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="cta" className={fieldLabel}>CTA Link (Optional)</Label>
                    <Input
                      id="cta" className={fieldInput}
                      placeholder="https://yourbuilder.com/new-homes"
                      value={form.ctaLink}
                      onChange={(e) => setForm((f) => ({ ...f, ctaLink: e.target.value }))}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="schedule" className={fieldLabel}>Schedule Date & Time (Optional)</Label>
                    <Input
                      id="schedule" className={fieldInput}
                      type="datetime-local"
                      value={form.scheduleDate}
                      onChange={(e) => setForm((f) => ({ ...f, scheduleDate: e.target.value }))}
                    />
                    <p className="text-[11.5px] text-[#7890a3]">Leave blank to send immediately.</p>
                  </div>

                  <div className="flex flex-col justify-end gap-2 pt-1 sm:flex-row">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={submitting}
                      onClick={() => submitAnnouncement("save")}
                      className="h-10 rounded-xl text-[13.5px] font-semibold"
                    >
                      {submitting ? (
                        <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Saving…</>
                      ) : (
                        <><Save className="h-4 w-4 mr-2" /> {editingId ? "Save changes" : "Save as draft"}</>
                      )}
                    </Button>
                    <Button
                      type="button"
                      disabled={submitting}
                      data-tour="ann-send"
                      onClick={() => submitAnnouncement("send")}
                      className="h-10 rounded-xl border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-[13.5px] font-semibold text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95"
                    >
                      {submitting ? (
                        <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Queuing…</>
                      ) : form.scheduleDate ? (
                        <><Clock className="h-4 w-4 mr-2" /> Schedule broadcast</>
                      ) : (
                        <><Send className="h-4 w-4 mr-2" /> Send broadcast now</>
                      )}
                    </Button>
                  </div>
                  <p className="text-right text-[11.5px] text-[#7890a3]">
                    Saving a draft never contacts a lead — you can edit it and send later.
                  </p>
                </form>
              </div>
            </section>
          )}
        </div>

        {/* SW-ANN dead-letter queue dialog */}
        <Dialog open={failuresOpen} onOpenChange={setFailuresOpen}>
          <DialogContent className="sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base">
                <AlertTriangle className="h-4 w-4 text-red-500" />
                Failed Sends
              </DialogTitle>
              <DialogDescription className="text-xs">
                {failuresFor
                  ? `Recipients that could not be reached for "${failuresFor.title}". Retrying re-attempts only these — anyone already delivered is skipped.`
                  : ""}
              </DialogDescription>
            </DialogHeader>

            <div className="max-h-80 overflow-y-auto rounded-[14px] border">
              {loadingFailures ? (
                <div className="py-12 flex justify-center text-muted-foreground">
                  <Loader2 className="h-5 w-5 animate-spin" />
                </div>
              ) : failures.length === 0 ? (
                <div className="py-12 text-center text-sm text-muted-foreground">
                  No failed-send records found for this broadcast.
                </div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-card">
                    <tr className="border-b text-[10.5px] font-semibold tracking-[0.1em] text-[#7890a3] uppercase">
                      <th className="py-2 px-3">Recipient</th>
                      <th className="py-2 px-3">Channel</th>
                      <th className="py-2 px-3">Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {failures.map((f) => (
                      <tr key={f.id} className="border-b last:border-0 dark:border-slate-800">
                        <td className="py-2 px-3">
                          <div className="font-medium">{f.name || "—"}</div>
                          <div className="text-[10px] text-slate-400">{f.contact}</div>
                        </td>
                        <td className="py-2 px-3">
                          <span className={`${pillBase} bg-[#eef3f6] text-[#3d5468] dark:bg-muted dark:text-muted-foreground`}>{f.channel}</span>
                        </td>
                        <td className="py-2 px-3 text-[#b42318] max-w-xs truncate" title={f.error}>{f.error}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" size="sm" onClick={() => setFailuresOpen(false)}>Close</Button>
              <Button
                size="sm"
                onClick={handleRetry}
                disabled={retrying || loadingFailures || failures.length === 0}
                className="rounded-xl border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] font-semibold text-white hover:opacity-95"
              >
                {retrying ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <RefreshCw className="h-3.5 w-3.5 mr-1.5" />}
                Retry failed sends
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </PortalLayout>
    </ProtectedRoute>
  );
}
