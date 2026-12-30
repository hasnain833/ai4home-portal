"use client";

import { useCallback, useEffect, useState } from "react";
import { FileText, Home, Loader2, Plus, RefreshCw, Trash2, Trees, Users } from "lucide-react";
import { toast } from "sonner";
import PortalLayout from "@/components/layout/PortalLayout";
import { SupportContactStrip } from "@/components/layout/HelpMenu";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  COMMUNITY_TYPE_LABELS,
  type CommunityInfo,
  type CommunityType,
} from "@/components/warranty/CommunitiesPanel";
import { apiFetch, errorMessage } from "@/lib/api";

const TYPE_KEYS = Object.keys(COMMUNITY_TYPE_LABELS) as CommunityType[];

// Design (Sales Hub 05). Display only.
const designCard =
  "rounded-[20px] border bg-card shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]";
const chip = (on: boolean) =>
  `rounded-full border px-3.5 py-[7px] text-[13px] font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00b4d8] ${
    on
      ? "border-[#0e2438] bg-[#0e2438] text-white dark:border-[#90e0ef] dark:bg-[#90e0ef] dark:text-[#050f1b]"
      : "bg-card text-[#3d5468] hover:border-[#00b4d8]/50 dark:text-muted-foreground"
  }`;


export default function CommunitiesPage({ workspace }: { workspace: "warranty" | "sales" }) {
  const api = workspace === "sales" ? "/api/sales/communities" : "/api/communities";
  const confirm = useConfirm();
  const [communities, setCommunities] = useState<CommunityInfo[]>([]);
  const [maxHomes, setMaxHomes] = useState(50);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState<CommunityType>("UNIT_HOMES");
  const [typeFilter, setTypeFilter] = useState<CommunityType | "all">("all");
  const shown = typeFilter === "all" ? communities : communities.filter((c) => c.type === typeFilter);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const payload = await apiFetch<{ communities?: CommunityInfo[]; maxHomes?: number }>(api);
      setCommunities(payload.communities ?? []);
      if (payload.maxHomes) setMaxHomes(payload.maxHomes);
    } catch {
      toast.error("Could not load communities");
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const send = async (url: string, init: RequestInit, done: string) => {
    setBusy(true);
    try {
      await apiFetch(url, { ...init, headers: init.body ? { "Content-Type": "application/json" } : undefined });
      toast.success(done);
      await load();
      return true;
    } catch (e) {
      toast.error(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const create = async () => {
    const trimmed = name.trim();
    if (!trimmed) return toast.error("Give the community a name.");
    const ok = await send(api, { method: "POST", body: JSON.stringify({ name: trimmed, type }) }, "Community created");
    if (ok) {
      setName("");
      setType("UNIT_HOMES");
    }
  };

  const remove = async (c: CommunityInfo) => {
    const sold = c.soldSalesHomeCount ?? 0;
    const homes = c.salesHomeCount + sold;
    const homesText = `${homes} sales home${homes === 1 ? "" : "s"}`;
    let deleteHomes = false;
    const ok = await confirm({
      title: `Delete ${c.name}?`,
      description: homes + c.propertyCount > 0 && (
        <>
          Its homes are kept, without a community. You can give them another one later.
          {homes > 0 && (
            <label className="mt-3 flex items-start gap-2">
              <input type="checkbox" className="mt-1 shrink-0" onChange={(e) => { deleteHomes = e.target.checked; }} />
              <span>
                Also permanently delete its {homesText} ({c.salesHomeCount} not sold, {sold} sold) and their photos. This cannot be undone.
              </span>
            </label>
          )}
          {c.propertyCount > 0 && (
            <span className="mt-3 block">
              The {c.propertyCount} warranty home{c.propertyCount === 1 ? "" : "s"}, with homeowners and tickets, always stay.
            </span>
          )}
        </>
      ),
      confirmText: "Delete community",
      destructive: true,
    });
    // The count goes along so the server refuses if homes were added since this page loaded.
    if (ok) await send(`${api}/${c.id}${deleteHomes ? `?salesHomes=${homes}` : ""}`, { method: "DELETE" }, "Community deleted");
  };

  return (
    <ProtectedRoute allowedRoles={["admin", "staff"]}>
      <PortalLayout workspace={workspace}>
        <div className="mx-auto max-w-7xl space-y-[22px]">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-[28px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">Communities</h1>
              <p className="mt-1.5 max-w-2xl text-[15px] text-[#3d5468] dark:text-muted-foreground">
                Shared by Warranty and Sales. Each community holds up to {maxHomes} homes, sold and for sale together.
              </p>
            </div>
            <Button variant="outline" onClick={load} className="h-10 gap-2 rounded-xl text-[13.5px] font-semibold">
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh
            </Button>
          </div>

          <SupportContactStrip />

          {/* Add a community */}
          <section className={`${designCard} flex flex-col gap-2.5 p-4 sm:flex-row sm:flex-wrap sm:items-center md:p-[22px]`}>
            <div className="relative min-w-0 flex-1 sm:min-w-60">
              <Plus className="pointer-events-none absolute top-1/2 left-3.5 h-[18px] w-[18px] -translate-y-1/2 text-[#7890a3]" />
              <Input
                data-tour="community-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void create()}
                placeholder="New community name, e.g. Trophy Club Estates"
                aria-label="New community name"
                className="h-11 rounded-xl bg-card pl-10 text-sm focus-visible:border-[#00b4d8] focus-visible:ring-[#00b4d8]/20"
              />
            </div>
            <Select value={type} onValueChange={(v) => setType(v as CommunityType)}>
              <SelectTrigger className="h-11 gap-1.5 rounded-xl bg-card text-[13.5px] font-semibold sm:w-56" aria-label="Type of the new community">
                <span className="font-medium text-[#7890a3]">Type:</span>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TYPE_KEYS.map((k) => (
                  <SelectItem key={k} value={k}>
                    {COMMUNITY_TYPE_LABELS[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              data-tour="community-add"
              className="h-11 gap-2 rounded-xl border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-[13.5px] font-semibold text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95"
              onClick={create}
              disabled={busy}
            >
              <Plus className="h-4 w-4" /> Add community
            </Button>
          </section>

          {/* Filter by type */}
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by type">
            <span className="mr-1 text-xs text-[#7890a3]">Filter by type</span>
            <button type="button" aria-pressed={typeFilter === "all"} onClick={() => setTypeFilter("all")} className={chip(typeFilter === "all")}>
              All types
            </button>
            {TYPE_KEYS.map((k) => (
              <button key={k} type="button" aria-pressed={typeFilter === k} onClick={() => setTypeFilter(k)} className={chip(typeFilter === k)}>
                {COMMUNITY_TYPE_LABELS[k]}
              </button>
            ))}
          </div>

          {loading && communities.length === 0 ? (
            <div className="flex justify-center py-16">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : shown.length === 0 ? (
            <p className="py-16 text-center text-sm text-muted-foreground">
              {communities.length === 0
                ? "No communities yet. Every home belongs to one, so add the first above."
                : `No ${COMMUNITY_TYPE_LABELS[typeFilter as CommunityType]} communities.`}
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-[22px] sm:grid-cols-2 lg:grid-cols-3">
              {shown.map((c) => {
                // Without its community a KB document would apply to every community, so those go first.
                const inUse = c.kbCount > 0;
                return (
                  <section key={c.id} className={`${designCard} flex flex-col gap-4 p-5 md:p-[22px]`}>
                    <div className="flex items-start gap-3">
                      <span
                        className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl"
                        style={{ backgroundColor: `color-mix(in srgb, ${c.color} 12%, transparent)`, color: c.color }}
                        aria-hidden="true"
                      >
                        <Trees className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-base leading-tight font-bold text-foreground">{c.name}</p>
                        <Select
                          value={c.type}
                          onValueChange={(v) =>
                            send(`${api}/${c.id}`, { method: "PATCH", body: JSON.stringify({ type: v }) }, "Community updated")
                          }
                          disabled={busy}
                        >
                          <SelectTrigger aria-label={`Type of ${c.name}`} className="mt-1.5 h-7 w-auto max-w-full gap-1 rounded-full border-0 bg-[#00b4d8]/10 px-2.5 text-[11.5px] font-semibold text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {TYPE_KEYS.map((k) => (
                              <SelectItem key={k} value={k}>
                                {COMMUNITY_TYPE_LABELS[k]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <button
                        onClick={() => remove(c)}
                        disabled={busy || inUse}
                        title={inUse ? "Move or delete its knowledge base documents first" : "Delete community"}
                        aria-label={`Delete ${c.name}`}
                        className="shrink-0 rounded-full p-1.5 text-[#7890a3] transition-colors hover:bg-[#fdecea] hover:text-[#b42318] disabled:opacity-30"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-baseline justify-between text-xs">
                        <span className="text-[#7890a3]">Homes</span>
                        <span className={`font-semibold tabular-nums ${c.isFull ? "text-[#b42318]" : "text-foreground"}`}>
                          {c.homeCount} / {maxHomes}{c.isFull ? " — full" : ""}
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-[#e4eef3] dark:bg-muted">
                        <div
                          className={`h-full rounded-full ${c.isFull ? "bg-[#b42318]" : "bg-gradient-to-r from-[#00729e] to-[#00b4d8]"}`}
                          style={{ width: `${Math.min(100, (c.homeCount / maxHomes) * 100)}%` }}
                        />
                      </div>
                    </div>

                    <dl className="grid grid-cols-3 gap-2 border-t pt-4">
                      {([
                        ["For sale", c.salesHomeCount, Home],
                        ["Sold", c.propertyCount, Users],
                        ["KB docs", c.kbCount, FileText],
                      ] as const).map(([label, value, Icon]) => (
                        <div key={label} className="rounded-xl bg-[#f7fbfd] px-2.5 py-2 dark:bg-muted/40">
                          <dt className="flex items-center gap-1 text-[11px] text-[#7890a3]">
                            <Icon className="h-3 w-3" aria-hidden="true" /> {label}
                          </dt>
                          <dd className="text-lg leading-tight font-bold text-foreground tabular-nums">{value}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                );
              })}
            </div>
          )}
        </div>
      </PortalLayout>
    </ProtectedRoute>
  );
}
