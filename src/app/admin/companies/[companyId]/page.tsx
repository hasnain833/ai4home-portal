"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Ban, Building, ChartColumn, ClipboardCheck, CreditCard, Gauge, History, Loader2, MessageSquare, ToggleRight, type LucideIcon } from "lucide-react";
import { Tabs } from "radix-ui";
import { toast } from "sonner";
import { ChangeHistory } from "@/components/admin/ChangeHistory";
import { HubRatesForm } from "@/components/admin/HubRatesForm";
import { FinanceView } from "@/components/admin/FinanceView";
import { CompanyBilling } from "@/components/admin/companies/CompanyBilling";
import { CompanyEnterprise } from "@/components/admin/companies/CompanyEnterprise";
import { CompanyFeatures } from "@/components/admin/companies/CompanyFeatures";
import { CompanySetup } from "@/components/admin/companies/CompanySetup";
import { CompanyTexting } from "@/components/admin/companies/CompanyTexting";
import { Initials, StatusPill, adminCard, dangerText, day, paysThroughStripe, plainButton, type CompanyRecord } from "@/components/admin/companies/company-info";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useAuth } from "@/contexts/AuthContext";
import { canAdmin } from "@/lib/admin-permissions";
import { api, errorMessage } from "@/lib/api";

const TAB_ICON: Record<string, LucideIcon> = {
  billing: CreditCard, features: ToggleRight, setup: ClipboardCheck, texting: MessageSquare, enterprise: Building, finance: ChartColumn, rates: Gauge, history: History,
};

