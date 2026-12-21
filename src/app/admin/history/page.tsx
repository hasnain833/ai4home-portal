"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ChangeHistory } from "@/components/admin/ChangeHistory";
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
  const select = "h-[42px] rounded-md border border-input bg-card px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring";
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[28px] font-semibold leading-9 tracking-tight">History</h1>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Type of change" className={select} value={group} onChange={(e) => setGroup(e.target.value)}>
            {GROUPS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          <select aria-label="Company" className={`${select} max-w-52`} value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
            <option value="">All companies</option>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </div>
      <div className="overflow-hidden rounded-[14px] border border-border bg-card">
        <ChangeHistory group={group} companyId={companyId} showCompany />
      </div>
    </div>
  );
}
