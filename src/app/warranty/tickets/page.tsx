"use client";

import { useState, useEffect, useCallback, useMemo, useRef, Suspense } from "react";
import { toast } from "sonner";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { useAuth } from "@/contexts/AuthContext";
import { DispatchTicketDialog } from "@/components/warranty/DispatchTicketDialog";
import { cn, ticketRef } from "@/lib/utils";
import { useQuery, QUERY_KEYS } from "@/lib/use-query";
import { api, errorMessage } from "@/lib/api";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Search,
  RefreshCw,
  Eye,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  RotateCcw,
  Plus,
  X,
  Loader2,
  Ticket as TicketIcon,
  Home,
  Send,
  CalendarClock,
  Truck,
  UserCheck,
  ShieldAlert,
  SearchX,
  Inbox,
  Wrench,
  Clock,
  ListFilter,
  Calendar,
} from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { useDirty, useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { motion, AnimatePresence } from "framer-motion";
import { PageLoader } from "@/components/ui/page-loader";

// Types
type TicketStatus = "OPEN" | "DISPATCHED" | "RESOLVED";
type TicketPriority = "NORMAL" | "MEDIUM" | "HIGH" | "URGENT";

interface Ticket {
  id: string;
  number?: number | null;
  homeowner?: {
    name: string;
    email: string;
  };
  homeownerId: string;
  property?: {
    address: string;
  };
  issueType: string;
  ticketType?: string;
  status: TicketStatus;
  priority: TicketPriority;
  createdAt: string;
  warrantyYear: number;
  assignedStaffId?: string | null;
  assignedStaff?: {
    id: string;
    name: string | null;
    email: string;
  } | null;
  // Present only once the homeowner has picked a time. Its absence on a
  // dispatched ticket is what "awaiting booking" means.
  nextVisitAt?: string | null;
  outOfCoverage?: boolean;
}

interface HomeownerOption {
  id: string;
  name: string | null;
  email: string;
}

interface PropertyOption {
  id: string;
  address: string;
  homeownerId: string;
}

const ISSUE_TYPES = [
  "Appliances",
  "Cabinets & Trim",
  "Drywall & Paint",
  "Electrical",
  "Fit & Finish",
  "Flooring",
  "General Warranty",
  "HVAC",
  "Plumbing",
  "Roofing",
  "Structural",
  "Windows & Doors",
];

const PRIORITY_OPTIONS: TicketPriority[] = ["NORMAL", "MEDIUM", "HIGH", "URGENT"];

const EMPTY_TICKET_FORM = {
  homeownerId: "",
  propertyId: "",
  issueType: "",
  // Distinguishes these from the agent's tickets, which it stamps "AI Chat".
  ticketType: "Manual Entry",
  description: "",
  priority: "MEDIUM" as TicketPriority,
  isEmergency: false,
  notifyHomeowner: true,
};

// Animation variants
const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.05, delayChildren: 0.1 },
  },
};

const rowVariants = {
  hidden: { opacity: 0, x: -20 },
  visible: { opacity: 1, x: 0 },
  exit: { opacity: 0, x: 20, transition: { duration: 0.2 } },
};

const cardVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0 },
};

const fadeInUp = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0 },
};

// Status and priority colours (Warranty Care design 04). Display only.
const statusStyles: Record<TicketStatus, { bg: string, text: string, border: string, dot: string }> = {
  OPEN: {
    bg: "bg-[#00b4d8]/10 dark:bg-[#00b4d8]/15",
    text: "text-[#00729e] dark:text-[#90e0ef]",
    border: "border-transparent",
    dot: "bg-[#00b4d8]",
  },
  DISPATCHED: {
    bg: "bg-[#efecfc] dark:bg-violet-500/15",
    text: "text-[#6d5bd0] dark:text-violet-300",
    border: "border-transparent",
    dot: "bg-[#6d5bd0]",
  },
  RESOLVED: {
    bg: "bg-[#e6f6ef] dark:bg-emerald-500/15",
    text: "text-[#0f8a5f] dark:text-emerald-300",
    border: "border-transparent",
    dot: "bg-[#0f8a5f]",
  },
};

const priorityStyles: Record<TicketPriority, { bg: string, text: string, border: string }> = {
  NORMAL: {
    bg: "bg-[#eef3f6] dark:bg-white/10",
    text: "text-[#3d5468] dark:text-slate-300",
    border: "border-transparent",
  },
  MEDIUM: {
    bg: "bg-[#00b4d8]/10 dark:bg-[#00b4d8]/15",
    text: "text-[#00729e] dark:text-[#90e0ef]",
    border: "border-transparent",
  },
  HIGH: {
    bg: "bg-[#fdf1dc] dark:bg-amber-500/15",
    text: "text-[#a15c07] dark:text-amber-300",
    border: "border-transparent",
  },
  URGENT: {
    bg: "bg-[#fdecea] dark:bg-red-500/15",
    text: "text-[#b42318] dark:text-red-300",
    border: "border-transparent",
  },
};
const designTh = "h-auto px-3 pt-4 pb-2.5 text-[10.5px] font-semibold tracking-[0.1em] whitespace-nowrap text-[#7890a3] uppercase";
const gradientBtn = "border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95";

