"use client";

import { isPlatformUser } from "@/lib/admin-permissions";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Mail,
  Shield,
  ShieldCheck,
  ShoppingBag,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/contexts/AuthContext";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

interface CompanyOverview {
  id: string;
  name: string;
  email: string | null;
  verificationStatus: string;
  warrantyEnabled: boolean;
  salesEnabled: boolean;
}

interface CompaniesOverview {
  total: number;
  verified: number;
  warranty: number;
  sales: number;
  recent: CompanyOverview[];
}

const NO_COMPANIES: CompaniesOverview = { total: 0, verified: 0, warranty: 0, sales: 0, recent: [] };

interface MessagingOverview {
  emailSender: { configured: boolean; sendingAddress: string };
  failures: { categories: { attempts: number }[] };
}

// Super Admin design 01 (display only).
const card = "min-w-0 rounded-[20px] border bg-card shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]";
const iconTile = "flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]";
const okTile = "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300";
const warnTile = "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-950/40 dark:text-amber-300";
const pill = "inline-flex shrink-0 items-center rounded-full px-2.5 py-[3px] text-[11.5px] font-semibold whitespace-nowrap";
const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00b4d8]";
const smallLink = cn("inline-flex shrink-0 items-center rounded-full border px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-[#00729e] transition-colors hover:border-[#00b4d8] hover:bg-[#00b4d8]/10 dark:text-[#90e0ef]", focusRing);
const headCell = "px-3 pb-2.5 text-left text-[10.5px] font-semibold tracking-[.1em] text-muted-foreground uppercase";

function SectionTitle({ icon: Icon, title, hint, children }: { icon: LucideIcon; title: string; hint: string; children?: React.ReactNode }) {
  return (
    <div className="mb-4 flex items-start gap-3">
      <span className={iconTile}><Icon className="h-[18px] w-[18px]" aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <h2 className="text-lg leading-tight font-bold">{title}</h2>
        <p className="mt-0.5 text-[13px] text-muted-foreground">{hint}</p>
      </div>
      {children}
    </div>
  );
}

function CompanyName({ company }: { company: CompanyOverview }) {
  const initials = company.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span aria-hidden="true" className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0e3a57] to-[#00729e] text-xs font-bold text-white">
        {initials}
      </span>
      <div className="min-w-0">
        <p className="font-semibold break-words">{company.name}</p>
        <p className="text-[12.5px] break-all text-muted-foreground">{company.email || "No contact email"}</p>
      </div>
    </div>
  );
}

function VerificationPill({ status }: { status: string }) {
  return <span className={cn(pill, "capitalize", status === "VERIFIED" ? okTile : warnTile)}>{status.toLowerCase()}</span>;
}

function Access({ enabled }: { enabled: boolean }) {
  return enabled ? (
    <span className="inline-flex items-center gap-1.5 text-[#0f8a5f] dark:text-emerald-300"><Check className="h-4 w-4" aria-hidden="true" /> Enabled</span>
  ) : (
    <span className="text-muted-foreground">Off</span>
  );
}

