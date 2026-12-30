"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_LEAD_STATUSES, statusColor } from "@/lib/lead-statuses";
import { fetchKey, invalidate, QUERY_KEYS } from "@/lib/use-query";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { SALES_PERMISSION, hasSalesPermission } from "@/lib/sales-permissions";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Users,
  Search,
  Plus,
  RefreshCw,
  Upload,
  CheckCircle2,
  ShieldCheck,
  Trash2,
  Download,
  Save,
  AlertTriangle,
  X,
  Code2,
  CalendarClock,
  Loader2,
  UserRoundPlus,
  SearchX,
  Bookmark,
  Sparkles,
  MessageCircleReply,
  CalendarCheck,
  ListFilter,
  User as UserIcon,
  Tag,
  Mail,
  MessageSquare,
} from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { useDirty, useUnsavedChanges } from "@/lib/use-unsaved-changes";
import LeadFormEmbedDialog from "@/components/sales/LeadFormEmbedDialog";
import { api, errorMessage } from "@/lib/api";
import { FLAG_HINT, type Qualification } from "@/lib/lead-qualification";
import { cn } from "@/lib/utils";

// Design (Sales Hub 03): pill colours per status and shared card style. Display only.
const LEAD_PILL: Record<string, string> = {
  New: "bg-[#00b4d8]/10 text-[#00729e] dark:text-[#90e0ef]",
  Nurturing: "bg-[#efecfc] text-[#6d5bd0] dark:bg-violet-950/40 dark:text-violet-300",
  Engaged: "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-950/40 dark:text-amber-300",
  "Appointment Set": "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300",
  Qualified: "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300",
  "Closed Won": "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300",
  "Closed Lost": "bg-[#fdecea] text-[#b42318] dark:bg-rose-950/40 dark:text-rose-300",
  Unsubscribed: "bg-[#eef3f6] text-[#3d5468] dark:bg-muted dark:text-muted-foreground",
};
const leadPill = "inline-flex items-center gap-1 rounded-full px-2.5 py-[3px] text-[11.5px] font-semibold whitespace-nowrap";
const designCard =
  "rounded-[20px] border bg-card shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]";
const iconTile =
  "flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]";
const filterTrigger = "h-11 w-auto min-w-[150px] gap-2 rounded-xl bg-card text-[13.5px] font-semibold focus:ring-[#00b4d8]/25";

type SegmentFilter = {
  field: string;
  operator: "equals" | "contains" | "startsWith" | "in" | "true" | "false";
  value: string | string[];
};

interface Segment {
  id: string;
  name: string;
  filters: SegmentFilter[];
  createdAt: string;
}

interface Lead {
  id: string;
  source: string;
  externalId?: string | null;
  firstName: string;
  lastName: string;
  email?: string | null;
  phone?: string | null;
  street?: string | null;
  city?: string | null;
  state?: string | null;
  zipCode?: string | null;
  status: string;
  tags: string[];
  emailOptIn: boolean;
  smsOptIn: boolean;
  consentSource?: string | null;
  consentTimestamp?: string | null;
  createdAt: string;
  customFields?: { qualification?: Qualification | null } | null;
  owner?: { name: string; email: string } | null;
  upcomingAppointment?: {
    id: string;
    title: string;
    time: string;
    endTime?: string | null;
    durationMinutes: number;
    status: string;
    agent: { id: string; name: string | null; email: string; role: string };
  } | null;
}

interface AvailableStaff {
  id: string;
  name: string | null;
  email: string;
  avatar?: string | null;
}

// NFR-P-002: page size for the server-side lead pager.
const ITEMS_PER_PAGE = 25;

type ImportJob = {
  id?: string;
  status?: string;
  totalRows?: number;
  processedRows?: number;
  createdCount?: number;
  updatedCount?: number;
  skippedCount?: number;
  errorCount?: number;
  errorMessage?: string | null;
};
type ImportResults = ImportJob & { jobId: string; rowCount?: number; errorsCount?: number };
type CsvRejectedRow = Record<string, unknown>;
type CsvValidation = {
  valid: number;
  duplicates: number;
  duplicatesInDb: number;
  duplicatesInFile: number;
  invalid: number;
  rejected?: CsvRejectedRow[];
};
type CsvTemplate = { id: string; name: string; mapping?: Record<string, string> };

