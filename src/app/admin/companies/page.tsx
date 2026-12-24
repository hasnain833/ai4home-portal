"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import {
  DAY_MS, Initials, Status, TRIAL_ENDING_DAYS, billingStatus, lowCredits, money, paysThroughStripe, setupStatus, type CompanyRecord,
} from "@/components/admin/companies/company-info";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import { EnterpriseRequests } from "@/components/admin/companies/EnterpriseRequests";
import { canAdmin, isPlatformUser } from "@/lib/admin-permissions";
import { api, errorMessage } from "@/lib/api";
import { formatCredits } from "@/lib/utils";

const trialEnding = (c: CompanyRecord) =>
  c.plan === "trial" && !paysThroughStripe(c) && !!c.trialEndsAt && new Date(c.trialEndsAt).getTime() - Date.now() <= TRIAL_ENDING_DAYS * DAY_MS;

const FILTERS: { id: string; label: string; match: (c: CompanyRecord) => boolean }[] = [
  { id: "all", label: "All", match: () => true },
  { id: "paying", label: "Paying", match: paysThroughStripe },
  { id: "past_due", label: "Past due", match: (c) => c.subscriptionStatus === "past_due" },
  { id: "cancelled", label: "Cancelled", match: (c) => paysThroughStripe(c) && c.cancelAtPeriodEnd },
  { id: "trial_ending", label: "Trial ending or ended", match: trialEnding },
  { id: "low_credits", label: "Low credits", match: lowCredits },
];

// SRS SMS-12/13: shared-number routing goes once every active builder has its own number
// and no builder has texted from the shared number for 60 days.
const SHARED_REPLY_WINDOW_DAYS = 60;
function smsMigration(companies: CompanyRecord[]) {
  const active = companies.filter((c) => !c.suspendedAt);
  const moved = active.filter((c) => c.smsStatus === "APPROVED").length;
  if (moved < active.length) return `${moved} of ${active.length} builders on their own texting number. Shared-number routing stays until all have moved.`;
  const lastShared = Math.max(0, ...companies.map((c) => (c.smsLastSharedAt ? new Date(c.smsLastSharedAt).getTime() : 0)));
  const safeFrom = lastShared + SHARED_REPLY_WINDOW_DAYS * DAY_MS;
  return safeFrom <= Date.now()
    ? "Every builder is on its own texting number. Removing shared-number routing (SMS Phase 3) is safe now."
    : `Every builder is on its own texting number. Removing shared-number routing (SMS Phase 3) is safe from ${new Date(safeFrom).toLocaleDateString()}, 60 days after the last shared-number text.`;
}

const COLUMNS = "grid min-w-[60rem] grid-cols-[minmax(15rem,2.3fr)_minmax(11rem,1.5fr)_minmax(8rem,1fr)_minmax(7rem,.8fr)_minmax(9rem,1fr)_1.25rem] items-center gap-5 px-6";

function Credits({ company }: { company: CompanyRecord }) {
  const left = Number(company.creditBalanceMicros);
  const share = Math.max(0, Math.min(1, left / (Number(company.creditBudgetMicros) || 1)));
  return (
    <span>
      <span className="block text-sm font-medium tabular-nums">{formatCredits(left)}</span>
      <span aria-hidden="true" className="mt-2 block h-[5px] w-24 overflow-hidden rounded-full bg-muted-foreground/15">
        <span className={`block h-full rounded-full ${lowCredits(company) ? "bg-rose-600" : "bg-[#0F3B3D] dark:bg-emerald-500"}`} style={{ width: `${share * 100}%` }} />
      </span>
    </span>
  );
}

export default function AdminCompaniesPage() {
  const { user } = useAuth();
  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!isPlatformUser(user)) return;
    api.get<CompanyRecord[]>("/api/admin/companies")
      .then(setCompanies)
      .catch((e) => toast.error(errorMessage(e)))
      .finally(() => setLoading(false));
  }, [user]);

  const term = search.trim().toLowerCase();
  const shown = companies
    .filter(FILTERS.find((f) => f.id === filter)!.match)
    .filter((c) => !term || [c.name, c.email, c.phone].some((v) => v?.toLowerCase().includes(term)))
    // Documents waiting for review float to the top.
    .sort((a, b) => Number(b.verificationStatus === "SUBMITTED") - Number(a.verificationStatus === "SUBMITTED"));
  const month = new Date().toLocaleDateString("en-US", { month: "short" });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[28px] font-semibold leading-9 tracking-tight">Companies</h1>
        <div className="relative w-full sm:w-[300px]">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground" />
          <Input type="search" aria-label="Search companies" placeholder="Search companies" className="h-[42px] bg-card pl-10" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      {isPlatformUser(user) && <EnterpriseRequests canManage={canAdmin(user, "companies.manage")} isSuperAdmin={!!user?.isSuperAdmin} companies={companies} />}

      <div className="overflow-hidden rounded-[14px] border border-border bg-card">
        <div role="group" aria-label="Filter companies" className="no-scrollbar flex gap-1 overflow-x-auto border-b border-border px-5">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={`h-[52px] shrink-0 border-b-2 px-3.5 text-sm transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring ${
                filter === f.id ? "border-[#b48c3c] font-semibold" : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              {f.label} <span className="ml-1 font-normal tabular-nums text-muted-foreground">{companies.filter(f.match).length}</span>
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          <div className={`${COLUMNS} py-3.5 text-[13px] text-muted-foreground`}>
            <span>Company</span>
            <span>Plan</span>
            <span>Credits left</span>
            <span>Usage cost, {month}</span>
            <span>Setup</span>
          </div>
          {shown.map((c) => {
            const billing = billingStatus(c);
            const setup = setupStatus(c);
            return (
              <Link
                key={c.id}
                href={`/admin/companies/${c.id}${c.verificationStatus === "SUBMITTED" ? "?tab=setup" : ""}`}
                className={`${COLUMNS} border-t border-border py-[18px] transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring`}
              >
                <span className="flex min-w-0 items-center gap-3.5">
                  <Initials name={c.name} />
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-semibold">{c.name}</span>
                    <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">{c.email || c.phone || "No contact details"}</span>
                  </span>
                </span>
                <span>
                  <span className="mb-0.5 block text-sm capitalize">{c.plan}</span>
                  <Status tone={billing.tone}>{billing.text}</Status>
                </span>
                <Credits company={c} />
                <span className="text-sm tabular-nums">{money(c.monthCostMicros)}</span>
                <span className={`text-sm ${setup.tone === "amber" ? "font-medium text-amber-700 dark:text-amber-400" : "text-muted-foreground"}`}>{setup.text}</span>
                <ChevronRight aria-hidden="true" className="h-[18px] w-[18px] text-muted-foreground" />
              </Link>
            );
          })}
        </div>
        {shown.length === 0 && (
          <div className="border-t border-border py-14 text-center text-sm text-muted-foreground">
            {loading ? <Loader2 className="mx-auto h-5 w-5 animate-spin" /> : companies.length ? "No companies match." : "No companies yet."}
          </div>
        )}
      </div>

      {companies.length > 0 && <p className="text-[13px] text-muted-foreground">{smsMigration(companies)}</p>}
    </div>
  );
}
