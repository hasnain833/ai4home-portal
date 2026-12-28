"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeftRight, Check, Clock, Cloud, History, Link2, ListPlus, Loader2, Minus, Pause, Play, Plug, RefreshCw, ShieldCheck, Upload } from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Kpi, Panel, StatusPill, dangerText, pillButton, plainButton, primaryButton, tableHead, type Tone } from "@/components/admin/companies/company-info";
import { apiFetch, errorMessage } from "@/lib/api";
import { B2B_LEAD_STATUSES, sendJson, titleCase } from "@/lib/b2b-store";

const API = "/api/admin/salesforce";
const NONE = "__none__";

type StatusMap = Record<string, string | null>;
interface Overview {
  available: boolean;
  connection: {
    instanceUrl: string;
    environment: string;
    identity: { user: string | null; username: string | null; org: string | null } | null;
    connectedAt: string;
    connectedBy: string | null;
    error: string | null;
  } | null;
  settings: { enabled: boolean; statusMap: StatusMap };
  lastRun: { at: string; status: string; message: string; errors: string[] } | null;
  pending: { leads: number; meetings: number; messages: number; deletions: number };
  logs: { id: string; status: string; message: string | null; createdAt: string }[];
}
interface Access {
  objects: { name: string; label: string; read: boolean; create: boolean; edit: boolean; delete: boolean; neededBySync: boolean; missing: string[] }[];
  ready: boolean;
  customFields: { name: string; label: string; type: string; note: string; present: boolean }[];
  userLinkField: { name: string; present: boolean; mergeField: string };
  leadStatuses: { value: string; label: string }[];
  suggestedStatusMap: StatusMap;
  apiCalls: { max: number; remaining: number } | null;
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { timeStyle: "short" });
const shortDay = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const RUN_TONE: Record<string, Tone> = { SUCCESS: "green", WARNING: "amber", ERROR: "red" };
const KPI_TONE = { green: "green", amber: "amber", red: "red", grey: "info" } as const;
const badNote = "rounded-[14px] bg-[#fdecea] px-3.5 py-3 text-[13.5px] leading-normal text-[#8d1c13] dark:bg-rose-950/40 dark:text-rose-200";
const infoNote = "rounded-[14px] bg-[#00b4d8]/10 px-3.5 py-3 text-[13.5px] leading-normal text-[#0b4f6b] dark:text-[#90e0ef]";
const twoColumns = "grid gap-[22px] xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]";

const Tick = ({ ok }: { ok: boolean }) =>
  ok ? <Check className="h-4 w-4 text-[#0f8a5f] dark:text-emerald-300" role="img" aria-label="Yes" /> : <Minus className="h-4 w-4 text-muted-foreground" role="img" aria-label="No" />;