export default function LeadsPage() {
  const router = useRouter();
  const { user } = useAuth();
  // The Leads page itself is open to any staff member; importing is not.
  const canImportCsv = hasSalesPermission(user, SALES_PERMISSION.csvUpload);
  const isHomeowner = user?.role === "homeowner";
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 300);
  // Monotonic id of the most recently issued leads request.
  const latestLeadsRequest = useRef(0);
  const [statusFilter, setStatusFilter] = useState("all");
  const [tagFilter, setTagFilter] = useState("all");
  // "My leads": staff start on the leads they own; admins start on everyone's.
  const [ownerChoice, setOwnerFilter] = useState("default");
  const ownerFilter = ownerChoice === "default" ? (user?.role === "staff" ? "me" : "all") : ownerChoice;
  const [segments, setSegments] = useState<Segment[]>([]);
  const [segmentCounts, setSegmentCounts] = useState<Record<string, number>>({});
  const [saveSegmentOpen, setSaveSegmentOpen] = useState(false);
  const [segmentName, setSegmentName] = useState("");
  const [savingSegment, setSavingSegment] = useState(false);

  const activeSegmentFilters = useMemo(() => {
    const filters: SegmentFilter[] = [];
    if (statusFilter !== "all") filters.push({ field: "status", operator: "equals", value: statusFilter });
    if (tagFilter !== "all") filters.push({ field: "tags", operator: "contains", value: tagFilter });
    return filters;
  }, [statusFilter, tagFilter]);

  const fetchSegments = useCallback(async () => {
    // Builder-only on the server; requesting them as a homeowner only yields a 403.
    if (isHomeowner) return;
    try {
      // Shared with the campaigns and announcements pages via the query cache.
      const data = await fetchKey<Segment[]>(QUERY_KEYS.segments);
      if (!Array.isArray(data)) return;
      setSegments(data);
      const entries = await Promise.all(
        data.map(async (seg) => {
          try {
            const { count } = await api.get<{ count: number }>(`/api/sales/segments/${seg.id}/evaluate`);
            return [seg.id, count] as const;
          } catch {
            return [seg.id, -1] as const;
          }
        }),
      );
      setSegmentCounts(Object.fromEntries(entries));
    } catch {
      /* ignore */
    }
  }, [isHomeowner]);

  const saveSegment = async () => {
    if (!segmentName.trim() || activeSegmentFilters.length === 0) return;
    setSavingSegment(true);
    try {
      await api.post("/api/sales/segments", { name: segmentName.trim(), filters: activeSegmentFilters });
      toast.success(`Segment "${segmentName.trim()}" saved`);
      setSaveSegmentOpen(false);
      setSegmentName("");
      invalidate(QUERY_KEYS.segments);
      fetchSegments();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSavingSegment(false);
    }
  };

  const deleteSegment = async (seg: Segment) => {
    try {
      await api.delete(`/api/sales/segments/${seg.id}`);
      toast.success(`Segment "${seg.name}" deleted`);
      invalidate(QUERY_KEYS.segments);
      fetchSegments();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const applySegment = (seg: Segment) => {
    const status = seg.filters?.find((f) => f.field === "status")?.value;
    const tag = seg.filters?.find((f) => f.field === "tags")?.value;
    setStatusFilter(typeof status === "string" ? status : "all");
    setTagFilter(typeof tag === "string" ? tag : "all");
    setSearch("");
    setCurrentPage(1);
  };

  // Manual Lead Modal state
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [embedOpen, setEmbedOpen] = useState(false);
  const [submittingManual, setSubmittingManual] = useState(false);
  const [manualForm, setManualForm] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    street: "",
    city: "",
    state: "",
    zipCode: "",
    status: "New",
    tagsString: "",
    emailOptIn: false,
    smsOptIn: false,
  });
  const { dialog: manualGuard, confirmDiscard } = useUnsavedChanges({
    dirty: useDirty(manualForm, manualModalOpen),
    itemName: "the new lead",
  });
  const changeManualOpen = async (open: boolean) => {
    if (open || (await confirmDiscard())) setManualModalOpen(open);
  };

  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [csvStep, setCsvStep] = useState(1);
  const [csvRawText, setCsvRawText] = useState("");
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [csvRows, setCsvRows] = useState<string[][]>([]);
  const [csvMapping, setCsvMapping] = useState<Record<string, string>>({});
  const [mergeStrategy, setMergeStrategy] = useState<"skip" | "update" | "create">("update");
  const [consentAttested, setConsentAttested] = useState(false);
  const [olderLeads, setOlderLeads] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResults, setImportResults] = useState<ImportResults | null>(null);
  const [importJobStatus, setImportJobStatus] = useState<ImportJob | null>(null);
  const [validation, setValidation] = useState<CsvValidation | null>(null);
  const [validating, setValidating] = useState(false);
  const [csvTemplates, setCsvTemplates] = useState<CsvTemplate[]>([]);
  const [newTemplateName, setNewTemplateName] = useState("");
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalLeads, setTotalLeads] = useState(0);

  // Summary cards (design 03): read-only counts from the same leads API.
  // Leads come newest first, so "new this week" is counted from the latest 200.
  const [leadStats, setLeadStats] = useState<{ all: number; newWeek: number; newWeekCapped: boolean; replied: number; appointments: number } | null>(null);
  useEffect(() => {
    let alive = true;
    const total = (status: string) =>
      api
        .get<{ total?: number }>(`/api/sales/leads?status=${encodeURIComponent(status)}&page=1&pageSize=1`)
        .then((d) => d.total || 0);
    Promise.all([
      api.get<{ leads?: Lead[]; total?: number }>("/api/sales/leads?page=1&pageSize=200"),
      total("Engaged"),
      total("Appointment Set"),
    ])
      .then(([latest, replied, appointments]) => {
        if (!alive) return;
        const weekAgo = Date.now() - 7 * 86_400_000;
        const recent = (latest.leads || []).filter((l) => new Date(l.createdAt).getTime() >= weekAgo).length;
        setLeadStats({
          all: latest.total || 0,
          newWeek: recent,
          newWeekCapped: recent === 200,
          replied,
          appointments,
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [totalLeads]);
  const [totalPages, setTotalPages] = useState(1);
  const [serverTags, setServerTags] = useState<string[]>([]);
  const [leadToDelete, setLeadToDelete] = useState<string | null>(null);
  const [assignmentTarget, setAssignmentTarget] = useState<Lead | null>(null);
  const [availableStaff, setAvailableStaff] = useState<AvailableStaff[]>([]);
  const [selectedStaffId, setSelectedStaffId] = useState("");
  const [loadingStaff, setLoadingStaff] = useState(false);
  const [assigningStaff, setAssigningStaff] = useState(false);
  const [assignmentError, setAssignmentError] = useState("");

  const showToast = (msg: string) => {
    if (msg.toLowerCase().includes("error") || msg.toLowerCase().includes("fail")) {
      toast.error(msg);
    } else {
      toast.success(msg);
    }
  };

  const fetchLeads = useCallback(async () => {
    const requestId = ++latestLeadsRequest.current;
    const isStale = () => requestId !== latestLeadsRequest.current;

    setLoading(true);
    try {
      const params = new URLSearchParams({
        status: statusFilter,
        tag: tagFilter,
        search: debouncedSearch,
        page: String(currentPage),
        pageSize: String(ITEMS_PER_PAGE),
      });
      if (ownerFilter === "me") params.set("owner", "me");
      const data = await api.get<{ leads?: Lead[]; total?: number; totalPages?: number; availableTags?: string[] }>(
        `/api/sales/leads?${params.toString()}`,
      );
      if (isStale()) return;
      setLeads(data.leads || []);
      setTotalLeads(data.total || 0);
      setTotalPages(data.totalPages || 1);
      setServerTags(data.availableTags || []);
      if ((data.total || 0) > 0 && currentPage > (data.totalPages || 1)) {
        setCurrentPage(data.totalPages || 1);
      }
      setLoadError(null);
    } catch (error) {
      if (isStale()) return;
      setLoadError(error);
    } finally {
      if (!isStale()) setLoading(false);
    }
  }, [debouncedSearch, statusFilter, tagFilter, currentPage, ownerFilter]);

  const changeSearch = (value: string) => { setSearch(value); setCurrentPage(1); };
  const changeStatusFilter = (value: string) => { setStatusFilter(value); setCurrentPage(1); };
  const changeTagFilter = (value: string) => { setTagFilter(value); setCurrentPage(1); };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount/change
    fetchLeads();
  }, [fetchLeads]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount/change
    fetchSegments();
  }, [fetchSegments]);

  const statuses = DEFAULT_LEAD_STATUSES;

  const uniqueTags = useMemo(() => {
    if (serverTags.length > 0) return serverTags;
    const tagsSet = new Set<string>();
    leads.forEach(l => l.tags?.forEach(t => tagsSet.add(t)));
    return Array.from(tagsSet).sort();
  }, [serverTags, leads]);

  // Handle Delete Lead
  const confirmDeleteLead = async () => {
    if (!leadToDelete) return;
    try {
      await api.delete(`/api/sales/leads/${leadToDelete}`);
      toast.success("Lead deleted successfully.");
      fetchLeads();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setLeadToDelete(null);
    }
  };

  const closeAssignment = () => {
    setAssignmentTarget(null);
    setAvailableStaff([]);
    setSelectedStaffId("");
    setAssignmentError("");
  };

  const openAssignment = async (lead: Lead) => {
    const appointment = lead.upcomingAppointment;
    if (!appointment) return;
    setAssignmentTarget(lead);
    setAvailableStaff([]);
    setAssignmentError("");
    setSelectedStaffId(appointment.agent?.role === "STAFF" ? appointment.agent.id : "");
    setLoadingStaff(true);
    try {
      const data = await api.get<{ staff?: typeof availableStaff }>(`/api/sales/appointments/${appointment.id}/available-staff`);
      setAvailableStaff(Array.isArray(data?.staff) ? data.staff : []);
    } catch (error) {
      setAssignmentError(errorMessage(error));
    } finally {
      setLoadingStaff(false);
    }
  };

  const assignAppointment = async () => {
    const appointment = assignmentTarget?.upcomingAppointment;
    if (!appointment || !selectedStaffId) return;
    setAssigningStaff(true);
    setAssignmentError("");
    try {
      const data = await api.patch<{ agent?: { name?: string | null; email?: string } }>(
        `/api/sales/appointments/${appointment.id}/assign`,
        { staffId: selectedStaffId },
      );
      closeAssignment();
      await fetchLeads();
      toast.success(`Appointment assigned to ${data?.agent?.name || data?.agent?.email || "staff"}.`);
    } catch (error) {
      setAssignmentError(errorMessage(error));
    } finally {
      setAssigningStaff(false);
    }
  };

  // Handle Manual Lead Submit
  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualForm.firstName || !manualForm.lastName) {
      showToast("First name and last name are required.");
      return;
    }
    setSubmittingManual(true);
    try {
      await api.post("/api/sales/leads", {
        ...manualForm,
        tags: manualForm.tagsString ? manualForm.tagsString.split(",").map(t => t.trim()).filter(Boolean) : [],
      });
      toast.success("Lead added manually.");
      setManualModalOpen(false);
      setManualForm({
        firstName: "",
        lastName: "",
        email: "",
        phone: "",
        street: "",
        city: "",
        state: "",
        zipCode: "",
        status: "New",
        tagsString: "",
        emailOptIn: false,
        smsOptIn: false,
      });
      fetchLeads();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSubmittingManual(false);
    }
  };

  // CSV Parsing
  const handleCSVLoad = async () => {
    if (!csvRawText.trim()) {
      showToast("Please paste some CSV content.");
      return;
    }

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await api.post<any>("/api/sales/csv/parse", { text: csvRawText });
      setCsvHeaders(data.headers);
      setCsvRows(data.rows);
      setCsvMapping(data.mapping);
      setCsvStep(2);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const csvImportBody = () => ({ headers: csvHeaders, rows: csvRows, mapping: csvMapping });

  const runValidation = async () => {
    setValidating(true);
    setValidation(null);
    try {
      setValidation(await api.post<typeof validation>("/api/sales/csv/validate", csvImportBody()));
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setValidating(false);
    }
  };

  const downloadRejected = () => {
    const rejected = validation?.rejected || [];
    if (!rejected.length) return;
    const header = ["row", "firstName", "lastName", "email", "phone", "reason"];
    const escape = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = [
      header.join(","),
      ...rejected.map((r) => header.map(h => escape(r[h])).join(",")),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "rejected-rows.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadImportErrors = () => {
    const jobId = importJobStatus?.id || importResults?.jobId;
    if (!jobId) return;
    window.location.href = `/api/sales/csv/imports/${jobId}/errors.csv`;
  };

  const fetchCsvTemplates = async () => {
    try {
      setCsvTemplates(await api.get<typeof csvTemplates>("/api/sales/csv/templates"));
    } catch {
      /* ignore */
    }
  };

  const saveCsvTemplate = async () => {
    if (!newTemplateName.trim()) { showToast("Enter a template name."); return; }
    setSavingTemplate(true);
    try {
      await api.post("/api/sales/csv/templates", { name: newTemplateName.trim(), mapping: csvMapping });
      setNewTemplateName("");
      toast.success("Mapping template saved.");
      fetchCsvTemplates();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSavingTemplate(false);
    }
  };

  const applyCsvTemplate = (templateId: string) => {
    const tpl = csvTemplates.find(t => t.id === templateId);
    if (!tpl) return;
    const applied: Record<string, string> = {};
    csvHeaders.forEach(h => { applied[h] = tpl.mapping?.[h] || ""; });
    setCsvMapping(applied);
    showToast(`Applied template "${tpl.name}".`);
  };

  const deleteCsvTemplate = async (id: string) => {
    try {
      await api.delete(`/api/sales/csv/templates/${id}`);
      fetchCsvTemplates();
    } catch {
      /* ignore */
    } 
  };

  const handleCSVImportExecute = async () => {
    setImporting(true);
    try {
      const data = await api.post<ImportResults>("/api/sales/csv/upload", {
        ...csvImportBody(),
        mergeStrategy,
        attested: consentAttested,
        olderLeads,
      });
      setImportResults(data);
      setImportJobStatus({
        id: data.jobId,
        status: "QUEUED",
        totalRows: data.rowCount,
        processedRows: 0,
        createdCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        errorCount: 0,
      });
      setCsvStep(5);
      fetchLeads();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setImporting(false);
    }
  };

  const closeCSVWizard = () => {
    setCsvModalOpen(false);
    setCsvStep(1);
    setCsvRawText("");
    setCsvHeaders([]);
    setCsvRows([]);
    setCsvMapping({});
    setConsentAttested(false);
    setOlderLeads(false);
    setImportResults(null);
    setImportJobStatus(null);
    setValidation(null);
    setNewTemplateName("");
  };

  useEffect(() => {
    if (csvStep !== 5 || !importResults?.jobId) return;
    if (importJobStatus?.status === "COMPLETED" || importJobStatus?.status === "FAILED") return;

    let cancelled = false;
    const poll = async () => {
      try {
        const data = await api.get<ImportJob>(`/api/sales/csv/imports/${importResults.jobId}`);
        if (cancelled) return;
        setImportJobStatus(data);
        if (data.status === "COMPLETED") {
          setImportResults((prev) => (prev ? { ...prev, ...data, errorsCount: data.errorCount } : prev));
          fetchLeads();
        }
      } catch {
        /* keep polling */
      }
    };

    poll();
    const timer = window.setInterval(poll, 750);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- polling is keyed to the job, not the fetch helpers
  }, [csvStep, importResults?.jobId, importJobStatus?.status]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount/change
    if (csvModalOpen) fetchCsvTemplates();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- load templates when the modal opens
  }, [csvModalOpen]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- validate when the CSV step opens
    if (csvStep === 3 && csvRows.length > 0) runValidation();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- validate once on entering step 3
  }, [csvStep]);

  return (
    <ProtectedRoute allowedRoles={["admin", "staff", "homeowner"]}>
      <PortalLayout workspace="sales">
        <div className="space-y-6 max-w-7xl mx-auto">
          {/* Header */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-[28px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">
                Leads Directory
              </h1>
              <p className="mt-1.5 text-[15px] text-[#3d5468] dark:text-muted-foreground">
                View detailed profiles of builder prospects and import lists.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!isHomeowner && user?.companyId && (
                <Button variant="outline" onClick={() => setEmbedOpen(true)} className="h-10 gap-2 rounded-xl text-[13.5px] font-semibold">
                  <Code2 className="h-4 w-4" /> Website form
                </Button>
              )}
              {canImportCsv && (
                <Button data-tour="leads-import" variant="outline" onClick={() => setCsvModalOpen(true)} className="h-10 gap-2 rounded-xl text-[13.5px] font-semibold">
                  <Upload className="h-4 w-4" /> Import CSV
                </Button>
              )}
              <Button variant="outline" onClick={fetchLeads} aria-label="Refresh leads" className="h-10 rounded-xl">
                <RefreshCw className="h-4 w-4" />
              </Button>
              <Button onClick={() => setManualModalOpen(true)} className="h-10 gap-2 rounded-xl border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-[13.5px] font-semibold text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95">
                <Plus className="h-4 w-4" /> Add Lead
              </Button>
            </div>
          </div>
          {user?.companyId && (
            <LeadFormEmbedDialog open={embedOpen} onOpenChange={setEmbedOpen} companyId={user.companyId} />
          )}

          {/* Summary cards (design 03) */}
          <div className="grid grid-cols-2 gap-3 md:gap-[22px] lg:grid-cols-4">
            {([
              { label: "All leads", icon: Users, tone: "bg-[#00b4d8]/10 text-[#00729e] dark:text-[#90e0ef]", value: leadStats?.all },
              { label: "New this week", icon: Sparkles, tone: "bg-[#00b4d8]/10 text-[#00729e] dark:text-[#90e0ef]", value: leadStats?.newWeek, plus: leadStats?.newWeekCapped },
              { label: "Replied, waiting", icon: MessageCircleReply, tone: "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-950/40 dark:text-amber-300", value: leadStats?.replied },
              { label: "Appointments", icon: CalendarCheck, tone: "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300", value: leadStats?.appointments },
            ] as const).map((card) => {
              const Icon = card.icon;
              return (
                <div key={card.label} className={cn(designCard, "flex items-center gap-3 p-4 md:p-[22px]")}>
                  <span className={cn("flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl", card.tone)}>
                    <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs text-[#7890a3]">{card.label}</p>
                    <p className="text-2xl leading-tight font-bold text-foreground tabular-nums">
                      {card.value === undefined ? "–" : `${card.value.toLocaleString("en-US")}${"plus" in card && card.plus ? "+" : ""}`}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Saved segments (builder-only) */}
          {!isHomeowner && (
            <section className={cn(designCard, "p-5 md:p-[22px]")}>
              <div className="mb-4 flex flex-wrap items-start gap-3">
                <span className={iconTile}>
                  <Bookmark className="h-[18px] w-[18px]" aria-hidden="true" />
                </span>
                <div className="min-w-[60%] flex-1">
                  <h2 className="text-lg leading-tight font-bold tracking-tight text-foreground">Saved Segments</h2>
                  <p className="mt-0.5 text-[13px] text-[#7890a3]">Reusable audiences you can target from a campaign.</p>
                </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-9 gap-1.5 rounded-xl text-[13px] font-semibold"
                    // A segment can't hold an owner, so one saved from "My leads" would reach everyone's leads.
                    disabled={activeSegmentFilters.length === 0 || (!isHomeowner && ownerFilter === "me")}
                    onClick={() => setSaveSegmentOpen(true)}
                    title={
                      !isHomeowner && ownerFilter === "me"
                        ? "Switch Owner to Everyone's leads to save a segment"
                        : activeSegmentFilters.length === 0
                        ? "Pick a status or tag filter first"
                        : "Save the current filters as a segment"
                    }
                  >
                    <Save className="h-3.5 w-3.5" /> Save current filters
                  </Button>
              </div>
              {segments.length === 0 ? (
                  <p className="text-[13px] text-[#7890a3]">
                    No segments yet. Filter by status or tag above, then save it as a segment to
                    target it from a campaign.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {segments.map((seg) => {
                      const count = segmentCounts[seg.id];
                      return (
                        <span
                          key={seg.id}
                          className="group inline-flex items-center gap-1.5 rounded-full border bg-card py-[5px] pr-1.5 pl-3.5 text-[13px] font-medium text-[#3d5468] transition-colors hover:border-[#00b4d8]/50 dark:text-muted-foreground"
                        >
                          <button
                            type="button"
                            onClick={() => applySegment(seg)}
                            className="transition-colors hover:text-[#00729e] dark:hover:text-[#90e0ef]"
                            title="Apply this segment's filters"
                          >
                            {seg.name}
                          </button>
                          <span className="rounded-full bg-[#00b4d8]/10 px-1.5 py-0.5 text-[10.5px] font-semibold text-[#00729e] tabular-nums dark:text-[#90e0ef]">
                            {count === undefined ? "…" : count < 0 ? "—" : count}
                          </span>
                          <button
                            type="button"
                            onClick={() => deleteSegment(seg)}
                            className="opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-red-500 rounded-full p-0.5"
                            title={`Delete segment "${seg.name}"`}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}
            </section>
          )}

          {/* Save-segment dialog */}
          <Dialog open={saveSegmentOpen} onOpenChange={setSaveSegmentOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Save segment</DialogTitle>
                <DialogDescription>
                  Segments are evaluated live — a campaign targeting this segment enrolls whoever
                  matches at that moment, not a frozen list.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Segment name</Label>
                  <Input
                    autoFocus
                    placeholder="e.g. New leads tagged VIP"
                    value={segmentName}
                    onChange={(e) => setSegmentName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") saveSegment();
                    }}
                  />
                </div>

                <div className="rounded-lg border border-border/70 bg-slate-50 dark:bg-slate-900/40 p-3">
                  <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">
                    Matches leads where
                  </p>
                  <ul className="space-y-1">
                    {activeSegmentFilters.map((f) => (
                      <li key={f.field} className="text-xs">
                        <span className="text-muted-foreground">
                          {f.field === "tags" ? "Tag" : "Status"}
                        </span>{" "}
                        <span className="text-muted-foreground">
                          {f.field === "tags" ? "includes" : "is"}
                        </span>{" "}
                        <span className="font-semibold">{String(f.value)}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {search.trim() !== "" && (
                  <p className="text-[11px] text-amber-600 dark:text-amber-500 flex items-start gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" />
                    Your search text is not saved — segments match on status and tag only.
                  </p>
                )}
              </div>

              <DialogFooter>
                <Button variant="outline" onClick={() => setSaveSegmentOpen(false)}>
                  Cancel
                </Button>
                <Button
                  onClick={saveSegment}
                  disabled={!segmentName.trim() || savingSegment}
                  className="bg-[#b48c3c] text-white hover:bg-[#b48c3c]/90"
                >
                  {savingSegment ? "Saving…" : "Save segment"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* Leads Table */}
          <Card data-tour="leads-table" className={cn(designCard, "gap-0 overflow-hidden py-0")}>
              {/* Filters (design: inside the leads card) */}
              <div className="flex flex-wrap items-center gap-2.5 px-5 pt-5 pb-3 md:px-[22px]">
                <div className="relative min-w-0 flex-1 basis-full sm:basis-60">
                  <Search className="pointer-events-none absolute top-1/2 left-3.5 h-[18px] w-[18px] -translate-y-1/2 text-[#7890a3]" />
                  <Input
                    aria-label="Search prospects"
                    placeholder="Search by name, email, or telephone..."
                    className="h-11 rounded-[14px] bg-card pl-10 text-sm focus-visible:border-[#00b4d8] focus-visible:ring-[#00b4d8]/20"
                    value={search}
                    onChange={(e) => changeSearch(e.target.value)}
                  />
                </div>
                  <Select value={statusFilter} onValueChange={changeStatusFilter}>
                    <SelectTrigger aria-label="Lead status" className={filterTrigger}>
                      <ListFilter className="h-4 w-4 text-[#7890a3]" />
                      <SelectValue placeholder="All Statuses" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Statuses</SelectItem>
                      {statuses.map((s) => (
                        <SelectItem key={s} value={s}>{s}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                {!isHomeowner && (
                    <Select value={ownerFilter} onValueChange={(v) => { setOwnerFilter(v); setCurrentPage(1); }}>
                      <SelectTrigger aria-label="Owner" className={filterTrigger}>
                        <UserIcon className="h-4 w-4 text-[#7890a3]" />
                        <SelectValue placeholder="Owner" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="me">My leads</SelectItem>
                        <SelectItem value="all">Everyone&apos;s leads</SelectItem>
                      </SelectContent>
                    </Select>
                )}
                  <Select value={tagFilter} onValueChange={changeTagFilter}>
                    <SelectTrigger aria-label="Lead tag" className={filterTrigger}>
                      <Tag className="h-4 w-4 text-[#7890a3]" />
                      <SelectValue placeholder="All Tags" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Tags</SelectItem>
                      {uniqueTags.map(tag => (
                        <SelectItem key={tag} value={tag}>{tag}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
              </div>
            <CardContent className="p-0 overflow-x-auto">
              {loading ? (
                <div className="p-6 space-y-4"><Skeleton className="h-10 w-full" /><Skeleton className="h-40 w-full" /></div>
              ) : loadError && leads.length === 0 ? (
                <ErrorState error={loadError} title="Leads couldn't be loaded" onRetry={fetchLeads} />
              ) : leads.length > 0 ? (
                <>
                  <Table className="min-w-250 table-fixed">
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-[19%] pl-5 md:pl-[22px] px-3 pt-2 pb-2.5 text-left text-[10.5px] font-semibold tracking-[0.1em] text-[#7890a3] uppercase">Prospect Name</TableHead>
                        <TableHead className="w-[20%] px-3 pt-2 pb-2.5 text-left text-[10.5px] font-semibold tracking-[0.1em] text-[#7890a3] uppercase">Email</TableHead>
                        <TableHead className="w-[12%] px-3 pt-2 pb-2.5 text-left text-[10.5px] font-semibold tracking-[0.1em] text-[#7890a3] uppercase">Phone</TableHead>
                        <TableHead className="w-[12%] px-3 pt-2 pb-2.5 text-left text-[10.5px] font-semibold tracking-[0.1em] text-[#7890a3] uppercase">Status</TableHead>
                        <TableHead className="w-[12%] px-3 pt-2 pb-2.5 text-left text-[10.5px] font-semibold tracking-[0.1em] text-[#7890a3] uppercase">Opt-in Consent</TableHead>
                        {!isHomeowner && <TableHead className="w-[10%] px-3 pt-2 pb-2.5 text-left text-[10.5px] font-semibold tracking-[0.1em] text-[#7890a3] uppercase">Readiness</TableHead>}
                        <TableHead className="w-[12%] px-3 pt-2 pb-2.5 text-left text-[10.5px] font-semibold tracking-[0.1em] text-[#7890a3] uppercase">Assigned agent</TableHead>
                        <TableHead className="w-[6%] px-3 pt-2 pr-5 pb-2.5 text-right text-[10.5px] font-semibold tracking-[0.1em] text-[#7890a3] uppercase md:pr-[22px]">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {/* `leads` is already exactly one page from the server. */}
                      {leads.map((lead) => (
                        <TableRow
                          key={lead.id}
                          onClick={() => router.push(`/sales/leads/${lead.id}`)}
                          className="cursor-pointer border-t transition-colors hover:bg-[#f7fbfd] dark:hover:bg-muted/30"
                        >
                          <TableCell className="py-[13px] pr-3 pl-5 align-middle md:pl-[22px]">
                            <div>
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-foreground">{lead.firstName} {lead.lastName}</p>
                                {lead.tags.length > 0 && (
                                  <div className="mt-1 flex flex-wrap gap-1">
                                    {lead.tags.map((t, idx) => (
                                      <span key={idx} className="rounded-full bg-[#eef3f6] px-1.5 py-px text-[10px] font-medium text-[#3d5468] dark:bg-muted dark:text-muted-foreground">
                                        {t}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="truncate px-3 py-[13px] align-middle text-[13px] text-[#3d5468] dark:text-muted-foreground" title={lead.email || undefined}>
                            {lead.email || "—"}
                          </TableCell>
                          <TableCell className="px-3 py-[13px] align-middle text-[13px] text-[#3d5468] tabular-nums dark:text-muted-foreground">
                            {lead.phone || "—"}
                          </TableCell>
                          <TableCell className="px-3 py-[13px] align-middle">
                            {LEAD_PILL[lead.status] ? (
                              <span className={cn(leadPill, LEAD_PILL[lead.status])}>{lead.status}</span>
                            ) : (
                              <Badge variant="outline" className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold border ${statusColor(lead.status)}`}>
                                {lead.status}
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="px-3 py-[13px] align-middle">
                            <div className="flex flex-wrap gap-1.5">
                              <span
                                className={cn(leadPill, lead.emailOptIn ? LEAD_PILL["Closed Won"] : LEAD_PILL.Unsubscribed)}
                                title={lead.emailOptIn ? "Email opt-in" : "Email opt-out"}
                              >
                                <Mail className="h-3 w-3" aria-hidden="true" /> Email
                                <span className="sr-only">{lead.emailOptIn ? " opt-in" : " opt-out"}</span>
                              </span>
                              <span
                                className={cn(leadPill, lead.smsOptIn ? LEAD_PILL["Closed Won"] : LEAD_PILL.Unsubscribed)}
                                title={lead.smsOptIn ? "SMS opt-in" : "SMS opt-out"}
                              >
                                <MessageSquare className="h-3 w-3" aria-hidden="true" /> SMS
                                <span className="sr-only">{lead.smsOptIn ? " opt-in" : " opt-out"}</span>
                              </span>
                            </div>
                          </TableCell>
                          {!isHomeowner && (
                            <TableCell className="px-3 py-[13px] align-middle text-[13px]">
                              {lead.customFields?.qualification ? (
                                <div className="space-y-0.5" title={lead.customFields.qualification.reason || undefined}>
                                  <p className="font-semibold">{lead.customFields.qualification.readiness}/10</p>
                                  <p className="text-[11px] text-muted-foreground">{lead.customFields.qualification.confidence}% confidence</p>
                                  {lead.customFields.qualification.salespersonFlag && (
                                    <p className="text-[11px] font-semibold text-[#a15c07] dark:text-amber-300" title={FLAG_HINT}>Ready for sales</p>
                                  )}
                                </div>
                              ) : (
                                "—"
                              )}
                            </TableCell>
                          )}
                          <TableCell className="px-3 py-[13px] align-middle text-[13px] text-[#3d5468] dark:text-muted-foreground">
                            {lead.upcomingAppointment ? (
                              lead.upcomingAppointment.agent?.role === "STAFF" ? (
                                <div>
                                  <p className="font-semibold text-foreground">
                                    {lead.upcomingAppointment.agent.name || lead.upcomingAppointment.agent.email}
                                  </p>
                                  <p className="mt-0.5 text-[10px] text-muted-foreground">
                                    {new Date(lead.upcomingAppointment.time).toLocaleString([], {
                                      month: "short",
                                      day: "numeric",
                                      hour: "numeric",
                                      minute: "2-digit",
                                    })}
                                  </p>
                                </div>
                              ) : !isHomeowner ? (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    openAssignment(lead);
                                  }}
                                  className="h-8 gap-1.5 px-2.5 text-xs"
                                >
                                  <UserRoundPlus className="h-3.5 w-3.5" />
                                  Assign
                                </Button>
                              ) : (
                                "Unassigned"
                              )
                            ) : (
                              lead.owner?.name || "Unassigned"
                            )}
                          </TableCell>
                          <TableCell
                            className="px-3 py-[13px] pr-5 text-right align-middle whitespace-nowrap md:pr-[22px]"
                            // The row navigates, so the delete button must not.
                            onClick={(e) => e.stopPropagation()}
                          >
                            <Button variant="ghost" size="sm" onClick={() => setLeadToDelete(lead.id)} aria-label="Delete lead" className="h-8 rounded-full px-2 text-[#b42318] hover:bg-[#fdecea] dark:text-rose-400">
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>

                  {/* Totals come from the server response — `leads` is one page. */}
                  {totalPages > 1 && (
                    <div className="flex flex-col gap-3 border-t px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between md:px-[22px]">
                      <div className="text-xs text-[#7890a3]">
                        Showing {((currentPage - 1) * ITEMS_PER_PAGE) + 1} to {Math.min((currentPage - 1) * ITEMS_PER_PAGE + leads.length, totalLeads)} of {totalLeads} prospects
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="text-xs text-muted-foreground mr-1">
                          Page {currentPage} of {totalPages}
                        </span>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                          disabled={currentPage === 1 || loading}
                          className="h-9 rounded-xl px-4 text-[13px] font-semibold"
                        >
                          Previous
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                          disabled={currentPage >= totalPages || loading}
                          className="h-9 rounded-xl px-4 text-[13px] font-semibold"
                        >
                          Next
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              ) : search || statusFilter !== "all" || tagFilter !== "all" || (!isHomeowner && ownerFilter === "me") ? (
                <EmptyState
                  icon={SearchX}
                  title="No leads match these filters"
                  description="Try a different search, or clear the filters to see every lead."
                  action={
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSearch("");
                        setStatusFilter("all");
                        setTagFilter("all");
                        setOwnerFilter("all");
                      }}
                    >
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={Users}
                  title="No leads yet"
                  description={
                    canImportCsv
                      ? "Add your first lead by hand, or import a CSV of prospects. Leads from your website form land here too."
                      : "Add your first lead by hand. Leads from your website form land here too."
                  }
                  action={
                    <div className="flex flex-wrap justify-center gap-2">
                      <Button size="sm" onClick={() => setManualModalOpen(true)}>
                        <Plus className="size-4" />
                        Add lead
                      </Button>
                      {canImportCsv && (
                        <Button size="sm" variant="outline" onClick={() => setCsvModalOpen(true)}>
                          <Upload className="size-4" />
                          Import CSV
                        </Button>
                      )}
                    </div>
                  }
                />
              )}
            </CardContent>
          </Card>
        </div>

        {/* Manual Creation Modal */}
        {manualGuard}
        <Dialog open={manualModalOpen} onOpenChange={changeManualOpen}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Add Manual Lead</DialogTitle>
              <DialogDescription>Input new prospect contact details. Manual leads default to unconsented unless checked below.</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleManualSubmit} className="space-y-4 pt-2">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="firstName" className="font-semibold">First Name</Label>
                  <Input
                    id="firstName"
                    placeholder="John"
                    value={manualForm.firstName}
                    onChange={(e) => setManualForm(f => ({ ...f, firstName: e.target.value }))}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="lastName" className="font-semibold">Last Name</Label>
                  <Input
                    id="lastName"
                    placeholder="Doe"
                    value={manualForm.lastName}
                    onChange={(e) => setManualForm(f => ({ ...f, lastName: e.target.value }))}
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="email" className="font-semibold">Email Address</Label>
                  <Input
                    id="email"
                    type="email"
                    placeholder="john@example.com"
                    value={manualForm.email}
                    onChange={(e) => setManualForm(f => ({ ...f, email: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="phone" className="font-semibold">Phone (+1)</Label>
                  <Input
                    id="phone"
                    type="tel"
                    placeholder="+1 (555) 019-2288"
                    value={manualForm.phone}
                    onChange={(e) => setManualForm(f => ({ ...f, phone: e.target.value }))}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="street" className="font-semibold">Address Street</Label>
                <Input
                  id="street"
                  placeholder="Street details"
                  value={manualForm.street}
                  onChange={(e) => setManualForm(f => ({ ...f, street: e.target.value }))}
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1.5">
                  <Label htmlFor="city" className="font-semibold">City</Label>
                  <Input id="city" value={manualForm.city} onChange={(e) => setManualForm(f => ({ ...f, city: e.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="state" className="font-semibold">State</Label>
                  <Input id="state" value={manualForm.state} onChange={(e) => setManualForm(f => ({ ...f, state: e.target.value }))} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="zip" className="font-semibold">Zip</Label>
                  <Input id="zip" value={manualForm.zipCode} onChange={(e) => setManualForm(f => ({ ...f, zipCode: e.target.value }))} />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="status" className="font-semibold">Outreach Status</Label>
                  <Select value={manualForm.status} onValueChange={(val) => setManualForm(f => ({ ...f, status: val }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {statuses.map((s) => (
                        <SelectItem key={s} value={s}>{s}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tags" className="font-semibold">Tags (comma-separated)</Label>
                  <Input
                    id="tags"
                    placeholder="Hot prospect, Year 1, resale"
                    value={manualForm.tagsString}
                    onChange={(e) => setManualForm(f => ({ ...f, tagsString: e.target.value }))}
                  />
                </div>
              </div>

              <div className="flex gap-4 items-center bg-slate-50 dark:bg-slate-950 p-3 rounded-xl border border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="emailOptIn"
                    checked={manualForm.emailOptIn}
                    onChange={(e) => setManualForm(f => ({ ...f, emailOptIn: e.target.checked }))}
                    className="h-4 w-4 text-[#b48c3c] rounded"
                  />
                  <Label htmlFor="emailOptIn" className="text-xs font-semibold cursor-pointer">Email Consent Opt-in</Label>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="smsOptIn"
                    checked={manualForm.smsOptIn}
                    onChange={(e) => setManualForm(f => ({ ...f, smsOptIn: e.target.checked }))}
                    className="h-4 w-4 text-[#b48c3c] rounded"
                  />
                  <Label htmlFor="smsOptIn" className="text-xs font-semibold cursor-pointer">SMS Consent Opt-in</Label>
                </div>
              </div>

              <DialogFooter className="pt-2">
                <Button type="button" variant="ghost" onClick={() => changeManualOpen(false)}>Cancel</Button>
                <Button type="submit" disabled={submittingManual} className="bg-[#0F3B3D] text-white">
                  {submittingManual ? "Saving..." : "Save Manual Lead"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* CSV Import Wizard Dialog */}
        <Dialog open={csvModalOpen} onOpenChange={closeCSVWizard}>
          <DialogContent className="no-scrollbar max-h-[92vh] overflow-y-auto overflow-x-hidden sm:max-w-xl">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Upload className="h-5 w-5 text-[#b48c3c]" />
                CSV Lead Import Wizard
              </DialogTitle>
              <DialogDescription>Import bulk prospects. Homeowner accounts are capped at 500 leads maximum.</DialogDescription>
            </DialogHeader>

            {/* STEP 1: Paste CSV content */}
            {csvStep === 1 && (
              <div className="space-y-4 pt-2">
                <Label className="font-semibold text-sm">Upload CSV File</Label>
                <div className="p-4 bg-blue-50/50 dark:bg-blue-900/10 rounded-xl border border-blue-100 dark:border-blue-900/30">
                  <h4 className="text-xs font-semibold text-blue-800 dark:text-blue-300 mb-1">Required Data & Headers</h4>
                  <p className="text-[11px] text-blue-700/80 dark:text-blue-400/80 leading-relaxed">
                    Your CSV must contain at least a <strong>First Name</strong> and <strong>Last Name</strong> column. You can also map Email, Phone, Street, City, State, Zip Code, Tags, and SMS/Email Opt-In statuses.
                  </p>
                </div>
                <Input
                  type="file"
                  accept=".csv"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      const reader = new FileReader();
                      reader.onload = (evt) => {
                        if (evt.target?.result) {
                          setCsvRawText(evt.target.result as string);
                        }
                      };
                      reader.readAsText(file);
                    } else {
                      setCsvRawText("");
                    }
                  }}
                  className="w-full text-xs cursor-pointer file:cursor-pointer"
                />
                <DialogFooter>
                  <Button variant="ghost" onClick={closeCSVWizard}>Cancel</Button>
                  <Button onClick={handleCSVLoad} disabled={!csvRawText.trim()} className="bg-[#b48c3c] text-white">
                    Next: Map Columns
                  </Button>
                </DialogFooter>
              </div>
            )}

            {/* STEP 2: Map Columns */}
            {csvStep === 2 && (
              <div className="no-scrollbar space-y-4 pt-2 max-h-[60vh] overflow-y-auto overflow-x-hidden pr-1">
                <Label className="font-semibold text-sm">Map CSV Headers to Lead Data Model</Label>
                <p className="text-xs text-muted-foreground mt-0.5">Assign your CSV columns to the appropriate fields. Leftover columns will be omitted.</p>

                {/* SW-CSV-002: mapping templates */}
                <div className="flex flex-col sm:flex-row gap-2 sm:items-end p-3 bg-slate-50 dark:bg-slate-900 rounded-lg border mt-3">
                  <div className="flex-1 space-y-1">
                    <Label className="text-[11px] font-semibold text-muted-foreground">Apply a saved template</Label>
                    <Select onValueChange={applyCsvTemplate}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder={csvTemplates.length ? "Choose template…" : "No templates saved yet"} />
                      </SelectTrigger>
                      <SelectContent>
                        {csvTemplates.map((t) => (
                          <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex items-end gap-1.5">
                    <div className="space-y-1">
                      <Label className="text-[11px] font-semibold text-muted-foreground">Save current as</Label>
                      <Input value={newTemplateName} onChange={(e) => setNewTemplateName(e.target.value)} placeholder="Template name" className="h-8 text-xs w-40" />
                    </div>
                    <Button size="sm" variant="outline" className="h-8 text-xs" disabled={savingTemplate || !newTemplateName.trim()} onClick={saveCsvTemplate}>
                      <Save className="h-3.5 w-3.5 mr-1" /> Save
                    </Button>
                  </div>
                </div>
                {csvTemplates.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {csvTemplates.map((t) => (
                      <span key={t.id} className="inline-flex items-center gap-1 text-[10px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded-full">
                        {t.name}
                        <button type="button" onClick={() => deleteCsvTemplate(t.id)} className="text-slate-400 hover:text-red-500" title="Delete template">
                          <Trash2 className="h-2.5 w-2.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="space-y-3 mt-4">
                  {csvHeaders.map((header) => (
                    <div key={header} className="flex items-center justify-between gap-4 p-2 bg-slate-50 dark:bg-slate-900 rounded-lg">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-300 truncate w-1/2" title={header}>
                        CSV Column: <strong className="text-foreground">{header}</strong>
                      </span>
                      <Select
                        value={csvMapping[header] || "ignore"}
                        onValueChange={(val) => setCsvMapping(prev => ({ ...prev, [header]: val === "ignore" ? "" : val }))}
                      >
                        <SelectTrigger className="w-1/2 h-8 text-xs">
                          <SelectValue placeholder="Ignore Column" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ignore">Ignore Column</SelectItem>
                          <SelectItem value="firstName">First Name *</SelectItem>
                          <SelectItem value="lastName">Last Name *</SelectItem>
                          <SelectItem value="email">Email Address</SelectItem>
                          <SelectItem value="phone">Phone Number</SelectItem>
                          <SelectItem value="street">Street Address</SelectItem>
                          <SelectItem value="city">City</SelectItem>
                          <SelectItem value="state">State</SelectItem>
                          <SelectItem value="zipCode">Zip/Postal Code</SelectItem>
                          <SelectItem value="tags">Tags (semicolon split)</SelectItem>
                          <SelectItem value="emailOptIn">Email Opt-in Consent</SelectItem>
                          <SelectItem value="smsOptIn">SMS Opt-in Consent</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  ))}
                </div>

                <DialogFooter className="pt-4 border-t border-border">
                  <Button variant="ghost" onClick={() => setCsvStep(1)}>Back</Button>
                  <Button onClick={() => setCsvStep(3)} className="bg-[#b48c3c] text-white">
                    Next: Preview Rows
                  </Button>
                </DialogFooter>
              </div>
            )}

            {/* STEP 3: Preview Rows */}
            {csvStep === 3 && (
              <div className="space-y-4 pt-2">
                <Label className="font-semibold text-sm">Preview Data Rows & Selection Options</Label>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Parsed <strong className="text-foreground">{csvRows.length}</strong> potential records. Choose duplicate handling logic.
                </p>

                {/* SW-CSV-003: pre-commit validation summary */}
                <div className="my-4">
                  {validating ? (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground py-3">
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Validating rows…
                    </div>
                  ) : validation ? (
                    <>
                      <div className="grid grid-cols-3 gap-3">
                        <div className="rounded-lg border bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 p-3 text-center">
                          <span className="block text-[10px] uppercase font-bold text-emerald-700 dark:text-emerald-400">Valid (new)</span>
                          <span className="text-lg font-bold text-emerald-700 dark:text-emerald-300">{validation.valid}</span>
                        </div>
                        <div className="rounded-lg border bg-amber-50 dark:bg-amber-950/20 border-amber-200 p-3 text-center">
                          <span className="block text-[10px] uppercase font-bold text-amber-700 dark:text-amber-400">Duplicates</span>
                          <span className="text-lg font-bold text-amber-700 dark:text-amber-300">{validation.duplicates}</span>
                        </div>
                        <div className="rounded-lg border bg-rose-50 dark:bg-rose-950/20 border-rose-200 p-3 text-center">
                          <span className="block text-[10px] uppercase font-bold text-rose-700 dark:text-rose-400">Invalid</span>
                          <span className="text-lg font-bold text-rose-700 dark:text-rose-300">{validation.invalid}</span>
                        </div>
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-2 flex items-start gap-1">
                        <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0 text-amber-500" />
                        {validation.duplicatesInDb} already in your database · {validation.duplicatesInFile} repeated within this file. Duplicates follow the strategy below; invalid rows are skipped on import.
                      </p>
                      {validation.invalid > 0 && (
                        <Button variant="outline" size="sm" className="h-8 text-xs mt-2 text-rose-600 border-rose-200 hover:bg-rose-50" onClick={downloadRejected}>
                          <Download className="h-3.5 w-3.5 mr-1" /> Download {validation.invalid} rejected row{validation.invalid === 1 ? "" : "s"}
                        </Button>
                      )}
                    </>
                  ) : null}
                </div>

                <div className="space-y-4 my-4 p-4 bg-slate-50 dark:bg-slate-900 rounded-xl border">
                  <div className="space-y-1.5">
                    <Label className="font-semibold text-xs">Duplicate Ingestion Strategy (SW-LEAD-003)</Label>
                    <Select value={mergeStrategy} onValueChange={(val) => setMergeStrategy(val as typeof mergeStrategy)}>
                      <SelectTrigger className="h-9">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="update">Update Existing Records (Merge tags/overwrite fields)</SelectItem>
                        <SelectItem value="skip">Skip duplicates entirely</SelectItem>
                        <SelectItem value="create">Create anyway (Force insert records)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {user?.features?.["sales.nurture"] !== false && user?.features?.["sales.nurtureReactivation"] !== false && (
                    <div className="flex items-start gap-2 pt-3 border-t">
                      <input
                        type="checkbox"
                        id="csvOlderLeads"
                        checked={olderLeads}
                        onChange={(e) => setOlderLeads(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded"
                      />
                      <label htmlFor="csvOlderLeads" className="text-xs cursor-pointer">
                        <span className="font-semibold">These are older leads from another CRM</span>
                        <span className="block text-muted-foreground">New leads skip ahead to the nurture&apos;s reactivation phase (days 91–180) instead of the welcome messages.</span>
                      </label>
                    </div>
                  )}
                </div>

                <DialogFooter>
                  <Button variant="ghost" onClick={() => setCsvStep(2)}>Back</Button>
                  <Button onClick={() => setCsvStep(4)} className="bg-[#b48c3c] text-white">
                    Next: Consent Attestation
                  </Button>
                </DialogFooter>
              </div>
            )}

            {/* STEP 4: Consent & Execute */}
            {csvStep === 4 && (
              <div className="space-y-5 pt-2">
                <div className="p-4 bg-amber-50 dark:bg-amber-950/20 border border-amber-200/50 rounded-xl space-y-3 text-slate-800 dark:text-slate-300">
                  <div className="flex items-start gap-2">
                    <ShieldCheck className="h-5 w-5 text-amber-600 mt-0.5 shrink-0" />
                    <div>
                      <h4 className="font-bold text-xs">Legal Consent Attestation (SW-CSV-005)</h4>
                      <p className="text-[11px] mt-1 leading-relaxed text-slate-600 dark:text-slate-400">
                        By checking the box below, you explicitly attest and confirm that you possess a lawful basis and appropriate opt-in consents to message the contacts in this list under CAN-SPAM and TCPA compliance protocols.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 pt-2 border-t border-amber-200/40">
                    <input
                      type="checkbox"
                      id="csvAttestation"
                      checked={consentAttested}
                      onChange={(e) => setConsentAttested(e.target.checked)}
                      className="h-4 w-4 text-[#b48c3c] rounded"
                    />
                    <label htmlFor="csvAttestation" className="text-xs font-bold text-slate-900 dark:text-white cursor-pointer">
                      I attest that all contacts have explicitly consented.
                    </label>
                  </div>
                </div>

                <DialogFooter>
                  <Button variant="ghost" onClick={() => setCsvStep(3)} disabled={importing}>Back</Button>
                  <Button
                    onClick={handleCSVImportExecute}
                    disabled={importing || !consentAttested}
                    className="bg-[#b48c3c] text-white gap-1.5"
                  >
                    {importing && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                    {importing ? "Importing leads..." : "Execute Bulk Import"}
                  </Button>
                </DialogFooter>
              </div>
            )}

            {/* STEP 5: Results & Completion */}
            {csvStep === 5 && importResults && (
              <div className="space-y-4 pt-2">
                {(() => {
                  const status = importJobStatus || importResults;
                  const total = status.totalRows || importResults.rowCount || 0;
                  const processed = status.processedRows || 0;
                  const complete = status.status === "COMPLETED";
                  const failed = status.status === "FAILED";
                  const progress = total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : 0;

                  return (
                    <>
                <div className={`p-4 rounded-xl flex items-center gap-3 border ${failed ? "bg-rose-50 dark:bg-rose-950/20 border-rose-200" : complete ? "bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200" : "bg-amber-50 dark:bg-amber-950/20 border-amber-200"}`}>
                  {complete ? (
                    <CheckCircle2 className="h-6 w-6 text-emerald-600" />
                  ) : failed ? (
                    <AlertTriangle className="h-6 w-6 text-rose-600" />
                  ) : (
                    <RefreshCw className="h-6 w-6 text-amber-600 animate-spin" />
                  )}
                  <div>
                    <h4 className={`font-bold text-sm ${failed ? "text-rose-800 dark:text-rose-400" : complete ? "text-emerald-800 dark:text-emerald-400" : "text-amber-800 dark:text-amber-400"}`}>
                      {failed ? "CSV Import Failed" : complete ? "Bulk Ingestion Complete" : "CSV Import Running"}
                    </h4>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {failed
                        ? status.errorMessage || "The import stopped before all rows could be processed."
                        : complete
                          ? "CSV import job finished processing successfully."
                          : `${processed} of ${total} rows processed.`}
                    </p>
                  </div>
                </div>

                {!complete && !failed && (
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-900 overflow-hidden">
                    <div className="h-full bg-[#b48c3c] transition-all" style={{ width: `${progress}%` }} />
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 my-4">
                  <div className="bg-slate-50 dark:bg-slate-900 p-3 rounded-lg border text-center">
                    <span className="text-slate-400 text-[10px] block uppercase font-bold">Processed</span>
                    <span className="text-xl font-bold text-slate-800 dark:text-slate-100">{processed}</span>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-900 p-3 rounded-lg border text-center">
                    <span className="text-slate-400 text-[10px] block uppercase font-bold">Created</span>
                    <span className="text-xl font-bold text-slate-800 dark:text-slate-100">{status.createdCount || 0}</span>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-900 p-3 rounded-lg border text-center">
                    <span className="text-slate-400 text-[10px] block uppercase font-bold">Merged</span>
                    <span className="text-xl font-bold text-slate-800 dark:text-slate-100">{status.updatedCount || 0}</span>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-900 p-3 rounded-lg border text-center">
                    <span className="text-slate-400 text-[10px] block uppercase font-bold">Skipped</span>
                    <span className="text-xl font-bold text-slate-800 dark:text-slate-100">{(status.skippedCount || 0) + (status.errorCount || 0)}</span>
                  </div>
                </div>

                {(status.errorCount || 0) > 0 && (
                  <Button variant="outline" size="sm" onClick={downloadImportErrors} className="gap-1.5">
                    <Download className="h-3.5 w-3.5" />
                    Download {status.errorCount} rejected row{status.errorCount === 1 ? "" : "s"}
                  </Button>
                )}

                <DialogFooter>
                  <Button onClick={closeCSVWizard} disabled={!complete && !failed} className="bg-primary text-white">
                    {complete || failed ? "Done" : "Importing..."}
                  </Button>
                </DialogFooter>
                    </>
                  );
                })()}
              </div>
            )}
          </DialogContent>
        </Dialog>

        {/* Sales appointment staff assignment */}
        <Dialog open={!!assignmentTarget} onOpenChange={(open) => !open && closeAssignment()}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Assign appointment staff</DialogTitle>
              <DialogDescription>
                Only staff who are working and free for the full appointment window are shown.
              </DialogDescription>
            </DialogHeader>

            {assignmentTarget?.upcomingAppointment && (
              <div className="flex items-start gap-3 border-y py-4">
                <CalendarClock className="mt-0.5 h-5 w-5 shrink-0 text-[#b48c3c]" />
                <div className="min-w-0">
                  <p className="font-semibold text-foreground">
                    {assignmentTarget.upcomingAppointment.title}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {assignmentTarget.firstName} {assignmentTarget.lastName} ·{" "}
                    {new Date(assignmentTarget.upcomingAppointment.time).toLocaleString([], {
                      weekday: "short",
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                  </p>
                </div>
              </div>
            )}

            <div className="min-h-32 py-1">
              {loadingStaff ? (
                <div className="flex h-32 items-center justify-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Checking staff availability...
                </div>
              ) : availableStaff.length ? (
                <div className="max-h-72 divide-y overflow-y-auto border">
                  {availableStaff.map((member) => {
                    const selected = selectedStaffId === member.id;
                    return (
                      <button
                        key={member.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setSelectedStaffId(member.id)}
                        className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                          selected ? "bg-[#0F3B3D] text-white" : "hover:bg-muted/60"
                        }`}
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold">{member.name || member.email}</span>
                          {member.name && (
                            <span className={`block truncate text-xs ${selected ? "text-white/75" : "text-muted-foreground"}`}>
                              {member.email}
                            </span>
                          )}
                        </span>
                        {selected && <CheckCircle2 className="h-4 w-4 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="flex h-32 items-center justify-center border border-dashed px-6 text-center text-sm text-muted-foreground">
                  No staff members are available for this appointment time.
                </div>
              )}
              {assignmentError && <p className="mt-3 text-sm font-medium text-red-600">{assignmentError}</p>}
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={closeAssignment} disabled={assigningStaff}>Cancel</Button>
              <Button
                onClick={assignAppointment}
                disabled={!selectedStaffId || loadingStaff || assigningStaff}
                className="gap-2 bg-[#0F3B3D] text-white hover:bg-[#0F3B3D]/90"
              >
                {assigningStaff ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserRoundPlus className="h-4 w-4" />}
                {assigningStaff ? "Assigning..." : "Assign staff"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Delete Confirmation Dialog */}
        <Dialog open={!!leadToDelete} onOpenChange={(open) => !open && setLeadToDelete(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Delete Lead</DialogTitle>
              <DialogDescription>
                Are you sure you want to delete this lead? This action cannot be undone.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="sm:justify-end gap-2 mt-4">
              <Button variant="outline" onClick={() => setLeadToDelete(null)}>
                Cancel
              </Button>
              <Button variant="destructive" className="bg-red-500 hover:bg-red-600 text-white" onClick={confirmDeleteLead}>
                Delete
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

      </PortalLayout>
    </ProtectedRoute>
  );
}