// Homeowner list (design 09): pill colours and the one-line "where it stands" hint. Display only.
const pill = "inline-flex items-center rounded-full px-2.5 py-[3px] text-[11.5px] font-semibold whitespace-nowrap";
const PILL_TONE = {
  info: "bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]",
  warn: "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-950/40 dark:text-amber-300",
  ok: "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300",
  bad: "bg-[#fdecea] text-[#b42318] dark:bg-rose-950/40 dark:text-rose-300",
  mute: "bg-[#eef3f6] text-[#3d5468] dark:bg-muted dark:text-muted-foreground",
};
const PRIORITY_TONE: Record<TicketPriority, keyof typeof PILL_TONE> = { NORMAL: "mute", MEDIUM: "info", HIGH: "bad", URGENT: "bad" };
const titleCase = (v: string) => v.charAt(0) + v.slice(1).toLowerCase();
function homeownerStatus(t: Ticket): { label: string; tone: keyof typeof PILL_TONE; hint: string } {
  if (t.status === "RESOLVED") return { label: "Resolved", tone: "ok", hint: "Resolved" };
  if (t.status === "DISPATCHED" && !t.nextVisitAt) return { label: "Awaiting booking", tone: "info", hint: "Pick a visit time" };
  if (t.status === "DISPATCHED") {
    const when = new Date(t.nextVisitAt as string).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    return { label: "Dispatched", tone: "warn", hint: `Visit ${when}` };
  }
  return { label: "Open", tone: "info", hint: "Reviewing with the warranty team" };
}
const fmtDay = (d: string) => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

const NO_HOMEOWNERS: HomeownerOption[] = [];
const NO_PROPERTIES: PropertyOption[] = [];