/** Super Admin → Salesforce: AI4Home's own org, synced both ways with Business Leads. */
export default function SalesforcePage() {
  const confirm = useConfirm();
  const [data, setData] = useState<Overview | null>(null);
  const [access, setAccess] = useState<Access | null>(null);
  const [checking, setChecking] = useState(false);
  const [statusMap, setStatusMap] = useState<StatusMap>({});
  const [environment, setEnvironment] = useState("production");
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await apiFetch<Overview>(API);
      setData(next);
      return next;
    } catch (e) {
      toast.error(errorMessage(e));
      return null;
    }
  }, []);

  const checkAccess = useCallback(async (saved: StatusMap) => {
    setChecking(true);
    try {
      const result = await apiFetch<Access>(`${API}/access`);
      setAccess(result);
      // Until a mapping is saved, start from the guess made from the org's own labels.
      setStatusMap(Object.values(saved).some(Boolean) ? saved : result.suggestedStatusMap);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("connected")) toast.success("Salesforce connected.");
    if (params.get("sf_error")) toast.error(`Salesforce: ${params.get("sf_error")}`);
    if (params.toString()) window.history.replaceState(null, "", window.location.pathname);
    apiFetch<Overview>(API)
      .then((d) => {
        setData(d);
        if (d.connection && !d.connection.error) checkAccess(d.settings.statusMap || {});
        else setStatusMap(d.settings.statusMap || {});
      })
      .catch((e) => toast.error(errorMessage(e)));
  }, [checkAccess]);

  const act = async (key: string, fn: () => Promise<unknown>, success?: string) => {
    setBusy(key);
    try {
      await fn();
      if (success) toast.success(success);
      await load();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const connect = () =>
    act("connect", async () => {
      const { url } = await sendJson<{ url: string }>(`${API}/connect`, "POST", { environment });
      window.location.href = url;
    });

  const disconnect = async () => {
    const ok = await confirm({
      title: "Disconnect Salesforce?",
      description: "The sync stops. Records already in Salesforce stay there, and the links are kept for when you reconnect.",
      confirmText: "Disconnect",
      destructive: true,
    });
    if (ok) await act("disconnect", () => sendJson(API, "DELETE"), "Salesforce disconnected.");
    setAccess(null);
  };

  const saveMapping = () => act("map", () => sendJson(`${API}/settings`, "PUT", { statusMap }), "Status mapping saved.");

  const setEnabled = async (enabled: boolean) => {
    if (enabled) {
      const ok = await confirm({
        title: "Start syncing with Salesforce?",
        description:
          "Every Business Lead is created or updated in Salesforce, with its meetings as Events and its conversation as Tasks. New and changed Salesforce Leads come into Business Leads. Deleting a lead on either side deletes it on the other, and deleting a demo's Event in Salesforce cancels that meeting. The first run can take a while.",
        confirmText: "Start sync",
      });
      if (!ok) return;
    }
    await act("enable", () => sendJson(`${API}/settings`, "PUT", { enabled, statusMap }), enabled ? "Sync started." : "Sync paused.");
  };

  const resync = async () => {
    const ok = await confirm({
      title: "Resync everything?",
      description: "Sends every lead and meeting again and re-reads all Salesforce Leads. Use it after changing the status mapping or adding the AI4HB fields.",
      confirmText: "Resync",
    });
    if (ok) await act("resync", () => sendJson(`${API}/resync`, "POST"), "Full resync started.");
  };

  if (!data) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const conn = data.connection;
  const enabled = data.settings.enabled;
  const mappingSaved = JSON.stringify(statusMap) === JSON.stringify(data.settings.statusMap || {});

  const waiting = data.pending.leads + data.pending.meetings + data.pending.messages + data.pending.deletions;
  const waitingFor = (
    [
      [data.pending.leads, "lead"],
      [data.pending.meetings, "meeting"],
      [data.pending.messages, "message"],
      [data.pending.deletions, "delete"],
    ] as const
  )
    .filter(([n]) => n > 0)
    .map(([n, word]) => `${n} ${word}${n === 1 ? "" : "s"}`)
    .join(", ");

  const connectionPanel = (
    <Panel icon={Plug} title="Connection" hint="Sign in with a Salesforce user that can read and edit Leads, Events and Tasks. A dedicated integration user is safest.">
      {!data.available && <p className={`mb-4 ${badNote}`}>Salesforce isn&apos;t set up on this server (SALESFORCE_CLIENT_ID / SALESFORCE_CLIENT_SECRET).</p>}
      {conn ? (
        <>
          {conn.error && <p className={`mb-1 wrap-break-word ${badNote}`}>{conn.error}</p>}
          <div className="divide-y divide-border">
            <div className="flex items-center gap-3.5 py-3.5">
              <div className="min-w-0 flex-1">
                <p className="wrap-break-word text-sm font-semibold">{conn.identity?.org || conn.instanceUrl}</p>
                <p className="mt-0.5 wrap-break-word text-[12.5px] text-muted-foreground">{conn.instanceUrl}</p>
                <p className="mt-0.5 wrap-break-word text-[12.5px] text-muted-foreground">
                  Connected {when(conn.connectedAt)}
                  {conn.connectedBy ? ` by ${conn.connectedBy}` : ""}
                </p>
              </div>
              <StatusPill tone="grey">{conn.environment === "production" ? "Production" : "Sandbox"}</StatusPill>
            </div>
            <div className="flex items-center gap-3.5 pt-3.5">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">Signed in as</p>
                <p className="mt-0.5 wrap-break-word text-[12.5px] text-muted-foreground">
                  {conn.identity?.user || "unknown user"}
                  {conn.identity?.username ? ` (${conn.identity.username})` : ""}
                </p>
              </div>
              <Button variant="outline" className={`${pillButton} ${dangerText}`} onClick={disconnect} disabled={!!busy}>
                {busy === "disconnect" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Disconnect
              </Button>
            </div>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full space-y-1.5 sm:w-52">
            <Label className="text-xs font-semibold">Org type</Label>
            <Select value={environment} onValueChange={setEnvironment}>
              <SelectTrigger className="h-10! w-full rounded-xl bg-card" aria-label="Org type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="production">Production</SelectItem>
                <SelectItem value="sandbox">Sandbox</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button className={`${primaryButton} w-full sm:w-auto`} onClick={connect} disabled={!data.available || !!busy}>
            {busy === "connect" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Cloud className="h-4 w-4" />}
            Connect Salesforce
          </Button>
        </div>
      )}
      <p className="mt-4 border-t pt-3.5 text-[12.5px] leading-relaxed text-muted-foreground">
        Kept in sync: details, status, opt-outs, booking link, meetings with their link and time, and the whole conversation. A lead deleted on either side is deleted on the other, and deleting a demo&apos;s Event in Salesforce cancels the meeting (Calendly tells the lead).
      </p>
    </Panel>
  );

  return (
    <div className="space-y-[22px]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[26px] leading-tight font-bold tracking-tight sm:text-[32px]">Salesforce</h1>
          <p className="mt-1 text-[15px] text-muted-foreground">AI4Home&apos;s own Salesforce, kept in step with Business Leads.</p>
        </div>
        {conn && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant={enabled ? "outline" : "default"}
              className={enabled ? plainButton : primaryButton}
              onClick={() => setEnabled(!enabled)}
              disabled={!!busy || (!enabled && (!access?.ready || !mappingSaved || !!conn.error))}
            >
              {busy === "enable" ? <Loader2 className="h-4 w-4 animate-spin" /> : enabled ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              {enabled ? "Pause sync" : "Start sync"}
            </Button>
            {enabled && (
              <Button className={primaryButton} onClick={() => act("sync", () => sendJson(`${API}/sync`, "POST"), "Sync started.")} disabled={!!busy}>
                {busy === "sync" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                Sync now
              </Button>
            )}
          </div>
        )}
      </div>

      {conn && !enabled && (!access?.ready || !mappingSaved) && (
        <p className={infoNote}>Check the access and save the status mapping below before starting.</p>
      )}

      {conn && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi
            icon={Cloud}
            label="Connection"
            value={conn.error ? "Reconnect" : "Connected"}
            hint={conn.error ? "Needs reconnecting" : conn.environment === "production" ? "Production" : "Sandbox"}
            tone={conn.error ? "red" : "green"}
            valueClass="text-[22px]!"
          />
          <Kpi icon={RefreshCw} label="Sync" value={enabled ? "On" : "Off"} hint={enabled ? "every 5 minutes" : "nothing is sent"} tone={enabled ? "green" : "info"} />
          <Kpi
            icon={Clock}
            label="Last run"
            value={data.lastRun ? clock(data.lastRun.at) : "Never"}
            hint={data.lastRun ? `${shortDay(data.lastRun.at)} · ${titleCase(data.lastRun.status)}` : "no runs yet"}
            tone={data.lastRun && data.lastRun.status !== "SUCCESS" ? KPI_TONE[RUN_TONE[data.lastRun.status] || "grey"] : "info"}
          />
          <Kpi icon={Upload} label="Waiting to send" value={waiting.toLocaleString()} hint={waitingFor || "nothing waiting"} />
        </div>
      )}

      {!conn && connectionPanel}

      {conn && (
        <div className={twoColumns}>
          {!conn.error && (
            <Panel
              icon={ShieldCheck}
              title="What we can read and write"
              hint="Straight from Salesforce, for the connected user."
              aside={
                <Button variant="outline" className={pillButton} onClick={() => checkAccess(data.settings.statusMap || {})} disabled={checking}>
                  {checking && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Check again
                </Button>
              }
            >
              {!access ? (
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              ) : (
                <>
                  {!access.ready && (
                    <p className={`mb-4 ${badNote}`}>This user is missing rights the sync needs (marked below). Give them in Salesforce, then check again.</p>
                  )}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className={tableHead}>
                        <tr>
                          {["Object", "Read", "Create", "Edit", "Delete", "Sync"].map((h) => (
                            <th key={h} scope="col" className="px-1 pb-2.5 font-semibold first:pl-0 last:pr-0 max-lg:tracking-normal lg:px-3">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {access.objects.map((o) => (
                          <tr key={o.name} className="border-t">
                            <td className="py-[13px] pr-1 font-semibold lg:pr-3">{o.label}</td>
                            <td className="px-1 py-[13px] last:pr-0 lg:px-3"><Tick ok={o.read} /></td>
                            <td className="px-1 py-[13px] last:pr-0 lg:px-3"><Tick ok={o.create} /></td>
                            <td className="px-1 py-[13px] last:pr-0 lg:px-3"><Tick ok={o.edit} /></td>
                            <td className="px-1 py-[13px] last:pr-0 lg:px-3"><Tick ok={o.delete} /></td>
                            <td className="px-1 py-[13px] last:pr-0 lg:px-3">
                              {!o.neededBySync ? (
                                <span className="text-[12.5px] text-muted-foreground">Not used</span>
                              ) : o.missing.length ? (
                                <StatusPill tone="red">Needs {o.missing.join(", ")}</StatusPill>
                              ) : (
                                <StatusPill tone="green">Ready</StatusPill>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {access.apiCalls && (
                    <p className="mt-3 text-[13px] text-muted-foreground">
                      API calls left today: {access.apiCalls.remaining.toLocaleString()} of {access.apiCalls.max.toLocaleString()}
                    </p>
                  )}
                </>
              )}
            </Panel>
          )}

          {connectionPanel}

          {!conn.error && access && (
            <Panel
              icon={ArrowLeftRight}
              title="Lead status mapping"
              hint={<>Which Salesforce Lead Status each portal status becomes, and back. A status left on &quot;Don&apos;t sync&quot; never changes the other side.</>}
              aside={
                <Button className={primaryButton} onClick={saveMapping} disabled={!!busy || mappingSaved}>
                  {busy === "map" && <Loader2 className="h-4 w-4 animate-spin" />}
                  {mappingSaved ? "Mapping saved" : "Save mapping"}
                </Button>
              }
            >
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {B2B_LEAD_STATUSES.map((status) => (
                  <div key={status} className="min-w-0 space-y-1.5">
                    <Label className="text-xs font-semibold">{titleCase(status)}</Label>
                    <Select value={statusMap[status] || NONE} onValueChange={(v) => setStatusMap((m) => ({ ...m, [status]: v === NONE ? null : v }))}>
                      <SelectTrigger className="h-10! w-full rounded-xl bg-card px-2.5 text-[13px] *:data-[slot=select-value]:block *:data-[slot=select-value]:truncate" aria-label={`Salesforce status for ${titleCase(status)}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE}>Don&apos;t sync</SelectItem>
                        {access.leadStatuses.map((s) => (
                          <SelectItem key={s.value} value={s.value}>
                            {s.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>
            </Panel>
          )}

          <div className={`grid min-w-0 ${!conn.error && !access ? "xl:col-span-2" : ""}`}>
            <Panel
              icon={History}
              title="Sync history"
              hint="Salesforce changes come in first, then portal changes go up."
              aside={
                enabled && (
                  <Button variant="outline" className={pillButton} onClick={resync} disabled={!!busy}>
                    {busy === "resync" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Resync everything
                  </Button>
                )
              }
            >
              {data.lastRun && (
                <div className={`mb-2 wrap-break-word ${data.lastRun.errors.length > 0 ? badNote : infoNote}`}>
                  <p><span className="font-semibold">Last run:</span> {data.lastRun.message}</p>
                  {data.lastRun.errors.length > 0 && (
                    <ul className="mt-1.5 list-disc space-y-1 pl-5">
                      {data.lastRun.errors.map((e, i) => (
                        <li key={i}>{e}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {data.logs.length > 0 ? (
                <div className="max-h-[250px] divide-y divide-border overflow-y-auto pr-2 dark:[color-scheme:dark]">
                  {data.logs.map((l) => (
                    <div key={l.id} className="flex items-center gap-3.5 py-3.5">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold">{when(l.createdAt)}</p>
                        {l.message && <p className="mt-0.5 wrap-break-word text-[12.5px] text-muted-foreground">{l.message}</p>}
                      </div>
                      <StatusPill tone={RUN_TONE[l.status] || "grey"}>{titleCase(l.status)}</StatusPill>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="py-2 text-[13px] text-muted-foreground">No sync runs yet.</p>
              )}
            </Panel>
          </div>

          {!conn.error && access && (
            <>
              <Panel
                icon={ListPlus}
                title="Optional AI4Home fields on Lead"
                hint="Add any of these in Salesforce Setup → Object Manager → Lead → Fields, with exactly this API name, and the sync fills them. Without them, the booking link and portal link still go on every meeting."
              >
                <div className="divide-y divide-border">
                  {access.customFields.map((f) => (
                    <div key={f.name} className="flex items-center gap-3.5 py-3 first:pt-0 last:pb-0">
                      <div className="min-w-0 flex-1">
                        <p className="font-mono text-[12.5px] font-semibold break-all">{f.name}</p>
                        <p className="mt-0.5 wrap-break-word text-[12.5px] text-muted-foreground">{f.type} · {f.note}</p>
                      </div>
                      <span className="shrink-0">{f.present ? <StatusPill tone="green">Found</StatusPill> : <StatusPill tone="grey">Not added</StatusPill>}</span>
                    </div>
                  ))}
                </div>
              </Panel>

              <Panel
                icon={Link2}
                title="Each rep&apos;s booking link on their Salesforce user"
                aside={access.userLinkField.present ? <StatusPill tone="green">Found</StatusPill> : <StatusPill tone="grey">Not added</StatusPill>}
              >
                <p className="text-[13px] leading-relaxed text-muted-foreground">
                  Add a URL field with the API name <span className="font-mono break-all text-foreground">{access.userLinkField.name}</span> in Salesforce Setup → Object Manager → User → Fields. This
                  connection then fills it with each team member&apos;s own booking page, matched by email. In any Salesforce email template, use{" "}
                  <span className="font-mono break-all text-foreground">{access.userLinkField.mergeField}</span> and each rep sends their own link.
                </p>
              </Panel>
            </>
          )}
        </div>
      )}
    </div>
  );
}
