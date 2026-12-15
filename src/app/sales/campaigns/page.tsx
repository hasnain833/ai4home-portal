"use client";

import { useState, useEffect, useMemo } from "react";
import PortalLayout from "@/components/layout/PortalLayout";
import FeatureLocked from "@/components/layout/FeatureLocked";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { SALES_PERMISSION } from "@/lib/sales-permissions";
import { fetchKey, QUERY_KEYS } from "@/lib/use-query";
import { useMessagingCapabilities, NOT_CONFIGURED_HINT } from "@/lib/use-messaging-capabilities";
import { DEFAULT_LEAD_STATUSES, statusColor } from "@/lib/lead-statuses";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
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
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Plus,
  Mail,
  MessageSquare,
  CheckCircle,
  Play,
  Users,
  Trash2,
  Clock,
  Pencil,
  Layers,
  Activity,
  Sparkles,
  RefreshCw,
  AlertTriangle,
  Zap,
  BarChart3,
} from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { useDirty, useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { Skeleton } from "@/components/ui/skeleton";
import Link from "next/link";
import AutoNurtureWorkflow from "@/components/sales/AutoNurtureWorkflow";
import { toast } from "sonner";
import { describeSmsCost } from "@/lib/sms-segments";
import { useAuth } from "@/contexts/AuthContext";
import { api, errorMessage } from "@/lib/api";

const DEFAULT_EMAIL_SUBJECT = "Checking in from {companyName}";
const DEFAULT_EMAIL_BODY = `Hi {firstName},

I wanted to check in from {companyName} about our "{campaignName}" campaign.

If you have questions or would like to talk through next steps, you can book a time here: {bookingLink}

Best,
The {companyName} Team`;

const DEFAULT_SMS_BODY = "Hi {firstName}, just checking in from {companyName} about {campaignName}. Let me know if you need anything! Reply STOP to unsubscribe.";
const CAMPAIGN_EXCLUDED_STATUSES = new Set(["Closed Won", "Unsubscribed"]);

type EnrollableLead = {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  phone?: string | null;
  status?: string | null;
  tags?: string[];
};

const isEnrollableLead = (lead: unknown): lead is EnrollableLead => {
  return typeof lead === "object" && lead !== null && typeof (lead as { id?: unknown }).id === "string";
};

type Campaign = {
  id: string;
  name: string;
  description?: string | null;
  status: string;
  channel?: string | null;
  conversionRate?: number | string | null;
  stepsCount?: number;
  totalLeads?: number;
};
type CampaignStep = {
  id?: string;
  type: string;
  subject?: string;
  body?: string;
  delayValue?: string | number;
  delayUnit?: string;
  position?: number;
};
type CampaignDetail = Campaign & {
  steps: CampaignStep[];
  enrollments?: { leadId: string; currentStepPosition: number }[];
};
type StepDraft = { type: string; subject: string; body: string; delayValue: string | number; delayUnit: string };
type Segment = { id: string; name: string };

const buildDefaultEmailStep = (): StepDraft => ({
  type: "EMAIL",
  subject: DEFAULT_EMAIL_SUBJECT,
  body: DEFAULT_EMAIL_BODY,
  delayValue: "",
  delayUnit: "DAYS",
});

export default function CampaignsPage() {
  const { user } = useAuth();
  const companyName = user?.companyName || null;
  const { emailConfigured, smsConfigured } = useMessagingCapabilities();

  const [mode, setMode] = useState<"auto" | "manual">("auto");
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [activeSeq, setActiveSeq] = useState<Campaign | null>(null);
  const [activeSeqDetail, setActiveSeqDetail] = useState<CampaignDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Modals state
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [newSeqName, setNewSeqName] = useState("New Campaign");
  const [seqToDelete, setSeqToDelete] = useState<Campaign | null>(null);
  const [addStepModalOpen, setAddStepModalOpen] = useState(false);
  const [editingStepIndex, setEditingStepIndex] = useState<number | null>(null);
  const [newStep, setNewStep] = useState<StepDraft>(buildDefaultEmailStep());
  const { dialog: stepGuard, confirmDiscard: confirmDiscardStep } = useUnsavedChanges({
    dirty: useDirty(newStep, addStepModalOpen),
    itemName: editingStepIndex !== null ? `step ${editingStepIndex + 1}` : "the new step",
  });
  const changeStepOpen = async (open: boolean) => {
    if (open) return setAddStepModalOpen(true);
    if (!(await confirmDiscardStep())) return;
    setAddStepModalOpen(false);
    setEditingStepIndex(null);
  };
  const [generatingStepCopy, setGeneratingStepCopy] = useState(false);

  const [enrollModalOpen, setEnrollModalOpen] = useState(false);
  const [leadsForEnroll, setLeadsForEnroll] = useState<EnrollableLead[]>([]);
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  const [loadingLeads, setLoadingLeads] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [tagFilter, setTagFilter] = useState("ALL");

  // Segment-based enrollment (SW-NUR-002)
  const [segments, setSegments] = useState<Segment[]>([]);
  const [enrollMode, setEnrollMode] = useState<"leads" | "segment">("leads");
  const [selectedSegmentId, setSelectedSegmentId] = useState<string>("");
  const [enrolling, setEnrolling] = useState(false);

  const enrollLeadTags = useMemo(() => {
    const tags = new Set<string>();
    leadsForEnroll.forEach((lead) => lead.tags?.forEach((tag) => tags.add(tag)));
    return Array.from(tags).sort((a, b) => a.localeCompare(b));
  }, [leadsForEnroll]);

  const fetchCampaigns = async () => {
    setLoading(true);
    try {
      const data = await api.get<Campaign[]>("/api/sales/campaigns");
      setCampaigns(data);
      // Keep the open campaign's status in step with the list: adding a step turns Draft into
      // Ready on the server, and Launch stays disabled until the open copy hears about it.
      setActiveSeq((prev) => {
        if (!prev) return data[0] ?? null;
        const fresh = data.find((c) => c.id === prev.id);
        return fresh && fresh.status !== prev.status ? { ...prev, status: fresh.status } : prev;
      });
      setLoadError(null);
    } catch (e) {
      setLoadError(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount/change
    fetchCampaigns();
  }, []);

  useEffect(() => {
    if (!activeSeq) return;
    const fetchDetail = async () => {
      setLoadingDetail(true);
      try {
        setActiveSeqDetail(await api.get<CampaignDetail>(`/api/sales/campaigns/${activeSeq.id}`));
      } catch (e) {
        console.error(e);
      } finally {
        setLoadingDetail(false);
      }
    };
    fetchDetail();
  }, [activeSeq]);

  // Polling for real-time updates when a campaign is Active or Paused
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (activeSeq && (activeSeq.status === "Active" || activeSeq.status === "Paused")) {
      interval = setInterval(() => {
        api.get<CampaignDetail>(`/api/sales/campaigns/${activeSeq.id}`)
          .then(detail => {
            setActiveSeqDetail(detail);
            // If the campaign finished, update main state too
            if (detail.status !== activeSeq.status) {
              setActiveSeq((prev) => (prev ? { ...prev, status: detail.status } : prev));
              fetchCampaigns();
            }
          })
          .catch(err => console.error("Error polling campaign detail:", err));
      }, 3000); // Poll every 3 seconds for fast real-time feedback
    }
    return () => clearInterval(interval);
  }, [activeSeq]);

  const confirmCreateCampaign = async () => {
    if (!newSeqName) return;
    try {
      await api.post("/api/sales/campaigns", { name: newSeqName, channel: "Email & SMS" });
      setCreateModalOpen(false);
      setNewSeqName("");
      fetchCampaigns();
      toast.success("Campaign created successfully.");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const confirmDeleteCampaign = async () => {
    if (!seqToDelete) return;
    try {
      await api.delete(`/api/sales/campaigns/${seqToDelete.id}`);
      setSeqToDelete(null);
      if (activeSeq?.id === seqToDelete.id) setActiveSeq(null);
      fetchCampaigns();
      toast.success("Campaign deleted.");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const confirmAddStep = async () => {
    if (!activeSeq || !activeSeqDetail) return;

    const newSteps = [...(activeSeqDetail.steps || [])];
    if (editingStepIndex !== null) {
      newSteps[editingStepIndex] = { ...newSteps[editingStepIndex], ...newStep };
    } else {
      newSteps.push(newStep);
    }

    try {
      const saved = await api.post<{ warnings?: string[] }>(`/api/sales/campaigns/${activeSeq.id}/steps`, { steps: newSteps });
      setAddStepModalOpen(false);
      setEditingStepIndex(null);
      setNewStep(buildDefaultEmailStep());
      // Refetch campaign detail and list to update steps count
      setActiveSeqDetail(await api.get<CampaignDetail>(`/api/sales/campaigns/${activeSeq.id}`));
      fetchCampaigns();
      toast.success(editingStepIndex !== null ? "Step updated successfully." : "Step added successfully.");
      // Saving is never blocked — a tenant can draft SMS steps before SMS
      // exists — but they are told the step will not be delivered.
      for (const w of saved?.warnings || []) toast.warning(w, { duration: 8000 });
    } catch (error) {
      // Editing steps on a running campaign is refused when the new steps need
      // a channel the platform cannot currently deliver on; the message says so.
      toast.error(errorMessage(error), { duration: 10000 });
    }
  };

  const generateStepCopy = async () => {
    if (!activeSeq || newStep.type === "DELAY") return;

    setGeneratingStepCopy(true);
    try {
      const data = await api.post<{ subject?: string; body?: string; draft?: string }>("/api/sales/campaigns/generate-copy", {
        goal: `Write a ${newStep.type === "SMS" ? "short SMS" : "nurture email"} for the campaign named "${activeSeq.name}".`,
        audience: "Sales leads, homebuyers, and existing homeowner prospects",
        stepType: newStep.type,
        contextInfo: [
          `Campaign name: ${activeSeq.name}`,
          activeSeq.description ? `Campaign description: ${activeSeq.description}` : null,
          newStep.body ? `Current draft to improve: ${newStep.body}` : null,
        ].filter(Boolean).join("\n"),
      });
      setNewStep((prev) => ({
        ...prev,
        subject: prev.type === "EMAIL" ? (data.subject || prev.subject) : prev.subject,
        body: data.body || data.draft || prev.body,
      }));
      toast.success("AI copy generated.");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setGeneratingStepCopy(false);
    }
  };

  const deleteStep = async (indexToRemove: number) => {
    if (!activeSeq || !activeSeqDetail) return;
    const newSteps = activeSeqDetail.steps.filter((_, i) => i !== indexToRemove);
    try {
      await api.post(`/api/sales/campaigns/${activeSeq.id}/steps`, { steps: newSteps });
      setActiveSeqDetail(await api.get<CampaignDetail>(`/api/sales/campaigns/${activeSeq.id}`));
      fetchCampaigns();
      toast.success("Step deleted.");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const openEditStep = (step: CampaignStep, index: number) => {
    setEditingStepIndex(index);
    setNewStep({
      type: step.type,
      subject: step.subject || "",
      body: step.body || "",
      delayValue: step.delayValue || "",
      delayUnit: step.delayUnit || "DAYS"
    });
    setAddStepModalOpen(true);
  };

  const launchCampaign = async () => {
    if (!activeSeq) return;
    try {
      await api.put(`/api/sales/campaigns/${activeSeq.id}`, { status: "Active" });
      fetchCampaigns();
      setActiveSeq({ ...activeSeq, status: "Active" });
      toast.success("Campaign launched.");
    } catch (e) {
      // A launch refused for missing email/SMS credentials explains itself and
      // names the fix, so show the server's message rather than a generic one.
      toast.error(errorMessage(e), { duration: 10000 });
    }
  };


  const pauseCampaign = async () => {
    if (!activeSeq) return;
    try {
      await api.put(`/api/sales/campaigns/${activeSeq.id}`, { status: "Paused" });
      fetchCampaigns();
      setActiveSeq({ ...activeSeq, status: "Paused" });
      toast.success("Campaign paused.");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const openEnrollModal = async () => {
    setEnrollModalOpen(true);
    setEnrollMode("leads");
    setSelectedSegmentId("");
    setSearchQuery("");
    setStatusFilter("ALL");
    setTagFilter("ALL");
    setLoadingLeads(true);
    try {
      // NFR-P-001: concurrent, and the segment list comes from the cache shared
      // with the leads and announcements pages.
      const [leadsResult, segResult] = await Promise.allSettled([
        fetchKey<unknown[] | { leads?: unknown[] }>("/api/sales/leads?pageSize=200"),
        fetchKey<Segment[] | { segments?: Segment[] }>(QUERY_KEYS.segments),
      ]);
      if (leadsResult.status === "fulfilled") {
        const data = leadsResult.value;
        const allLeads = Array.isArray(data) ? data : data?.leads || [];
        setLeadsForEnroll(
          allLeads
            .filter(isEnrollableLead)
            .filter((lead) => !CAMPAIGN_EXCLUDED_STATUSES.has(String(lead.status || "")))
        );
      }
      if (segResult.status === "fulfilled") {
        const s = segResult.value;
        setSegments(Array.isArray(s) ? s : s?.segments || []);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingLeads(false);
    }
  };

  const confirmEnroll = async () => {
    if (!activeSeq) return;
    if (enrollMode === "segment" && !selectedSegmentId) {
      toast.error("Select a segment to enroll.");
      return;
    }
    if (enrollMode === "leads" && selectedLeadIds.length === 0) return;

    const payload = enrollMode === "segment"
      ? { segmentId: selectedSegmentId }
      : { leadIds: selectedLeadIds };

    setEnrolling(true);
    try {
      const r = await api.post<{ enrolledCount?: number; skippedDuplicatesCount?: number; warnings?: string[] }>(
        `/api/sales/campaigns/${activeSeq.id}/enroll`,
        payload,
      );
      setEnrollModalOpen(false);
      setSelectedLeadIds([]);
      setSelectedSegmentId("");
      const enrolled = r?.enrolledCount ?? 0;
      const skipped = r?.skippedDuplicatesCount ?? 0;
      toast.success(`Enrolled ${enrolled} lead${enrolled === 1 ? "" : "s"}${skipped ? ` (${skipped} already enrolled, skipped)` : ""}.`);
      // The campaign may contain steps on a channel this workspace cannot send.
      for (const w of r?.warnings || []) toast.warning(w, { duration: 8000 });
      fetchCampaigns();
      setActiveSeqDetail(await api.get<CampaignDetail>(`/api/sales/campaigns/${activeSeq.id}`));
    } catch (e) {
      toast.error(errorMessage(e), { duration: 10000 });
    } finally {
      setEnrolling(false);
    }
  };

  return (
    <ProtectedRoute allowedRoles={["admin", "staff"]} requiredPermission={SALES_PERMISSION.campaignsManage}>
      <PortalLayout workspace="sales">
        <div className="space-y-6 max-w-7xl mx-auto">
          {/* Automatic (built-in 180-day workflow) vs Manual (hand-built campaigns) */}
          <div className="flex justify-center">
            <div className="flex items-center gap-0.5 rounded-md bg-muted p-0.5">
              {([
                { id: "auto", label: "Automatic", icon: Zap },
                { id: "manual", label: "Manual", icon: Layers },
              ] as const).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMode(id)}
                  className={`flex items-center gap-1.5 rounded px-4 py-1.5 text-xs font-medium transition-colors ${
                    mode === id ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" /> {label}
                </button>
              ))}
            </div>
          </div>

          {mode === "auto" ? (
            user?.features?.["sales.nurture"] === false ? <FeatureLocked name="Automatic nurture" upgradePlan={user?.upgradePlans?.["sales.nurture"]} billingHref={user?.role === "admin" ? "/sales/billing" : null} /> : <AutoNurtureWorkflow />
          ) : (
          <>
          {/* Header */}
          <div className="flex justify-between items-center">
            <div>
              <h1 className="text-2xl md:text-3xl font-bold bg-linear-to-r from-primary to-primary/60 bg-clip-text text-transparent dark:from-[#b48c3c] dark:to-[#d4af6c]">
                Nurture Campaigns
              </h1>
              <p className="text-muted-foreground text-sm mt-1">
                Design multi-step email and SMS workflows to nurture builder leads.
              </p>
            </div>
            <Button onClick={() => setCreateModalOpen(true)} className="bg-[#b48c3c] text-white hover:bg-[#b48c3c]/90 gap-2 h-9 border-none">
              <Plus className="h-4 w-4" /> Create Campaign
            </Button>
          </div>

          {(!emailConfigured || !smsConfigured) && (
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-400">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <strong>
                  {!emailConfigured && !smsConfigured
                    ? "Email and SMS are temporarily unavailable."
                    : !smsConfigured
                      ? "SMS is temporarily unavailable."
                      : "Email is temporarily unavailable."}
                </strong>{" "}
                Steps on that channel will not be delivered. Set it up in{" "}
                <a href="/sales/settings" className="font-semibold underline underline-offset-2">
                  Integrations &rarr; Email, SMS &amp; News
                </a>
                .
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left Panel: List of Campaigns */}
            <div className="space-y-4">
              {loading && campaigns.length === 0 && (
                <div className="space-y-3" aria-busy="true" aria-label="Loading campaigns">
                  {[1, 2, 3].map((i) => (
                    <Skeleton key={i} className="h-20 w-full rounded-xl" />
                  ))}
                </div>
              )}
              {!!loadError && campaigns.length === 0 && !loading && (
                <ErrorState
                  size="sm"
                  className="rounded-xl border"
                  error={loadError}
                  title="Campaigns couldn't be loaded"
                  onRetry={fetchCampaigns}
                />
              )}
              {campaigns.length === 0 && !loading && !loadError && (
                <EmptyState
                  className="rounded-xl border-2 border-dashed"
                  size="sm"
                  icon={Zap}
                  title="No campaigns yet"
                  description="A campaign sends a timed series of emails and texts to the leads you enrol."
                  action={
                    <Button size="sm" onClick={() => setCreateModalOpen(true)}>
                      <Plus className="size-4" />
                      Create campaign
                    </Button>
                  }
                />
              )}
              {campaigns.map((seq) => (
                <Card
                  key={seq.id}
                  onClick={() => setActiveSeq(seq)}
                  className={`cursor-pointer transition-all duration-300 relative overflow-hidden group ${activeSeq?.id === seq.id
                    ? "border-[#b48c3c] bg-white dark:bg-slate-900 shadow-md ring-1 ring-[#b48c3c]/30"
                    : "hover:border-[#b48c3c]/50 hover:shadow-sm bg-slate-50/50 dark:bg-slate-800/20 hover:bg-white dark:hover:bg-slate-800/80"
                    }`}
                >
                  <div className={`absolute left-0 top-0 bottom-0 w-1 transition-colors duration-300 ${activeSeq?.id === seq.id ? "bg-[#b48c3c]" : "bg-transparent group-hover:bg-[#b48c3c]/40"}`} />
                  <CardHeader className="p-4 pb-2">
                    <div className="flex justify-between items-center w-full gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <CardTitle className="text-sm font-bold text-slate-800 dark:text-slate-200 truncate">
                          {seq.name}
                        </CardTitle>
                        <Badge className={`text-[10px] px-1.5 py-0 font-semibold ${seq.status === "Active" ? "bg-green-50 text-green-700 border-green-200/50 dark:bg-green-950/20 dark:text-green-400" :
                          seq.status === "Completed" ? "bg-emerald-100 text-emerald-800 border-emerald-300/50 dark:bg-emerald-900/30 dark:text-emerald-300" :
                            seq.status === "Ready" ? "bg-blue-50 text-blue-700 border-blue-200/50 dark:bg-blue-950/20 dark:text-blue-400" :
                              seq.status === "Paused" ? "bg-orange-50 text-orange-700 border-orange-200/50 dark:bg-orange-950/20 dark:text-orange-400" :
                                "bg-gray-100 text-gray-700 dark:bg-gray-800"
                          }`}>
                          {seq.status === "Completed" ? (
                            <span className="inline-flex items-center gap-0.5"><CheckCircle className="h-2.5 w-2.5" /> Completed</span>
                          ) : seq.status}
                        </Badge>
                      </div>
                      <Button variant="ghost" size="sm" onClick={(e) => { e.stopPropagation(); setSeqToDelete(seq); }} className="h-6 w-6 p-0 text-slate-400 hover:text-red-500 hover:bg-red-50 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent className="p-4 pt-0 text-xs text-muted-foreground space-y-3">
                    <div className="flex justify-between items-center">
                      <span className="flex items-center gap-1.5"><Layers className="h-3.5 w-3.5 text-slate-400" /> {seq.stepsCount} Steps</span>
                      <span className="bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-full font-medium">{seq.channel}</span>
                    </div>
                    <div className="flex justify-between items-center border-t border-slate-100 dark:border-slate-800/50 pt-3">
                      <span className="flex items-center gap-1.5 text-slate-500"><Users className="h-3.5 w-3.5" /> {seq.totalLeads || 0} Enrolled</span>
                      <span className="text-[#b48c3c] font-bold bg-[#b48c3c]/10 px-2 py-0.5 rounded-full">{seq.conversionRate} conv</span>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>

            {/* Right Panel: Active Campaign Detail View */}
            <div className="lg:col-span-2 space-y-6">
              {activeSeq ? (
                <Card className="border border-border/80">
                  <CardHeader className="border-b border-border/50 bg-slate-50/50 dark:bg-slate-900/40 p-6 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                    <div>
                      <CardTitle className="text-lg font-bold text-slate-800 dark:text-slate-100">{activeSeq.name}</CardTitle>
                      <CardDescription className="text-xs mt-1">Multi-step drip campaign flow settings.</CardDescription>
                    </div>
                    <div className="flex gap-2">
                      <Button asChild variant="outline" size="sm" className="h-8 text-xs font-semibold">
                        <Link href={`/sales/campaigns/${activeSeq.id}/analytics`}>
                          <BarChart3 className="h-3.5 w-3.5 mr-1" /> Analytics
                        </Link>
                      </Button>
                      {activeSeq.status === "Completed" ? (
                        // A completed campaign is terminal — no re-enroll / re-launch.
                        <span className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/20 dark:text-emerald-400 dark:border-emerald-900/40">
                          <CheckCircle className="h-3.5 w-3.5" /> Completed
                        </span>
                      ) : (
                        <>
                          <Button variant="outline" size="sm" className="h-8 text-xs font-semibold" onClick={openEnrollModal}>
                            <Users className="h-3.5 w-3.5 mr-1" /> Enroll Leads
                          </Button>

                          {activeSeq.status !== "Active" ? (
                            <Button size="sm" className="bg-green-600 text-white hover:bg-green-700 h-8 text-xs font-semibold" onClick={launchCampaign} disabled={activeSeq.status === "Draft"} disabledReason="Add at least one step before launching this campaign.">
                              <Play className="h-3.5 w-3.5 mr-1" /> {activeSeq.status === "Paused" ? "Resume" : "Launch"}
                            </Button>
                          ) : (
                            <Button size="sm" variant="outline" className="h-8 text-xs font-semibold text-orange-600 hover:text-orange-700 hover:bg-orange-50 border-orange-200" onClick={pauseCampaign}>
                              <Clock className="h-3.5 w-3.5 mr-1" /> Pause
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  </CardHeader>

                  <CardContent className="p-6">
                    {/* Drip Step Workflow Visualizer */}
                    <div className="space-y-6 relative border-l-2 border-dashed border-[#b48c3c]/30 ml-4 pl-8">
                      {loadingDetail ? (
                        <div className="p-8 text-center text-muted-foreground animate-pulse text-sm">
                          Loading steps...
                        </div>
                      ) : activeSeqDetail && activeSeqDetail.steps?.length > 0 ? (
                        activeSeqDetail.steps.map((step, index) => {
                          const isRunning = activeSeq.status === "Active" || activeSeq.status === "Paused" || activeSeq.status === "Completed";
                          const totalEnrollments = activeSeqDetail?.enrollments?.length || 0;
                          // currentStepPosition is the next step to run, so a step counts
                          // as done only once the pointer has moved past it.
                          const completedCount = activeSeqDetail?.enrollments?.filter((e) => e.currentStepPosition > (step.position ?? 0)).length || 0;
                          const isFullyCompleted = isRunning && totalEnrollments > 0 && completedCount === totalEnrollments;

                          return (
                            <div key={step.id} className="relative">
                              <span className={`absolute -left-11.25 top-1.5 z-10 h-6 w-6 rounded-full flex items-center justify-center text-[10px] font-bold ring-4 ring-white dark:ring-slate-900 ${isFullyCompleted ? "bg-green-500 text-white" : "bg-[#b48c3c] text-white"}`}>
                                {isFullyCompleted ? <CheckCircle className="h-4 w-4" /> : index + 1}
                              </span>
                              <div className={`relative p-5 border rounded-xl max-w-xl group transition-all duration-300 hover:shadow-md ${isFullyCompleted ? "bg-linear-to-br from-green-50/50 to-white border-green-200 dark:from-green-950/20 dark:to-slate-900" : "bg-linear-to-br from-white to-slate-50 border-slate-200 shadow-sm dark:from-slate-900 dark:to-slate-900/50"}`}>
                                <div className="flex justify-between items-center mb-3">
                                  <span className="text-sm font-bold flex items-center gap-2 text-slate-800 dark:text-slate-200">
                                    <div className={`p-1.5 rounded-md ${step.type === "EMAIL" ? "bg-[#b48c3c]/10" : step.type === "SMS" ? "bg-cyan-100 dark:bg-cyan-900/30" : "bg-slate-100 dark:bg-slate-800"}`}>
                                      {step.type === "EMAIL" ? <Mail className="h-4 w-4 text-[#b48c3c]" /> : step.type === "SMS" ? <MessageSquare className="h-4 w-4 text-cyan-600" /> : <Clock className="h-4 w-4 text-slate-500" />}
                                    </div>
                                    {step.type === "DELAY" ? "Wait Condition" : `${step.type === "EMAIL" ? `Email: "${step.subject || "No Subject"}"` : "SMS"}`}
                                    {((step.type === "SMS" && !smsConfigured) ||
                                      (step.type === "EMAIL" && !emailConfigured)) && (
                                      <Badge
                                        variant="outline"
                                        title={NOT_CONFIGURED_HINT}
                                        className="text-[9px] px-1.5 py-0 gap-1 border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-400">
                                        <AlertTriangle className="h-2.5 w-2.5" /> will not send
                                      </Badge>
                                    )}
                                  </span>
                                  <div className="flex items-center gap-3">
                                    <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                      <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-slate-400 hover:text-[#b48c3c] hover:bg-[#b48c3c]/10 rounded-full" onClick={() => openEditStep(step, index)}>
                                        <Pencil className="h-3.5 w-3.5" />
                                      </Button>
                                      <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-full" onClick={() => deleteStep(index)}>
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </Button>
                                    </div>
                                    <Badge variant="secondary" className="text-[10px] bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 font-semibold px-2 py-0.5 rounded-full border border-slate-200 dark:border-slate-700 shadow-sm">
                                      {step.delayValue ? `${step.delayValue} ${step.delayUnit || "Days"}` : "Immediate"}
                                    </Badge>
                                  </div>
                                </div>
                                {step.body && (
                                  <div className="bg-slate-50 dark:bg-slate-950/30 p-3 rounded-lg border border-slate-100 dark:border-slate-800/50">
                                    <p className="text-[12px] text-slate-600 dark:text-slate-400 leading-relaxed whitespace-pre-line">
                                      {step.body}
                                    </p>
                                  </div>
                                )}
                                {isRunning && totalEnrollments > 0 && (
                                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/60 flex justify-between items-center text-[11px] font-semibold text-slate-500">
                                    <span className="flex items-center gap-1.5"><Activity className="h-3.5 w-3.5" /> Progress Status</span>
                                    <span className={`px-2 py-0.5 rounded-full ${isFullyCompleted ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400" : "bg-blue-50 text-blue-600 dark:bg-blue-900/20 dark:text-blue-400"}`}>
                                      {completedCount} / {totalEnrollments} Leads Completed
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })
                      ) : (
                        <div className="text-center py-10 text-muted-foreground text-sm border border-dashed rounded-lg">
                          No steps configured for this campaign.
                        </div>
                      )}
                    </div>
                    <div className="mt-8 pt-4 border-t border-border/50 flex justify-center ml-4 pl-8">
                      <Button onClick={() => { setEditingStepIndex(null); setNewStep(buildDefaultEmailStep()); setAddStepModalOpen(true); }} variant="outline" size="sm" className="border-dashed hover:border-[#b48c3c] hover:text-[#b48c3c] text-muted-foreground w-full max-w-xl text-xs h-10">
                        <Plus className="h-4 w-4 mr-2" /> Add Step
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ) : null}
            </div>
          </div>
          </>
          )}
        </div>

        {/* Create Campaign Dialog */}
        <Dialog open={createModalOpen} onOpenChange={setCreateModalOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Create New Campaign</DialogTitle>
              <DialogDescription>
                Enter a name for your new campaign. You can configure the steps later.
              </DialogDescription>
            </DialogHeader>
            <div className="py-4">
              <Input
                value={newSeqName}
                onChange={(e) => setNewSeqName(e.target.value)}
                placeholder="Campaign Name"
                className="w-full"
                autoFocus
                onKeyDown={(e) => e.key === "Enter" && confirmCreateCampaign()}
              />
            </div>
            <DialogFooter className="sm:justify-end gap-2">
              <Button variant="outline" onClick={() => setCreateModalOpen(false)}>
                Cancel
              </Button>
              <Button className="bg-[#b48c3c] text-white hover:bg-[#b48c3c]/90" onClick={confirmCreateCampaign}>
                Create
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Delete Confirmation Dialog */}
        <Dialog open={!!seqToDelete} onOpenChange={(open) => !open && setSeqToDelete(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Delete Campaign</DialogTitle>
              <DialogDescription>
                Are you sure you want to delete the &ldquo;{seqToDelete?.name}&rdquo; campaign? This will also stop all active lead enrollments on this campaign. This action cannot be undone.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="sm:justify-end gap-2 mt-4">
              <Button variant="outline" onClick={() => setSeqToDelete(null)}>
                Cancel
              </Button>
              <Button variant="destructive" className="bg-red-500 hover:bg-red-600 text-white" onClick={confirmDeleteCampaign}>
                Delete
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Add Step Dialog */}
        {stepGuard}
        <Dialog open={addStepModalOpen} onOpenChange={changeStepOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{editingStepIndex !== null ? "Edit Step" : "Add Step to Flow"}</DialogTitle>
              <DialogDescription>
                {editingStepIndex !== null ? "Modify the properties of this step." : "Configure the message type, content, and delay for this step."}
              </DialogDescription>
            </DialogHeader>
            <div className="py-4 space-y-4">
              <div className="space-y-2">
                <Label>Step Type</Label>
                <Select value={newStep.type} onValueChange={(val) => {
                  let defaultBody = newStep.body;
                  let defaultSubject = newStep.subject;
                  if (val === "SMS" && !defaultBody) {
                    defaultBody = DEFAULT_SMS_BODY;
                  }
                  if (val === "EMAIL") {
                    if (!defaultBody) defaultBody = DEFAULT_EMAIL_BODY;
                    if (!defaultSubject) defaultSubject = DEFAULT_EMAIL_SUBJECT;
                  }
                  setNewStep({ ...newStep, type: val, subject: defaultSubject, body: defaultBody });
                }}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="EMAIL" disabled={!emailConfigured}>
                      {emailConfigured ? "Email" : "Email — set up email in Settings › Messaging first"}
                    </SelectItem>
                    <SelectItem value="SMS" disabled={!smsConfigured}>
                      {smsConfigured ? "SMS" : "SMS — set up SMS in Settings › Messaging first"}
                    </SelectItem>
                    <SelectItem value="DELAY">Wait Condition</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {newStep.type === "DELAY" ? (
                <div className="flex gap-2">
                  <div className="space-y-2 flex-1">
                    <Label>Delay Value</Label>
                    <Input type="number" value={newStep.delayValue} onChange={(e) => setNewStep({ ...newStep, delayValue: e.target.value })} placeholder="e.g. 3" />
                  </div>
                  <div className="space-y-2 flex-1">
                    <Label>Unit</Label>
                    <Select value={newStep.delayUnit} onValueChange={(val) => setNewStep({ ...newStep, delayUnit: val })}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="MINUTES">Minutes</SelectItem>
                        <SelectItem value="HOURS">Hours</SelectItem>
                        <SelectItem value="DAYS">Days</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              ) : (
                <>
                  {newStep.type === "EMAIL" && (
                    <div className="space-y-2">
                      <Label>Subject</Label>
                      <Input value={newStep.subject} onChange={(e) => setNewStep({ ...newStep, subject: e.target.value })} placeholder="Email Subject" />
                    </div>
                  )}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Label>Message Body</Label>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-8 w-8 border-[#b48c3c]/40 text-[#b48c3c] hover:bg-[#b48c3c]/10 hover:text-[#b48c3c]"
                        onClick={generateStepCopy}
                        disabled={generatingStepCopy || !activeSeq}
                        title={`Generate ${newStep.type === "SMS" ? "SMS" : "email"} copy with AI`}
                      >
                        <Sparkles className={`h-4 w-4 ${generatingStepCopy ? "animate-pulse" : ""}`} />
                      </Button>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      Merge tags: <code>{`{firstName}`}</code>, <code>{`{lastName}`}</code>, <code>{`{companyName}`}</code>, <code>{`{campaignName}`}</code>, <code>{`{city}`}</code>, <code>{`{bookingLink}`}</code>.
                    </p>
                    <textarea
                      className="flex w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 min-h-25"
                      value={newStep.body}
                      onChange={(e) => setNewStep({ ...newStep, body: e.target.value })}
                      placeholder={`Enter ${newStep.type} message content...`}
                    />
                    {newStep.type === "SMS" && newStep.body.trim() && (() => {
                      // The company-name prefix and opt-out line are appended
                      // server-side, so the real segment cost is invisible here.
                      const cost = describeSmsCost(newStep.body, companyName);
                      return (
                        <p
                          className={`text-[11px] ${
                            cost.segments > 1 ? "text-amber-600 font-medium" : "text-muted-foreground"
                          }`}
                        >
                          {cost.characters} characters &rarr;{" "}
                          <strong>
                            {cost.segments} segment{cost.segments === 1 ? "" : "s"}
                          </strong>
                          {cost.segments > 1
                            ? ` — billed as ${cost.segments} messages`
                            : ` · ${cost.remaining} left before a second segment`}
                          {cost.overhead > 0 && ` (${cost.overhead} chars added automatically)`}
                        </p>
                      );
                    })()}
                  </div>
                </>
              )}
            </div>
            <DialogFooter className="sm:justify-end gap-2 mt-4">
              <Button variant="outline" onClick={() => changeStepOpen(false)}>
                Cancel
              </Button>
              <Button className="bg-[#b48c3c] text-white hover:bg-[#b48c3c]/90" onClick={confirmAddStep}>
                {editingStepIndex !== null ? "Save Changes" : "Save Step"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Enroll Leads Dialog */}
        <Dialog open={enrollModalOpen} onOpenChange={(open) => !enrolling && setEnrollModalOpen(open)}>
          <DialogContent className="sm:max-w-md max-h-[80vh] flex flex-col">
            <DialogHeader>
              <DialogTitle>Enroll Leads</DialogTitle>
              <DialogDescription>
                Select leads to enroll into the &ldquo;{activeSeq?.name}&rdquo; campaign. They will start from step 1 immediately.
              </DialogDescription>
            </DialogHeader>
            <div className="py-4 overflow-hidden flex flex-col flex-1">
              {/* Enrollment mode: hand-pick leads or target a saved segment (SW-NUR-002) */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg mb-4 shrink-0">
                <button
                  type="button"
                  onClick={() => setEnrollMode("leads")}
                  disabled={enrolling}
                  className={`text-xs font-semibold py-1.5 rounded-md transition ${enrollMode === "leads" ? "bg-white dark:bg-slate-800 shadow-sm text-[#b48c3c]" : "text-muted-foreground"}`}
                >
                  Select Leads
                </button>
                <button
                  type="button"
                  onClick={() => setEnrollMode("segment")}
                  disabled={enrolling}
                  className={`text-xs font-semibold py-1.5 rounded-md transition ${enrollMode === "segment" ? "bg-white dark:bg-slate-800 shadow-sm text-[#b48c3c]" : "text-muted-foreground"}`}
                >
                  By Segment
                </button>
              </div>

              {enrollMode === "segment" ? (
                <div className="space-y-3">
                  <Label className="text-xs font-semibold">Target segment</Label>
                  {segments.length === 0 ? (
                    <p className="text-xs text-muted-foreground p-3 border border-dashed rounded-lg">
                      No saved segments yet. Create one on the Leads page, then target it here.
                    </p>
                  ) : (
                    <Select value={selectedSegmentId} onValueChange={setSelectedSegmentId} disabled={enrolling}>
                      <SelectTrigger><SelectValue placeholder="Choose a segment" /></SelectTrigger>
                      <SelectContent>
                        {segments.map((s) => (
                          <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  <p className="text-xs text-muted-foreground">
                    The segment is evaluated at enroll time — every matching lead (not already active in this campaign) is enrolled.
                  </p>
                </div>
              ) : loadingLeads ? (
                <div className="p-4 text-center text-sm text-muted-foreground animate-pulse">Loading leads...</div>
              ) : leadsForEnroll.length === 0 ? (
                <div className="p-4 text-center text-sm text-muted-foreground">No leads available.</div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_140px_140px] gap-2 mb-4">
                    <Input
                      placeholder="Search leads..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      disabled={enrolling}
                    />
                    <Select value={statusFilter} onValueChange={setStatusFilter} disabled={enrolling}>
                      <SelectTrigger className="w-35 shrink-0">
                        <SelectValue placeholder="Status" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ALL">All Statuses</SelectItem>
                        {DEFAULT_LEAD_STATUSES.filter((status) => !CAMPAIGN_EXCLUDED_STATUSES.has(status)).map((status) => (
                          <SelectItem key={status} value={status}>{status}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select value={tagFilter} onValueChange={setTagFilter} disabled={enrolling}>
                      <SelectTrigger className="w-35 shrink-0">
                        <SelectValue placeholder="Tag" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ALL">All Tags</SelectItem>
                        {enrollLeadTags.map((tag) => (
                          <SelectItem key={tag} value={tag}>{tag}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="no-scrollbar space-y-3 overflow-y-auto pr-1">
                    {(() => {
                      const enrolledLeadIds = ((activeSeqDetail?.enrollments || []) as Array<{ leadId: string }>).map((e) => e.leadId);

                      const filteredLeads = leadsForEnroll.filter((lead) => {
                        const q = searchQuery.toLowerCase();
                        const matchesSearch = !searchQuery || (
                          lead.firstName?.toLowerCase().includes(q) ||
                          lead.lastName?.toLowerCase().includes(q) ||
                          lead.email?.toLowerCase().includes(q)
                        );
                        const matchesStatus = statusFilter === "ALL" || lead.status === statusFilter;
                        const matchesTag = tagFilter === "ALL" || lead.tags?.includes(tagFilter);
                        return matchesSearch && matchesStatus && matchesTag;
                      });

                      const selectableFiltered = filteredLeads.filter((l) => !enrolledLeadIds.includes(l.id));
                      const allSelected = selectableFiltered.length > 0 && selectableFiltered.every((l) => selectedLeadIds.includes(l.id));
                      const isFiltered = searchQuery.length > 0 || statusFilter !== "ALL" || tagFilter !== "ALL";
                      const selectAllLabel = isFiltered ? `Select All Filtered (${selectableFiltered.length})` : `Select All (${selectableFiltered.length})`;

                      return (
                        <>
                          {filteredLeads.length > 0 && (
                            <div className="flex items-center space-x-2 pb-2 mb-2 border-b">
                              <Checkbox
                                checked={allSelected}
                                disabled={enrolling || selectableFiltered.length === 0}
                                onCheckedChange={(checked) => {
                                  if (checked) {
                                    const newIds = new Set(selectedLeadIds);
                                    selectableFiltered.forEach((l) => newIds.add(l.id));
                                    setSelectedLeadIds(Array.from(newIds));
                                  } else {
                                    const toRemove = new Set(selectableFiltered.map((l) => l.id));
                                    setSelectedLeadIds(selectedLeadIds.filter(id => !toRemove.has(id)));
                                  }
                                }}
                              />
                              <Label className="text-sm font-medium cursor-pointer">{selectAllLabel}</Label>
                            </div>
                          )}

                          {filteredLeads.map((lead) => {
                            const isEnrolled = enrolledLeadIds.includes(lead.id);
                            return (
                              <div key={lead.id} className={`flex items-center space-x-3 p-2 rounded-md border border-transparent ${isEnrolled ? "opacity-60 bg-slate-50 dark:bg-slate-900/50" : "hover:bg-slate-50 dark:hover:bg-slate-900 hover:border-border cursor-pointer"}`} onClick={() => {
                                if (enrolling || isEnrolled) return;
                                if (selectedLeadIds.includes(lead.id)) {
                                  setSelectedLeadIds(selectedLeadIds.filter(id => id !== lead.id));
                                } else {
                                  setSelectedLeadIds([...selectedLeadIds, lead.id]);
                                }
                              }}>
                                <Checkbox
                                  disabled={enrolling || isEnrolled}
                                  checked={isEnrolled || selectedLeadIds.includes(lead.id)}
                                  onCheckedChange={(checked) => {
                                    if (enrolling || isEnrolled) return;
                                    if (checked) {
                                      setSelectedLeadIds([...selectedLeadIds, lead.id]);
                                    } else {
                                      setSelectedLeadIds(selectedLeadIds.filter(id => id !== lead.id));
                                    }
                                  }}
                                />
                                <div className="flex-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <p className="text-sm font-semibold">{lead.firstName} {lead.lastName}</p>
                                    <div className="flex items-center gap-1.5">
                                      <Badge variant="outline" className={`rounded-full px-2 py-0.5 text-[10px] font-semibold border ${statusColor(lead.status || "New")}`}>
                                        {lead.status || "New"}
                                      </Badge>
                                      {isEnrolled && <span className="text-[10px] text-green-600 font-semibold bg-green-50 px-1.5 py-0.5 rounded-sm">Already Enrolled</span>}
                                    </div>
                                  </div>
                                  <p className="text-xs text-muted-foreground">{lead.email || lead.phone || "No contact info"}</p>
                                  {lead.tags && lead.tags.length > 0 && (
                                    <div className="flex flex-wrap gap-1 mt-1">
                                      {lead.tags.map((tag) => (
                                        <Badge key={tag} variant="secondary" className="text-[9px] font-mono tracking-tight px-1.5 py-0">
                                          {tag}
                                        </Badge>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}

                          {filteredLeads.length === 0 && (
                            <div className="text-center text-sm text-muted-foreground py-4">No leads match your search.</div>
                          )}
                        </>
                      );
                    })()}
                  </div>
                </>
              )}
            </div>
            <DialogFooter className="sm:justify-end gap-2 mt-4 pt-4 border-t">
              <Button variant="outline" onClick={() => setEnrollModalOpen(false)} disabled={enrolling}>
                Cancel
              </Button>
              <Button
                className="bg-[#b48c3c] text-white hover:bg-[#b48c3c]/90 gap-1.5"
                onClick={confirmEnroll}
                disabled={enrolling || (enrollMode === "segment" ? !selectedSegmentId : selectedLeadIds.length === 0)}
                disabledReason={
                  enrolling
                    ? undefined
                    : enrollMode === "segment"
                      ? "Choose a segment to enrol."
                      : "Select at least one lead to enrol."
                }
              >
                {enrolling && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                {enrolling
                  ? "Enrolling..."
                  : enrollMode === "segment"
                    ? "Enroll Segment"
                    : `Enroll ${selectedLeadIds.length} Leads`}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

      </PortalLayout>
    </ProtectedRoute>
  );
}
