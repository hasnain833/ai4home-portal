"use client";

import { useState, useEffect } from "react";
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import HomeownerDashboard from "@/components/sales/HomeownerDashboard";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { FileSpreadsheet, RefreshCw, ChevronDown, UserRound, Building2 } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { MyWork } from "@/components/sales/MyWork";
import { SalesHub, HUB_COLORS } from "@/components/dashboard/HubDashboards";
import { SetupChecklist } from "@/components/onboarding/SetupChecklist";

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
type DashboardPayload = {
  leads?: { total?: number; new?: number; nurturing?: number };
  upcomingCalendarItems?: CalendarItem[];
};

// SRS 4.12: a homeowner has no CRM rights and no company-wide reporting.
function HomeownerView() {
  const [loading, setLoading] = useState(true);
  const [leads, setLeads] = useState<RecentLead[]>([]);
  const [calendarItems, setCalendarItems] = useState<CalendarItem[]>([]);
  const [counts, setCounts] = useState({ total: 0, new: 0, nurturing: 0 });

  useEffect(() => {
    Promise.all([
      api.get<DashboardPayload>("/api/sales/dashboard").catch(() => null),
      api.get<ApiLead[] | { leads?: ApiLead[] }>("/api/sales/leads?pageSize=5").catch(() => null),
    ]).then(([data, leadsPayload]) => {
      if (data) {
        setCounts({ total: data.leads?.total || 0, new: data.leads?.new || 0, nurturing: data.leads?.nurturing || 0 });
        setCalendarItems(data.upcomingCalendarItems || []);
      }
      if (leadsPayload) {
        const recent = Array.isArray(leadsPayload) ? leadsPayload : leadsPayload.leads || [];
        setLeads(
          recent.slice(0, 5).map((l) => ({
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
      setLoading(false);
    });
  }, []);

  return <HomeownerDashboard loading={loading} leadCounts={counts} recentLeads={leads} calendarItems={calendarItems} />;
}

export default function SalesDashboardPage() {
  const { user } = useAuth();
  const isHomeowner = user?.role === "homeowner";
  const [syncing, setSyncing] = useState(false);
  // Staff switch between their own work and the company; admins see the company only.
  const isStaff = user?.role === "staff";
  const [viewChoice, setView] = useState<"mine" | "company">("mine");
  const view = isStaff ? viewChoice : "company";

  const handleSync = async () => {
    setSyncing(true);
    try {
      const data = await api.post<{ message?: string }>("/api/sales/salesforce/sync");
      toast.success(data?.message || "Salesforce sync complete.");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSyncing(false);
    }
  };

  const controls = (
    <>
      {isStaff && (<div role="group" aria-label="Dashboard view" className="flex gap-1 rounded-[14px] bg-[#e4eef3] p-1 dark:bg-white/10">
        {([["mine", "My work"], ["company", "Company"]] as const).map(([v, label]) => (
          <button
            key={v}
            type="button"
            onClick={() => setView(v)}
            aria-pressed={view === v}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-[10px] px-3.5 text-[13px] font-semibold ${
              view === v ? "bg-card text-foreground shadow-[0_1px_3px_rgba(14,36,56,.12)]" : "text-[#3d5468] hover:text-foreground dark:text-muted-foreground"
            }`}>
            {v === "mine" ? <UserRound className="h-[15px] w-[15px]" /> : <Building2 className="h-[15px] w-[15px]" />}
            {label}
          </button>
        ))}
      </div>)}
      {user?.features?.["sales.salesforce"] !== false && (
        <Button variant="outline" onClick={handleSync} disabled={syncing} className="min-h-10 gap-2 rounded-xl border-[#dbe8ef] bg-card font-semibold hover:bg-[#f7fbfd] dark:border-white/10 dark:hover:bg-white/5">
          <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
          {syncing ? "Syncing CRM..." : "Sync Salesforce"}
        </Button>
      )}
      {/* SW-DSH-002: every reporting view is exportable, not just leads. */}
      {user?.features?.["sales.reports"] !== false && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              className="min-h-10 gap-2 rounded-xl border-[#dbe8ef] bg-card font-semibold hover:bg-[#f7fbfd] dark:border-white/10 dark:hover:bg-white/5">
              <FileSpreadsheet className="h-4 w-4" />
              Export CSV
              <ChevronDown className="h-3.5 w-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {EXPORTS.map((e) => (
              <DropdownMenuItem
                key={e.type}
                onClick={() => window.open(`/api/sales/dashboard/export?type=${e.type}`, "_blank")}
                className="cursor-pointer text-xs">
                {e.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </>
  );

  return (
    <ProtectedRoute allowedRoles={["admin", "staff", "homeowner"]}>
      <PortalLayout workspace="sales">
        {isHomeowner ? (
          <HomeownerView />
        ) : (
          // Colour scheme only (matches the other portal pages); layout and funnel unchanged.
          <div style={HUB_COLORS}>
            <SetupChecklist workspace="sales" />
            <SalesHub controls={controls}>{view === "mine" ? <MyWork /> : undefined}</SalesHub>
          </div>
        )}
      </PortalLayout>
    </ProtectedRoute>
  );
}