function TicketsPageInner() {
  const { user } = useAuth();
  const router = useRouter();
  // Set when arriving from a Properties row: scopes the list to that one home.
  // The filter lives in the URL so the view is linkable and survives a reload.
  const searchParams = useSearchParams();
  const propertyFilter = searchParams.get("propertyId") || "";
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  // "default" = homeowners see open tickets (ACTIVE), everyone else sees all; resolved stay one filter away.
  const [statusChoice, setStatus] = useState<string>("default");
  const [priority, setPriority] = useState<string>("all");
  const [dateRange, setDateRange] = useState<string>("all");
  const [page, setPage] = useState(1);
  const [totalTickets, setTotalTickets] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const debouncedSearch = useDebouncedValue(search);
  const latestRequest = useRef(0);
  const itemsPerPage = 10;

  // Role-based filtering
  const isHomeowner = user?.role === "homeowner";
  const status = statusChoice === "default" ? (isHomeowner ? "ACTIVE" : "all") : statusChoice;
  const canManage = user?.role === "admin" || user?.role === "staff";

  // Create-ticket modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY_TICKET_FORM);
  const [createError, setCreateError] = useState("");
  const [creating, setCreating] = useState(false);
  const [dispatchTarget, setDispatchTarget] = useState<Ticket | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const showToast = (type: "success" | "error", text: string) => {
    toast[type](text);
  };

  const userReady = !!user;
  const fetchTickets = useCallback(async () => {
    // Wait for the signed-in user: before that the role is unknown and the wrong list would load.
    if (!userReady) return;
    const requestId = ++latestRequest.current;
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(itemsPerPage) });
      if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
      if (status !== "all") params.set("status", status);
      if (priority !== "all") params.set("priority", priority);
      if (dateRange !== "all") params.set("dateRange", dateRange);
      if (!isHomeowner && propertyFilter) params.set("propertyId", propertyFilter);

      const data = await api.get<{ tickets: Ticket[]; total: number; totalPages: number }>(`/api/tickets?${params}`);
      // A slower, older request must not overwrite a newer one.
      if (requestId !== latestRequest.current) return;
      setTickets(data.tickets);
      setTotalTickets(data.total);
      setTotalPages(data.totalPages);
      setLoadError(null);
    } catch (error) {
      if (requestId === latestRequest.current) setLoadError(error);
    } finally {
      setLoading(false);
    }
  }, [userReady, isHomeowner, propertyFilter, page, debouncedSearch, status, priority, dateRange]);

  // Load tickets
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load on filter/page change
    fetchTickets();
  }, [fetchTickets]);

  // Resolving the last ticket on the last page leaves that page empty.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clamp after the total shrinks
    if (totalPages > 0 && page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  // Create-ticket dropdowns: cached and shared with the properties page.
  const { data: homeowners = NO_HOMEOWNERS } = useQuery<HomeownerOption[]>(
    canManage ? QUERY_KEYS.homeownerOptions : null,
  );
  const { data: allProperties = NO_PROPERTIES } = useQuery<PropertyOption[]>(
    canManage ? QUERY_KEYS.properties : null,
  );

  const homeownerProperties = useMemo(
    () => allProperties.filter((p) => p.homeownerId === createForm.homeownerId),
    [allProperties, createForm.homeownerId],
  );

  const scopedPropertyLabel =
    searchParams.get("address") ||
    tickets.find((t) => t.property?.address)?.property?.address ||
    "Selected property";

  // Reset page when filters change
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- back to page 1 on new filters
    setPage(1);
  }, [debouncedSearch, status, priority, dateRange]);

  const handleResetFilters = () => {
    setSearch("");
    setStatus("default");
    setPriority("all");
    setDateRange("all");
    showToast("success", "Filters reset");
  };

  const openCreateModal = () => {
    setCreateForm(EMPTY_TICKET_FORM);
    setCreateError("");
    setIsCreateOpen(true);
  };

  const closeCreateModal = () => {
    setIsCreateOpen(false);
    setCreateForm(EMPTY_TICKET_FORM);
    setCreateError("");
  };

  const { dialog: createGuard, confirmDiscard } = useUnsavedChanges({
    dirty: useDirty(createForm, isCreateOpen),
    itemName: "the new ticket",
  });
  const cancelCreate = async () => {
    if (await confirmDiscard()) closeCreateModal();
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError("");

    if (!createForm.homeownerId) {
      setCreateError("Please select a homeowner.");
      return;
    }
    if (!createForm.propertyId) {
      setCreateError("Please select a property.");
      return;
    }
    if (!createForm.issueType) {
      setCreateError("Please select an issue type.");
      return;
    }

    setCreating(true);
    try {
      const data = await api.post<{ notice?: string }>("/api/tickets", {
        homeownerId: createForm.homeownerId,
        propertyId: createForm.propertyId,
        issueType: createForm.issueType,
        ticketType: createForm.ticketType.trim() || null,
        description: createForm.description.trim() || null,
        priority: createForm.isEmergency ? "URGENT" : createForm.priority,
        isEmergency: createForm.isEmergency,
        notifyHomeowner: createForm.notifyHomeowner,
      });
      closeCreateModal();
      await fetchTickets();
      showToast(data?.notice ? "error" : "success", data?.notice || "Ticket created");
    } catch (error) {
      setCreateError(errorMessage(error));
    } finally {
      setCreating(false);
    }
  };

  const handleDispatched = async (notice?: string) => {
    await fetchTickets();
    showToast(
      notice ? "error" : "success",
      notice || "Ticket dispatched. The homeowner has been emailed a link to pick a time.",
    );
  };

  const handleResolve = async (ticket: Ticket) => {
    setResolvingId(ticket.id);
    try {
      const data = await api.patch<{ notice?: string }>(`/api/tickets/${ticket.id}`, { status: "RESOLVED" });
      await fetchTickets();
      showToast(data?.notice ? "error" : "success", data?.notice || "Ticket resolved");
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      setResolvingId(null);
    }
  };

  const renderRowActions = (ticket: Ticket) => {
    if (!canManage) return null;

    if (ticket.status === "OPEN") {
      return (
        <Button
          size="sm"
          data-tour="ticket-dispatch"
          onClick={() => setDispatchTarget(ticket)}
          className={`h-8 gap-1.5 rounded-full px-3 text-xs font-semibold ${gradientBtn}`}
        >
          <Send className="h-3.5 w-3.5" />
          Dispatch
        </Button>
      );
    }

    if (ticket.status === "DISPATCHED") {
      // "Awaiting booking" is shown in the Status column — this cell stays a
      // single control so every row's action lines up.
      return (
        <Button
          size="sm"
          variant="outline"
          disabled={resolvingId === ticket.id}
          onClick={() => handleResolve(ticket)}
          className="h-8 gap-1.5 rounded-full border-[#bfe5d3] px-3 text-xs font-semibold text-[#0f8a5f] hover:bg-[#e6f6ef] hover:text-[#0f8a5f] dark:border-emerald-900/60 dark:text-emerald-300 dark:hover:bg-emerald-950/30"
        >
          {resolvingId === ticket.id ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5" />
          )}
          Resolved
        </Button>
      );
    }

    return <span className="inline-flex items-center rounded-full bg-[#eef3f6] px-2.5 py-[3px] text-[11.5px] font-semibold text-[#3d5468] dark:bg-white/10 dark:text-slate-300">Closed</span>;
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await fetchTickets();
    setIsRefreshing(false);
    showToast("success", "Tickets refreshed");
  };

  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 768);
    checkMobile();
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, []);

  // Homeowner summary cards (design 09): read-only counts from the same tickets API.
  const [claimCounts, setClaimCounts] = useState<Record<string, number> | null>(null);
  useEffect(() => {
    if (!isHomeowner) return;
    let alive = true;
    api
      .get<{ tickets: Ticket[] }>("/api/tickets?page=1&pageSize=100")
      .then((data) => {
        if (!alive) return;
        const counts: Record<string, number> = { Open: 0, Dispatched: 0, "Awaiting booking": 0, Resolved: 0 };
        for (const t of data.tickets) counts[homeownerStatus(t).label] += 1;
        setClaimCounts(counts);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [isHomeowner, tickets]);

  // Filter row: its own card for staff, inside the claims card for homeowners (design 09).
  const filterRow = (
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative min-w-0 flex-1 basis-full sm:basis-60">
                  <Search className="pointer-events-none absolute top-1/2 left-3.5 h-[18px] w-[18px] -translate-y-1/2 text-[#7890a3]" />
                  <Input
                    aria-label="Search claims"
                    placeholder={isHomeowner ? "Search claims" : "ID, homeowner, address, issue..."}
                    className="h-11 rounded-[14px] bg-card pl-10 text-sm focus-visible:border-[#00b4d8] focus-visible:ring-[#00b4d8]/20"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <Select value={status} onValueChange={setStatus}>
                  <SelectTrigger aria-label="Status" className="h-11 w-auto min-w-[150px] gap-2 rounded-xl bg-card text-[13.5px] font-semibold focus:ring-[#00b4d8]/25">
                    <ListFilter className="h-4 w-4 text-[#7890a3]" />
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent>
                    {isHomeowner && <SelectItem value="ACTIVE">Open &amp; in progress</SelectItem>}
                    <SelectItem value="all">All Statuses</SelectItem>
                    <SelectItem value="OPEN">Open</SelectItem>
                    <SelectItem value="DISPATCHED">Dispatched</SelectItem>
                    <SelectItem value="RESOLVED">Resolved</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={priority} onValueChange={setPriority}>
                  <SelectTrigger aria-label="Priority" className="h-11 w-auto min-w-[140px] rounded-xl bg-card text-[13.5px] font-semibold focus:ring-[#00b4d8]/25">
                    <SelectValue placeholder="Priority" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Priorities</SelectItem>
                    <SelectItem value="NORMAL">Normal</SelectItem>
                    <SelectItem value="MEDIUM">Medium</SelectItem>
                    <SelectItem value="HIGH">High</SelectItem>
                    <SelectItem value="URGENT">Urgent</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={dateRange} onValueChange={setDateRange}>
                  <SelectTrigger aria-label="Date" className="h-11 w-auto min-w-[130px] gap-2 rounded-xl bg-card text-[13.5px] font-semibold focus:ring-[#00b4d8]/25">
                    <Calendar className="h-4 w-4 text-[#7890a3]" />
                    <SelectValue placeholder="All Time" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Time</SelectItem>
                    <SelectItem value="7d">Last 7 Days</SelectItem>
                    <SelectItem value="30d">Last 30 Days</SelectItem>
                    <SelectItem value="90d">Last 90 Days</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  variant="ghost"
                  onClick={handleResetFilters}
                  className="h-11 gap-2 rounded-xl px-3 text-[13px] font-medium text-[#00729e] hover:bg-[#00b4d8]/10 dark:text-[#90e0ef]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset
                </Button>
              </div>
  );

  if (loading) {
    return (
      <ProtectedRoute allowedRoles={["admin", "staff", "homeowner"]}>
        <PortalLayout>
          {/* Loading skeleton in the same shape as the page (design 09). */}
          <div className="mx-auto max-w-7xl animate-pulse space-y-6 p-4 sm:p-6 md:p-8" aria-busy="true">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <div className="h-8 w-64 rounded-lg bg-[#00b4d8]/10" />
                <div className="mt-3 h-4 w-80 max-w-full rounded bg-[#00b4d8]/10" />
              </div>
              <div className="h-10 w-48 rounded-xl bg-[#00b4d8]/10" />
            </div>
            {isHomeowner && (
              <div className="grid grid-cols-2 gap-3 md:gap-[22px] lg:grid-cols-4">
                {[...Array(4)].map((_, i) => (
                  <div key={i} className="flex items-center gap-3 rounded-[20px] border bg-card p-4 md:p-[22px]">
                    <div className="h-[38px] w-[38px] rounded-xl bg-[#00b4d8]/10" />
                    <div className="space-y-2">
                      <div className="h-3 w-16 rounded bg-[#00b4d8]/10" />
                      <div className="h-5 w-6 rounded bg-[#00b4d8]/10" />
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="rounded-[20px] border bg-card p-5 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)] md:p-[22px]">
              <div className="mb-4 flex flex-wrap gap-2.5">
                <div className="h-11 min-w-0 flex-1 basis-full rounded-[14px] bg-[#00b4d8]/10 sm:basis-60" />
                <div className="h-11 w-36 rounded-xl bg-[#00b4d8]/10" />
                <div className="h-11 w-32 rounded-xl bg-[#00b4d8]/10" />
                <div className="h-11 w-28 rounded-xl bg-[#00b4d8]/10" />
              </div>
              <div className="divide-y">
                {[...Array(4)].map((_, i) => (
                  <div key={i} className="flex items-center gap-3 py-3.5">
                    <div className="h-[38px] w-[38px] shrink-0 rounded-xl bg-[#00b4d8]/10" />
                    <div className="flex-1 space-y-2">
                      <div className="h-4 w-40 rounded bg-[#00b4d8]/10" />
                      <div className="h-3 w-64 max-w-full rounded bg-[#00b4d8]/10" />
                    </div>
                    <div className="hidden h-6 w-16 rounded-full bg-[#00b4d8]/10 sm:block" />
                    <div className="hidden h-6 w-20 rounded-full bg-[#00b4d8]/10 sm:block" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </PortalLayout>
      </ProtectedRoute>
    );
  }

  return (
    <ProtectedRoute allowedRoles={["admin", "staff", "homeowner"]}>
      <PortalLayout>

        <motion.div
          variants={containerVariants}
          initial="hidden"
          animate="visible"
          className="space-y-6 p-4 sm:p-6 md:p-8 max-w-7xl mx-auto"
        >
          {/* Header */}
          <motion.div variants={fadeInUp} className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div>
              <h1 className="text-[30px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">
                {isHomeowner ? "My Warranty Claims" : "Warranty Tickets"}
              </h1>
              <p className="mt-1.5 text-[15px] text-[#3d5468] dark:text-muted-foreground">
                {isHomeowner
                  ? "View your warranty claims and where each one stands."
                  : "Manage and track all claims"}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {isHomeowner && (
                <Link
                  href="/warranty/chat"
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-gradient-to-br from-[#00729e] to-[#00b4d8] px-4 text-[13.5px] font-semibold text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00b4d8]"
                >
                  <Plus className="h-4 w-4" />
                  New warranty request
                </Link>
              )}
              <Button variant="outline" onClick={handleRefresh} disabled={isRefreshing} className="h-10 gap-2 rounded-xl">
                <RefreshCw className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`} />
                Refresh
              </Button>
              {canManage && (
                <Button onClick={openCreateModal} className="h-10 gap-2 rounded-xl border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95">
                  <Plus className="h-4 w-4" />
                  Create Ticket
                </Button>
              )}
            </div>
          </motion.div>

          {/* Claim summary (design 09) */}
          {isHomeowner && (
            <motion.div variants={fadeInUp} className="grid grid-cols-2 gap-3 md:gap-[22px] lg:grid-cols-4">
              {([
                { label: "Open", icon: Inbox, tone: "bg-[#00b4d8]/10 text-[#00729e] dark:text-[#90e0ef]" },
                { label: "Dispatched", icon: Truck, tone: "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-950/40 dark:text-amber-300" },
                { label: "Awaiting booking", icon: CalendarClock, tone: "bg-[#00b4d8]/10 text-[#00729e] dark:text-[#90e0ef]" },
                { label: "Resolved", icon: CheckCircle2, tone: "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300" },
              ] as const).map(({ label, icon: Icon, tone }) => (
                <div
                  key={label}
                  className="flex items-center gap-3 rounded-[20px] border bg-card p-4 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)] md:p-[22px]"
                >
                  <span className={cn("flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl", tone)}>
                    <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs text-[#7890a3]">{label}</p>
                    <p className="text-2xl leading-tight font-bold text-foreground tabular-nums">
                      {claimCounts ? claimCounts[label] : "–"}
                    </p>
                  </div>
                </div>
              ))}
            </motion.div>
          )}

          {/* Scoped to one home, arrived at from the Properties list. Clearing
              it drops the query param, which re-fetches the full list. */}
          {propertyFilter && (
            <motion.div variants={fadeInUp} className="flex items-center gap-2">
              <span className="inline-flex items-center gap-2 rounded-full border border-border/80 bg-muted/60 px-3 py-1.5 text-sm">
                <Home className="h-3.5 w-3.5 text-muted-foreground" />
                <span className="font-medium">{scopedPropertyLabel}</span>
                <button
                  type="button"
                  onClick={() => router.push("/warranty/tickets")}
                  aria-label="Show tickets for all properties"
                  className="rounded-full p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            </motion.div>
          )}

          {/* Filters */}
          {!isHomeowner && (
          <motion.div variants={cardVariants}>
            <div className="rounded-[20px] border bg-card p-4 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)] md:p-[18px]">
              {filterRow}
            </div>
          </motion.div>
          )}

          {/* Tickets List */}
          <motion.div variants={cardVariants}>
            <Card className="overflow-hidden rounded-[20px] border bg-card py-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
              {isHomeowner ? (
                <div className="px-5 pt-5 pb-1 md:px-[22px] md:pt-[22px]">{filterRow}</div>
              ) : (
              <CardHeader className="px-5 pt-5 pb-2 md:px-[22px]">
                <CardTitle className="flex justify-between items-center gap-3 text-lg font-bold tracking-tight">
                  <span className="flex items-center gap-3 text-foreground">
                    <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                      <TicketIcon className="h-[18px] w-[18px]" aria-hidden="true" />
                    </span>
                    <span className="text-[18px] leading-[1.1]">{isHomeowner ? "Your claims" : "Active Claims"}</span>
                  </span>
                  <span className="rounded-full bg-[#00b4d8]/10 px-2.5 py-1 text-xs font-semibold text-[#00729e] dark:text-[#90e0ef]">
                    {totalTickets} ticket{totalTickets !== 1 ? "s" : ""}
                  </span>
                </CardTitle>
              </CardHeader>
              )}
              <CardContent className="p-0">
                {loadError && tickets.length === 0 ? (
                  <ErrorState error={loadError} title="Tickets couldn't be loaded" onRetry={fetchTickets} />
                ) : tickets.length === 0 ? (
                  search || statusChoice !== "default" || priority !== "all" || dateRange !== "all" ? (
                    <EmptyState
                      icon={SearchX}
                      title="No tickets match these filters"
                      description="Try different search words, or clear the filters to see every ticket."
                      action={
                        <Button variant="outline" size="sm" onClick={handleResetFilters}>
                          Clear all filters
                        </Button>
                      }
                    />
                  ) : (
                    <EmptyState
                      icon={Inbox}
                      title={isHomeowner ? "You haven't reported any issues" : "No warranty claims yet"}
                      description={
                        isHomeowner
                          ? "When something in your home needs attention, report it through the warranty chat and it will show up here."
                          : "Claims appear here as soon as homeowners report an issue through the warranty chat."
                      }
                    />
                  )
                ) : isHomeowner ? (
                  // Homeowner list (design 09): same tickets, shown as rows.
                  <ul className="divide-y px-3 md:px-[18px]">
                    {tickets.map((ticket) => {
                      const st = homeownerStatus(ticket);
                      return (
                        <li key={ticket.id}>
                          <Link
                            href={`/warranty/tickets/${ticket.id}`}
                            className="flex flex-wrap items-center gap-3 rounded-xl px-1 py-3.5 transition-colors hover:bg-[#f7fbfd] focus-visible:outline-2 focus-visible:outline-[#00b4d8] dark:hover:bg-muted/40"
                          >
                            <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                              <Wrench className="h-[18px] w-[18px]" aria-hidden="true" />
                            </span>
                            <div className="min-w-[200px] flex-1">
                              <p className="font-bold text-foreground">{ticket.issueType}</p>
                              <p className="text-[13px] text-[#3d5468] dark:text-muted-foreground">
                                {[ticket.ticketType, ticket.property?.address].filter(Boolean).join(" · ") || "No property address linked"}
                              </p>
                              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[#7890a3]">
                                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                                {st.hint}
                              </p>
                            </div>
                            <span className={cn(pill, PILL_TONE[PRIORITY_TONE[ticket.priority]])}>{titleCase(ticket.priority)}</span>
                            <span className={cn(pill, PILL_TONE[st.tone])}>{st.label}</span>
                            <span className="hidden w-[100px] text-right text-[13px] text-[#7890a3] tabular-nums md:inline">{fmtDay(ticket.createdAt)}</span>
                            <span className="rounded-full border px-3 py-[5px] text-xs font-semibold text-[#00729e] dark:text-[#90e0ef]">View</span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                ) : isMobile ? (
                  // Mobile card view
                  <AnimatePresence mode="popLayout">
                    <div className="space-y-3 p-4">
                      {tickets.map((ticket) => (
                        <motion.div
                          key={ticket.id}
                          variants={rowVariants}
                          initial="hidden"
                          animate="visible"
                          exit="exit"
                          layout
                          onClick={() => router.push(`/warranty/tickets/${ticket.id}`)}
                          className="rounded-[16px] border bg-card p-4 space-y-3 transition-colors hover:bg-[#f7fbfd] dark:hover:bg-white/3 cursor-pointer"
                        >
                          <div className="flex justify-between items-start gap-2">
                            <div>
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-[10px] text-muted-foreground bg-muted/60 px-1.5 py-0.5 rounded border border-border/50" title={ticket.id}>
                                  {ticketRef(ticket)}
                                </span>
                              </div>
                              <div className="text-sm font-semibold mt-1.5 text-foreground">{ticket.homeowner?.name || "Unknown"}</div>
                            </div>
                            <Badge variant="outline" className={cn(pill, "gap-1.5", statusStyles[ticket.status].bg, statusStyles[ticket.status].text, statusStyles[ticket.status].border)}>
                              <span className={cn("h-1 w-1 rounded-full", statusStyles[ticket.status].dot)} />
                              {titleCase(ticket.status.replace("_", " "))}
                            </Badge>
                          </div>

                          <div className="space-y-1 text-xs">
                            <div className="font-medium text-foreground">{ticket.issueType}</div>
                            {ticket.ticketType && <div className="text-[10px] text-muted-foreground uppercase">{ticket.ticketType}</div>}
                            <div className="text-muted-foreground flex items-center gap-1.5 mt-1">
                              <span className="inline-block w-1.5 h-1.5 rounded-full bg-border" />
                              {ticket.property?.address || "No property address linked"}
                            </div>
                          </div>

                          <div className="flex justify-between items-center text-[11px] text-muted-foreground pt-1 border-t border-border/40">
                            <div className="flex items-center gap-2">
                              <Badge variant="outline" className={cn(pill, priorityStyles[ticket.priority].bg, priorityStyles[ticket.priority].text, priorityStyles[ticket.priority].border)}>
                                {titleCase(ticket.priority)}
                              </Badge>
                              <span>Year {ticket.warrantyYear}</span>
                            </div>
                            {ticket.assignedStaff && (
                              <span className="flex items-center gap-1">
                                <UserCheck className="h-3 w-3" />
                                {ticket.assignedStaff.name || ticket.assignedStaff.email}
                              </span>
                            )}
                          </div>

                          <div className="flex justify-between items-center gap-2 pt-2 border-t border-border/30" onClick={(e) => e.stopPropagation()}>
                            <Link href={`/warranty/tickets/${ticket.id}`} className="w-fit">
                              <Button variant="outline" size="sm" className="h-7 rounded-full px-3 text-xs font-semibold text-[#00729e] dark:text-[#90e0ef]">
                                <Eye className="h-3.5 w-3.5 mr-1" />
                                View
                              </Button>
                            </Link>
                            {renderRowActions(ticket)}
                          </div>
                        </motion.div>
                      ))}
                    </div>
                  </AnimatePresence>
                ) : (
                  // Desktop table view
                  <div className="overflow-x-auto">
                    <Table className="min-w-225 border-collapse table-fixed">
                      <TableHeader>
                        <TableRow className="border-b hover:bg-transparent">
                          <TableHead className={`${designTh} pl-6 w-1/6`}>Address</TableHead>
                          <TableHead className={`${designTh} w-1/6`}>Homeowner</TableHead>
                          <TableHead className={`${designTh} w-1/6`}>Issue</TableHead>
                          <TableHead className={`${designTh} w-1/6`}>Priority</TableHead>
                          <TableHead className={`${designTh} w-1/6`}>Status</TableHead>
                          {canManage && (
                            <TableHead className={`${designTh} pr-6 text-right w-1/6`}>
                              Actions
                            </TableHead>
                          )}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        <AnimatePresence mode="popLayout">
                          {tickets.map((ticket) => (
                            <motion.tr
                              key={ticket.id}
                              variants={rowVariants}
                              initial="hidden"
                              animate="visible"
                              exit="exit"
                              layout
                              onClick={() => router.push(`/warranty/tickets/${ticket.id}`)}
                              className="border-b last:border-b-0 hover:bg-[#f7fbfd] dark:hover:bg-white/3 transition-colors group cursor-pointer"
                            >
                              <TableCell className="pl-6 py-3.5 font-semibold text-foreground text-sm truncate" title={ticket.property?.address}>
                                {ticket.property?.address || <span className="text-muted-foreground/50 italic">No address linked</span>}
                              </TableCell>
                              <TableCell className="py-3.5 text-[#3d5468] dark:text-muted-foreground text-[13px] truncate" title={ticket.homeowner?.name || "Unknown"}>
                                {ticket.homeowner?.name || "Unknown"}
                              </TableCell>
                              <TableCell className="py-3.5 text-foreground text-[13px] truncate" title={ticket.issueType}>
                                {ticket.issueType}
                              </TableCell>
                              <TableCell className="py-3.5">
                                <Badge variant="outline" className={cn(pill, priorityStyles[ticket.priority].bg, priorityStyles[ticket.priority].text, priorityStyles[ticket.priority].border)}>
                                  {titleCase(ticket.priority)}
                                </Badge>
                              </TableCell>
                              <TableCell className="py-3.5">
                                <Badge variant="outline" className={cn(pill, "w-fit gap-1.5", statusStyles[ticket.status].bg, statusStyles[ticket.status].text, statusStyles[ticket.status].border)}>
                                  <span className={cn("h-1.5 w-1.5 rounded-full", statusStyles[ticket.status].dot)} />
                                  {titleCase(ticket.status.replace("_", " "))}
                                </Badge>
                                {ticket.status === "DISPATCHED" && !ticket.nextVisitAt && (
                                  // A sub-state of dispatched, so it sits with the status
                                  // rather than competing with the action button for width.
                                  <span
                                    className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold text-[#a15c07] dark:text-amber-300"
                                    title="The homeowner has been emailed a booking link but has not picked a time yet."
                                  >
                                    <CalendarClock className="h-3 w-3 shrink-0" />
                                    Awaiting booking
                                  </span>
                                )}
                                {canManage && ticket.outOfCoverage && (
                                  <span
                                    className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold text-[#b42318] dark:text-red-300"
                                    title="Filed after this home's 1-year coverage ended."
                                  >
                                    <ShieldAlert className="h-3 w-3 shrink-0" />
                                    Out of coverage
                                  </span>
                                )}
                              </TableCell>
                              {canManage && (
                                <TableCell
                                  className="py-3.5 pr-6 text-right"
                                  // The row itself opens the ticket, so a click
                                  // on a button must not navigate as well.
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <div className="flex items-center justify-end gap-1.5">
                                    <Link
                                      href={`/warranty/tickets/${ticket.id}`}
                                      className="inline-flex h-8 items-center rounded-full border px-3 text-xs font-semibold text-[#00729e] hover:bg-[#f7fbfd] dark:text-[#90e0ef] dark:hover:bg-white/5"
                                    >
                                      View
                                    </Link>
                                    {renderRowActions(ticket)}
                                  </div>
                                </TableCell>
                              )}
                            </motion.tr>
                          ))}
                        </AnimatePresence>
                      </TableBody>
                    </Table>
                  </div>
                )}

                {/* Pagination */}
                {totalPages > 1 && (
                  <div className="flex justify-between items-center p-4 md:px-6 md:py-4 border-t">
                    <p className="text-xs text-[#7890a3]">
                      Showing page <span className="font-semibold text-foreground">{page}</span> of <span className="font-semibold text-foreground">{totalPages}</span>
                    </p>
                    <div className="flex gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 rounded-full px-3 text-xs font-semibold text-[#00729e] dark:text-[#90e0ef]"
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        disabled={page === 1}
                      >
                        <ChevronLeft className="h-3.5 w-3.5 mr-1" />
                        Previous
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 rounded-full px-3 text-xs font-semibold text-[#00729e] dark:text-[#90e0ef]"
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                        disabled={page === totalPages}
                      >
                        Next
                        <ChevronRight className="h-3.5 w-3.5 ml-1" />
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </motion.div>

          <DispatchTicketDialog
            ticket={dispatchTarget}
            onClose={() => setDispatchTarget(null)}
            onDispatched={handleDispatched}
          />

          {createGuard}
          {/* Create Ticket Modal */}
          <AnimatePresence>
            {isCreateOpen && (
              <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50 overflow-y-auto">
                <motion.div
                  initial={{ scale: 0.95, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.95, opacity: 0 }}
                  className="bg-card rounded-[24px] p-6 w-full max-w-lg shadow-2xl relative border my-8"
                >
                  <button
                    type="button"
                    onClick={cancelCreate}
                    className="absolute right-4 top-4 p-1.5 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-full text-gray-400 hover:text-gray-600 transition"
                  >
                    <X className="h-5 w-5" />
                  </button>

                  <div className="flex items-center gap-3 mb-5 border-b pb-4">
                    <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                      <TicketIcon className="h-[18px] w-[18px]" />
                    </span>
                    <div>
                      <h3 className="text-lg font-bold tracking-tight text-foreground">
                        Create Ticket
                      </h3>
                      <p className="text-[13px] text-[#7890a3]">
                        Log a warranty claim on a homeowner&apos;s behalf.
                      </p>
                    </div>
                  </div>

                  <form onSubmit={handleCreateSubmit} className="space-y-4">
                    <div className="space-y-1.5">
                      <Label className="font-semibold">Homeowner</Label>
                      <Select
                        value={createForm.homeownerId}
                        onValueChange={(val) =>
                          // The chosen property must belong to the homeowner,
                          // so switching homeowner clears it.
                          setCreateForm((f) => ({ ...f, homeownerId: val, propertyId: "" }))
                        }
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select homeowner..." />
                        </SelectTrigger>
                        <SelectContent>
                          {homeowners.map((h) => (
                            <SelectItem key={h.id} value={h.id}>
                              {h.name || h.email} &mdash; {h.email}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label className="font-semibold">Property</Label>
                      <Select
                        value={createForm.propertyId}
                        onValueChange={(val) => setCreateForm((f) => ({ ...f, propertyId: val }))}
                        disabled={!createForm.homeownerId}
                      >
                        <SelectTrigger>
                          <SelectValue
                            placeholder={
                              createForm.homeownerId
                                ? "Select property..."
                                : "Select a homeowner first"
                            }
                          />
                        </SelectTrigger>
                        <SelectContent>
                          {homeownerProperties.map((prop) => (
                            <SelectItem key={prop.id} value={prop.id}>
                              {prop.address}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {createForm.homeownerId && homeownerProperties.length === 0 && (
                        <p className="text-xs text-amber-600">
                          This homeowner has no registered properties. Add one on the Properties
                          page first.
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label className="font-semibold">Issue Type</Label>
                        <Select
                          value={createForm.issueType}
                          onValueChange={(val) => setCreateForm((f) => ({ ...f, issueType: val }))}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Select issue..." />
                          </SelectTrigger>
                          <SelectContent>
                            {ISSUE_TYPES.map((t) => (
                              <SelectItem key={t} value={t}>
                                {t}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="ticketType" className="font-semibold">Ticket Type</Label>
                        <Input
                          id="ticketType"
                          placeholder="e.g. Manual Entry"
                          value={createForm.ticketType}
                          onChange={(e) =>
                            setCreateForm((f) => ({ ...f, ticketType: e.target.value }))
                          }
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="ticketDescription" className="font-semibold">Description</Label>
                      <Textarea
                        id="ticketDescription"
                        rows={4}
                        placeholder="What did the homeowner report?"
                        value={createForm.description}
                        onChange={(e) =>
                          setCreateForm((f) => ({ ...f, description: e.target.value }))
                        }
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label className="font-semibold">Priority</Label>
                      <Select
                        value={createForm.isEmergency ? "URGENT" : createForm.priority}
                        onValueChange={(val) =>
                          setCreateForm((f) => ({ ...f, priority: val as TicketPriority }))
                        }
                        disabled={createForm.isEmergency}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select priority..." />
                        </SelectTrigger>
                        <SelectContent>
                          {PRIORITY_OPTIONS.map((level) => (
                            <SelectItem key={level} value={level}>
                              {level}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {createForm.isEmergency && (
                        <p className="text-xs text-gray-400 dark:text-slate-500">
                          Emergencies are always URGENT.
                        </p>
                      )}
                    </div>

                    <div className="space-y-3 rounded-[14px] border bg-[#f7fbfd] p-3 dark:bg-white/3">
                      <div className="flex items-start gap-2.5">
                        <Checkbox
                          id="isEmergency"
                          checked={createForm.isEmergency}
                          onCheckedChange={(checked) =>
                            setCreateForm((f) => ({ ...f, isEmergency: checked === true }))
                          }
                          className="mt-0.5"
                        />
                        <Label htmlFor="isEmergency" className="font-normal leading-snug cursor-pointer">
                          Mark as emergency
                          <span className="block text-xs text-gray-400 dark:text-slate-500">
                            Flags the ticket and forces URGENT priority.
                          </span>
                        </Label>
                      </div>

                      <div className="flex items-start gap-2.5">
                        <Checkbox
                          id="notifyHomeowner"
                          checked={createForm.notifyHomeowner}
                          onCheckedChange={(checked) =>
                            setCreateForm((f) => ({ ...f, notifyHomeowner: checked === true }))
                          }
                          className="mt-0.5"
                        />
                        <Label htmlFor="notifyHomeowner" className="font-normal leading-snug cursor-pointer">
                          Email the homeowner
                          <span className="block text-xs text-gray-400 dark:text-slate-500">
                            Unticked, the ticket is still created and admins are notified in the
                            portal &mdash; but nothing is emailed.
                          </span>
                        </Label>
                      </div>
                    </div>

                    {createError && (
                      <div className="text-[#b42318] bg-[#fdecea] dark:bg-red-950/30 dark:text-red-300 p-3 rounded-[14px] text-sm font-semibold">
                        {createError}
                      </div>
                    )}

                    <div className="flex gap-3 justify-end pt-3 border-t">
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={cancelCreate}
                        className="text-gray-600"
                      >
                        Cancel
                      </Button>
                      <Button
                        type="submit"
                        disabled={creating}
                        className={`rounded-xl font-semibold gap-2 ${gradientBtn}`}
                      >
                        {creating ? (
                          <><Loader2 className="h-4 w-4 animate-spin" /> Creating...</>
                        ) : "Create Ticket"}
                      </Button>
                    </div>
                  </form>
                </motion.div>
              </div>
            )}
          </AnimatePresence>
        </motion.div>
      </PortalLayout>
    </ProtectedRoute>
  );
}

// useSearchParams needs a Suspense boundary above it or the page cannot be
// prerendered at build time — same wrapper the login and sales settings pages use.
export default function TicketsPage() {
  return (
    <Suspense
      fallback={
        <PageLoader label="Loading tickets" />
      }
    >
      <TicketsPageInner />
    </Suspense>
  );
}
