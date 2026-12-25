"use client";

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/api";
import { Panel, day, money } from "./company-info";
import { formatCredits } from "@/lib/utils";

export type LimitKey = "teamSeats" | "kbDocuments" | "nurturedLeads" | "communities" | "homes" | "activeLeads" | "campaigns" | "csvImportRows" | "emailsPerDay" | "smsSegmentsPerDay" | "aiCallsPerDay";
export type LimitMap = Partial<Record<LimitKey, number | null>>;
interface BillingState {
  plan: string;
  planName: string;
  plans: { id: string; name: string }[];
  status: string | null;
  stripeLive: boolean;
  interval: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  trialEndsAt: string | null;
  lockedReason: "trial_ended" | "credits_used" | null;
  emailPause: { reason: string; at: string } | null;
  balanceMicros: number;
  budgetMicros: number;
  setupFee: { cents: number | null; paidAt: string | null };
  month: { costMicros: number; chargedMicros: number };
  ledger: { id: string; kind: string; amountMicros: number; createdAt: string; reason: string | null; by: string | null }[];
  planLimits: Record<LimitKey, number | null>;
  limitOverrides: LimitMap;
  /** Counted limits only; daily and CSV limits have no running count. */
  usage: Partial<Record<LimitKey, number>>;
}
type Editing = "trial" | "credits" | "plan" | "fee" | "limits";

const LEDGER_LABEL: Record<string, string> = {
  admin_adjustment: "Changed by AI4Home",
  monthly_reset: "Monthly credits",
  top_up: "Bought credits",
  refund: "Refund",
};
export const LIMITS: { key: LimitKey; label: string; short: string }[] = [
  { key: "teamSeats", label: "Team members", short: "Team" },
  { key: "kbDocuments", label: "Knowledge base documents", short: "documents" },
  { key: "nurturedLeads", label: "Leads in automatic nurture", short: "nurtured leads" },
  { key: "communities", label: "Communities", short: "communities" },
  { key: "homes", label: "Homes", short: "homes" },
  { key: "activeLeads", label: "Active leads", short: "active leads" },
  { key: "campaigns", label: "Active campaigns", short: "campaigns" },
  { key: "csvImportRows", label: "Rows per CSV import", short: "CSV rows" },
  { key: "emailsPerDay", label: "Marketing emails per day", short: "emails a day" },
  { key: "smsSegmentsPerDay", label: "Marketing text segments per day", short: "texts a day" },
  { key: "aiCallsPerDay", label: "AI replies per day", short: "AI replies a day" },
];
const signed = (micros: number) => `${micros > 0 ? "+" : ""}${formatCredits(micros)}`;
const SELECT = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring";
const PRIMARY = "bg-[#0F3B3D] text-white hover:bg-[#0F3B3D]/90";

