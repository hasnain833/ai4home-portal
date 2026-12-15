"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/contexts/AuthContext";
import HomeownerDashboard from "@/components/sales/HomeownerDashboard";
import { useQuery } from "@/lib/use-query";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import {
  Users,
  Calendar,
  Layers,
  TrendingUp,
  FileSpreadsheet,
  RefreshCw,
  CalendarClock,
  ChevronDown,
  Target,
  MessageSquare,
} from "lucide-react";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { MyWork } from "@/components/sales/MyWork";

const statusColors: Record<string, string> = {
  New: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300 border-blue-200/50",
  Nurturing:
    "bg-slate-100 text-slate-800 dark:bg-slate-900/30 dark:text-slate-300 border-slate-200/50",
  Engaged:
    "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300 border-amber-200/50",
  "Appointment Set":
    "bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-300 border-purple-200/50",
  Qualified:
    "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300 border-green-200/50",
};

const fadeInUp = {
  hidden: { opacity: 0, y: 15 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.3 } },
};

const staggerContainer = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.08 },
  },
};

type Appointment = {
  id: string;
  leadName: string;
  type: string;
  time: string;
  status: string;
};

// SW-DSH-001: shapes returned by /api/sales/dashboard.
type CampaignMetrics = {
  id: string;
  name: string;
  channel: string;
  enrolled: number;
  active: number;
  converted: number;
  conversionRate: number;
};

type AgentPerformance = {
  interactions: number;
  nurturedTouches: number;
  bookedAppointments: number;
  newLeads: number;
  successRate: number | null;
};

type CalendarItem = {
  id: string;
  title: string;
  channel: string;
  scheduledAt: string;
  status: string;
  isAiSuggested: boolean;
};

const EXPORTS: { type: string; label: string }[] = [
  { type: "leads", label: "Leads" },
  { type: "campaigns", label: "Campaigns" },
  { type: "campaign-steps", label: "Campaign steps" },
  { type: "announcements", label: "Announcements" },
  { type: "automations", label: "Automations" },
  { type: "failed-sends", label: "Failed sends" },
];

const CALENDAR_STATUS_COLORS: Record<string, string> = {
  Draft: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  Approved: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300",
  Scheduled:
    "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300",
};

type ApiLead = {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  phone?: string | null;
  status: string;
  source?: string | null;
  owner?: { name?: string | null } | null;
  createdAt: string;
};
type RecentLead = {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  status: string;
  source: string;
  owner: string;
  date: string;
};
type ApiAppointment = {
  id: string;
  lead?: { firstName?: string | null; lastName?: string | null } | null;
  title?: string | null;
  time: string;
  status: string;
};
type DashboardPayload = {
  leads?: { total?: number; new?: number; nurturing?: number; closedWon?: number };
  campaigns?: { activeCount?: number; totalEnrolled?: number; active?: CampaignMetrics[] };
  upcomingCount?: number;
  upcomingAppointments?: ApiAppointment[];
  upcomingCalendarItems?: CalendarItem[];
};

