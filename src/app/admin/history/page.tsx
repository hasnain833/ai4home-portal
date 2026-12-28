"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ChangeHistory } from "@/components/admin/ChangeHistory";
import { adminCard, chipClass, fieldSelect } from "@/components/admin/companies/company-info";
import { useAuth } from "@/contexts/AuthContext";
import { api, errorMessage } from "@/lib/api";

const GROUPS = [
  ["", "All changes"],
  ["billing", "Billing and credits"],
  ["companies", "Companies"],
  ["ai", "AI models and prompts"],
  ["platform", "Platform and staff"],
  ["support", "Support access"],
] as const;

export default function AdminHistoryPage() {
  const { user } = useAuth();
  const isSuperAdmin = !!user?.isSuperAdmin;
  const [group, setGroup] = useState("");
  const [companyId, setCompanyId] = useState("");
  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);

  useEffect(() => {
    if (isSuperAdmin) api.get<{ id: string; name: string }[]>("/api/admin/companies").then(setCompanies).catch((e) => toast.error(errorMessage(e)));
  }, [isSuperAdmin]);

  if (!isSuperAdmin) return null;
  return (
    <div className="space-y-[22px]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[26px] leading-tight font-bold tracking-tight sm:text-[32px]">History</h1>
          <p className="mt-1 text-[15px] text-muted-foreground">Everything the platform team changed, newest first.</p>
        </div>
        <select aria-label="Company" className={`${fieldSelect} font-semibold sm:w-56`} value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
          <option value="">All companies</option>
          {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      <div role="group" aria-label="Type of change" className="flex flex-wrap gap-2">
        {GROUPS.map(([id, name]) => (
          <button key={id} type="button" aria-pressed={group === id} className={chipClass(group === id)} onClick={() => setGroup(id)}>{name}</button>
        ))}
      </div>
      <div className={adminCard}>
        <ChangeHistory group={group} companyId={companyId} showCompany />
      </div>
    </div>
  );
}
