"use client";

import { useState, useEffect, useCallback, Suspense } from "react";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useSearchParams } from "next/navigation";
import PortalLayout from "@/components/layout/PortalLayout";
import FeatureLocked from "@/components/layout/FeatureLocked";
import { useAuth } from "@/contexts/AuthContext";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { SALES_PERMISSION } from "@/lib/sales-permissions";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import MessagingSettingsTab from "@/components/sales/settings/MessagingSettingsTab";
import MappingHistoryDialog from "@/components/sales/settings/MappingHistoryDialog";
import DeadLetterTab from "@/components/sales/settings/DeadLetterTab";
import PrivacyRequestsTab from "@/components/sales/settings/PrivacyRequestsTab";
import { fetchKey, invalidate, QUERY_KEYS } from "@/lib/use-query";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
  Settings,
  Plug,
  Shield,
  Database,
  AlertCircle,
  RefreshCw,
  Plus,
  Trash2,
  Clock,
  History,
  ArrowDownToLine,
  ArrowUpFromLine,
  Loader2,
} from "lucide-react";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { tourDone } from "@/lib/onboarding";
import { useDirty, useUnsavedChanges } from "@/lib/use-unsaved-changes";

interface ConnectionStatus {
  connected: boolean;
  environment: string | null;
  instanceUrl?: string;
  syncInterval: number;
  lastSyncAt: string | null;
  lastSyncStatus: string | null;
  lastSyncMessage: string | null;
  clientIdMasked: string | null;
  syncedLeadCount?: number;
  connectedSince?: string;
  writeBackEnabled?: boolean;
}

interface FieldMapping {
  id?: string;
  salesforceField: string;
  portalField: string;
  description: string | null;
  isActive: boolean;
  isConsentField: boolean;
}

interface SyncLogEntry {
  id: string;
  direction: string;
  action: string;
  status: string;
  recordCount: number;
  errorCount: number;
  message: string | null;
  createdAt: string;
}

interface GroupedSyncLog extends SyncLogEntry {
  occurrences: number;
  /** Oldest entry in the run; equals `createdAt` when the run is a single log. */
  firstSeenAt: string;
}

function groupSyncLogs(logs: SyncLogEntry[]): GroupedSyncLog[] {
  const grouped: GroupedSyncLog[] = [];
  for (const log of logs) {
    const prev = grouped[grouped.length - 1];
    const sameIncident =
      prev &&
      prev.action === log.action &&
      prev.status === log.status &&
      prev.direction === log.direction &&
      (prev.message || "") === (log.message || "");

    if (sameIncident) {
      prev.occurrences += 1;
      prev.recordCount += log.recordCount || 0;
      prev.errorCount += log.errorCount || 0;
      // Logs arrive newest-first, so each repeat pushes the start time back.
      prev.firstSeenAt = log.createdAt;
    } else {
      grouped.push({ ...log, occurrences: 1, firstSeenAt: log.createdAt });
    }
  }
  return grouped;
}

const fadeInUp = {
  hidden: { opacity: 0, y: 15 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.3 } }
};

const staggerContainer = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.05 }
  }
};

