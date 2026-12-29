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
  Cloud,
  ShieldCheck,
  Mail,
  CircleAlert,
  Lock,
  GitCompareArrows,
  ScrollText,
} from "lucide-react";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { tourDone } from "@/lib/onboarding";
import { useDirty, useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { PageLoader } from "@/components/ui/page-loader";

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

// Design (Sales Hub 16). Display only.
const designCard = "gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]";
const iconTile = "flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]";
const pillBase = "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-[3px] text-[11.5px] font-semibold whitespace-nowrap";
const pillOk = "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-500/15 dark:text-emerald-300";
const pillWarn = "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-500/15 dark:text-amber-300";
const pillBad = "bg-[#fdecea] text-[#b42318] dark:bg-red-500/15 dark:text-red-300";
const pillMute = "bg-[#eef3f6] text-[#3d5468] dark:bg-white/10 dark:text-slate-300";
const pillVio = "bg-[#efecfc] text-[#6d5bd0] dark:bg-violet-500/15 dark:text-violet-300";
const th = "px-3 pt-4 pb-2.5 text-[10.5px] font-semibold tracking-[0.1em] whitespace-nowrap text-[#7890a3] uppercase";
const cardTitle = "text-[18px] leading-[1.1] font-bold tracking-tight text-foreground";
const cardSub = "mt-0.5 text-[13px] text-[#7890a3]";
const tile = "rounded-[14px] border bg-[#f7fbfd] px-3.5 py-3 dark:bg-white/3";
const tileLabel = "flex items-center gap-1.5 text-[10.5px] font-semibold tracking-[0.1em] text-[#7890a3] uppercase";
const gradientBtn = "border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95";
const softBtn = "rounded-xl border-[#d5e2ea] bg-card text-[#0e2438] hover:bg-[#f7fbfd] dark:border-white/10 dark:text-foreground dark:hover:bg-white/5";
const pillBtn = "h-8 gap-1.5 rounded-full border-[#d5e2ea] bg-card px-3 text-[12px] font-semibold text-[#00729e] hover:bg-[#f7fbfd] dark:border-white/10 dark:text-[#90e0ef] dark:hover:bg-white/5";
const tabTrigger = "flex-auto shrink-0 gap-1.5 rounded-[10px] px-3.5 py-2 text-[13px] font-semibold text-[#3d5468] data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-[0_1px_3px_rgba(14,36,56,.12)] dark:text-muted-foreground [&_svg]:size-[15px]";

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
      case "SUCCESS": return pillOk;
      case "WARNING": return pillWarn;
      case "ERROR": return pillBad;
      default: return pillMute;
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
          <motion.div variants={fadeInUp} className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-[28px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">
                Integrations
              </h1>
              <p className="mt-1.5 max-w-160 text-[15px] text-[#3d5468] dark:text-muted-foreground">
                Configure Salesforce CRM connector integration, compliance rules, and custom fields metadata.
              </p>
            </div>
          </motion.div>

          <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
            <motion.div variants={fadeInUp}>
              {/* Labels run from "Privacy" to "Outreach & Compliance", and the
                  TabsTrigger primitive sets whitespace-nowrap — so equal-width
                  columns make the long ones overlap their neighbours. Size each
                  tab to its own label and scroll the row when it doesn't fit. */}
              <TabsList className="flex h-auto min-h-10 w-full max-w-6xl items-center justify-start gap-1 overflow-x-auto rounded-[14px] bg-[#e4eef3] p-1 sm:w-fit dark:bg-white/10">
                <TabsTrigger value="crm" className={tabTrigger}><Cloud aria-hidden="true" />CRM Integrations</TabsTrigger>
                <TabsTrigger value="outreach" data-tour="outreach-tab" className={tabTrigger}><ShieldCheck aria-hidden="true" />Outreach & Compliance</TabsTrigger>
                <TabsTrigger value="messaging" className={tabTrigger}><Mail aria-hidden="true" />Email &amp; SMS</TabsTrigger>
                <TabsTrigger value="failed" className={tabTrigger}><CircleAlert aria-hidden="true" />Failed Sends</TabsTrigger>
                <TabsTrigger value="privacy" className={tabTrigger}><Lock aria-hidden="true" />Privacy</TabsTrigger>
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
              <div className="space-y-6">
                  <Card className={designCard}>
                    <CardHeader className="px-5 pt-5 sm:px-6">
                      <div className="flex justify-between items-start gap-3">
                        <div className="flex items-start gap-3">
                          <span className={iconTile}>
                            <Cloud className="h-[18px] w-[18px]" />
                          </span>
                          <div>
                            <CardTitle className={cardTitle}>Salesforce</CardTitle>
                            <CardDescription className={cardSub}>Your Salesforce leads sync here automatically.</CardDescription>
                          </div>
                        </div>
                        {loadingStatus ? (
                          <span className={`${pillBase} ${pillMute}`}>
                            <Loader2 className="h-3 w-3 animate-spin" />
                            Loading...
                          </span>
                        ) : (
                          <span className={`${pillBase} ${isConnected ? pillOk : pillWarn}`}>
                            {isConnected ? "Connected" : "Disconnected"}
                          </span>
                        )}
                      </div>
                    </CardHeader>
                    {!isConnected && !loadingStatus ? (
                    <CardContent className="space-y-5 p-5 sm:px-6">
                      <ul className="grid gap-3 sm:grid-cols-3">
                        {[
                          { icon: ArrowDownToLine, title: "Leads come in", text: "New and updated Salesforce leads sync here every 15 minutes." },
                          { icon: ArrowUpFromLine, title: "Bookings go back", text: "AI-booked appointments and new leads show up in Salesforce." },
                          { icon: Shield, title: "Opt-outs respected", text: "Unsubscribes stay in step on both sides." },
                        ].map(({ icon: Icon, title, text }) => (
                          <li key={title} className={`${tile} space-y-1.5`}>
                            <Icon className="h-4 w-4 text-[#00729e] dark:text-[#90e0ef]" />
                            <p className="text-[13px] font-semibold text-foreground">{title}</p>
                            <p className="text-[12px] leading-relaxed text-[#7890a3]">{text}</p>
                          </li>
                        ))}
                      </ul>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t">
                        <div className="inline-flex rounded-xl bg-[#e4eef3] p-1 text-[13px] dark:bg-white/10" role="radiogroup" aria-label="Which Salesforce">
                          {(["production", "sandbox"] as const).map((env) => (
                            <button
                              key={env}
                              type="button"
                              role="radio"
                              aria-checked={sfEnvironment === env}
                              onClick={() => setSfEnvironment(env)}
                              className={`px-3 py-1.5 rounded-[10px] font-semibold transition-colors ${sfEnvironment === env ? "bg-card text-foreground shadow-[0_1px_3px_rgba(14,36,56,.12)]" : "text-[#3d5468] hover:text-foreground dark:text-muted-foreground"}`}
                            >
                              {env === "production" ? "Live Salesforce" : "Test (sandbox)"}
                            </button>
                          ))}
                        </div>
                        <Button data-tour="sf-connect" onClick={handleConnectSF} disabled={connecting} className={`h-10 gap-2 rounded-xl px-4 text-[13px] font-semibold ${gradientBtn}`}>
                          {connecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plug className="h-3.5 w-3.5" />}
                          {connecting ? "Opening Salesforce..." : "Connect with Salesforce"}
                        </Button>
                      </div>

                      <div className="flex items-start gap-2.5 rounded-[14px] bg-[#00b4d8]/10 px-3.5 py-3 text-[13px] text-[#005f84] dark:text-[#90e0ef]">
                        <AlertCircle className="h-4 w-4 mt-px shrink-0" />
                        <span>
                          Sign in as a Salesforce user who can see all your leads. If Salesforce says the app is blocked, your Salesforce admin approves &ldquo;AI4HB&rdquo; once under Setup &rarr; Connected Apps OAuth Usage.
                        </span>
                      </div>
                    </CardContent>
                    ) : (
                    <CardContent className="space-y-5 p-5 sm:px-6">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div className={`${tile} space-y-1`}>
                          <p className={tileLabel}><Database className="h-3.5 w-3.5" /> Leads synced</p>
                          <p className="text-[18px] font-bold tabular-nums text-foreground">{connectionStatus?.syncedLeadCount ?? 0}</p>
                        </div>
                        <div className={`${tile} space-y-1`}>
                          <p className={tileLabel}><Clock className="h-3.5 w-3.5" /> Last sync</p>
                          <p className="text-[18px] font-bold text-foreground flex flex-wrap items-center gap-2">
                            {formatTimeAgo(connectionStatus?.lastSyncAt || null)}
                            {connectionStatus?.lastSyncStatus && (
                              <span className={`${pillBase} ${getLogStatusColor(connectionStatus.lastSyncStatus)}`}>
                                {connectionStatus.lastSyncStatus}
                              </span>
                            )}
                          </p>
                        </div>
                        <div className={`${tile} min-w-0 space-y-1`}>
                          <p className={tileLabel}><Plug className="h-3.5 w-3.5" /> Salesforce org</p>
                          <p className="text-[18px] font-bold text-foreground">
                            {connectionStatus?.environment === "production" ? "Live" : "Sandbox"}
                          </p>
                          {connectionStatus?.instanceUrl && (
                            <p className="text-[12px] text-[#7890a3] truncate" title={connectionStatus.instanceUrl}>
                              {connectionStatus.instanceUrl.replace("https://", "")}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="rounded-[14px] border divide-y">
                        <div className="flex items-center justify-between gap-4 p-4">
                          <div className="space-y-0.5">
                            <p className="text-[14px] font-semibold text-foreground">Sync schedule</p>
                            <p className="text-[12px] text-[#7890a3]">How often new and updated Salesforce leads come in.</p>
                          </div>
                          <Select value={String(connectionStatus?.syncInterval || 15)} onValueChange={handleSyncIntervalChange}>
                            <SelectTrigger className="h-10 w-44 shrink-0 rounded-xl text-[13px]"><SelectValue /></SelectTrigger>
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
                            <p id="sf-writeback-label" className="text-[14px] font-semibold text-foreground">Write changes back to Salesforce</p>
                            <p className="text-[12px] text-[#7890a3] max-w-md">
                              New leads, booked appointments, status changes and opt-outs from the portal are added to Salesforce.
                            </p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={!!connectionStatus?.writeBackEnabled}
                            aria-labelledby="sf-writeback-label"
                            onClick={() => handleWriteBackToggle(!connectionStatus?.writeBackEnabled)}
                            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00b4d8] focus-visible:ring-offset-2 ${connectionStatus?.writeBackEnabled ? "bg-[#00729e]" : "bg-[#d6e4ec] dark:bg-slate-700"}`}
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
                          className="h-10 rounded-xl text-[13px] font-semibold text-[#b42318] hover:bg-[#fdecea] hover:text-[#b42318] dark:text-red-300 dark:hover:bg-red-500/10"
                        >
                          {disconnecting ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null}
                          Disconnect
                        </Button>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            variant="outline"
                            onClick={handleIncrementalSync}
                            disabled={syncingIncremental || bulkIngesting}
                            className={`h-10 gap-2 text-[13px] font-semibold ${softBtn}`}
                            title="Bring in leads changed since the last sync"
                          >
                            <RefreshCw className={`h-3.5 w-3.5 ${syncingIncremental ? "animate-spin" : ""}`} />
                            {syncingIncremental ? "Syncing..." : "Sync now"}
                          </Button>
                          <Button
                            onClick={handleBulkIngest}
                            disabled={bulkIngesting || syncingIncremental}
                            className={`h-10 gap-2 rounded-xl text-[13px] font-semibold ${gradientBtn}`}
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

                <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[3fr_2fr]">
                  <Card className={`${designCard} min-w-0`}>
                    <CardHeader className="px-5 pt-5 pb-2 sm:px-6">
                      <div className="flex flex-wrap justify-between items-start gap-3">
                        <div className="flex min-w-0 flex-1 items-start gap-3">
                          <span className={iconTile}><GitCompareArrows className="h-[18px] w-[18px]" /></span>
                          <div className="min-w-0">
                          <CardTitle className={cardTitle}>
                            Salesforce SObject Field Mapping
                          </CardTitle>
                          <CardDescription className={cardSub}>Align Lead fields in the care portal database with Salesforce API field paths.</CardDescription>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setMappingHistoryOpen(true)}
                            className="h-8 gap-1.5 rounded-full text-[12px] font-semibold text-[#3d5468] dark:text-muted-foreground"
                          >
                            <History className="h-3.5 w-3.5" />
                            History
                          </Button>
                          {isConnected && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setAddMappingOpen(true)}
                              className={pillBtn}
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
                        <table className="w-full text-left text-sm border-collapse">
                          <thead>
                            <tr className="border-b">
                              <th className={`${th} pl-6`}>Salesforce API Field</th>
                              <th className={th}>Care Portal Field (Destination)</th>
                              <th className={th}>Data Purpose</th>
                              <th className={th}>Type</th>
                              {isConnected && (
                                <th className={`${th} text-right pr-6`}>Action</th>
                              )}
                            </tr>
                          </thead>
                          <tbody>
                            {mappings.map((mapping, idx) => (
                              <tr key={mapping.id || idx} className="border-b last:border-b-0 hover:bg-[#f7fbfd] dark:hover:bg-white/3">
                                <td className="py-3 px-3 pl-6 font-mono text-[12.5px] text-[#3d5468] dark:text-slate-300">{mapping.salesforceField}</td>
                                <td className="py-3 px-3 font-semibold text-foreground">{mapping.portalField}</td>
                                <td className="py-3 px-3 text-[13px] text-[#3d5468] dark:text-muted-foreground">{mapping.description || "—"}</td>
                                <td className="py-3 px-3">
                                  {mapping.isConsentField ? (
                                    <span className={`${pillBase} ${pillVio}`}>
                                      Consent
                                    </span>
                                  ) : (
                                    <span className={`${pillBase} ${pillMute}`}>
                                      Data
                                    </span>
                                  )}
                                </td>
                                {isConnected && (
                                  <td className="py-3 px-3 text-right pr-6">
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      onClick={() => mapping.id && handleDeleteMapping(mapping.id)}
                                      className="h-8 w-8 rounded-full text-[#b42318] hover:bg-[#fdecea] hover:text-[#b42318] dark:text-red-300 dark:hover:bg-red-500/10"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </td>
                                )}
                              </tr>
                            ))}
                            {mappings.length === 0 && (
                              <tr>
                                <td colSpan={5} className="py-8 text-center text-[13px] text-[#7890a3]">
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

                <div className="space-y-6">
                  <Card className={designCard}>
                    <CardHeader className="px-5 pt-5 pb-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-3">
                          <span className={iconTile}><ScrollText className="h-[18px] w-[18px]" /></span>
                          <div className="min-w-0">
                            <CardTitle className={cardTitle}>
                              Sync Activity Logs
                            </CardTitle>
                            <CardDescription className={cardSub}>Real-time audit trail of sync operations.</CardDescription>
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={fetchLogs}
                          className="h-8 w-8 shrink-0 rounded-full text-[#00729e] hover:bg-[#00b4d8]/10 dark:text-[#90e0ef]"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${loadingLogs ? "animate-spin" : ""}`} />
                        </Button>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-2.5 px-5 pb-5">
                      {loadingLogs && syncLogs.length === 0 ? (
                        <div className="p-4 flex items-center justify-center">
                          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                        </div>
                      ) : syncLogs.length === 0 ? (
                        <p className="text-[13px] text-[#7890a3] text-center py-4">
                          No sync activity recorded yet.
                        </p>
                      ) : (
                        groupSyncLogs(syncLogs).map((log) => (
                          <div key={log.id} className="rounded-[14px] border bg-[#f7fbfd] px-3.5 py-3 text-[12.5px] space-y-1.5 dark:bg-white/3">
                            <div className="flex justify-between items-center gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                {log.direction === "OUTBOUND" ? (
                                  <ArrowUpFromLine className="h-3.5 w-3.5 shrink-0 text-[#00729e] dark:text-[#90e0ef]" />
                                ) : (
                                  <ArrowDownToLine className="h-3.5 w-3.5 shrink-0 text-[#0f8a5f]" />
                                )}
                                <span className="font-semibold truncate text-foreground">{log.action.replace(/_/g, " ")}</span>
                                {log.occurrences > 1 && (
                                  <Badge
                                    variant="outline"
                                    title={`${log.occurrences} identical attempts, most recent ${formatTimeAgo(log.createdAt)}`}
                                    className={`${pillBase} ${pillMute} border-0 tabular-nums`}
                                  >
                                    &times;{log.occurrences}
                                  </Badge>
                                )}
                              </div>
                              <span className={`${pillBase} ${getLogStatusColor(log.status)}`}>
                                {log.status}
                              </span>
                            </div>
                            <div className="flex justify-between gap-2 text-[11.5px] text-[#7890a3] font-medium">
                              <span>
                                {log.recordCount > 0 && (
                                  <>Ingested: <strong>{log.recordCount} leads</strong></>
                                )}
                                {log.errorCount > 0 && (
                                  <span className="text-[#b42318] ml-2 dark:text-red-300">({log.errorCount} errors)</span>
                                )}
                              </span>
                              <span className="shrink-0 text-right">
                                {log.occurrences > 1
                                  ? `${formatTimeAgo(log.firstSeenAt)} → ${formatTimeAgo(log.createdAt)}`
                                  : formatTimeAgo(log.createdAt)}
                              </span>
                            </div>
                            {log.message && log.status !== "SUCCESS" && (
                              <p className="text-[11px] text-[#b42318] font-mono pt-1.5 border-t border-dashed leading-tight dark:text-red-300">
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

              </div>
            </>}
            </TabsContent>

            <TabsContent value="outreach" className="space-y-6 focus-visible:outline-hidden">
              <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
              <Card className={designCard}>
                <CardHeader className="border-b px-6 pt-5">
                  <div className="flex items-start gap-3">
                  <span className={iconTile}><Shield className="h-[18px] w-[18px]" aria-hidden /></span>
                  <div>
                  <CardTitle className={cardTitle}>
                    Outreach rules
                  </CardTitle>
                  <CardDescription className={cardSub}>Who gets new leads and bookings, how the AI sounds, and when texts may go out.</CardDescription>
                  </div>
                  </div>
                </CardHeader>
                <CardContent className="divide-y p-0">
                  {/* One setting per row: label and hint left, control right. */}
                  <div className="grid gap-3 px-6 py-5 md:grid-cols-[1fr_15rem] md:items-center md:gap-6">
                    <div>
                      <Label htmlFor="bookingEmail" className="text-sm font-medium">Booking notification email</Label>
                      <p className="mt-1 text-sm text-muted-foreground">Gets an email for every new sales appointment, as well as the assigned rep.</p>
                    </div>
                    <Input id="bookingEmail" type="email" data-tour="booking-email" value={bookingEmail} onChange={(e) => setBookingEmail(e.target.value)} placeholder="bookings@yourcompany.com" />
                  </div>

                  <div className="grid gap-3 px-6 py-5 md:grid-cols-[1fr_15rem] md:items-center md:gap-6">
                    <div>
                      <Label htmlFor="defaultOwner" className="text-sm font-medium">New leads go to</Label>
                      <p className="mt-1 text-sm text-muted-foreground">Leads without an owner are given to this person, or wait in the shared queue.</p>
                    </div>
                    <Select value={defaultOwner} onValueChange={setDefaultOwner}>
                      <SelectTrigger id="defaultOwner"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Unassigned">Shared queue (no owner)</SelectItem>
                        {teamMembers.map((m) => (
                          <SelectItem key={m.id} value={m.name || m.email}>{m.name || m.email}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="grid gap-3 px-6 py-5 md:grid-cols-[1fr_15rem] md:items-center md:gap-6">
                    <div>
                      <Label htmlFor="voiceProfile" className="text-sm font-medium">AI tone</Label>
                      <p className="mt-1 text-sm text-muted-foreground">How the AI writes emails and texts to your leads.</p>
                    </div>
                    <Select value={voiceProfile} onValueChange={setVoiceProfile}>
                      <SelectTrigger id="voiceProfile"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="professional">Professional and direct</SelectItem>
                        <SelectItem value="friendly">Friendly and conversational</SelectItem>
                        <SelectItem value="energetic">Energetic and promotional</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <label htmlFor="consentEnforce" className="flex cursor-pointer items-start justify-between gap-8 px-6 py-5">
                    <div>
                      <span className="text-sm font-medium">Text only leads who agreed to texts</span>
                      <p className="mt-1 text-sm text-muted-foreground">Automatic texts skip any lead without SMS consent. Recommended for TCPA.</p>
                    </div>
                    <input type="checkbox" id="consentEnforce" checked={complianceOptInRequired} onChange={(e) => setComplianceOptInRequired(e.target.checked)} className="mt-1 size-4 shrink-0 accent-[#00729e]" />
                  </label>

                  <div className="space-y-4 px-6 py-5">
                    <label className="flex cursor-pointer items-start justify-between gap-8">
                      <div>
                        <span className="flex items-center gap-2 text-sm font-medium"><Clock className="h-4 w-4 text-[#00729e] dark:text-[#90e0ef]" aria-hidden />Use my own texting hours</span>
                        <p className="mt-1 text-sm text-muted-foreground">
                          {smsQuietHoursEnabled
                            ? "Campaign and announcement texts outside these hours wait for the next allowed time; other texts are skipped. Texts still stay within 8am–9pm in the contact\u2019s local time."
                            : "Off: campaign, announcement and automation texts go out 8am–9pm in the contact\u2019s local time (11am–8pm Eastern when unknown). You remain responsible for TCPA compliance."}
                        </p>
                      </div>
                      <input type="checkbox" checked={smsQuietHoursEnabled} onChange={(e) => setSmsQuietHoursEnabled(e.target.checked)} className="mt-1 size-4 shrink-0 accent-[#00729e]" />
                    </label>
                    {smsQuietHoursEnabled && (
                      <div className="grid gap-3 rounded-[14px] border bg-[#f7fbfd] p-4 sm:grid-cols-3 dark:bg-white/3">
                        <div className="space-y-1.5">
                          <Label className="text-xs text-muted-foreground">Send from</Label>
                          <Select value={String(quietHoursStart)} onValueChange={(v) => setQuietHoursStart(parseInt(v))}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {Array.from({ length: 24 }, (_, h) => <SelectItem key={h} value={String(h)}>{String(h).padStart(2, "0")}:00</SelectItem>)}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs text-muted-foreground">Send until</Label>
                          <Select value={String(quietHoursEnd)} onValueChange={(v) => setQuietHoursEnd(parseInt(v))}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {Array.from({ length: 24 }, (_, h) => <SelectItem key={h} value={String(h + 1)}>{String(h + 1).padStart(2, "0")}:00</SelectItem>)}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs text-muted-foreground">Timezone (optional)</Label>
                          <Input value={quietHoursTimezone} onChange={(e) => setQuietHoursTimezone(e.target.value)} placeholder="America/New_York" />
                        </div>
                        <p className="text-xs text-muted-foreground sm:col-span-3">Leave the timezone blank to use each contact&apos;s own (from their state or area code).</p>
                      </div>
                    )}
                  </div>

                  <div className="flex justify-end px-6 py-4">
                    <Button data-tour="outreach-save" onClick={handleSaveOutreachSettings} disabled={savingOutreach} className={`h-10 rounded-xl px-5 font-semibold ${gradientBtn}`}>
                      {savingOutreach && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                      Save rules
                    </Button>
                  </div>
                </CardContent>
              </Card>

              <Card className={designCard}>
                <CardHeader className="px-5 pt-5">
                  <div className="flex items-start gap-3">
                  <span className={iconTile}><Database className="h-[18px] w-[18px]" aria-hidden /></span>
                  <div>
                  <CardTitle className={cardTitle}>
                    Do-not-contact list
                  </CardTitle>
                  <CardDescription className={cardSub}>
                    These emails and phone numbers never get campaigns, texts or alerts. Unsubscribes, bounces and spam complaints are added automatically.
                  </CardDescription>
                  </div>
                  </div>
                </CardHeader>
                <CardContent className="p-5 space-y-4">
                  <div className="flex gap-2">
                    <Input
                      placeholder="Email or phone number, e.g. +15551234567"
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
                      className={`h-9 shrink-0 rounded-xl px-3 font-semibold ${gradientBtn}`}
                    >
                      {addingSuppression ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <Plus className="h-3 w-3 mr-1" />}
                      Add
                    </Button>
                  </div>

                  <div className="flex justify-between items-center pt-2">
                    <Input
                      placeholder="Search the list"
                      value={suppressionSearch}
                      onChange={(e) => {
                        setSuppressionSearch(e.target.value);
                        fetchSuppressionList(1, e.target.value);
                      }}
                      className="h-8 text-xs max-w-xs"
                    />
                  </div>

                  <div className="border rounded-[14px] overflow-x-auto">
                    <table className="w-full text-left text-sm border-collapse">
                      <thead>
                        <tr className="border-b">
                          <th className={`${th} pl-4`}>Contact</th>
                          <th className={th}>Reason</th>
                          <th className={th}>Added</th>
                          <th className={`${th} text-right pr-4`}>Action</th>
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
                              No one on the list yet.
                            </td>
                          </tr>
                        ) : (
                          suppressionList.map((item) => (
                            <tr key={item.id} className="border-b last:border-b-0 hover:bg-[#f7fbfd] dark:hover:bg-white/3">
                              <td className="py-3 px-3 pl-4 font-semibold text-foreground">{item.value}</td>
                              <td className="py-3 px-3">
                                <span
                                  className={`${pillBase} ${item.reason === "BOUNCE"
                                      ? pillWarn
                                      : item.reason === "COMPLAINT"
                                        ? pillBad
                                        : pillMute
                                    }`}
                                >
                                  {({ UNSUBSCRIBE: "Unsubscribed", BOUNCE: "Bounced", COMPLAINT: "Spam complaint" } as Record<string, string>)[item.reason] ?? item.reason}
                                </span>
                              </td>
                              <td className="py-3 px-3 text-[#7890a3] tabular-nums text-[12px] whitespace-nowrap">
                                {new Date(item.createdAt).toLocaleDateString()} {new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </td>
                              <td className="py-3 px-3 text-right pr-4">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  onClick={() => handleDeleteSuppression(item.id)}
                                  className="h-8 w-8 rounded-full text-[#b42318] hover:bg-[#fdecea] hover:text-[#b42318] dark:text-red-300 dark:hover:bg-red-500/10"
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
                        className="h-8 rounded-full px-3 text-[12px] font-semibold"
                      >
                        Previous
                      </Button>
                      <span className={`${pillBase} ${pillMute}`}>
                        Page {suppressionPage} of {suppressionTotalPages}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={suppressionPage === suppressionTotalPages || loadingSuppression}
                        onClick={() => fetchSuppressionList(suppressionPage + 1, suppressionSearch)}
                        className="h-8 rounded-full px-3 text-[12px] font-semibold"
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
                <GitCompareArrows className="h-5 w-5 text-[#00729e] dark:text-[#90e0ef]" />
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
                  className="h-4 w-4 rounded accent-[#00729e]"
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
                className={`rounded-xl font-semibold ${gradientBtn}`}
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
      <PageLoader label="Loading settings" />
    }>
      <SettingsPageContent />
    </Suspense>
  );
}