function Stat({ label, value, hint, tone }: { label: string; value: string; hint: string; tone?: string }) {
  return (
    <div>
      <p className="text-[13px] text-muted-foreground">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${tone || ""}`}>{value}</p>
      <p className="mt-0.5 text-[13px] text-muted-foreground">{hint}</p>
    </div>
  );
}

function Row({ title, hint, warn, action }: { title: string; hint: string; warn?: boolean; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-border py-4 first:border-t-0">
      <div className="min-w-0 flex-1 basis-64">
        <p className="text-[15px] font-medium">{title}</p>
        <p className={`mt-0.5 wrap-break-word text-[13px] ${warn ? "text-rose-700 dark:text-rose-400" : "text-muted-foreground"}`}>{hint}</p>
      </div>
      {action}
    </div>
  );
}

/** The Billing tab: money at a glance, then one row per thing the Super Admin can change. */
export function CompanyBilling({ companyId, canManage, onChanged }: { companyId: string; canManage: boolean; onChanged: () => void }) {
  const [state, setState] = useState<BillingState | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const url = `/api/admin/companies/${companyId}`;

  const load = useCallback(async () => {
    try {
      setState(await api.get<BillingState>(`${url}/billing`));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }, [url]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load
    load();
  }, [load]);

  if (!state) return <div className="space-y-5"><Skeleton className="h-32 rounded-[14px]" /><Skeleton className="h-80 rounded-[14px]" /></div>;

  const month = new Date().toLocaleDateString("en-US", { month: "long" });
  const last = state.ledger[0];
  const edit = (what: Editing, label: string, primary = false) =>
    canManage && (
      <Button variant={primary ? "default" : "outline"} className={`h-10 px-4 ${primary ? PRIMARY : ""}`} onClick={() => setEditing(what)}>
        {label}
      </Button>
    );

  const trialRow = () => {
    if (state.plan !== "trial" || state.stripeLive) return null;
    if (!state.trialEndsAt) return <Row title="Free trial, no end date" hint="It never locks, so there is nothing to extend." />;
    const ended = state.lockedReason === "trial_ended";
    return (
      <Row
        title={`Free trial, ${ended ? "ended" : "ends"} ${day(state.trialEndsAt)}`}
        warn={!!state.lockedReason}
        hint={
          ended
            ? "Read-only now, until the trial is extended or they pick a plan."
            : state.lockedReason === "credits_used"
              ? "Read-only now: the trial credits are used up. Add credits to unlock it."
              : "Read-only after that, until they pick a plan."
        }
        action={edit("trial", "Extend trial", state.lockedReason !== "credits_used")}
      />
    );
  };

  const planHint = () => {
    if (!state.stripeLive) return "Not paying through Stripe.";
    const how = `Paid ${state.interval === "year" ? "yearly" : "monthly"} through Stripe`;
    if (state.status === "past_due") return `${how}. The last card payment failed and Stripe is retrying it.`;
    if (!state.currentPeriodEnd) return `${how}.`;
    return state.cancelAtPeriodEnd ? `${how}. Cancelled, ends ${day(state.currentPeriodEnd)}.` : `${how}, renews ${day(state.currentPeriodEnd)}.`;
  };

  const feeHint = state.setupFee.paidAt
    ? `Paid ${day(state.setupFee.paidAt)}.`
    : state.setupFee.cents
      ? "Charged once when they subscribe to Premium."
      : "None. If set, it is charged once when they subscribe to Premium.";

  const limitHint = LIMITS.map(({ key, short }) => {
    const limit = Object.hasOwn(state.limitOverrides, key) ? state.limitOverrides[key] : state.planLimits[key];
    const max = limit === null || limit === undefined ? "unlimited" : limit.toLocaleString();
    const used = state.usage[key];
    return used === undefined ? `${short} ${max}` : `${short} ${used.toLocaleString()} of ${max}`;
  }).join(", ");
  const ownLimits = Object.keys(state.limitOverrides).length > 0;

  return (
    <div className="space-y-5">
      <Panel>
        <div className="grid gap-6 sm:grid-cols-3">
          <Stat label="Credits left" value={formatCredits(state.balanceMicros)} hint={`of ${formatCredits(state.budgetMicros)}`} tone={state.balanceMicros <= 0 ? "text-rose-700 dark:text-rose-400" : ""} />
          <Stat label={`Used in ${month}`} value={formatCredits(state.month.chargedMicros)} hint="email, texts and AI" />
          <Stat label={`Our cost in ${month}`} value={money(state.month.costMicros)} hint="real cost of AI, email and texts; profit is on Finance" />
        </div>
      </Panel>

      <section className="rounded-[14px] border border-border bg-card px-6 py-2">
        {state.emailPause && (
          <Row
            title="Marketing email paused by the spam guard"
            hint={`${state.emailPause.reason}, on ${day(state.emailPause.at)}. Nurture, announcement and automation emails are held.`}
            warn
            action={canManage && (
              <Button variant="outline" className="h-10 px-4" onClick={async () => {
                try { setState(await api.delete<BillingState>(`${url}/email-pause`)); toast.success("Email resumed."); } catch (e) { toast.error(errorMessage(e)); }
              }}>Resume email</Button>
            )}
          />
        )}
        {trialRow()}
        <Row title="Credits" hint={last ? `Last change: ${signed(last.amountMicros)} on ${day(last.createdAt)}` : "No changes yet."} action={edit("credits", "Add or remove")} />
        <Row title={`Plan: ${state.planName}`} hint={planHint()} warn={state.status === "past_due"} action={edit("plan", "Change plan")} />
        <Row
          title={state.setupFee.cents ? `Premium setup fee: ${money(state.setupFee.cents * 10_000)}` : "Premium setup fee"}
          hint={feeHint}
          action={!state.setupFee.paidAt && edit("fee", state.setupFee.cents ? "Change fee" : "Set fee")}
        />
        <Row title={ownLimits ? "Limits, set for this company" : "Limits, from the plan"} hint={limitHint} action={edit("limits", ownLimits ? "Change limits" : "Set own limits")} />
      </section>

      {state.ledger.length > 0 && (
        <Panel title="Credit changes" hint="Added, bought, renewed and refunded. Daily usage is not listed.">
          <ul className="divide-y divide-border">
            {state.ledger.map((e) => (
              <li key={e.id} className="flex items-start justify-between gap-4 py-3 text-sm first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p>{LEDGER_LABEL[e.kind] || e.kind.replaceAll("_", " ")}</p>
                  <p className="mt-0.5 wrap-break-word text-[13px] text-muted-foreground">{[day(e.createdAt), e.reason, e.by].filter(Boolean).join(" · ")}</p>
                </div>
                <span className="shrink-0 font-medium tabular-nums">{signed(e.amountMicros)}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="sm:max-w-md">
          {editing && (
            <EditForm
              key={editing}
              what={editing}
              state={state}
              url={url}
              onCancel={() => setEditing(null)}
              onSaved={async () => {
                setEditing(null);
                await load();
                onChanged();
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

const TITLES: Record<Editing, [string, string]> = {
  trial: ["Extend trial", "Days are added to the end date, or to today if the trial has already ended."],
  credits: ["Add or remove credits", "Added credits stay after the monthly renewal. The reason is kept in the history."],
  plan: ["Change plan", "Applies at once. Feature switches and limits set for this company are kept."],
  fee: ["Premium setup fee", "Charged once when the builder subscribes to Premium. $500 to $1,500, or empty for none."],
  limits: ["Limits for this company", "Leave empty to use the plan's limit. A lower limit removes nothing; it only stops new additions."],
};

function EditForm({ what, state, url, onCancel, onSaved }: {
  what: Editing;
  state: BillingState;
  url: string;
  onCancel: () => void;
  onSaved: () => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const [days, setDays] = useState("7");
  const [direction, setDirection] = useState<"add" | "remove">("add");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [plan, setPlan] = useState(state.plan);
  const [fee, setFee] = useState(state.setupFee.cents ? String(state.setupFee.cents / 100) : "");
  const [limits, setLimits] = useState<LimitMap>(state.limitOverrides);

  const setLimit = (key: LimitKey, value: number | null | undefined) => {
    const next = { ...limits };
    if (value === undefined) delete next[key];
    else next[key] = value;
    setLimits(next);
  };

  const requests: Record<Editing, { ready: boolean; label: string; done: string; send: () => Promise<unknown> }> = {
    trial: { ready: days !== "", label: "Extend trial", done: "Trial extended.", send: () => api.post(`${url}/trial`, { days: Number(days) }) },
    credits: {
      ready: Number(amount) > 0 && reason.trim().length >= 5,
      label: direction === "add" ? "Add credits" : "Remove credits",
      done: direction === "add" ? "Credits added." : "Credits removed.",
      send: () => api.post(`${url}/credits`, { credits: direction === "add" ? Number(amount) : -Number(amount), reason: reason.trim() }),
    },
    plan: {
      ready: plan !== state.plan,
      label: state.stripeLive ? "Change plan anyway" : "Change plan",
      done: "Plan changed.",
      send: () => api.patch(`${url}/plan`, { plan, confirm: true }),
    },
    fee: { ready: true, label: "Save fee", done: "Setup fee saved.", send: () => api.patch(`${url}/setup-fee`, { dollars: fee.trim() === "" ? null : Number(fee) }) },
    limits: { ready: true, label: "Save limits", done: "Limits saved.", send: () => api.put(`${url}/limits`, { limits }) },
  };
  const request = requests[what];
  const [title, description] = TITLES[what];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await request.send();
      toast.success(request.done);
      await onSaved();
    } catch (e) {
      toast.error(errorMessage(e));
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>

      {what === "trial" && (
        <div className="space-y-1.5">
          <Label htmlFor="trial-days">Days to add</Label>
          <Input id="trial-days" type="number" required min={1} max={90} step={1} value={days} onChange={(e) => setDays(e.target.value)} />
        </div>
      )}

      {what === "credits" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="credit-direction">Change</Label>
              <select id="credit-direction" className={SELECT} value={direction} onChange={(e) => setDirection(e.target.value as "add" | "remove")}>
                <option value="add">Add</option>
                <option value="remove">Remove</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="credit-amount">Credits</Label>
              <Input id="credit-amount" className="h-10" type="number" required min={1} max={10000000} step={1} value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="credit-reason">Reason</Label>
            <Input id="credit-reason" className="h-10" required minLength={5} maxLength={500} placeholder="Why is this changing?" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          {direction === "remove" && (
            <p className="text-sm text-rose-700 dark:text-rose-400">They have {formatCredits(state.balanceMicros)}. At zero, AI replies, emails and texts stop until credits are added.</p>
          )}
        </div>
      )}

      {what === "plan" && (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="plan-select">Plan</Label>
            <select id="plan-select" className={SELECT} value={plan} onChange={(e) => setPlan(e.target.value)}>
              {state.plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          {state.stripeLive ? (
            <p className="text-sm text-rose-700 dark:text-rose-400">
              This company pays through Stripe. Stripe keeps charging the old price, and its next update puts the old plan back. To move them for good, change the subscription in Stripe or ask them to switch from their Billing page.
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">No card is charged. Enterprise: set the plan here and bill by Stripe invoice.</p>
          )}
        </div>
      )}

      {what === "fee" && (
        <div className="space-y-1.5">
          <Label htmlFor="setup-fee">Setup fee (USD)</Label>
          <Input id="setup-fee" type="number" min={500} max={1500} step={1} placeholder="No setup fee" value={fee} onChange={(e) => setFee(e.target.value)} />
        </div>
      )}

      {what === "limits" && (
        <div className="space-y-4">
          {LIMITS.map(({ key, label }) => {
            const value = limits[key];
            const planLimit = state.planLimits[key];
            return (
              <div key={key} className="space-y-1.5">
                <Label htmlFor={`limit-${key}`}>{label}</Label>
                <div className="flex items-center gap-4">
                  <Input
                    id={`limit-${key}`}
                    type="number"
                    min={0}
                    max={1000000}
                    step={1}
                    placeholder={planLimit === null ? "Plan: unlimited" : `Plan: ${planLimit.toLocaleString()}`}
                    disabled={value === null}
                    value={value ?? ""}
                    onChange={(e) => setLimit(key, e.target.value === "" ? undefined : Number(e.target.value))}
                  />
                  <label className="flex shrink-0 items-center gap-2 text-sm">
                    <Checkbox checked={value === null} onCheckedChange={(on) => setLimit(key, on === true ? null : undefined)} />
                    Unlimited
                  </label>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" disabled={saving} onClick={onCancel}>Cancel</Button>
        <Button type="submit" className={`gap-2 ${PRIMARY}`} disabled={saving || !request.ready}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} {request.label}
        </Button>
      </DialogFooter>
    </form>
  );
}