function SettingsPageContent() {
  const { user } = useAuth();
  const crmAllowed = !!user && user.features?.["sales.salesforce"] !== false;
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState("crm");
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [bulkIngesting, setBulkIngesting] = useState(false);
  const [syncingIncremental, setSyncingIncremental] = useState(false);
  const [sfEnvironment, setSfEnvironment] = useState<"sandbox" | "production">("production");

  const [mappings, setMappings] = useState<FieldMapping[]>([]);
  const [loadingMappings, setLoadingMappings] = useState(false);
  const [addMappingOpen, setAddMappingOpen] = useState(false);
  const [newSfField, setNewSfField] = useState("");
  const [newPortalField, setNewPortalField] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newIsConsent, setNewIsConsent] = useState(false);
  const [savingMapping, setSavingMapping] = useState(false);
  const [mappingHistoryOpen, setMappingHistoryOpen] = useState(false);
  const [syncLogs, setSyncLogs] = useState<SyncLogEntry[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [defaultOwner, setDefaultOwner] = useState("Unassigned");
  const [bookingEmail, setBookingEmail] = useState("");
  const [teamMembers, setTeamMembers] = useState<{ id: string; name: string | null; email: string }[]>([]);
  const [voiceProfile, setVoiceProfile] = useState("professional");
  const [complianceOptInRequired, setComplianceOptInRequired] = useState(true);
  const [smsQuietHoursEnabled, setSmsQuietHoursEnabled] = useState(false);
  const [quietHoursStart, setQuietHoursStart] = useState(8);
  const [quietHoursEnd, setQuietHoursEnd] = useState(21);
  const [quietHoursTimezone, setQuietHoursTimezone] = useState("");
  const [savingOutreach, setSavingOutreach] = useState(false);
  const [outreachLoaded, setOutreachLoaded] = useState(false);
  const [outreachVersion, setOutreachVersion] = useState(0);
  const [suppressionList, setSuppressionList] = useState<{ id: string; value: string; reason: string; createdAt: string }[]>([]);
  const [loadingSuppression, setLoadingSuppression] = useState(false);
  const [newSuppressValue, setNewSuppressValue] = useState("");
  const [newSuppressReason, setNewSuppressReason] = useState("UNSUBSCRIBE");
  const [addingSuppression, setAddingSuppression] = useState(false);
  const [suppressionSearch, setSuppressionSearch] = useState("");
  const [suppressionPage, setSuppressionPage] = useState(1);
  const [suppressionTotalPages, setSuppressionTotalPages] = useState(1);

  const showToast = (message: string, type: "success" | "error" = "success") => {
    toast[type](message);
  };

  const fetchStatus = useCallback(async () => {
    try {
      setConnectionStatus(await api.get<typeof connectionStatus>("/api/sales/salesforce/status"));
    } catch (error) {
      console.error("Failed to fetch SF status:", error);
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  const fetchMappings = useCallback(async () => {
    setLoadingMappings(true);
    try {
      setMappings(await api.get<typeof mappings>("/api/sales/salesforce/mappings"));
    } catch (error) {
      console.error("Failed to fetch mappings:", error);
    } finally {
      setLoadingMappings(false);
    }
  }, []);
  const fetchLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const data = await api.get<{ logs?: typeof syncLogs }>("/api/sales/salesforce/logs?limit=10");
      setSyncLogs(data?.logs || []);
    } catch (error) {
      console.error("Failed to fetch logs:", error);
    } finally {
      setLoadingLogs(false);
    }
  }, []);

  const fetchCompanySettings = useCallback(async () => {
    type CompanySettings = {
      defaultLeadOwner?: string;
      voiceProfile?: string;
      complianceOptInRequired?: boolean;
      smsQuietHoursEnabled?: boolean;
      quietHoursStart?: number;
      quietHoursEnd?: number;
      quietHoursTimezone?: string;
      bookingNotificationEmail?: string | null;
    };

    const [companyResult, usersResult] = await Promise.allSettled([
      fetchKey<CompanySettings>(QUERY_KEYS.company),
      fetchKey<unknown[]>("/api/users"),
    ]);

    if (companyResult.status === "fulfilled" && companyResult.value) {
      const data = companyResult.value;
      if (data.defaultLeadOwner) setDefaultOwner(data.defaultLeadOwner);
      if (data.voiceProfile) setVoiceProfile(data.voiceProfile);
      if (data.complianceOptInRequired !== undefined) setComplianceOptInRequired(data.complianceOptInRequired);
      if (data.smsQuietHoursEnabled !== undefined) setSmsQuietHoursEnabled(data.smsQuietHoursEnabled);
      if (data.quietHoursStart !== undefined) setQuietHoursStart(data.quietHoursStart);
      if (data.quietHoursEnd !== undefined) setQuietHoursEnd(data.quietHoursEnd);
      if (data.quietHoursTimezone) setQuietHoursTimezone(data.quietHoursTimezone);
      setBookingEmail(data.bookingNotificationEmail || "");
      // Same render as the values above, so they become the "saved" baseline for unsaved-change checks.
      setOutreachVersion((v) => v + 1);
      setOutreachLoaded(true);
    } else if (companyResult.status === "rejected") {
      console.error("Failed to fetch company compliance settings:", companyResult.reason);
    }

    if (usersResult.status === "fulfilled" && Array.isArray(usersResult.value)) {
      setTeamMembers(usersResult.value as { id: string; name: string | null; email: string }[]);
    } else if (usersResult.status === "rejected") {
      console.error("Failed to fetch team members:", usersResult.reason);
    }
  }, []);

  const fetchSuppressionList = useCallback(async (page = 1, search = "") => {
    setLoadingSuppression(true);
    try {
      const data = await api.get<{ suppressedItems?: typeof suppressionList; pagination?: { totalPages?: number; page?: number } }>(
        `/api/sales/compliance/suppression?page=${page}&limit=5&search=${encodeURIComponent(search)}`,
      );
      setSuppressionList(data?.suppressedItems || []);
      setSuppressionTotalPages(data?.pagination?.totalPages || 1);
      setSuppressionPage(data?.pagination?.page || 1);
    } catch (error) {
      console.error("Failed to fetch suppression list:", error);
    } finally {
      setLoadingSuppression(false);
    }
  }, []);

  const outreachDirty = useDirty(
    [defaultOwner, bookingEmail, voiceProfile, complianceOptInRequired, smsQuietHoursEnabled, quietHoursStart, quietHoursEnd, quietHoursTimezone],
    outreachLoaded,
    outreachVersion,
  );

  const handleSaveOutreachSettings = async () => {
    setSavingOutreach(true);
    try {
      await api.put("/api/company", {
        defaultLeadOwner: defaultOwner,
        bookingNotificationEmail: bookingEmail.trim() || null,
        voiceProfile,
        complianceOptInRequired,
        smsQuietHoursEnabled,
        quietHoursStart,
        quietHoursEnd,
        quietHoursTimezone: quietHoursTimezone || null,
      });
      invalidate(QUERY_KEYS.company);
      setOutreachVersion((v) => v + 1);
      showToast("Outreach and compliance settings saved successfully.");
      tourDone("outreach-saved");
      return true;
    } catch (error) {
      showToast(errorMessage(error), "error");
      return false;
    } finally {
      setSavingOutreach(false);
    }
  };

  const { dialog: unsavedDialog } = useUnsavedChanges({
    dirty: outreachDirty,
    itemName: "your outreach and compliance settings",
    onSave: handleSaveOutreachSettings,
  });

  const handleAddSuppression = async () => {
    if (!newSuppressValue.trim()) {
      showToast("Email address or phone number is required", "error");
      return;
    }
    setAddingSuppression(true);
    try {
      await api.post("/api/sales/compliance/suppression", { value: newSuppressValue, reason: newSuppressReason });
      showToast("Successfully added to suppression list");
      setNewSuppressValue("");
      fetchSuppressionList(1, suppressionSearch);
    } catch (error) {
      showToast(errorMessage(error), "error");
    } finally {
      setAddingSuppression(false);
    }
  };

  const confirm = useConfirm();

  const handleDeleteSuppression = async (id: string) => {
    if (!(await confirm({
      title: "Remove from suppression list?",
      description: "This contact will be eligible to receive messages again.",
      confirmText: "Remove",
    }))) return;
    try {
      await api.delete("/api/sales/compliance/suppression", { id });
      showToast("Removed from suppression list");
      fetchSuppressionList(suppressionPage, suppressionSearch);
    } catch (error) {
      showToast(errorMessage(error), "error");
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount/change
    if (crmAllowed) { fetchStatus(); fetchMappings(); fetchLogs(); }
    fetchCompanySettings();
    fetchSuppressionList(1, "");
  }, [crmAllowed, fetchStatus, fetchMappings, fetchLogs, fetchCompanySettings, fetchSuppressionList]);

  useEffect(() => {
    const connected = searchParams.get("connected");
    const sfError = searchParams.get("sf_error");

    if (connected === "true" && crmAllowed) {
      showToast("Successfully connected to Salesforce!", "success");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount/change
      fetchStatus();
      fetchMappings();
      fetchLogs();
      window.history.replaceState({}, "", "/sales/settings");
    } else if (sfError) {
      showToast(`Salesforce connection failed: ${decodeURIComponent(sfError)}`, "error");
      window.history.replaceState({}, "", "/sales/settings");
    }
  }, [crmAllowed, searchParams, fetchStatus, fetchMappings, fetchLogs]);

  useEffect(() => {
    if (activeTab !== "crm" || !crmAllowed) return;
    const interval = setInterval(fetchLogs, 30000);
    return () => clearInterval(interval);
  }, [activeTab, crmAllowed, fetchLogs]);

  const handleConnectSF = async () => {
    setConnecting(true);
    try {
      const data = await api.post<{ authUrl?: string }>("/api/sales/salesforce/connect", { environment: sfEnvironment });
      if (data?.authUrl) window.location.href = data.authUrl;
      else showToast("Failed to initiate OAuth", "error");
    } catch (error) {
      showToast(errorMessage(error), "error");
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnectSF = async () => {
    if (!(await confirm({
      title: "Disconnect Salesforce?",
      description: "Disconnecting will pause all background sync.",
      confirmText: "Disconnect",
    }))) return;
    setDisconnecting(true);
    try {
      await api.post("/api/sales/salesforce/disconnect");
      showToast("Salesforce disconnected successfully");
      fetchStatus();
      fetchLogs();
    } catch (error) {
      showToast(errorMessage(error), "error");
    } finally {
      setDisconnecting(false);
    }
  };

  const handleBulkIngest = async () => {
    setBulkIngesting(true);
    try {
      const data = await api.post<{ createdCount: number; updatedCount: number; errorCount: number }>("/api/sales/salesforce/bulk-import");
      showToast(
        `Bulk import complete! Created: ${data.createdCount}, Updated: ${data.updatedCount}${data.errorCount > 0 ? `, Errors: ${data.errorCount}` : ""}`,
        data.errorCount > 0 ? "error" : "success"
      );
      fetchStatus();
      fetchLogs();
    } catch (error) {
      showToast(errorMessage(error), "error");
      fetchLogs();
    } finally {
      setBulkIngesting(false);
    }
  };

  const handleIncrementalSync = async () => {
    setSyncingIncremental(true);
    try {
      const data = await api.post<{ message?: string }>("/api/sales/salesforce/sync");
      showToast(data?.message || "Incremental sync complete");
      fetchStatus();
      fetchLogs();
    } catch (error) {
      showToast(errorMessage(error), "error");
      fetchLogs();
    } finally {
      setSyncingIncremental(false);
    }
  };

  const handleSyncIntervalChange = async (value: string) => {
    try {
      await api.patch("/api/sales/salesforce/status", { syncInterval: value });
      fetchStatus();
    } catch (error) {
      console.error("Failed to update sync interval:", error);
    }
  };

  const handleWriteBackToggle = async (enabled: boolean) => {
    setConnectionStatus((prev) => (prev ? { ...prev, writeBackEnabled: enabled } : prev));
    try {
      await api.patch("/api/sales/salesforce/status", { writeBackEnabled: enabled });
      showToast(
        enabled ? "Salesforce write-back enabled." : "Salesforce write-back disabled.",
      );
      fetchStatus();
    } catch (error) {
      console.error("[sales/settings] write-back toggle failed:", error);
      setConnectionStatus((prev) => (prev ? { ...prev, writeBackEnabled: !enabled } : prev));
      showToast("Couldn't update write-back setting. Please try again.", "error");
    }
  };


  const handleAddMapping = async () => {
    if (!newSfField.trim() || !newPortalField.trim()) return;
    setSavingMapping(true);
    try {
      await api.post("/api/sales/salesforce/mappings", {
        salesforceField: newSfField,
        portalField: newPortalField,
        description: newDescription || null,
        isConsentField: newIsConsent,
      });
      showToast("Field mapping added");
      setNewSfField("");
      setNewPortalField("");
      setNewDescription("");
      setNewIsConsent(false);
      setAddMappingOpen(false);
      fetchMappings();
    } catch (error) {
      showToast(errorMessage(error), "error");
    } finally {
      setSavingMapping(false);
    }
  };

  const handleDeleteMapping = async (id: string) => {
    try {
      await api.delete("/api/sales/salesforce/mappings", { id });
      showToast("Mapping removed");
      fetchMappings();
    } catch (error) {
      showToast(errorMessage(error), "error");
    }
  };

  const isConnected = connectionStatus?.connected ?? false;

  const formatTimeAgo = (dateStr: string | null) => {
    if (!dateStr) return "Never";
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    if (diffMins < 1) return "Just now";
    if (diffMins < 60) return `${diffMins} min ago`;
    const diffHrs = Math.floor(diffMins / 60);
    if (diffHrs < 24) return `${diffHrs}h ago`;
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  };

  const getLogStatusColor = (status: string) => {
    switch (status) {
      case "SUCCESS": return "bg-green-50 text-green-700 dark:bg-green-950/20 dark:text-green-400";
      case "WARNING": return "bg-amber-50 text-amber-700 dark:bg-amber-950/20 dark:text-amber-400";
      case "ERROR": return "bg-red-50 text-red-700 dark:bg-red-950/20 dark:text-red-400";
      default: return "bg-slate-50 text-slate-700 dark:bg-slate-950/20 dark:text-slate-400";
    }
  };

  return (
    <ProtectedRoute allowedRoles={["admin", "staff"]} requiredPermission={SALES_PERMISSION.settingsManage}>
      <PortalLayout workspace="sales">
        {unsavedDialog}
        <motion.div
          variants={staggerContainer}
          initial="hidden"
          animate="visible"
          className="space-y-6 max-w-7xl mx-auto"
        >
          {/* Header */}
          <motion.div variants={fadeInUp} className="flex justify-between items-center">
            <div>
              <h1 className="text-2xl md:text-3xl font-bold bg-linear-to-r from-primary to-primary/60 bg-clip-text text-transparent dark:from-[#b48c3c] dark:to-[#d4af6c]">
                Integrations
              </h1>
              <p className="text-muted-foreground text-sm mt-1">
                Configure Salesforce CRM connector integration, compliance rules, and custom fields metadata.
              </p>
            </div>
            <Settings className="h-6 w-6 text-[#b48c3c]" />
          </motion.div>

          <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
            <motion.div variants={fadeInUp}>
              {/* Labels run from "Privacy" to "Outreach & Compliance", and the
                  TabsTrigger primitive sets whitespace-nowrap — so equal-width
                  columns make the long ones overlap their neighbours. Size each
                  tab to its own label and scroll the row when it doesn't fit. */}
              <TabsList className="flex w-full max-w-6xl items-center justify-start gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1 min-h-10 h-auto dark:bg-slate-900/60">
                <TabsTrigger value="crm" className="flex-auto shrink-0 px-3 text-xs font-semibold rounded-lg">CRM Integrations</TabsTrigger>
                <TabsTrigger value="outreach" data-tour="outreach-tab" className="flex-auto shrink-0 px-3 text-xs font-semibold rounded-lg">Outreach & Compliance</TabsTrigger>
                <TabsTrigger value="messaging" className="flex-auto shrink-0 px-3 text-xs font-semibold rounded-lg">Email &amp; SMS</TabsTrigger>
                <TabsTrigger value="failed" className="flex-auto shrink-0 px-3 text-xs font-semibold rounded-lg">Failed Sends</TabsTrigger>
                <TabsTrigger value="privacy" className="flex-auto shrink-0 px-3 text-xs font-semibold rounded-lg">Privacy</TabsTrigger>
              </TabsList>
            </motion.div>

            <TabsContent value="messaging" className="space-y-6 focus-visible:outline-none">
              <MessagingSettingsTab />
            </TabsContent>
            <TabsContent value="failed" className="space-y-6 focus-visible:outline-none">
              <DeadLetterTab />
            </TabsContent>
            <TabsContent value="privacy" className="space-y-6 focus-visible:outline-none">
              <PrivacyRequestsTab />
            </TabsContent>
            <TabsContent value="crm" className="space-y-6 focus-visible:outline-hidden">
              {!crmAllowed ? <FeatureLocked name="CRM integrations" upgradePlan={user?.upgradePlans?.["sales.salesforce"]} billingHref={user?.role === "admin" ? "/sales/billing" : null} /> : <>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 space-y-6">
                  <Card className="border border-border/80 shadow-xs">
                    <CardHeader className="border-b border-border/40 bg-slate-50/40 dark:bg-slate-950/20">
                      <div className="flex justify-between items-center">
                        <div className="flex items-center gap-3">
                          <div className="p-2.5 bg-sky-50 dark:bg-sky-950/20 rounded-xl text-sky-600">
                            <Plug className="h-5 w-5" />
                          </div>
                          <div>
                            <CardTitle className="text-sm font-bold text-slate-800 dark:text-slate-100">Salesforce</CardTitle>
                            <CardDescription className="text-xs">Your Salesforce leads sync here automatically.</CardDescription>
                          </div>
                        </div>
                        {loadingStatus ? (
                          <Badge className="text-xs font-semibold px-2.5 py-0.5 rounded-full border border-none bg-slate-50 text-slate-500">
                            <Loader2 className="h-3 w-3 animate-spin mr-1" />
                            Loading...
                          </Badge>
                        ) : (
                          <Badge className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border border-none ${isConnected
                            ? "bg-green-50 text-green-700 dark:bg-green-950/20 dark:text-green-400"
                            : "bg-amber-50 text-amber-700 dark:bg-amber-950/20 dark:text-amber-400"
                            }`}>
                            {isConnected ? "CONNECTED" : "DISCONNECTED"}
                          </Badge>
                        )}
                      </div>
                    </CardHeader>
                    {!isConnected && !loadingStatus ? (
                    <CardContent className="p-5 space-y-5">
                      <ul className="grid gap-3 sm:grid-cols-3">
                        {[
                          { icon: ArrowDownToLine, title: "Leads come in", text: "New and updated Salesforce leads sync here every 15 minutes." },
                          { icon: ArrowUpFromLine, title: "Bookings go back", text: "AI-booked appointments and new leads show up in Salesforce." },
                          { icon: Shield, title: "Opt-outs respected", text: "Unsubscribes stay in step on both sides." },
                        ].map(({ icon: Icon, title, text }) => (
                          <li key={title} className="rounded-lg border border-border/60 p-3 space-y-1">
                            <Icon className="h-4 w-4 text-sky-600" />
                            <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">{title}</p>
                            <p className="text-[11px] text-muted-foreground leading-relaxed">{text}</p>
                          </li>
                        ))}
                      </ul>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t">
                        <div className="inline-flex rounded-lg border p-0.5 text-xs" role="radiogroup" aria-label="Which Salesforce">
                          {(["production", "sandbox"] as const).map((env) => (
                            <button
                              key={env}
                              type="button"
                              role="radio"
                              aria-checked={sfEnvironment === env}
                              onClick={() => setSfEnvironment(env)}
                              className={`px-3 py-1.5 rounded-md font-medium transition-colors ${sfEnvironment === env ? "bg-[#0F3B3D] text-white" : "text-muted-foreground hover:text-foreground"}`}
                            >
                              {env === "production" ? "Live Salesforce" : "Test (sandbox)"}
                            </button>
                          ))}
                        </div>
                        <Button data-tour="sf-connect" onClick={handleConnectSF} disabled={connecting} className="bg-sky-600 text-white hover:bg-sky-700 h-9 text-xs gap-2 border-none">
                          {connecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plug className="h-3.5 w-3.5" />}
                          {connecting ? "Opening Salesforce..." : "Connect with Salesforce"}
                        </Button>
                      </div>

                      <div className="flex items-start gap-2 rounded-lg bg-slate-50 dark:bg-slate-900/40 p-3 text-[11px] text-muted-foreground">
                        <AlertCircle className="h-3.5 w-3.5 mt-px shrink-0" />
                        <span>
                          Sign in as a Salesforce user who can see all your leads. If Salesforce says the app is blocked, your Salesforce admin approves &ldquo;AI4HB&rdquo; once under Setup &rarr; Connected Apps OAuth Usage.
                        </span>
                      </div>
                    </CardContent>
                    ) : (
                    <CardContent className="p-5 space-y-5">
                      <div className="grid grid-cols-1 sm:grid-cols-3 rounded-xl border border-border/60 divide-y sm:divide-y-0 sm:divide-x divide-border/60">
                        <div className="p-4 space-y-1">
                          <p className="text-[11px] font-medium text-muted-foreground flex items-center gap-1.5"><Database className="h-3.5 w-3.5" /> Leads synced</p>
                          <p className="text-2xl font-bold text-slate-800 dark:text-slate-100">{connectionStatus?.syncedLeadCount ?? 0}</p>
                        </div>
                        <div className="p-4 space-y-1">
                          <p className="text-[11px] font-medium text-muted-foreground flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" /> Last sync</p>
                          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                            {formatTimeAgo(connectionStatus?.lastSyncAt || null)}
                            {connectionStatus?.lastSyncStatus && (
                              <Badge className={`text-[9px] font-semibold px-1.5 py-0 border-none ${getLogStatusColor(connectionStatus.lastSyncStatus)}`}>
                                {connectionStatus.lastSyncStatus}
                              </Badge>
                            )}
                          </p>
                        </div>
                        <div className="p-4 space-y-1 min-w-0">
                          <p className="text-[11px] font-medium text-muted-foreground flex items-center gap-1.5"><Plug className="h-3.5 w-3.5" /> Salesforce org</p>
                          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                            {connectionStatus?.environment === "production" ? "Live" : "Sandbox"}
                          </p>
                          {connectionStatus?.instanceUrl && (
                            <p className="text-[11px] text-muted-foreground truncate" title={connectionStatus.instanceUrl}>
                              {connectionStatus.instanceUrl.replace("https://", "")}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="rounded-xl border border-border/60 divide-y divide-border/60">
                        <div className="flex items-center justify-between gap-4 p-4">
                          <div className="space-y-0.5">
                            <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">Sync schedule</p>
                            <p className="text-[11px] text-muted-foreground">How often new and updated Salesforce leads come in.</p>
                          </div>
                          <Select value={String(connectionStatus?.syncInterval || 15)} onValueChange={handleSyncIntervalChange}>
                            <SelectTrigger className="h-8 w-44 shrink-0 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="5">Every 5 minutes</SelectItem>
                              <SelectItem value="15">Every 15 minutes</SelectItem>
                              <SelectItem value="60">Every hour</SelectItem>
                              <SelectItem value="1440">Daily at midnight</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="flex items-center justify-between gap-4 p-4">
                          <div className="space-y-0.5">
                            <p id="sf-writeback-label" className="text-xs font-semibold text-slate-800 dark:text-slate-100">Write changes back to Salesforce</p>
                            <p className="text-[11px] text-muted-foreground max-w-md">
                              New leads, booked appointments, status changes and opt-outs from the portal are added to Salesforce.
                            </p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={!!connectionStatus?.writeBackEnabled}
                            aria-labelledby="sf-writeback-label"
                            onClick={() => handleWriteBackToggle(!connectionStatus?.writeBackEnabled)}
                            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 ${connectionStatus?.writeBackEnabled ? "bg-emerald-600" : "bg-slate-300 dark:bg-slate-700"}`}
                          >
                            <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${connectionStatus?.writeBackEnabled ? "translate-x-5" : "translate-x-0.5"}`} />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Button
                          variant="ghost"
                          onClick={handleDisconnectSF}
                          disabled={disconnecting}
                          className="text-red-500 hover:bg-red-500/10 h-9 text-xs"
                        >
                          {disconnecting ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null}
                          Disconnect
                        </Button>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            variant="outline"
                            onClick={handleIncrementalSync}
                            disabled={syncingIncremental || bulkIngesting}
                            className="gap-2 h-9 text-xs"
                            title="Bring in leads changed since the last sync"
                          >
                            <RefreshCw className={`h-3.5 w-3.5 ${syncingIncremental ? "animate-spin" : ""}`} />
                            {syncingIncremental ? "Syncing..." : "Sync now"}
                          </Button>
                          <Button
                            onClick={handleBulkIngest}
                            disabled={bulkIngesting || syncingIncremental}
                            className="bg-[#b48c3c] text-white hover:bg-[#b48c3c]/90 gap-2 h-9 text-xs border-none"
                            title="Re-import every lead from Salesforce (can take a minute)"
                          >
                            <RefreshCw className={`h-3.5 w-3.5 ${bulkIngesting ? "animate-spin" : ""}`} />
                            {bulkIngesting ? "Importing all leads..." : "Re-import all leads"}
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                    )}
                  </Card>

                  <Card className="border border-border/80 shadow-xs">
                    <CardHeader>
                      <div className="flex justify-between items-center">
                        <div>
                          <CardTitle className="text-sm font-bold flex items-center gap-2">
                            <Database className="h-4.5 w-4.5 text-[#b48c3c]" />
                            Salesforce SObject Field Mapping
                          </CardTitle>
                          <CardDescription className="text-xs">Align Lead fields in the care portal database with Salesforce API field paths.</CardDescription>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setMappingHistoryOpen(true)}
                            className="gap-1.5 h-8 text-xs text-muted-foreground"
                          >
                            <History className="h-3.5 w-3.5" />
                            History
                          </Button>
                          {isConnected && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setAddMappingOpen(true)}
                              className="gap-1.5 h-8 text-xs"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              Add Mapping
                            </Button>
                          )}
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="p-0 overflow-x-auto">
                      {loadingMappings ? (
                        <div className="p-8 flex items-center justify-center">
                          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                        </div>
                      ) : (
                        <table className="w-full text-left text-xs border-collapse">
                          <thead>
                            <tr className="bg-slate-50 dark:bg-slate-900/40 border-b border-border/50">
                              <th className="py-2.5 px-4 font-semibold text-muted-foreground pl-6">Salesforce API Field</th>
                              <th className="py-2.5 px-4 font-semibold text-muted-foreground">Care Portal Field (Destination)</th>
                              <th className="py-2.5 px-4 font-semibold text-muted-foreground">Data Purpose</th>
                              <th className="py-2.5 px-4 font-semibold text-muted-foreground">Type</th>
                              {isConnected && (
                                <th className="py-2.5 px-4 font-semibold text-muted-foreground text-right pr-6">Action</th>
                              )}
                            </tr>
                          </thead>
                          <tbody>
                            {mappings.map((mapping, idx) => (
                              <tr key={mapping.id || idx} className="border-b border-border/30 hover:bg-slate-50/40 dark:hover:bg-slate-900/10">
                                <td className="py-2.5 px-4 pl-6 font-mono font-bold text-slate-800 dark:text-slate-200">{mapping.salesforceField}</td>
                                <td className="py-2.5 px-4 font-mono font-bold text-[#b48c3c]">{mapping.portalField}</td>
                                <td className="py-2.5 px-4 pr-6 text-muted-foreground">{mapping.description || "—"}</td>
                                <td className="py-2.5 px-4">
                                  {mapping.isConsentField ? (
                                    <Badge className="bg-purple-50 text-purple-700 dark:bg-purple-950/20 dark:text-purple-400 text-[9px] border-none">
                                      Consent
                                    </Badge>
                                  ) : (
                                    <Badge variant="secondary" className="text-[9px] px-1.5 py-0">
                                      Data
                                    </Badge>
                                  )}
                                </td>
                                {isConnected && (
                                  <td className="py-2.5 px-4 text-right pr-6">
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      onClick={() => mapping.id && handleDeleteMapping(mapping.id)}
                                      className="h-7 w-7 text-red-500 hover:bg-red-500/10"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </td>
                                )}
                              </tr>
                            ))}
                            {mappings.length === 0 && (
                              <tr>
                                <td colSpan={5} className="py-8 text-center text-xs text-muted-foreground">
                                  {isConnected
                                    ? "No field mappings configured. Click 'Add Mapping' to create one."
                                    : "Connect to Salesforce to configure field mappings."
                                  }
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      )}
                    </CardContent>
                  </Card>
                </div>

                <div className="space-y-6">
                  <Card className="border border-border/80 shadow-xs">
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between">
                        <CardTitle className="text-xs font-bold flex items-center gap-2">
                          <History className="h-4.5 w-4.5 text-[#0F3B3D]" />
                          Sync Activity Logs
                        </CardTitle>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={fetchLogs}
                          className="h-6 w-6"
                        >
                          <RefreshCw className={`h-3 w-3 ${loadingLogs ? "animate-spin" : ""}`} />
                        </Button>
                      </div>
                      <CardDescription className="text-[10px]">Real-time audit trail of sync operations.</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3 pt-2">
                      {loadingLogs && syncLogs.length === 0 ? (
                        <div className="p-4 flex items-center justify-center">
                          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                        </div>
                      ) : syncLogs.length === 0 ? (
                        <p className="text-[11px] text-muted-foreground text-center py-4">
                          No sync activity recorded yet.
                        </p>
                      ) : (
                        groupSyncLogs(syncLogs).map((log) => (
                          <div key={log.id} className="p-2.5 border rounded-lg bg-slate-50/50 dark:bg-slate-900/10 text-[11px] space-y-1.5">
                            <div className="flex justify-between items-center gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                {log.direction === "OUTBOUND" ? (
                                  <ArrowUpFromLine className="h-3 w-3 shrink-0 text-blue-500" />
                                ) : (
                                  <ArrowDownToLine className="h-3 w-3 shrink-0 text-green-500" />
                                )}
                                <span className="font-semibold truncate text-slate-700 dark:text-slate-300">{log.action.replace(/_/g, " ")}</span>
                                {log.occurrences > 1 && (
                                  <Badge
                                    variant="outline"
                                    title={`${log.occurrences} identical attempts, most recent ${formatTimeAgo(log.createdAt)}`}
                                    className="shrink-0 text-[9px] font-semibold tracking-tight px-1.5 py-0 tabular-nums"
                                  >
                                    &times;{log.occurrences}
                                  </Badge>
                                )}
                              </div>
                              <Badge className={`shrink-0 text-[9px] font-semibold tracking-tight border-none ${getLogStatusColor(log.status)}`}>
                                {log.status}
                              </Badge>
                            </div>
                            <div className="flex justify-between gap-2 text-[10px] text-muted-foreground font-medium">
                              <span>
                                {log.recordCount > 0 && (
                                  <>Ingested: <strong>{log.recordCount} leads</strong></>
                                )}
                                {log.errorCount > 0 && (
                                  <span className="text-red-500 ml-2">({log.errorCount} errors)</span>
                                )}
                              </span>
                              <span className="shrink-0 text-right">
                                {log.occurrences > 1
                                  ? `${formatTimeAgo(log.firstSeenAt)} → ${formatTimeAgo(log.createdAt)}`
                                  : formatTimeAgo(log.createdAt)}
                              </span>
                            </div>
                            {log.message && log.status !== "SUCCESS" && (
                              <p className="text-[10px] text-red-500 font-mono pt-1 border-t border-dashed leading-tight">
                                {log.message}
                              </p>
                            )}
                          </div>
                        ))
                      )}
                    </CardContent>
                  </Card>
                </div>

              </div>
            </>}
            </TabsContent>

            <TabsContent value="outreach" className="space-y-6 focus-visible:outline-hidden">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              <Card className="border border-border/80 shadow-xs">
                <CardHeader>
                  <CardTitle className="text-sm font-bold flex items-center gap-2">
                    <Shield className="h-4.5 w-4.5 text-[#b48c3c]" />
                    Centralized Outreach & TCPA Compliance Safeguards
                  </CardTitle>
                  <CardDescription className="text-xs">Adjust throttling limits, default voice profile parameters, and consent requirements.</CardDescription>
                </CardHeader>
                <CardContent className="p-5 space-y-6">

                  <div className="space-y-1.5">
                    <Label htmlFor="bookingEmail" className="font-semibold text-xs">Booking notification email</Label>
                    <Input
                      id="bookingEmail"
                      type="email"
                      data-tour="booking-email"
                      value={bookingEmail}
                      onChange={(e) => setBookingEmail(e.target.value)}
                      placeholder="bookings@yourcompany.com"
                    />
                    <p className="text-xs text-muted-foreground">Gets an email for every new sales appointment, in addition to the assigned rep.</p>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="defaultOwner" className="font-semibold text-xs">Default Lead Owner Assignment</Label>
                      <Select value={defaultOwner} onValueChange={setDefaultOwner}>
                        <SelectTrigger id="defaultOwner"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Unassigned">Assign to Pool Queue</SelectItem>
                          {teamMembers.map((m) => (
                            <SelectItem key={m.id} value={m.name || m.email}>
                              {m.name || m.email}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="voiceProfile" className="font-semibold text-xs">AI Outreach Voice Profile (Tone)</Label>
                      <Select value={voiceProfile} onValueChange={setVoiceProfile}>
                        <SelectTrigger id="voiceProfile"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="professional">Formal & Direct (Trustworthy)</SelectItem>
                          <SelectItem value="friendly">Informal & Conversational (Friendly)</SelectItem>
                          <SelectItem value="energetic">Energetic & Promotional (Urgent)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="font-semibold text-xs block mb-2">Consent Validation Enforcement</Label>
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="checkbox"
                        id="consentEnforce"
                        checked={complianceOptInRequired}
                        onChange={(e) => setComplianceOptInRequired(e.target.checked)}
                        className="h-4 w-4 text-[#b48c3c] rounded"
                      />
                      <Label htmlFor="consentEnforce" className="text-xs cursor-pointer font-medium text-slate-700 dark:text-slate-300">
                        Block automated SMS if smsOptIn !== true
                      </Label>
                    </div>
                  </div>

                  <Separator />
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Clock className="h-4 w-4 text-[#b48c3c]" />
                        <Label className="font-semibold text-xs">SMS Quiet Hours</Label>
                      </div>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={smsQuietHoursEnabled}
                          onChange={(e) => setSmsQuietHoursEnabled(e.target.checked)}
                          className="h-4 w-4 accent-[#b48c3c]"
                        />
                        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                          {smsQuietHoursEnabled ? "Your own hours" : "Standard (8am–9pm)"}
                        </span>
                      </label>
                    </div>

                    {smsQuietHoursEnabled ? (
                      <div className="grid grid-cols-3 gap-3">
                        <div className="space-y-1.5">
                          <Label className="text-[11px] font-medium text-muted-foreground">Send from (hour)</Label>
                          <Select value={String(quietHoursStart)} onValueChange={(v) => setQuietHoursStart(parseInt(v))}>
                            <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {Array.from({ length: 24 }, (_, h) => (
                                <SelectItem key={h} value={String(h)}>{String(h).padStart(2, "0")}:00</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-[11px] font-medium text-muted-foreground">Send until (hour)</Label>
                          <Select value={String(quietHoursEnd)} onValueChange={(v) => setQuietHoursEnd(parseInt(v))}>
                            <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {Array.from({ length: 24 }, (_, h) => (
                                <SelectItem key={h} value={String(h + 1)}>{String(h + 1).padStart(2, "0")}:00</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-[11px] font-medium text-muted-foreground">Timezone (optional)</Label>
                          <Input
                            value={quietHoursTimezone}
                            onChange={(e) => setQuietHoursTimezone(e.target.value)}
                            placeholder="e.g. America/New_York"
                            className="h-9 text-xs"
                          />
                        </div>
                      </div>
                    ) : (
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        Campaign, announcement and automation texts go out only from 8am to 9pm in the contact&apos;s local time (11am to 8pm Eastern when their location is unknown). Turn this on to set narrower hours. You remain responsible for TCPA compliance.
                      </p>
                    )}
                    {smsQuietHoursEnabled && (
                      <p className="text-[10px] text-muted-foreground leading-relaxed">
                        Campaign and announcement texts outside these hours wait for the next allowed time; other texts are skipped. Marketing texts also stay within 8am to 9pm in the contact&apos;s local time. Leave the timezone blank to infer it per recipient (state / area code); set one to apply a single timezone to everyone.
                      </p>
                    )}
                  </div>

                  <div className="flex justify-end pt-4">
                    <Button
                      data-tour="outreach-save"
                      onClick={handleSaveOutreachSettings}
                      disabled={savingOutreach}
                      className="bg-[#b48c3c] text-white hover:bg-[#b48c3c]/90 border-none text-xs h-9 px-4"
                    >
                      {savingOutreach && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />}
                      Save Safeguards
                    </Button>
                  </div>

                </CardContent>
              </Card>

              <Card className="border border-border/80 shadow-xs">
                <CardHeader>
                  <CardTitle className="text-sm font-bold flex items-center gap-2">
                    <Database className="h-4.5 w-4.5 text-red-500" />
                    Global Suppression List (Opt-Outs & Bounces)
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Manually add or remove phone numbers (E.164) and email addresses from receiving any outbound campaigns or alerts.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-5 space-y-4">
                  <div className="flex gap-2">
                    <Input
                      placeholder="Add email or phone number to suppress..."
                      value={newSuppressValue}
                      onChange={(e) => setNewSuppressValue(e.target.value)}
                      className="h-9 text-xs"
                    />
                    <Select value={newSuppressReason} onValueChange={setNewSuppressReason}>
                      <SelectTrigger className="w-40 h-9 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="UNSUBSCRIBE">Unsubscribed</SelectItem>
                        <SelectItem value="BOUNCE">Bounced Email</SelectItem>
                        <SelectItem value="COMPLAINT">Spam Complaint</SelectItem>
                      </SelectContent>
                    </Select>
                    <Button
                      onClick={handleAddSuppression}
                      disabled={addingSuppression}
                      className="bg-red-600 hover:bg-red-700 text-white text-xs h-9 px-3 shrink-0"
                    >
                      {addingSuppression ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <Plus className="h-3 w-3 mr-1" />}
                      Suppress
                    </Button>
                  </div>

                  <div className="flex justify-between items-center pt-2">
                    <Input
                      placeholder="Filter suppression list..."
                      value={suppressionSearch}
                      onChange={(e) => {
                        setSuppressionSearch(e.target.value);
                        fetchSuppressionList(1, e.target.value);
                      }}
                      className="h-8 text-xs max-w-xs"
                    />
                  </div>

                  <div className="border border-border/40 rounded-lg overflow-hidden">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-900/40 border-b border-border/40">
                          <th className="py-2 px-3 font-semibold text-muted-foreground pl-4">Suppressed Contact</th>
                          <th className="py-2 px-3 font-semibold text-muted-foreground">Reason</th>
                          <th className="py-2 px-3 font-semibold text-muted-foreground">Suppressed Date</th>
                          <th className="py-2 px-3 font-semibold text-muted-foreground text-right pr-4">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {loadingSuppression ? (
                          <tr>
                            <td colSpan={4} className="py-8 text-center text-muted-foreground">
                              <Loader2 className="h-4 w-4 animate-spin mx-auto mb-1" />
                              Loading list...
                            </td>
                          </tr>
                        ) : suppressionList.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="py-8 text-center text-muted-foreground">
                              No suppressed contacts found.
                            </td>
                          </tr>
                        ) : (
                          suppressionList.map((item) => (
                            <tr key={item.id} className="border-b border-border/30 hover:bg-slate-50/20 dark:hover:bg-slate-900/10">
                              <td className="py-2 px-3 pl-4 font-medium text-slate-800 dark:text-slate-200">{item.value}</td>
                              <td className="py-2 px-3">
                                <Badge
                                  variant="secondary"
                                  className={`text-[9px] font-semibold px-2 py-0.5 ${item.reason === "BOUNCE"
                                      ? "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/20 dark:text-amber-300"
                                      : item.reason === "COMPLAINT"
                                        ? "bg-red-100 text-red-800 border-red-200 dark:bg-red-950/20 dark:text-red-300"
                                        : "bg-slate-100 text-slate-800 border-slate-200 dark:bg-slate-800 dark:text-slate-300"
                                    }`}
                                >
                                  {item.reason}
                                </Badge>
                              </td>
                              <td className="py-2 px-3 text-muted-foreground font-mono text-[10px]">
                                {new Date(item.createdAt).toLocaleDateString()} {new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </td>
                              <td className="py-2 px-3 text-right pr-4">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  onClick={() => handleDeleteSuppression(item.id)}
                                  className="h-6 w-6 text-red-500 hover:bg-red-500/10"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </Button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  {suppressionTotalPages > 1 && (
                    <div className="flex justify-end items-center gap-2 pt-2 text-xs">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={suppressionPage === 1 || loadingSuppression}
                        onClick={() => fetchSuppressionList(suppressionPage - 1, suppressionSearch)}
                        className="h-7 text-[11px]"
                      >
                        Previous
                      </Button>
                      <span className="text-muted-foreground font-mono">
                        Page {suppressionPage} of {suppressionTotalPages}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={suppressionPage === suppressionTotalPages || loadingSuppression}
                        onClick={() => fetchSuppressionList(suppressionPage + 1, suppressionSearch)}
                        className="h-7 text-[11px]"
                      >
                        Next
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
              </div>
            </TabsContent>

          </Tabs>
        </motion.div>

        <MappingHistoryDialog
          open={mappingHistoryOpen}
          onOpenChange={setMappingHistoryOpen}
          onRolledBack={fetchMappings}
        />

        <Dialog open={addMappingOpen} onOpenChange={setAddMappingOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Database className="h-5 w-5 text-[#b48c3c]" />
                Add Field Mapping
              </DialogTitle>
              <DialogDescription>
                Map a Salesforce SObject field to a portal Lead field.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 pt-2">
              <div className="space-y-1.5">
                <Label className="font-semibold text-xs">Salesforce API Field Name *</Label>
                <Input
                  placeholder="e.g. Company, Title, LeadSource"
                  value={newSfField}
                  onChange={(e) => setNewSfField(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="font-semibold text-xs">Portal Destination Field *</Label>
                <Input
                  placeholder="e.g. company, title, customFields.leadSource"
                  value={newPortalField}
                  onChange={(e) => setNewPortalField(e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="font-semibold text-xs">Description</Label>
                <Input
                  placeholder="What this mapping does..."
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="consentMapping"
                  checked={newIsConsent}
                  onChange={(e) => setNewIsConsent(e.target.checked)}
                  className="h-4 w-4 rounded"
                />
                <Label htmlFor="consentMapping" className="text-xs cursor-pointer font-medium">
                  This is a consent/opt-in field
                </Label>
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button variant="ghost" onClick={() => setAddMappingOpen(false)}>Cancel</Button>
              <Button
                onClick={handleAddMapping}
                disabled={savingMapping || !newSfField.trim() || !newPortalField.trim()}
                className="bg-[#b48c3c] text-white hover:bg-[#b48c3c]/90 border-none"
              >
                {savingMapping ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : null}
                Save Mapping
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

      </PortalLayout>
    </ProtectedRoute>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={
      <div className="flex items-center justify-center min-h-screen bg-slate-900/50">
        <Loader2 className="w-8 h-8 animate-spin text-[#b48c3c]" />
      </div>
    }>
      <SettingsPageContent />
    </Suspense>
  );
}
