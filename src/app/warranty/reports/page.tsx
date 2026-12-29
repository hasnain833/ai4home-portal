"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { toast } from "sonner";
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Download,
  TrendingUp,
  Ticket,
  Loader2,
  CheckCircle2,
  Siren,
  Timer,
  Wrench,
  RefreshCw,
  Calendar,
} from "lucide-react";
import { AgentMetricsGrid } from "@/components/reports/AgentMetricsGrid";
import { Bot, Lock } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import Link from "next/link";

// Types
type Period = "7d" | "30d" | "90d" | "custom";

interface Metrics {
  totalTickets: number;
  resolvedTickets: number;
  openTickets: number;
  escalatedTickets: number;
  resolutionRate: number;
  escalationRate: number;
  avgResponseTime: number;
  avgResolutionTime: number;
  issueBreakdown: { category: string; percentage: number }[];
  agentPerformance: { label: string; value: number }[];
  autoResolutionRate: number;
  tradeResolutionRate: number;
  dispatchedTickets: number;
  homeownerEngagement: number;
  engagementTarget: number;
  erpAvailable: boolean;
  erpSyncSuccessRate: number;
  erpSyncedCount: number;
  erpFailedCount: number;
  agentMetrics: WarrantyAgentMetrics | null;
}

interface WarrantyAgentMetrics {
  inquiriesHandled: number;
  inquiriesDiagnosed: number;
  inquiriesResolvedByAi: number;
  ticketsWrittenToErp: number;
  claimsDispatched: number;
  homeownerReminders: number;
  tradeReminders: number;
  appointmentKeptRate: number | null;
  appointmentsRescheduled: number;
  firstAppointmentResolutionRate: number | null;
}

// Animation variants
const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.05, delayChildren: 0.1 },
  },
};

const cardVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0, transition: { type: "spring" as const, damping: 20 } },
  hover: { y: -4, transition: { duration: 0.2 } },
};

const metricCardVariants = {
  hidden: { opacity: 0, scale: 0.9 },
  visible: {
    opacity: 1,
    scale: 1,
    transition: { type: "spring" as const, damping: 25 },
  },
};

const fadeInUp = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0 },
};

// Custom hook for counting animation
const useCountUp = (target: number, duration = 800, delay = 0) => {
  const [count, setCount] = useState(0);
  const startTimeRef = useRef<number | null>(null);
  const frameRef = useRef<number | null>(null);

  useEffect(() => {
    const startAnimation = () => {
      startTimeRef.current = null;
      const animate = (timestamp: number) => {
        if (startTimeRef.current === null) startTimeRef.current = timestamp;
        const elapsed = timestamp - startTimeRef.current;
        const progress = Math.min(1, elapsed / duration);
        setCount(Math.floor(progress * target));
        if (progress < 1) {
          frameRef.current = requestAnimationFrame(animate);
        } else {
          setCount(target);
        }
      };
      frameRef.current = requestAnimationFrame(animate);
    };

    const timeout = setTimeout(startAnimation, delay);
    return () => {
      clearTimeout(timeout);
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
    };
  }, [target, duration, delay]);

  return count;
};

function agentMetricRows(m: WarrantyAgentMetrics, erpAvailable: boolean) {
  return [
    { label: "Inquiries handled", value: m.inquiriesHandled, hint: "Warranty chats the agent took" },
    { label: "Inquiries diagnosed", value: m.inquiriesDiagnosed, hint: "Chats the agent wrote up as a ticket" },
    { label: "Resolved by the AI", value: m.inquiriesResolvedByAi, hint: "Fixed in chat, no visit needed" },
    {
      label: "Tickets written to ERP",
      value: erpAvailable ? m.ticketsWrittenToErp : null,
      hint: erpAvailable ? "Tickets synced to your ERP" : "No ERP connected yet",
    },
    { label: "Claims dispatched", value: m.claimsDispatched, hint: "Sent out for a repair visit" },
    { label: "Reminders to homeowners", value: m.homeownerReminders, hint: "Visit reminders sent" },
    { label: "Reminders to trades", value: m.tradeReminders, hint: "Visit reminders sent to the assigned trade" },
    { label: "Appointment kept rate", value: m.appointmentKeptRate, suffix: "%", hint: "Visits completed vs. cancelled" },
    { label: "Appointments rescheduled", value: m.appointmentsRescheduled, hint: "Visits moved at least once" },
    {
      label: "First-visit resolution",
      value: m.firstAppointmentResolutionRate,
      suffix: "%",
      hint: "Resolved claims fixed in one visit",
    },
  ];
}