export default function AdminCompanyPage() {
  const { companyId } = useParams<{ companyId: string }>();
  const router = useRouter();
  const wanted = useSearchParams().get("tab");
  const { user } = useAuth();
  // View-only staff see everything; the server rejects changes regardless.
  const canManage = canAdmin(user, "companies.manage");
  const confirm = useConfirm();
  const [company, setCompany] = useState<CompanyRecord | null>(null);
  const [error, setError] = useState("");
  const [suspending, setSuspending] = useState(false);
  const url = `/api/admin/companies/${companyId}`;

  const load = useCallback(async () => {
    try {
      setCompany(await api.get<CompanyRecord>(url));
      setError("");
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [url]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load
    load();
  }, [load]);

  const back = (
    <Link href="/admin/companies" className="inline-flex items-center gap-2 rounded-md text-sm text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00b4d8]">
      <ArrowLeft className="h-4 w-4" /> Companies
    </Link>
  );

  if (!company) {
    return (
      <div className="space-y-[22px]">
        {back}
        {error ? (
          <div className="space-y-3 text-sm">
            <p>{error}</p>
            <Button variant="outline" onClick={load}>Try again</Button>
          </div>
        ) : (
          <Loader2 className="mx-auto mt-20 h-6 w-6 animate-spin text-muted-foreground" />
        )}
      </div>
    );
  }

  const patch = (changes: Partial<CompanyRecord>) => setCompany((c) => c && { ...c, ...changes });

  const setSuspended = async (suspended: boolean) => {
    if (suspended) {
      const ok = await confirm({
        title: `Suspend ${company.name}?`,
        description:
          "Their users can't sign in, their website chat and lead form stop working, and no emails or texts go out. Nothing is deleted, and you can reactivate at any time." +
          (paysThroughStripe(company) ? " They pay through Stripe, and suspending does not stop the charges: cancel their subscription in Stripe as well." : ""),
        confirmText: "Suspend",
        destructive: true,
      });
      if (!ok) return;
    }
    setSuspending(true);
    try {
      const { suspendedAt } = await api.patch<{ suspendedAt: string | null }>(`${url}/suspension`, { suspended, confirm: true });
      patch({ suspendedAt });
      toast.success(suspended ? `${company.name} suspended.` : `${company.name} reactivated.`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSuspending(false);
    }
  };

  const tabs = [
    { id: "billing", label: "Billing", content: <CompanyBilling companyId={company.id} canManage={canManage} onChanged={load} /> },
    {
      id: "features",
      label: "Features",
      content: <CompanyFeatures companyId={company.id} canManage={canManage} workspacesKey={`${company.warrantyEnabled}-${company.salesEnabled}`} />,
    },
    { id: "setup", label: "Setup", content: <CompanySetup company={company} canManage={canManage} onChanged={load} onPatch={patch} /> },
    { id: "texting", label: "Texting", content: <CompanyTexting company={company} canManage={canManage} onPatch={patch} /> },
    ...(company.plan === "enterprise" ? [{ id: "enterprise", label: "Enterprise", content: <CompanyEnterprise companyId={company.id} canManage={canManage} isSuperAdmin={!!user?.isSuperAdmin} /> }] : []),
    // Finance, rates and history are Super Admin only.
    ...(user?.isSuperAdmin
      ? [
          { id: "finance", label: "Finance", content: <FinanceView endpoint={`${url}/finance`} company /> },
          { id: "rates", label: "Dashboard rates", content: <HubRatesForm endpoint={`${url}/hub-rates`} company /> },
          { id: "history", label: "History", content: <div className={`${adminCard} overflow-hidden`}><ChangeHistory companyId={company.id} /></div> },
        ]
      : []),
  ];
  const tab = tabs.find((t) => t.id === wanted)?.id ?? "billing";

  return (
    <div className="space-y-[22px]">
      {back}
      <section className={`${adminCard} flex flex-wrap items-center gap-4 p-4 sm:p-[22px]`}>
        <Initials name={company.name} large />
        <div className="min-w-0 flex-1 basis-[180px]">
          <h1 className="text-[22px] leading-tight font-bold wrap-break-word sm:text-[28px]">{company.name}</h1>
          <p className="mt-1 wrap-break-word text-sm text-muted-foreground">{[company.email, `Joined ${day(company.createdAt)}`].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill tone="grey"><span className="capitalize">{company.plan}</span></StatusPill>
          {company.verificationStatus === "VERIFIED" && <StatusPill tone="green">Verified</StatusPill>}
          {company.verificationStatus === "SUBMITTED" && <StatusPill tone="amber">Documents to review</StatusPill>}
          {company.suspendedAt ? <StatusPill tone="red">Suspended</StatusPill> : company.goLiveAt && <StatusPill tone="green">Live</StatusPill>}
        </div>
        {canManage && (
          <Button variant="outline" className={`${plainButton} ${company.suspendedAt ? "" : dangerText}`} disabled={suspending} onClick={() => setSuspended(!company.suspendedAt)}>
            {suspending ? <Loader2 className="h-4 w-4 animate-spin" /> : !company.suspendedAt && <Ban className="h-4 w-4" aria-hidden="true" />} {company.suspendedAt ? "Reactivate" : "Suspend"}
          </Button>
        )}
      </section>

      <Tabs.Root value={tab} onValueChange={(next) => router.replace(`/admin/companies/${company.id}?tab=${next}`, { scroll: false })}>
        <Tabs.List aria-label="Company sections" className="no-scrollbar mb-[22px] flex gap-1 overflow-x-auto border-b border-border">
          {tabs.map((t) => {
            const Icon = TAB_ICON[t.id];
            return (
            <Tabs.Trigger
              key={t.id}
              value={t.id}
              className="inline-flex h-11 shrink-0 items-center gap-2 border-b-2 border-transparent px-3.5 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#00b4d8] data-[state=active]:border-[#00b4d8] data-[state=active]:font-bold data-[state=active]:text-[#00729e] dark:data-[state=active]:text-[#90e0ef]"
            >
              <Icon className="h-[18px] w-[18px]" aria-hidden="true" /> {t.label}
            </Tabs.Trigger>
            );
          })}
        </Tabs.List>
        {tabs.map((t) => <Tabs.Content key={t.id} value={t.id}>{t.content}</Tabs.Content>)}
      </Tabs.Root>
    </div>
  );
}
