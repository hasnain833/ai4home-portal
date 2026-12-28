"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, Loader2, MessageSquare, Search } from "lucide-react";
import { toast } from "sonner";
import {
  DAY_MS, Initials, StatusPill, TRIAL_ENDING_DAYS, adminCard, billingStatus, chipClass, lowCredits, money, paysThroughStripe, setupStatus, type CompanyRecord, type Tone,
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

// Wide screens: one table row. Smaller ones: the same cells stack into a card, so nothing scrolls sideways.
const COLUMNS = "xl:grid-cols-[minmax(0,2.3fr)_minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)_1.25rem] xl:gap-4";
const BILLING_TEXT: Record<Tone, string> = {
  green: "text-[#0f8a5f] dark:text-emerald-300",
  amber: "text-[#a15c07] dark:text-amber-300",
  red: "text-[#b42318] dark:text-rose-300",
  grey: "text-muted-foreground",
};

function CellLabel({ children }: { children: React.ReactNode }) {
  return <span className="mb-1 block text-[10.5px] font-semibold tracking-[.08em] text-muted-foreground uppercase xl:hidden">{children}</span>;
}

function Credits({ company }: { company: CompanyRecord }) {
  const left = Number(company.creditBalanceMicros);
  const share = Math.max(0, Math.min(1, left / (Number(company.creditBudgetMicros) || 1)));
  return (
    <span>
      <span className="block text-sm font-semibold tabular-nums">{formatCredits(left)}</span>
      <span aria-hidden="true" className="mt-1.5 block h-[7px] w-full max-w-32 overflow-hidden rounded-full bg-[#e1edf3] dark:bg-white/10">
        <span className={`block h-full rounded-full ${lowCredits(company) ? "bg-[#d9822b]" : "bg-gradient-to-r from-[#00729e] to-[#00b4d8]"}`} style={{ width: `${share * 100}%` }} />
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
    <div className="space-y-[22px]">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-[26px] leading-tight font-bold sm:text-[32px]">Companies</h1>
          <p className="mt-1.5 text-[15px] text-muted-foreground">Every builder on the platform, their plan, credits and setup.</p>
        </div>
        <div className="relative w-full shrink-0 lg:w-[260px]">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground" />
          <Input type="search" aria-label="Search companies" placeholder="Search companies" className="h-11 rounded-[14px] bg-card pl-10" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      {isPlatformUser(user) && <EnterpriseRequests canManage={canAdmin(user, "companies.manage")} isSuperAdmin={!!user?.isSuperAdmin} companies={companies} />}

      <section aria-label="Companies" className={`${adminCard} p-4 sm:p-[22px]`}>
        <div role="group" aria-label="Filter companies" className="mb-[18px] flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)} className={chipClass(filter === f.id)}>
              {f.label} <span className="tabular-nums opacity-75">{companies.filter(f.match).length}</span>
            </button>
          ))}
        </div>

        <div className={`hidden px-3 pb-2.5 text-[10.5px] font-semibold tracking-[.1em] text-muted-foreground uppercase xl:grid ${COLUMNS}`}>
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
              className={`grid grid-cols-2 items-start gap-x-4 gap-y-3.5 border-t px-1 py-4 transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#00b4d8] lg:grid-cols-4 xl:items-center xl:px-3 xl:py-[13px] ${COLUMNS}`}
            >
              <span className="col-span-full flex min-w-0 items-center gap-3 xl:col-span-1">
                <Initials name={c.name} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold wrap-break-word xl:truncate">{c.name}</span>
                  <span className="block truncate text-[12.5px] text-muted-foreground">{c.email || c.phone || "No contact details"}</span>
                </span>
                <ChevronRight aria-hidden="true" className="h-[18px] w-[18px] shrink-0 text-muted-foreground xl:hidden" />
              </span>
              <span className="min-w-0">
                <CellLabel>Plan</CellLabel>
                <span className="block text-sm font-semibold capitalize">{c.plan}</span>
                <span className={`block text-[12.5px] ${BILLING_TEXT[billing.tone]}`}>{billing.text}</span>
              </span>
              <span className="min-w-0"><CellLabel>Credits left</CellLabel><Credits company={c} /></span>
              <span className="min-w-0 text-sm tabular-nums"><CellLabel>Usage cost, {month}</CellLabel>{money(c.monthCostMicros)}</span>
              <span className="min-w-0"><CellLabel>Setup</CellLabel><StatusPill tone={setup.tone}>{setup.text}</StatusPill></span>
              <ChevronRight aria-hidden="true" className="hidden h-[18px] w-[18px] text-muted-foreground xl:block" />
            </Link>
          );
        })}
        {shown.length === 0 && (
          <div className="border-t py-14 text-center text-sm text-muted-foreground">
            {loading ? <Loader2 className="mx-auto h-5 w-5 animate-spin" /> : companies.length ? "No companies match." : "No companies yet."}
          </div>
        )}
      </section>

      {companies.length > 0 && (
        <p className="flex items-start gap-2.5 rounded-[14px] bg-[#00b4d8]/10 px-3.5 py-3 text-[13.5px] leading-normal text-[#0b4f6b] dark:text-[#90e0ef]">
          <MessageSquare aria-hidden="true" className="mt-0.5 h-[18px] w-[18px] shrink-0" /> {smsMigration(companies)}
        </p>
      )}
    </div>
  );
}