export default function ReportsPage() {
  const { user } = useAuth();
  const [period, setPeriod] = useState<Period>("7d");
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return d.toISOString().split("T")[0];
  });
  const [endDate, setEndDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [metrics, setMetrics] = useState<Metrics>({
    totalTickets: 0,
    resolvedTickets: 0,
    openTickets: 0,
    escalatedTickets: 0,
    resolutionRate: 0,
    escalationRate: 0,
    avgResponseTime: 0,
    avgResolutionTime: 0,
    issueBreakdown: [],
    agentPerformance: [],
    autoResolutionRate: 0,
    tradeResolutionRate: 0,
    dispatchedTickets: 0,
    homeownerEngagement: 0,
    engagementTarget: 98,
    erpAvailable: false,
    erpSyncSuccessRate: 100,
    erpSyncedCount: 0,
    erpFailedCount: 0,
    agentMetrics: null,
  });
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  // Animated values
  const animatedTotalTickets = useCountUp(metrics.totalTickets, 600);
  const animatedResolutionRate = useCountUp(metrics.resolutionRate, 600);
  const animatedEscalationRate = useCountUp(metrics.escalationRate, 600);
  const animatedAvgResponse =
    useCountUp(Math.floor((metrics.avgResponseTime || 0) * 10), 600) / 10;
  const animatedEngagement = useCountUp(metrics.homeownerEngagement || 0, 600);

  const formatMinutes = (minutes: number) => {
    if (!minutes) return "0 min";
    if (minutes < 60) return `${minutes} min`;
    if (minutes < 1440) return `${Math.round(minutes / 60)} hr`;
    const days = Math.round(minutes / 1440);
    return `${days} day${days === 1 ? "" : "s"}`;
  };

  const showToast = useCallback((type: "success" | "error", text: string) => {
    toast[type](text);
  }, []);

  // Load reports data from backend endpoint
  const fetchReportsData = useCallback(async (p: Period, start?: string, end?: string, skipLoader = false) => {
    if (!skipLoader) setLoading(true);
    try {
      let url = `/api/reports/analytics?period=${p}`;
      if (p === "custom" && start) {
        url += `&startDate=${start}`;
        if (end) url += `&endDate=${end}`;
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await api.get<Record<string, any>>(url);
      setMetrics({
        totalTickets: data.totalTickets ?? 0,
        resolvedTickets: data.resolvedTickets ?? 0,
        openTickets: data.openTickets ?? 0,
        escalatedTickets: data.escalatedTickets ?? 0,
        resolutionRate: data.resolutionRate ?? 0,
        escalationRate: data.escalationRate ?? 0,
        avgResponseTime: data.avgResponseTime ?? 0,
        avgResolutionTime: data.avgResolutionTime ?? 0,
        issueBreakdown: data.issueBreakdown ?? [],
        agentPerformance: data.agentPerformance ?? [],
        autoResolutionRate: data.autoResolutionRate ?? 0,
        tradeResolutionRate: data.tradeResolutionRate ?? 0,
        dispatchedTickets: data.dispatchedTickets ?? 0,
        homeownerEngagement: data.homeownerEngagement ?? 0,
        engagementTarget: data.engagementTarget ?? 98,
        erpAvailable: !!data.erpAvailable,
        erpSyncSuccessRate: data.erpSyncSuccessRate ?? 100,
        erpSyncedCount: data.erpSyncedCount ?? 0,
        erpFailedCount: data.erpFailedCount ?? 0,
        agentMetrics: data.agentMetrics ?? null,
      });
    } catch (error) {
      showToast("error", errorMessage(error));
    } finally {
      if (!skipLoader) setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      fetchReportsData(period, startDate, endDate);
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [period, startDate, endDate, fetchReportsData]);

  const handlePeriodChange = (value: string) => {
    setPeriod(value as Period);
  };

  const handleExportCSV = async () => {
    setExporting(true);
    // Simulate generation delay
    await new Promise((resolve) => setTimeout(resolve, 800));

    // Create CSV content
    const rows = [
      ["Metric", "Value"],
      [`Total Tickets (${period})`, metrics.totalTickets.toString()],
      [`Resolved Tickets (${period})`, metrics.resolvedTickets.toString()],
      [`Open Tickets (${period})`, metrics.openTickets.toString()],
      [`Emergency Tickets (${period})`, metrics.escalatedTickets.toString()],
      [`Resolution Rate (${period})`, `${metrics.resolutionRate}%`],
      [`Emergency Rate (${period})`, `${metrics.escalationRate}%`],
      [`Avg Resolution Time (${period})`, `${metrics.avgResponseTime} min`],
      [`Auto-resolution Rate (${period})`, `${metrics.autoResolutionRate}%`],
      [`Trade Resolution Rate (${period})`, `${metrics.tradeResolutionRate}%`],
      [`Homeowner Engagement (${period})`, `${metrics.homeownerEngagement}% (target ${metrics.engagementTarget}%)`],
      ...(metrics.erpAvailable ? [[`ERP Sync Success Rate (${period})`, `${metrics.erpSyncSuccessRate}%`]] : []),
      ...(metrics.agentMetrics
        ? [
            [],
            ["Warranty Agent", "Value"],
            ...agentMetricRows(metrics.agentMetrics, metrics.erpAvailable).map((m) => [
              m.label,
              m.value === null ? "n/a" : `${m.value}${m.suffix || ""}`,
            ]),
          ]
        : []),
      [],
      ["Issue Type", "Percentage"],
      ...metrics.issueBreakdown.map((item) => [
        item.category,
        `${item.percentage}%`,
      ]),
      [],
      ["Ticket Outcomes", "Percentage"],
      ...metrics.agentPerformance.map((item) => [item.label, `${item.value}%`]),
    ];

    const csvContent = rows.map((row) => row.join(",")).join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.setAttribute(
      "download",
      `reports_${period}_${new Date().toISOString().split("T")[0]}.csv`,
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setExporting(false);
    showToast("success", "Report exported successfully");
  };


  return (
    <ProtectedRoute allowedRoles={["admin", "staff"]}>
      <PortalLayout>

        <motion.div
          variants={containerVariants}
          initial="hidden"
          animate="visible"
          className="space-y-[22px] p-4 sm:p-6 md:p-8 max-w-7xl mx-auto"
        >
          {/* Header */}
          <motion.div
            variants={fadeInUp}
            className="flex flex-wrap items-end justify-between gap-4"
          >
            <div>
              <h1 className="text-[28px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">
                Reports & Analytics
              </h1>
              <p className="mt-1.5 max-w-160 text-[15px] text-[#3d5468] dark:text-muted-foreground">
                Performance metrics and exportable insights
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {/* Design (Warranty Care 11): the period picker shows as tabs; same handler as before. */}
              <div role="group" aria-label="Period" className="inline-flex flex-wrap gap-1 rounded-[14px] bg-[#e4eef3] p-1 dark:bg-white/10">
                {([
                  ["7d", "7 days"],
                  ["30d", "30 days"],
                  ["90d", "90 days"],
                  ["custom", "Custom"],
                ] as const).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={period === value}
                    onClick={() => handlePeriodChange(value)}
                    className={`inline-flex items-center gap-1.5 rounded-[10px] px-3.5 py-2 text-[13px] font-semibold transition-colors ${
                      period === value
                        ? "bg-card text-foreground shadow-[0_1px_3px_rgba(14,36,56,.12)]"
                        : "text-[#3d5468] hover:text-foreground dark:text-muted-foreground"
                    }`}
                  >
                    {value === "custom" && <Calendar className="h-[15px] w-[15px]" />}
                    {label}
                  </button>
                ))}
              </div>
              <Button
                variant="outline"
                onClick={handleExportCSV}
                disabled={exporting}
                className="h-10 gap-2 rounded-xl border-[#dbe8ef] bg-card px-4 font-semibold hover:bg-[#f7fbfd] dark:border-white/10 dark:hover:bg-white/5"
              >
                {exporting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                {exporting ? "Exporting..." : "Export CSV"}
              </Button>
            </div>
          </motion.div>

          {/* Custom Date Range Picker panel */}
          <AnimatePresence>
            {period === "custom" && (
              <motion.div
                initial={{ opacity: 0, height: 0, marginBottom: 0 }}
                animate={{ opacity: 1, height: "auto", marginBottom: 24 }}
                exit={{ opacity: 0, height: 0, marginBottom: 0 }}
                className="overflow-hidden"
              >
                <Card className="gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
                  <CardContent className="p-5 flex flex-wrap gap-4 items-end">
                    <div className="flex-1 min-w-50">
                      <label className="text-[12px] font-semibold text-[#7890a3] mb-1.5 block">Start Date</label>
                      <input
                        type="date"
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                        className="w-full h-11 px-3 rounded-xl border border-[#dbe8ef] bg-card text-sm focus:outline-hidden focus:ring-2 focus:ring-[#00b4d8]/40 text-foreground dark:border-white/10"
                      />
                    </div>
                    <div className="flex-1 min-w-50">
                      <label className="text-[12px] font-semibold text-[#7890a3] mb-1.5 block">End Date</label>
                      <input
                        type="date"
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        className="w-full h-11 px-3 rounded-xl border border-[#dbe8ef] bg-card text-sm focus:outline-hidden focus:ring-2 focus:ring-[#00b4d8]/40 text-foreground dark:border-white/10"
                      />
                    </div>
                    <Button
                      variant="outline"
                      onClick={() => fetchReportsData(period, startDate, endDate)}
                      className="h-11 rounded-xl border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] px-4 font-semibold text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95"
                    >
                      Apply Filter
                    </Button>
                  </CardContent>
                </Card>
              </motion.div>
            )}
          </AnimatePresence>

          {/* KPI Cards */}
          {loading ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-[22px]">
              {[...Array(4)].map((_, i) => (
                <Card key={i} className="animate-pulse gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
                  <CardContent className="flex items-center gap-3 p-5">
                    <div className="h-[38px] w-[38px] rounded-xl bg-muted"></div>
                    <div className="space-y-2">
                      <div className="h-3 bg-muted rounded w-24"></div>
                      <div className="h-6 bg-muted rounded w-16"></div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : (
            <motion.div
              variants={containerVariants}
              initial="hidden"
              animate="visible"
              className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-[22px]"
            >
              {/* Total Tickets */}
              <motion.div variants={metricCardVariants} whileHover={{ y: -2 }}>
                <Card className="h-full gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
                  <CardContent className="flex items-start gap-3 p-4 md:p-5">
                    <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                    <Ticket className="h-[18px] w-[18px]" />
                    </span>
                    <div className="min-w-0">
                    <CardTitle className="text-[12px] font-medium text-[#7890a3]">
                      Total Tickets
                    </CardTitle>
                    <div className="text-[24px] leading-[1.1] font-bold tabular-nums text-foreground">
                      {animatedTotalTickets}
                    </div>
                    <p className="mt-0.5 text-[11.5px] text-[#7890a3]">
                      {metrics.openTickets} open, {metrics.resolvedTickets} resolved
                    </p>
                    </div>
                  </CardContent>
                </Card>
              </motion.div>

              {/* Resolution Rate */}
              <motion.div variants={metricCardVariants} whileHover={{ y: -2 }}>
                <Card className="h-full gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
                  <CardContent className="flex items-start gap-3 p-4 md:p-5">
                    <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-500/15 dark:text-emerald-300">
                    <CheckCircle2 className="h-[18px] w-[18px]" />
                    </span>
                    <div className="min-w-0">
                    <CardTitle className="text-[12px] font-medium text-[#7890a3]">
                      Resolution Rate
                    </CardTitle>
                    <div className="text-[24px] leading-[1.1] font-bold tabular-nums text-foreground">
                      {animatedResolutionRate}%
                    </div>
                    <p className="mt-0.5 text-[11.5px] text-[#7890a3]">
                      Based on resolved tickets
                    </p>
                    </div>
                  </CardContent>
                </Card>
              </motion.div>

              {/* Emergency Rate */}
              <motion.div variants={metricCardVariants} whileHover={{ y: -2 }}>
                <Card className="h-full gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
                  <CardContent className="flex items-start gap-3 p-4 md:p-5">
                    <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#fdecea] text-[#b42318] dark:bg-red-500/15 dark:text-red-300">
                    <Siren className="h-[18px] w-[18px]" />
                    </span>
                    <div className="min-w-0">
                    <CardTitle className="text-[12px] font-medium text-[#7890a3]">
                      Emergency Rate
                    </CardTitle>
                    <div className="text-[24px] leading-[1.1] font-bold tabular-nums text-foreground">
                      {animatedEscalationRate}%
                    </div>
                    <p className="mt-0.5 text-[11.5px] text-[#7890a3]">
                      {metrics.escalatedTickets} emergency claims
                    </p>
                    </div>
                  </CardContent>
                </Card>
              </motion.div>

              {/* Avg Resolution Time */}
              <motion.div variants={metricCardVariants} whileHover={{ y: -2 }}>
                <Card className="h-full gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
                  <CardContent className="flex items-start gap-3 p-4 md:p-5">
                    <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#efecfc] text-[#6d5bd0] dark:bg-violet-500/15 dark:text-violet-300">
                    <Timer className="h-[18px] w-[18px]" />
                    </span>
                    <div className="min-w-0">
                    <CardTitle className="text-[12px] font-medium text-[#7890a3]">
                      Avg Resolution Time
                    </CardTitle>
                    <div className="text-[24px] leading-[1.1] font-bold tabular-nums text-foreground">
                      {formatMinutes(animatedAvgResponse)}
                    </div>
                    <p className="mt-0.5 text-[11.5px] text-[#7890a3]">
                      From ticket created to resolved
                    </p>
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            </motion.div>
          )}

          {!loading && metrics.agentMetrics && (
            <AgentMetricsGrid
              title="Warranty Agent performance"
              icon={<Bot className="h-[18px] w-[18px]" />}
              metrics={agentMetricRows(metrics.agentMetrics, metrics.erpAvailable)}
            />
          )}
          {!loading && user?.features?.["warranty.reportsLevel2"] === false && (
            <Card className="gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
              <CardContent className="flex flex-wrap items-center gap-3 p-5 text-sm">
                <Lock className="h-4 w-4 text-[#7890a3]" />
                <span className="flex-1">Warranty Agent performance is part of advanced reports{user.upgradePlans?.["warranty.reportsLevel2"] ? ` on ${user.upgradePlans["warranty.reportsLevel2"]}` : ""}.</span>
                <Button asChild size="sm" variant="outline" className="rounded-full border-[#dbe8ef] font-semibold text-[#00729e] hover:bg-[#f7fbfd] hover:text-[#00729e] dark:border-white/10 dark:text-[#90e0ef]"><Link href="/warranty/billing">View plans</Link></Button>
              </CardContent>
            </Card>
          )}

          {/* Detailed Charts Row */}
          <motion.div
            variants={containerVariants}
            className="grid md:grid-cols-2 gap-[22px]"
          >
            {/* Tickets by Issue Type */}
            <motion.div variants={cardVariants} whileHover="hover">
              <Card className="h-full gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
                <CardHeader className="flex flex-row items-start gap-3 space-y-0 px-5 pt-5 pb-4 md:px-[22px] md:pt-[22px]">
                  <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                  <Ticket className="h-[18px] w-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <CardTitle className="text-[18px] leading-[1.1] font-bold tracking-tight">Tickets by Issue Type</CardTitle>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2.5 px-5 pb-5 md:px-[22px] md:pb-[22px]">
                  {metrics.issueBreakdown.length === 0 ? (
                    <p className="text-sm text-[#7890a3]">No tickets in this period.</p>
                  ) : (
                    <AnimatePresence mode="popLayout">
                      {metrics.issueBreakdown.map((item, idx) => (
                      <motion.div
                        key={item.category}
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: idx * 0.05 }}
                        className="flex items-center gap-2.5"
                      >
                        <span className="w-[110px] shrink-0 truncate text-[13px] text-[#3d5468] sm:w-[140px] dark:text-muted-foreground">{item.category}</span>
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#e4eef3] dark:bg-white/10">
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${item.percentage}%` }}
                            transition={{ duration: 0.6, delay: idx * 0.05 }}
                            className="bg-gradient-to-r from-[#00729e] to-[#00b4d8] h-full rounded-full"
                          />
                        </div>
                        <span className="w-10 text-right text-[13px] font-bold tabular-nums">{item.percentage}%</span>
                      </motion.div>
                      ))}
                    </AnimatePresence>
                  )}
                </CardContent>
              </Card>
            </motion.div>

            {/* Ticket Outcomes */}
            <motion.div variants={cardVariants} whileHover="hover">
              <Card className="h-full gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
                <CardHeader className="flex flex-row items-start gap-3 space-y-0 px-5 pt-5 pb-4 md:px-[22px] md:pt-[22px]">
                  <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                  <TrendingUp className="h-[18px] w-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <CardTitle className="text-[18px] leading-[1.1] font-bold tracking-tight">AI vs Team</CardTitle>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4 px-5 pb-5 md:px-[22px] md:pb-[22px]">
                  {metrics.totalTickets === 0 ? (
                    <p className="text-sm text-[#7890a3]">No claims in this period.</p>
                  ) : (
                    <AnimatePresence mode="popLayout">
                      {metrics.agentPerformance.map((item, idx) => (
                      <motion.div
                        key={item.label}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: idx * 0.1 }}
                        className="space-y-1"
                      >
                        <div className="flex items-end justify-between gap-3 rounded-[14px] border border-[#dbe8ef] bg-[#f7fbfd] px-3.5 py-3 dark:border-white/10 dark:bg-white/5">
                          <span className="text-[10.5px] font-semibold tracking-[0.1em] text-[#7890a3] uppercase">{item.label}</span>
                          <span className={`text-[18px] font-bold tabular-nums ${idx === 0 ? "text-[#0f8a5f] dark:text-emerald-300" : "text-foreground"}`}>
                            {item.value}%
                          </span>
                        </div>
                        <div className="w-full bg-[#e4eef3] dark:bg-white/10 rounded-full h-2 overflow-hidden">
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${item.value}%` }}
                            transition={{ duration: 0.5, delay: idx * 0.1 }}
                            className="bg-gradient-to-r from-[#00729e] to-[#00b4d8] h-full rounded-full"
                          />
                        </div>
                      </motion.div>
                      ))}
                    </AnimatePresence>
                  )}
                  <p className="text-[11.5px] text-[#7890a3] leading-relaxed pt-3 border-t border-[#dbe8ef] dark:border-white/10">
                    <span className="font-medium text-foreground">Auto-resolution:</span> claims the AI agent resolved in chat with DIY guidance, no team or trade needed.{" "}
                    <span className="font-medium text-foreground">Escalated:</span> claims handed to your team.
                  </p>
                </CardContent>
              </Card>
            </motion.div>
          </motion.div>

          {/* Operational Readiness Panels */}
          <motion.div
            variants={containerVariants}
            className="grid md:grid-cols-2 lg:grid-cols-3 gap-[22px]"
          >
            {/* Homeowner Engagement Card */}
            <motion.div variants={cardVariants} whileHover="hover">
              <Card className="h-full gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
                <CardHeader className="flex flex-row items-start gap-3 space-y-0 px-5 pt-5 pb-4 md:px-[22px] md:pt-[22px]">
                  <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-500/15 dark:text-emerald-300">
                    <CheckCircle2 className="h-[18px] w-[18px]" />
                    </span>
                  <div className="min-w-0 flex-1">
                    <CardTitle className="text-[18px] leading-[1.1] font-bold tracking-tight">Homeowner Engagement</CardTitle>
                    <p className="mt-0.5 text-[13px] text-[#7890a3]">
                        {metrics.dispatchedTickets === 0
                          ? "No claims sent to a trade in this period yet."
                          : "Of claims sent to a trade, the share where the homeowner booked their visit."}
                    </p>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4 px-5 pb-5 md:px-[22px] md:pb-[22px]">
                  <div>
                    <div>
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="text-[32px] leading-none font-bold tabular-nums text-foreground">{animatedEngagement}%</span>
                        <h4 className="text-[12px] font-semibold text-[#7890a3]">Target {metrics.engagementTarget}%</h4>
                      </div>
                      <div className="relative w-full bg-[#e4eef3] dark:bg-white/10 rounded-full h-2 mt-2.5">
                        <div className="bg-gradient-to-r from-[#00729e] to-[#00b4d8] h-full rounded-full" style={{ width: `${Math.min(animatedEngagement, 100)}%` }} />
                        <div
                          className="absolute -top-1 h-4 w-0.5 bg-[#0e2438]/60 dark:bg-white/60"
                          style={{ left: `${metrics.engagementTarget}%` }}
                          aria-label={`Target ${metrics.engagementTarget}%`}
                        />
                      </div>
                    </div>
                  </div>

                </CardContent>
              </Card>
            </motion.div>

            {/* Trade Resolution Rate */}
            <motion.div variants={cardVariants} whileHover="hover">
              <Card className="h-full gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
                <CardHeader className="flex flex-row items-start gap-3 space-y-0 px-5 pt-5 pb-4 md:px-[22px] md:pt-[22px]">
                  <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                    <Wrench className="h-[18px] w-[18px]" />
                    </span>
                  <div className="min-w-0 flex-1">
                    <CardTitle className="text-[18px] leading-[1.1] font-bold tracking-tight">Trade Resolution Rate</CardTitle>
                    <p className="mt-0.5 text-[13px] text-[#7890a3]">Claims sent to a trade that were completed and closed.</p>
                  </div>
                </CardHeader>
                <CardContent className="px-5 pb-5 md:px-[22px] md:pb-[22px]">
                  <span className="text-[32px] leading-none font-bold tabular-nums text-foreground">{metrics.tradeResolutionRate}%</span>
                  <div className="w-full bg-[#e4eef3] dark:bg-white/10 rounded-full h-2 mt-2.5 overflow-hidden">
                    <div className="bg-gradient-to-r from-[#00729e] to-[#00b4d8] h-full rounded-full" style={{ width: `${Math.min(metrics.tradeResolutionRate, 100)}%` }} />
                  </div>
                </CardContent>
              </Card>
            </motion.div>

            {/* ERP Sync Health — hidden until a platform can actually sync */}
            {metrics.erpAvailable && (
            <motion.div variants={cardVariants} whileHover="hover">
              <Card className="h-full gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
                <CardHeader className="flex flex-row items-start gap-3 space-y-0 px-5 pt-5 pb-4 md:px-[22px] md:pt-[22px]">
                  <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#efecfc] text-[#6d5bd0] dark:bg-violet-500/15 dark:text-violet-300">
                  <RefreshCw className="h-[18px] w-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <CardTitle className="text-[18px] leading-[1.1] font-bold tracking-tight">ERP Sync Health</CardTitle>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 px-5 pb-5 md:px-[22px] md:pb-[22px]">
                  <div className="rounded-[14px] border border-[#dbe8ef] bg-[#f7fbfd] px-3.5 py-3 dark:border-white/10 dark:bg-white/5">
                    <span className="block text-[10.5px] font-semibold tracking-[0.1em] text-[#7890a3] uppercase">Success Rate</span>
                    <span className="text-[18px] font-bold tabular-nums text-[#0f8a5f] dark:text-emerald-300">{metrics.erpSyncSuccessRate}%</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-[#e6f6ef] px-2.5 py-[3px] text-[11.5px] font-semibold text-[#0f8a5f] dark:bg-emerald-500/15 dark:text-emerald-300">Synced {metrics.erpSyncedCount}</span>
                    <span className="rounded-full bg-[#fdecea] px-2.5 py-[3px] text-[11.5px] font-semibold text-[#b42318] dark:bg-red-500/15 dark:text-red-300">Failed {metrics.erpFailedCount}</span>
                  </div>

                  <div className="pt-2 border-t border-[#dbe8ef] dark:border-white/10">
                    <p className="text-[11.5px] text-[#7890a3] leading-relaxed">
                      This uses ticket ERP sync statuses collected during the selected period.
                    </p>
                  </div>
                </CardContent>
              </Card>
            </motion.div>
            )}
          </motion.div>

        </motion.div>
      </PortalLayout>
    </ProtectedRoute>
  );
}
