"use client";

import { isPlatformUser } from "@/lib/admin-permissions";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Panel, StatusPill, adminCard, chipClass, plainButton, primaryButton } from "@/components/admin/companies/company-info";
import { Check, CheckCircle2, CircleAlert, Loader2, RefreshCw, RotateCcw, TriangleAlert, Waypoints } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { api, errorMessage } from "@/lib/api";

interface HandoffIssue {
  id: string;
  company: { id: string; name: string };
  lead: {
    id: string;
    firstName: string;
    lastName: string;
    email: string | null;
    phone: string | null;
    status: string;
  } | null;
  error: string;
  attempts: number;
  partial: boolean;
  requestedBy: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
}

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

const STEPS = [
  { title: "1. Sale closes", text: "A lead is marked Closed Won." },
  { title: "2. Home and account", text: "The home and homeowner account are created." },
  { title: "3. Welcome email", text: "The homeowner gets a link to sign in." },
];

/** Failed sales-to-warranty hand-offs (Closed Won) across every builder. */
export default function HandoffIssuesPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState<"PENDING" | "RESOLVED">("PENDING");
  const [issues, setIssues] = useState<HandoffIssue[]>([]);
  const [open, setOpen] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const fetchIssues = useCallback(async () => {
    return api.get<{ issues: HandoffIssue[]; open: number }>(`/api/admin/handoff-issues?status=${tab}`);
  }, [tab]);

  // Callers set loading first; state is only set after the fetch resolves.
  const load = useCallback(async () => {
    try {
      const data = await fetchIssues();
      setIssues(data.issues || []);
      setOpen(data.open || 0);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not load issues");
    } finally {
      setLoading(false);
    }
  }, [fetchIssues]);

  useEffect(() => {
    if (!isPlatformUser(user)) return;
    let cancelled = false;
    fetchIssues()
      .then((data) => {
        if (cancelled) return;
        setIssues(data.issues || []);
        setOpen(data.open || 0);
      })
      .catch((e) => !cancelled && toast.error(e instanceof Error ? e.message : "Could not load issues"))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [user, fetchIssues]);

  const act = async (issue: HandoffIssue, action: "retry" | "resolve") => {
    setBusy(issue.id);
    try {
      await api.post(`/api/admin/handoff-issues/${issue.id}/${action}`);
      toast.success(action === "retry" ? "Hand-off completed." : "Marked resolved.");
      await load();
    } catch (e) {
      toast.error(errorMessage(e));
      await load();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-[22px]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[26px] leading-tight font-bold tracking-tight sm:text-[32px]">Hand-off Issues</h1>
          <p className="mt-1 max-w-3xl text-[15px] text-muted-foreground">
            Closed sales that did not fully move to warranty. Fix the cause, then retry, or mark resolved if it was handled another way.
          </p>
        </div>
        <Button
          variant="outline"
          className={plainButton}
          onClick={() => {
            setLoading(true);
            void load();
          }}
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh
        </Button>
      </div>

      <div role="group" aria-label="Status" className="flex flex-wrap gap-2">
        {(["PENDING", "RESOLVED"] as const).map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={tab === t}
            className={chipClass(tab === t)}
            onClick={() => {
              if (t === tab) return;
              setLoading(true);
              setTab(t);
            }}
          >
            {t === "PENDING" ? `Open (${open})` : "Resolved"}
          </button>
        ))}
      </div>

      {loading ? (
        <div className={`${adminCard} flex justify-center py-12`}>
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : issues.length === 0 ? (
        <div className={`${adminCard} px-4 py-12 text-center text-sm text-muted-foreground`}>
          <CheckCircle2 className="mx-auto mb-2 h-6 w-6 text-[#0f8a5f] dark:text-emerald-300" aria-hidden="true" />
          {tab === "PENDING" ? "No open hand-off issues." : "Nothing resolved yet."}
        </div>
      ) : (
        issues.map((issue) => {
          const pending = issue.status === "PENDING";
          return (
            <article key={issue.id} className={`${adminCard} p-4 sm:p-[22px]`}>
              <div className="flex flex-wrap items-start gap-3">
                <span
                  className={`flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl ${
                    pending
                      ? "bg-[#fdecea] text-[#b42318] dark:bg-rose-950/40 dark:text-rose-300"
                      : "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300"
                  }`}
                >
                  {pending ? <TriangleAlert className="h-[18px] w-[18px]" aria-hidden="true" /> : <Check className="h-[18px] w-[18px]" aria-hidden="true" />}
                </span>
                <div className="min-w-0 flex-1 basis-52">
                  <h2 className="text-base leading-snug font-bold wrap-break-word">
                    {issue.lead ? `${issue.lead.firstName} ${issue.lead.lastName}` : "Deleted lead"}
                    <span className="text-sm font-normal text-muted-foreground"> · {issue.company.name}</span>
                  </h2>
                  {issue.lead && (
                    <p className="mt-0.5 text-[12.5px] wrap-break-word text-muted-foreground">
                      {issue.lead.email || "No email"} · {issue.lead.phone || "No phone"} · Lead status:{" "}
                      {issue.lead.status}
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <StatusPill tone={pending ? "red" : "grey"}>{issue.partial ? "Welcome email failed" : "Hand-off failed"}</StatusPill>
                    <span className="inline-flex items-center rounded-full bg-[#eef3f6] px-2.5 py-[3px] text-[11.5px] font-semibold text-[#3d5468] dark:bg-white/10 dark:text-slate-300">
                      {issue.attempts} attempt{issue.attempts === 1 ? "" : "s"}
                    </span>
                  </div>
                </div>
                {pending && (
                  <div className="flex w-full flex-wrap gap-2 lg:w-auto">
                    <Button className={`${primaryButton} max-sm:w-full`} disabled={busy === issue.id || !issue.lead} onClick={() => act(issue, "retry")}>
                      {busy === issue.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
                      {issue.partial ? "Resend welcome email" : "Retry hand-off"}
                    </Button>
                    <Button variant="outline" className={`${plainButton} max-sm:w-full`} disabled={busy === issue.id} onClick={() => act(issue, "resolve")}>
                      <Check className="h-4 w-4" /> Mark resolved
                    </Button>
                  </div>
                )}
              </div>
              <div
                className={`mt-3.5 flex items-start gap-2.5 rounded-[14px] px-3.5 py-3 text-[13.5px] leading-normal ${
                  pending ? "bg-[#fdecea] text-[#8d1c13] dark:bg-rose-950/40 dark:text-rose-200" : "bg-[#eef3f6] text-[#3d5468] dark:bg-white/5 dark:text-slate-300"
                }`}
              >
                <CircleAlert className="mt-px h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                <p className="min-w-0 wrap-anywhere">{issue.error}</p>
              </div>
              <p className="mt-2.5 text-[12.5px] wrap-break-word text-muted-foreground">
                First failed {when(issue.createdAt)} · last {when(issue.updatedAt)}
                {issue.requestedBy && ` · by ${issue.requestedBy}`}
                {issue.resolvedAt && ` · resolved ${when(issue.resolvedAt)}`}
              </p>
            </article>
          );
        })
      )}

      <Panel icon={Waypoints} title="How a hand-off works">
        <ol className="grid gap-3 sm:gap-[22px] lg:grid-cols-3">
          {STEPS.map((step) => (
            <li key={step.title} className="min-w-0 rounded-[14px] border bg-[#f7fbfd] p-3.5 dark:bg-white/5">
              <p className="text-sm font-semibold">{step.title}</p>
              <p className="mt-1 text-[13px] text-muted-foreground">{step.text}</p>
            </li>
          ))}
        </ol>
      </Panel>
    </div>
  );
}