export default function SuperAdminOverviewPage() {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const [overview, setOverview] = useState<CompaniesOverview>(NO_COMPANIES);
  const [messaging, setMessaging] = useState<MessagingOverview | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isLoading && !user) {
      router.push("/login");
      return;
    }
    if (!isLoading && user && !isPlatformUser(user)) router.push("/");
  }, [user, isLoading, router]);

  useEffect(() => {
    if (!isPlatformUser(user)) return;

    const fetchOverview = async () => {
      setLoading(true);
      try {
        // Each panel loads on its own, so one failing still shows the other.
        const [overviewData, messagingData] = await Promise.all([
          api.get<CompaniesOverview>("/api/admin/companies-overview").catch(() => null),
          api.get<MessagingOverview>("/api/admin/messaging/spend").catch(() => null),
        ]);
        if (overviewData) setOverview(overviewData);
        if (messagingData) setMessaging(messagingData);
      } catch (error) {
        console.error("Failed to load super admin overview:", error);
      } finally {
        setLoading(false);
      }
    };

    void fetchOverview();
  }, [user]);

  const failures = useMemo(
    () => messaging?.failures.categories.reduce((sum, category) => sum + category.attempts, 0) ?? 0,
    [messaging],
  );

  if (loading) {
    return (
      <div role="status" aria-label="Loading overview" className="space-y-[22px]">
        <Skeleton className="h-16 w-full max-w-md rounded-xl" />
        <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 xl:grid-cols-4">
          {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-[100px] rounded-[20px]" />)}
        </div>
        <div className="grid gap-[22px] xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Skeleton className="h-80 rounded-[20px]" />
          <Skeleton className="h-80 rounded-[20px]" />
        </div>
      </div>
    );
  }

  const metricCards = [
    { label: "Tenant companies", value: overview.total, icon: Building2 },
    { label: "Verified tenants", value: overview.verified, icon: ShieldCheck },
    { label: "Warranty enabled", value: overview.warranty, icon: Wrench },
    { label: "Sales enabled", value: overview.sales, icon: ShoppingBag },
  ];

  return (
    <div className="space-y-[22px]">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="mb-1.5 text-[11px] font-bold tracking-[.14em] text-[#00729e] uppercase dark:text-[#90e0ef]">Platform operations</p>
          <h1 className="text-[26px] leading-tight font-bold sm:text-[32px]">Super Admin Overview</h1>
          <p className="mt-1.5 text-[15px] text-muted-foreground">
            Company access, workspaces and messaging health in one place.
          </p>
        </div>
        <Link
          href="/admin/companies"
          className={cn("inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-br from-[#00729e] to-[#0089b5] px-4 text-sm font-semibold text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,.9)] transition hover:brightness-110", focusRing)}
        >
          Manage companies <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 xl:grid-cols-4 xl:gap-[22px]">
        {metricCards.map(({ label, value, icon: Icon }) => (
          <div key={label} className={cn(card, "flex items-center gap-3.5 px-5 py-[18px]")}>
            <span className={cn(iconTile, Icon === ShieldCheck && okTile)}><Icon className="h-[18px] w-[18px]" aria-hidden="true" /></span>
            <div className="min-w-0">
              <p className="text-[13px] text-muted-foreground">{label}</p>
              <p className="text-[26px] leading-tight font-bold tracking-tight tabular-nums">{value}</p>
              <p className="text-xs text-muted-foreground">{Icon === Building2 ? "on the platform" : `of ${overview.total} ${overview.total === 1 ? "company" : "companies"}`}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="grid items-start gap-[22px] xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section className={cn(card, "p-4 sm:p-[22px]")}>
          <SectionTitle icon={Building2} title="Workspace coverage" hint="What each company can use right now.">
            <Link href="/admin/companies" className={smallLink}>View all</Link>
          </SectionTitle>
          {overview.recent.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">No tenant companies found.</p>
          ) : (
            <>
              {/* Phones and tablets: one block per company, so nothing scrolls sideways. */}
              <ul className="divide-y lg:hidden">
                {overview.recent.map((company) => (
                  <li key={company.id} className="space-y-3 py-3.5 text-sm">
                    <CompanyName company={company} />
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <VerificationPill status={company.verificationStatus} />
                      <span className="inline-flex items-center gap-1.5">Warranty: <Access enabled={company.warrantyEnabled} /></span>
                      <span className="inline-flex items-center gap-1.5">Sales: <Access enabled={company.salesEnabled} /></span>
                    </div>
                  </li>
                ))}
              </ul>
              <table className="hidden w-full text-sm lg:table">
                <thead>
                  <tr>
                    <th scope="col" className={headCell}>Company</th>
                    <th scope="col" className={headCell}>Status</th>
                    <th scope="col" className={headCell}>Warranty</th>
                    <th scope="col" className={headCell}>Sales</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.recent.map((company) => (
                    <tr key={company.id} className="border-t transition-colors hover:bg-muted/40">
                      <td className="px-3 py-3"><CompanyName company={company} /></td>
                      <td className="px-3 py-3"><VerificationPill status={company.verificationStatus} /></td>
                      <td className="px-3 py-3"><Access enabled={company.warrantyEnabled} /></td>
                      <td className="px-3 py-3"><Access enabled={company.salesEnabled} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </section>

        <div className="grid min-w-0 gap-[22px] lg:grid-cols-2 xl:grid-cols-1">
          <section className={cn(card, "p-4 sm:p-[22px]")}>
            <SectionTitle icon={Mail} title="Messaging health" hint="Email and text delivery." />
            <div className="divide-y text-sm">
              <div className="flex items-center gap-3 pb-3.5">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">Email sender</p>
                  <p className="mt-0.5 text-[12.5px] break-all text-muted-foreground">
                    {messaging?.emailSender.sendingAddress || "Not configured"}
                  </p>
                </div>
                {messaging?.emailSender.configured && <span className={cn(pill, okTile)}>Set up</span>}
              </div>
              <div className="flex flex-wrap items-center gap-3 pt-3.5">
                <span className={cn(iconTile, failures > 0 ? warnTile : okTile)}>
                  {failures > 0 ? <AlertTriangle className="h-[18px] w-[18px]" aria-hidden="true" /> : <CheckCircle2 className="h-[18px] w-[18px]" aria-hidden="true" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">Delivery failures</p>
                  <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                    {failures > 0 ? `${failures} attempts need review` : "No failures recorded"}
                  </p>
                </div>
                <Link href="/admin/costs" className={smallLink}>Open Finance</Link>
              </div>
            </div>
          </section>

          <section className={cn(card, "p-4 sm:p-[22px]")}>
            <SectionTitle icon={Shield} title="Admin session" hint="Super administrator access active" />
            <p className="text-sm font-semibold break-all">{user?.name || user?.email}</p>
          </section>
        </div>
      </div>
    </div>
  );
}
