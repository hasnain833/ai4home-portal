"use client";

import { isPlatformUser } from "@/lib/admin-permissions";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FolderOpen, History, Loader2, Phone, Search, ShieldAlert, Users } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { Panel, StatusPill, plainButton, primaryButton, tableHead, type Tone } from "@/components/admin/companies/company-info";
import { useSupportContact } from "@/components/layout/HelpMenu";
import { QUERY_KEYS, fetchKey } from "@/lib/use-query";
import { api, errorMessage } from "@/lib/api";

/** The support phone builders see in the Help menu and on Communities. */
function SupportContactCard() {
  const contact = useSupportContact();
  const [phone, setPhone] = useState(contact?.phone ?? "");
  const [saving, setSaving] = useState(false);

  // Fill the field when the saved contact arrives or changes (adjusting state during render).
  const [syncedContact, setSyncedContact] = useState(contact);
  if (contact !== syncedContact) {
    setSyncedContact(contact);
    if (contact) setPhone(contact.phone);
  }
  const save = async () => {
    setSaving(true);
    try {
      await api.put("/api/admin/support-contact", { phone });
      await fetchKey(QUERY_KEYS.supportContact, { force: true });
      toast.success("Support contact updated");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel icon={Phone} title="Support contact" hint="Shown to every builder in the sidebar Help menu and on the Communities page.">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-44 space-y-1.5">
          <Label htmlFor="supportPhone" className="text-xs font-semibold">Support phone</Label>
          <Input id="supportPhone" className="h-10 rounded-xl font-semibold" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </div>
        <Button variant="outline" className={plainButton} onClick={save} disabled={saving || !contact}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          Save
        </Button>
      </div>
    </Panel>
  );
}

const leadName = (l: SupportLead) => [l.firstName, l.lastName].filter(Boolean).join(" ") || "—";
const leadTone = (status: string): Tone => (/won/i.test(status) ? "green" : /appointment|tour/i.test(status) ? "amber" : "grey");

interface CompanyOption {
  id: string;
  name: string;
}

interface SupportLead {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  status: string | null;
  source: string | null;
  createdAt: string;
  owner: { name: string | null; email: string | null } | null;
}

interface AccessEntry {
  id: string;
  actorEmail: string | null;
  createdAt: string;
  metadata: {
    companyName?: string;
    returned?: number;
    reason?: string | null;
  } | null;
}

export default function AdminSupportPage() {
  const { user } = useAuth();
  const [companies, setCompanies] = useState<CompanyOption[]>([]);
  const [companyId, setCompanyId] = useState("");
  const [reason, setReason] = useState("");
  const [search, setSearch] = useState("");
  const [leads, setLeads] = useState<SupportLead[] | null>(null);
  const [meta, setMeta] = useState<{
    total: number;
    truncated: boolean;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [log, setLog] = useState<AccessEntry[]>([]);

  useEffect(() => {
    if (!isPlatformUser(user)) return;
    api.get<CompanyOption[]>("/api/admin/companies").then(
      (data) => setCompanies((data || []).map((c) => ({ id: c.id, name: c.name }))),
      () => {},
    );
  }, [user]);

  const loadLog = useCallback(async () => {
    // Best effort: the log is a convenience, so a failed load leaves the old one on screen.
    await api.get<AccessEntry[]>("/api/admin/support/access-log").then(setLog, () => {});
  }, []);

  useEffect(() => {
    if (isPlatformUser(user)) loadLog();
  }, [user, loadLog]);

  const openLeads = async () => {
    if (!companyId) {
      toast.error("Pick a company first.");
      return;
    }
    if (reason.trim().length < 5) {
      toast.error("Give a short reason — it is written to the audit trail.");
      return;
    }
    setLoading(true);
    try {
      const params = new URLSearchParams({ reason: reason.trim() });
      if (search.trim()) params.set("search", search.trim());
      const data = await api.get<{ leads?: typeof leads; total?: number; truncated?: boolean }>(
        `/api/admin/support/leads/${companyId}?${params}`,
      );
      setLeads(data?.leads || []);
      setMeta({ total: data?.total || 0, truncated: !!data?.truncated });
      await loadLog();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-[22px]">
      <div>
        <h1 className="text-[26px] leading-tight font-bold tracking-tight sm:text-[32px]">Support Access</h1>
        <p className="mt-1 text-[15px] text-muted-foreground">Look up a company&apos;s leads for a support request. View only.</p>
      </div>

      <div className="flex items-start gap-2.5 rounded-[14px] bg-[#fdf1dc] px-3.5 py-3 text-[13.5px] leading-normal text-[#7a4505] dark:bg-amber-950/40 dark:text-amber-200">
        <ShieldAlert className="mt-px h-[18px] w-[18px] shrink-0" aria-hidden="true" />
        <p>
          <b>This is customer data.</b> Open it only for a specific support request. Every access is permanently recorded with your account, the company and your reason.
        </p>
      </div>

      <div className="grid items-start gap-[22px] xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="grid min-w-0 gap-[22px]">
          <Panel icon={Search} title="Open leads">
            <div className="grid items-end gap-4 sm:grid-cols-2">
              <div className="min-w-0 space-y-1.5">
                <Label className="text-xs font-semibold">Company</Label>
                <Select value={companyId} onValueChange={setCompanyId}>
                  <SelectTrigger className="h-10! w-full rounded-xl bg-card *:data-[slot=select-value]:block *:data-[slot=select-value]:truncate" aria-label="Company">
                    <SelectValue placeholder="Select a company…" />
                  </SelectTrigger>
                  <SelectContent>
                    {companies.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="support-search" className="text-xs leading-normal font-semibold">Filter by name, email or phone (optional)</Label>
                <Input
                  id="support-search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Narrow the results"
                  className="h-10 rounded-xl"
                />
              </div>
            </div>
            <div className="mt-4 space-y-1.5">
              <Label htmlFor="support-reason" className="text-xs font-semibold">Reason (recorded)</Label>
              <Input
                id="support-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Ticket #482: leads missing after CSV import"
                className="h-10 rounded-xl"
                maxLength={500}
              />
            </div>
            <Button onClick={openLeads} disabled={loading} className={`${primaryButton} mt-4 max-sm:w-full`}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderOpen className="h-4 w-4" />}
              Open leads
            </Button>
          </Panel>

          {leads && (
            <Panel
              icon={Users}
              title={`${meta?.total ?? 0} lead${meta?.total === 1 ? "" : "s"} matched`}
              hint="Read only"
              aside={meta?.truncated && <StatusPill tone="amber">showing the most recent {leads.length}</StatusPill>}
            >
              {leads.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">No leads matched.</p>
              ) : (
                <>
                  <table className="hidden w-full text-left text-sm lg:table xl:hidden min-[87.5rem]:table">
                    <thead className={tableHead}>
                      <tr>
                        {["Name", "Email and phone", "Status", "Owner", "Created"].map((h) => (
                          <th key={h} scope="col" className="px-2 pb-2.5 font-semibold first:pl-0 last:pr-0">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {leads.map((l) => (
                        <tr key={l.id} className="border-t">
                          <td className="py-[13px] pr-2 font-semibold wrap-anywhere">{leadName(l)}</td>
                          <td className="px-2 py-[13px] wrap-anywhere">
                            {l.email || "—"}
                            <span className="block text-[12.5px] text-muted-foreground">{l.phone || "—"}</span>
                          </td>
                          <td className="px-2 py-[13px]">{l.status ? <StatusPill tone={leadTone(l.status)}>{l.status}</StatusPill> : "—"}</td>
                          <td className="px-2 py-[13px] wrap-anywhere text-muted-foreground">{l.owner?.name || l.owner?.email || "—"}</td>
                          <td className="py-[13px] pl-2 whitespace-nowrap text-muted-foreground">{new Date(l.createdAt).toLocaleDateString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <ul className="divide-y divide-border lg:hidden xl:block min-[87.5rem]:hidden">
                    {leads.map((l) => (
                      <li key={l.id} className="py-3.5 first:pt-0 last:pb-0">
                        <div className="flex items-start justify-between gap-3">
                          <p className="min-w-0 text-sm font-semibold wrap-anywhere">{leadName(l)}</p>
                          {l.status && <span className="shrink-0"><StatusPill tone={leadTone(l.status)}>{l.status}</StatusPill></span>}
                        </div>
                        <p className="mt-1 text-[13px] wrap-anywhere">{l.email || "No email"}</p>
                        <p className="text-[13px] text-muted-foreground">{l.phone || "No phone"}</p>
                        <p className="mt-1 text-[12.5px] wrap-anywhere text-muted-foreground">
                          Owner: {l.owner?.name || l.owner?.email || "—"} · Created {new Date(l.createdAt).toLocaleDateString()}
                        </p>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </Panel>
          )}
        </div>

        <div className="grid min-w-0 gap-[22px]">
          {isPlatformUser(user) && <SupportContactCard />}
          <Panel icon={History} title="Recent support access">
            {log.length === 0 ? (
              <p className="py-4 text-center text-[13px] text-muted-foreground">No support access recorded yet.</p>
            ) : (
              <ul className="max-h-[520px] divide-y divide-border overflow-y-auto pr-2 dark:[color-scheme:dark]">
                {log.map((e) => (
                  <li key={e.id} className="py-3.5 first:pt-0 last:pb-0">
                    <p className="text-sm wrap-anywhere">
                      <span className="font-semibold">{e.actorEmail || "unknown"}</span> viewed{" "}
                      <span className="font-semibold">{e.metadata?.companyName || "—"}</span>
                    </p>
                    <p className="mt-0.5 text-[12.5px] wrap-anywhere text-muted-foreground">
                      {e.metadata?.reason ? `${e.metadata.reason} · ` : ""}{e.metadata?.returned ?? 0} leads
                    </p>
                    <p className="mt-0.5 text-[12.5px] text-muted-foreground">{new Date(e.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