export default function SalesDashboardPage() {
  const { user } = useAuth();
  // SRS 4.12: a homeowner has no CRM rights and no company-wide reporting.
  const isHomeowner = user?.role === "homeowner";
  const [loading, setLoading] = useState(true);
  const [leads, setLeads] = useState<RecentLead[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignMetrics[]>([]);
  const [calendarItems, setCalendarItems] = useState<CalendarItem[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [stats, setStats] = useState({
    totalLeads: 0,
    newLeads: 0,
    nurturingLeads: 0,
    activeCampaigns: 0,
    totalEnrolled: 0,
    closedWon: 0,
    upcomingCount: 0,
  });
  const [syncing, setSyncing] = useState(false);
  const [period, setPeriod] = useState<"7d" | "30d" | "90d">("30d");
  // One view at a time: "My work" (own leads and appointments) or the company numbers.
  // Staff start on their own work; admins start on the company.
  const [viewChoice, setView] = useState<"default" | "mine" | "company">("default");
  const view = viewChoice === "default" ? (user?.role === "staff" ? "mine" : "company") : viewChoice;
  const { data: perf } = useQuery<AgentPerformance>(
    isHomeowner || user?.features?.["sales.reportsLevel2"] === false ? null : `/api/sales/dashboard/agent-performance?period=${period}`,
  );

  async function fetchData() {
    try {
      // Each panel loads on its own, so one failing still shows the other.
      const [data, leadsPayload] = await Promise.all([
        api.get<DashboardPayload>("/api/sales/dashboard").catch(() => null),
        api.get<ApiLead[] | { leads?: ApiLead[] }>("/api/sales/leads?pageSize=5").catch(() => null),
      ]);

      if (data) {
        const total = data.leads?.total || 0;
        setStats((s) => ({
          ...s,
          totalLeads: total,
          newLeads: data.leads?.new || 0,
          nurturingLeads: data.leads?.nurturing || 0,
          activeCampaigns: data.campaigns?.activeCount || 0,
          totalEnrolled: data.campaigns?.totalEnrolled || 0,
          closedWon: data.leads?.closedWon || 0,
          upcomingCount: data.upcomingCount ?? (data.upcomingAppointments || []).length,
        }));
        setCampaigns(data.campaigns?.active || []);
        setCalendarItems(data.upcomingCalendarItems || []);
        setAppointments(
          (data.upcomingAppointments || []).map((a) => ({
            id: a.id,
            leadName: a.lead
              ? `${a.lead.firstName} ${a.lead.lastName}`
              : "Lead",
            type: a.title || "Appointment",
            time: a.time,
            status: a.status,
          })),
        );
      }

      if (leadsPayload) {
        const recentLeads = Array.isArray(leadsPayload)
          ? leadsPayload
          : leadsPayload.leads || [];
        setLeads(
          recentLeads.slice(0, 5).map((l) => ({
            id: `L-${l.id.slice(-4).toUpperCase()}`,
            name: `${l.firstName} ${l.lastName}`,
            email: l.email,
            phone: l.phone,
            status: l.status,
            source: l.source || "System",
            owner: l.owner?.name || "Unassigned",
            date: new Date(l.createdAt).toISOString().slice(0, 10),
          })),
        );
      }
    } catch (err) {
      console.error("Error fetching dashboard data:", err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount/change
    fetchData();
  }, []);

  const handleSync = async () => {
    setSyncing(true);
    try {
      const data = await api.post<{ message?: string }>("/api/sales/salesforce/sync");
      toast.success(data?.message || "Salesforce sync complete.");
      await fetchData();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSyncing(false);
    }
  };

  const handleExportCSV = (type: string) => {
    window.open(`/api/sales/dashboard/export?type=${type}`, "_blank");
  };

  if (isHomeowner) {
    return (
      <ProtectedRoute allowedRoles={["admin", "staff", "homeowner"]}>
        <PortalLayout workspace="sales">
          <HomeownerDashboard
            loading={loading}
            leadCounts={{
              total: stats.totalLeads,
              new: stats.newLeads,
              nurturing: stats.nurturingLeads,
            }}
            recentLeads={leads}
            calendarItems={calendarItems}
          />
        </PortalLayout>
      </ProtectedRoute>
    );
  }

  return (
    <ProtectedRoute allowedRoles={["admin", "staff", "homeowner"]}>
      <PortalLayout workspace="sales">
        <motion.div
          variants={staggerContainer}
          initial="hidden"
          animate="visible"
          className="space-y-6 max-w-7xl mx-auto">
          {/* Welcome Header */}
          <motion.div
            variants={fadeInUp}
            className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h1 className="text-2xl md:text-3xl font-bold bg-linear-to-r from-primary to-primary/60 bg-clip-text text-transparent dark:from-[#b48c3c] dark:to-[#d4af6c]">
                Sales Hub Dashboard
              </h1>
              <p className="text-muted-foreground mt-1">
                Manage, nurture, and automate outreach to your homebuilder
                prospects.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <div role="group" aria-label="Dashboard view" className="flex gap-1 rounded-lg bg-muted p-0.5">
                {([["mine", "My work"], ["company", "Company"]] as const).map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setView(v)}
                    aria-pressed={view === v}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                      view === v ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"
                    }`}>
                    {label}
                  </button>
                ))}
              </div>
              {view === "company" && (<div className="flex gap-1 rounded-lg bg-muted p-0.5">
                {(["7d", "30d", "90d"] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPeriod(p)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                      period === p ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"
                    }`}>
                    {p.replace("d", " days")}
                  </button>
                ))}
              </div>)}
              {!isHomeowner && user?.features?.["sales.salesforce"] !== false && (<Button
                variant="outline"
                size="sm"
                onClick={handleSync}
                disabled={syncing}
                className="gap-2 h-9 font-medium">
                <RefreshCw
                  className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`}
                />
                {syncing ? "Syncing CRM..." : "Sync Salesforce"}
              </Button>)}
              {/* SW-DSH-002: every reporting view is exportable, not just leads. */}
              {!isHomeowner && user?.features?.["sales.reports"] !== false && (<DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-2 h-9 font-medium border-dashed border-[#b48c3c]/50 text-[#b48c3c] hover:bg-[#b48c3c]/10">
                    <FileSpreadsheet className="h-4 w-4" />
                    Export CSV
                    <ChevronDown className="h-3.5 w-3.5" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-44">
                  {EXPORTS.map((e) => (
                    <DropdownMenuItem
                      key={e.type}
                      onClick={() => handleExportCSV(e.type)}
                      className="text-xs cursor-pointer">
                      {e.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>)}
            </div>
          </motion.div>

          {view === "mine" && <MyWork />}

          {view === "company" && (<>

          {/* Key numbers: one row, one period (set in the header). Closed Won has
              no won-on date, so it is all-time and says so. */}
          <motion.div
            variants={fadeInUp}
            className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-5">
            {[
              {
                label: "New leads",
                icon: <Users className="h-4 w-4 text-[#b48c3c]" />,
                value: perf?.newLeads,
                hint: `${stats.totalLeads} total`,
              },
              {
                label: "Booked appointments",
                icon: <Calendar className="h-4 w-4 text-green-500" />,
                value: perf?.bookedAppointments,
                hint:
                  appointments.length > 0
                    ? `${stats.upcomingCount} upcoming · next ${new Date(appointments[0].time).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
                    : "None upcoming",
              },
              {
                label: "Success rate",
                icon: <Target className="h-4 w-4 text-[#0F3B3D]" />,
                value: perf ? (perf.successRate === null ? "—" : `${perf.successRate}%`) : undefined,
                hint: "New leads that booked",
              },
              {
                label: "Messages sent",
                icon: <MessageSquare className="h-4 w-4 text-[#b48c3c]" />,
                value: perf?.nurturedTouches,
                hint: perf
                  ? `${perf.interactions} conversation${perf.interactions === 1 ? "" : "s"} with the AI`
                  : "",
              },
              {
                label: "Closed Won",
                icon: <TrendingUp className="h-4 w-4 text-emerald-500" />,
                value: loading ? undefined : stats.closedWon,
                hint: "All time · handed to Warranty",
              },
            ].map((tile) => (
              <Card key={tile.label} className="hover:shadow-md transition-all">
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium text-gray-500 dark:text-slate-400">
                    {tile.label}
                  </CardTitle>
                  {tile.icon}
                </CardHeader>
                <CardContent>
                  {tile.value === undefined ? (
                    <>
                      <Skeleton className="h-8 w-16" />
                      <Skeleton className="h-3 w-28 mt-2" />
                    </>
                  ) : (
                    <>
                      <div className="text-2xl font-bold text-slate-800 dark:text-slate-100">
                        {tile.value}
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">{tile.hint}</p>
                    </>
                  )}
                </CardContent>
              </Card>
            ))}
          </motion.div>

          {/* Main Dashboard Grid */}
          <motion.div
            variants={fadeInUp}
            className="grid gap-6 grid-cols-1 lg:grid-cols-3">
            {/* Ingested Leads Table */}
            <Card className="lg:col-span-2 overflow-hidden shadow-xs border border-border/80">
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-md font-bold text-slate-800 dark:text-slate-100">
                    Recently Ingested Leads
                  </CardTitle>
                  <CardDescription>
                    Live prospects synchronized from Salesforce or uploaded via
                    CSV.
                  </CardDescription>
                </div>
                <Button variant="ghost" size="sm" asChild>
                  <Link href="/sales/leads">View all</Link>
                </Button>
              </CardHeader>
              <CardContent className="p-0 overflow-x-auto">
                <table className="w-full text-left text-sm border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-900/40 border-b border-border/60">
                      <th className="py-3 px-4 font-semibold text-xs text-muted-foreground">
                        Prospect Name
                      </th>
                      <th className="py-3 px-4 font-semibold text-xs text-muted-foreground">
                        Status
                      </th>
                      <th className="py-3 px-4 font-semibold text-xs text-muted-foreground">
                        Ingestion Source
                      </th>
                      <th className="py-3 px-4 font-semibold text-xs text-muted-foreground pr-6">
                        Date Ingested
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading
                      ? Array(3)
                          .fill(0)
                          .map((_, i) => (
                            <tr key={i}>
                              <td colSpan={5} className="py-4 px-6">
                                <Skeleton className="h-6 w-full" />
                              </td>
                            </tr>
                          ))
                      : leads.map((lead) => (
                          <tr
                            key={lead.id}
                            className="border-b border-border/40 hover:bg-slate-50/50 dark:hover:bg-slate-900/30 transition-colors">
                            <td className="py-3.5 px-4 font-medium text-slate-800 dark:text-slate-200">
                              <div>
                                <p className="text-sm font-semibold">
                                  {lead.name}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  {lead.email}
                                </p>
                              </div>
                            </td>
                            <td className="py-3.5 px-4">
                              <Badge
                                variant="outline"
                                className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold border ${statusColors[lead.status]}`}>
                                {lead.status}
                              </Badge>
                            </td>
                            <td className="py-3.5 px-4 text-xs text-slate-600 dark:text-slate-400 font-medium">
                              {lead.source}
                            </td>
                            <td className="py-3.5 px-4 pr-6 text-xs text-muted-foreground">
                              {lead.date}
                            </td>
                          </tr>
                        ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>

            {/* Upcoming Appointments & Campaigns */}
            <div className="space-y-6">
              {/* Appointments Card */}
              <Card className="border border-border/80 shadow-xs">
                <CardHeader className="flex flex-row items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                      <Calendar className="h-4.5 w-4.5 text-[#b48c3c]" />
                      Upcoming Appointments
                    </CardTitle>
                    <CardDescription>
                      Bookings scheduled by the AI Assistant and manual links.
                    </CardDescription>
                  </div>
                  <Button variant="ghost" size="sm" asChild>
                    <Link href="/sales/scheduling">View all</Link>
                  </Button>
                </CardHeader>
                <CardContent className="space-y-3">
                  {appointments.length === 0 && !loading ? (
                    <div className="text-xs text-muted-foreground py-4 text-center">
                      No upcoming appointments.
                    </div>
                  ) : (
                    appointments.map((appt) => (
                      <div
                        key={appt.id}
                        className="p-3 border dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/20 hover:bg-slate-50 dark:hover:bg-slate-900/30 transition rounded-lg">
                        <div className="flex justify-between items-start">
                          <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                            {appt.leadName}
                          </p>
                          <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-400 border-emerald-200/50 text-[10px]">
                            {appt.status}
                          </Badge>
                        </div>
                        <p className="text-[11px] font-medium text-slate-500 mt-1">
                          {appt.type}
                        </p>
                        <p className="text-[10px] text-muted-foreground mt-1 flex items-center gap-1">
                          <Calendar className="h-3 w-3" />{" "}
                          {new Date(appt.time).toLocaleString([], {
                            month: "short",
                            day: "numeric",
                            hour: "numeric",
                            minute: "2-digit",
                          })}
                        </p>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              {/* SW-DSH-001: active campaigns with key metrics */}
              <Card className="border border-border/80 shadow-xs">
                <CardHeader>
                  <CardTitle className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                    <Layers className="h-4.5 w-4.5 text-[#0F3B3D]" />
                    Active Campaigns
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Live sequences and how they&apos;re performing.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {campaigns.length === 0 && !loading ? (
                    <div className="text-xs text-muted-foreground py-4 text-center">
                      No active campaigns.
                    </div>
                  ) : (
                    campaigns.map((seq) => (
                      <div key={seq.id} className="space-y-1.5">
                        <div className="flex justify-between text-xs gap-2">
                          <Link
                            href={`/sales/campaigns/${seq.id}/analytics`}
                            className="font-semibold truncate hover:underline"
                            title={`${seq.name}: view analytics`}>
                            {seq.name}
                          </Link>
                          <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                            {seq.channel}
                          </span>
                        </div>
                        <div className="flex justify-between items-center text-[10px] text-muted-foreground">
                          <span>
                            Active:{" "}
                            <strong className="text-foreground">
                              {seq.active}
                            </strong>{" "}
                            / {seq.enrolled}
                          </span>
                          <span className="text-green-600 font-semibold">
                            {seq.conversionRate}% conv
                          </span>
                        </div>
                        <div className="w-full bg-slate-100 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden">
                          <div
                            className="bg-[#b48c3c] h-full rounded-full"
                            style={{
                              width: `${seq.enrolled > 0 ? (seq.active / seq.enrolled) * 100 : 0}%`,
                            }}
                          />
                        </div>

                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              {/* SW-DSH-001: upcoming calendar items */}
              <Card className="border border-border/80 shadow-xs">
                <CardHeader>
                  <CardTitle className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                    <CalendarClock className="h-4.5 w-4.5 text-[#0F3B3D]" />
                    Upcoming Content
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Scheduled and drafted calendar items.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {calendarItems.length === 0 && !loading ? (
                    <div className="text-xs text-muted-foreground py-4 text-center">
                      Nothing scheduled ahead.
                    </div>
                  ) : (
                    calendarItems.map((item) => (
                      <div
                        key={item.id}
                        className="border-l-2 border-[#b48c3c]/40 pl-3 py-0.5">
                        <div className="flex justify-between items-start gap-2">
                          <span
                            className="text-xs font-semibold truncate"
                            title={item.title}>
                            {item.title}
                          </span>
                          <Badge
                            className={`text-[9px] border-none shrink-0 ${
                              CALENDAR_STATUS_COLORS[item.status] ||
                              "bg-slate-100 text-slate-700"
                            }`}>
                            {item.status}
                          </Badge>
                        </div>
                        <p className="text-[10px] text-muted-foreground mt-1 flex items-center gap-1.5">
                          <Calendar className="h-3 w-3" />
                          {new Date(item.scheduledAt).toLocaleString([], {
                            month: "short",
                            day: "numeric",
                            hour: "numeric",
                            minute: "2-digit",
                          })}
                          <span className="opacity-60">· {item.channel}</span>
                          {/* NFR-U-002: AI-generated content must be labelled. */}
                          {item.isAiSuggested && (
                            <span className="text-[#b48c3c] font-semibold">
                              · AI
                            </span>
                          )}
                        </p>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          </motion.div>
          </>)}
        </motion.div>
      </PortalLayout>
    </ProtectedRoute>
  );
}
