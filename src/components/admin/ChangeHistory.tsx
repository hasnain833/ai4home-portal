"use client";

import { useEffect, useState } from "react";
import { formatCredits } from "@/lib/utils";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, errorMessage } from "@/lib/api";

interface Entry {
  id: string;
  companyName: string | null;
  actorEmail: string | null;
  action: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}
type HistoryPage = { page: number; more: boolean; entries: Entry[] };

const LABELS: Record<string, string> = {
  "company.credits_adjusted": "Credits changed",
  "company.trial_extended": "Trial extended",
  "company.limits_updated": "Limits changed",
  "company.plan_updated": "Plan changed",
  "company.setup_fee_updated": "Setup fee changed",
  "company.features_updated": "Features changed",
  "platform.ai_models_updated": "AI models changed",
  SUPPORT_LEAD_ACCESS: "Company leads opened for support",
};
const label = (action: string) => {
  const text = action.replace(/[._]/g, " ").toLowerCase();
  return LABELS[action] || text.charAt(0).toUpperCase() + text.slice(1);
};

const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}T/.test(value);
const words = (key: string) => key.replace(/Micros$/, "").replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " ").toLowerCase();
const LIMITS = new Set(["teamSeats", "kbDocuments", "nurturedLeads", "communities", "homes", "activeLeads", "campaigns", "csvImportRows"]);
function show(key: string, value: unknown): string {
  if (value === null || value === undefined) return LIMITS.has(key) ? "unlimited" : "none";
  if (typeof value === "boolean") return value ? "on" : "off";
  if (typeof value === "number" && key.endsWith("Micros")) return formatCredits(value);
  if (typeof value === "string") return isDate(value) ? new Date(value).toLocaleDateString() : value;
  if (typeof value !== "object") return String(value);
  const parts = Object.entries(value).map(([k, v]) => `${words(k)} ${show(k, v)}`);
  return parts.length ? parts.join(", ") : "none";
}
// Internal ids mean nothing to a reader.
const HIDDEN = new Set(["reference", "requestedMicros"]);
function details({ action, metadata }: Entry) {
  // The setup fee is stored in cents.
  const value = (k: string, v: unknown) => (action === "company.setup_fee_updated" && typeof v === "number" ? (v / 100).toLocaleString("en-US", { style: "currency", currency: "USD" }) : show(k, v));
  return Object.entries(metadata || {}).filter(([k]) => !HIDDEN.has(k)).map(([k, v]) => `${words(k)}: ${value(k, v)}`).join(" · ");
}

/** What the platform team changed, newest first. One company's page hides the company column. Super Admin only. */
export function ChangeHistory({ companyId = "", group = "", showCompany = false }: { companyId?: string; group?: string; showCompany?: boolean }) {
  // The page number belongs to one filter, so a new filter starts at page 1.
  const filter = `${group}|${companyId}`;
  const [position, setPosition] = useState({ filter, page: 1 });
  const page = position.filter === filter ? position.page : 1;
  const [data, setData] = useState<HistoryPage | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on filter change
    setLoading(true);
    api.get<HistoryPage>(`/api/admin/history?${new URLSearchParams({ group, companyId, page: String(page) })}`)
      .then((next) => active && setData(next))
      .catch((e) => active && toast.error(errorMessage(e)))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [group, companyId, page]);

  const head = "font-normal text-muted-foreground";
  return (
    <>
      <div className={`overflow-x-auto ${loading && data ? "opacity-60" : ""}`}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className={`pl-6 ${head}`}>When</TableHead>
              <TableHead className={head}>Change</TableHead>
              {showCompany && <TableHead className={head}>Company</TableHead>}
              <TableHead className={head}>By</TableHead>
              <TableHead className={`pr-6 ${head}`}>Details</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {!data?.entries.length ? (
              <TableRow>
                <TableCell colSpan={showCompany ? 5 : 4} className="py-12 text-center text-muted-foreground">
                  {loading ? <Loader2 className="mx-auto h-5 w-5 animate-spin" /> : "No changes yet."}
                </TableCell>
              </TableRow>
            ) : data.entries.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="whitespace-nowrap py-3.5 pl-6 text-[13px] text-muted-foreground">{new Date(e.createdAt).toLocaleString()}</TableCell>
                <TableCell className="text-sm font-medium">{label(e.action)}</TableCell>
                {showCompany && <TableCell className="text-sm">{e.companyName || "Platform"}</TableCell>}
                <TableCell className="text-[13px] text-muted-foreground">{e.actorEmail || "System"}</TableCell>
                <TableCell className="min-w-64 max-w-md whitespace-normal wrap-break-word pr-6 text-[13px] text-muted-foreground">{details(e) || "None"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {data && (page > 1 || data.more) && (
        <div className="flex items-center justify-end gap-3 border-t border-border px-6 py-3">
          <Button size="sm" variant="outline" disabled={loading || page === 1} onClick={() => setPosition({ filter, page: page - 1 })}>Newer</Button>
          <span className="text-xs text-muted-foreground">Page {page}</span>
          <Button size="sm" variant="outline" disabled={loading || !data.more} onClick={() => setPosition({ filter, page: page + 1 })}>Older</Button>
        </div>
      )}
    </>
  );
}
