"use client";

import { useEffect, useState } from "react";
import { BadgeCheck, ChartColumn, Check, Coins, Download, Gauge, Loader2, Receipt, RefreshCcw } from "lucide-react";
import PortalLayout from "@/components/layout/PortalLayout";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/contexts/AuthContext";
import { api, errorMessage } from "@/lib/api";
import { cn, formatCredits as credits } from "@/lib/utils";
import { creditsPerMonth, type Limits } from "@/lib/recommend-plan";
import { EnterpriseRequestDialog } from "@/components/pricing/EnterpriseRequestDialog";

type Interval = "month" | "year";
type PlanInfo = {
  plan: string;
  name: string;
  /** This company's limits: the plan's, with any set by AI4Home on top. */
  limits: Limits;
  usage: Record<(typeof LIMIT_ROWS)[number][0], number>;
  plans: { id: string; name: string; limits: Limits; initialCreditsMicros: number }[];
};
type Subscription = {
  plan: string; planName: string; status: string | null; interval: Interval | null;
  currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean; live: boolean; hasCustomer: boolean;
  setupFeeCents: number | null; configured: boolean; canManage: boolean;
  packs: { dollars: number; micros: number }[];
  prices: { id: string; name: string; monthlyCents: number | null; yearlyCents: number | null; selfServe: boolean }[];
  /** Marketing emails, SMS segments and AI replies used today (UTC) against the daily limit. */
  today: { channel: string; used: number; max: number | null }[];
  expiring: { kind: string; micros: number; expiresAt: string }[];
};
type Invoice = { id: string; number: string | null; date: string; amountCents: number; status: string; pdf: string | null; url: string | null };
type CreditSummary = { balance: number; canBuy: boolean; usage: { day: string; channel: string; micros: number }[] };

const STATUS: Record<string, string> = {
  active: "Active", trialing: "Active", past_due: "Payment overdue", canceled: "Cancelled", unpaid: "Unpaid",
  incomplete: "Waiting for payment", incomplete_expired: "Payment not completed", paused: "Paused",
};
const LIMIT_ROWS = [["teamSeats", "Team members"], ["kbDocuments", "Knowledge base documents"], ["nurturedLeads", "Leads in automatic nurture"], ["homes", "Homes"], ["activeLeads", "Active leads"], ["campaigns", "Active campaigns"]] as const;
const TODAY_LABEL: Record<string, string> = { EMAIL: "Marketing emails today", SMS: "Marketing texts today", AI: "AI replies today" };

// Design (Sales Hub 15). Display only.
const designCard = "rounded-[20px] border bg-card shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]";
const iconTile = "flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]";
const iconTileOk = "flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-500/15 dark:text-emerald-300";
const pillBase = "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-[3px] text-[11.5px] font-semibold whitespace-nowrap";
const pillInfo = "bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]";
const pillOk = "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-500/15 dark:text-emerald-300";
const pillWarn = "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-500/15 dark:text-amber-300";
const pillBad = "bg-[#fdecea] text-[#b42318] dark:bg-red-500/15 dark:text-red-300";
const th = "px-3 pt-4 pb-2.5 text-[10.5px] font-semibold tracking-[0.1em] whitespace-nowrap text-[#7890a3] uppercase";
const cardTitle = "text-[15px] font-semibold text-foreground";
const cardSub = "mt-0.5 text-[12.5px] text-[#7890a3]";
const gradientBtn = "border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95";
const softBtn = "rounded-full border-[#d5e2ea] bg-card text-[#0e2438] hover:bg-[#f7fbfd] dark:border-white/10 dark:text-foreground dark:hover:bg-white/5";
const barTrack = "h-1.5 rounded-full bg-[#e4eef3] dark:bg-white/10";
const barFill = "h-full rounded-full bg-gradient-to-r from-[#00729e] to-[#00b4d8]";

function Meter({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const pct = limit === null ? 0 : limit === 0 ? 100 : Math.min(100, (used / limit) * 100);
  return (
    <div className="rounded-[14px] border bg-[#f7fbfd] p-3.5 dark:bg-white/3">
      <div className="text-[12px] text-[#7890a3]">{label}</div>
      <div className="mt-1 text-[15px] font-semibold tabular-nums text-foreground">{used.toLocaleString()} / {limit === null ? "Unlimited" : limit.toLocaleString()}</div>
      <div className={cn("mt-2", barTrack)}><div className={cn("h-full rounded-full", pct >= 100 ? "bg-[#b42318]" : "bg-gradient-to-r from-[#00729e] to-[#00b4d8]")} style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

const usd = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const count = (value: number | null) => (value === null ? "Unlimited" : value.toLocaleString());
const date = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const channelName = (channel: string) => channel.charAt(0).toUpperCase() + channel.slice(1).toLowerCase();

type Recharge = { on: boolean; pack: number; belowCredits: number; thresholds: number[]; lastError?: string | null };

/** On/off for buying a pack with the saved card when credits run low. */
function AutoRecharge({ packs }: { packs: { dollars: number; micros: number }[] }) {
  const [value, setValue] = useState<Recharge>();
  const [error, setError] = useState("");
  useEffect(() => { api.get<Recharge>("/api/credits/auto-recharge").then(setValue).catch((e) => setError(errorMessage(e))); }, []);
  if (!value) return error ? <p className="text-xs text-destructive">{error}</p> : null;
  const save = (next: Partial<Recharge>) => {
    const body = { on: value.on, pack: value.pack, belowCredits: value.belowCredits, ...next };
    setValue({ ...value, ...next }); setError("");
    api.put<Recharge>("/api/credits/auto-recharge", body).then(setValue).catch((e) => { setError(errorMessage(e)); setValue(value); });
  };
  const select = "h-9 rounded-xl border border-input bg-background px-2 text-sm";
  return (
    <div className="space-y-3 text-sm">
      <label className="flex cursor-pointer items-center justify-between gap-3 font-medium text-[#3d5468] dark:text-muted-foreground">
        Top up automatically
        <input type="checkbox" className="peer sr-only" checked={value.on} onChange={(e) => save({ on: e.target.checked })} />
        <span aria-hidden="true" className="relative h-6 w-11 shrink-0 rounded-full bg-[#d5e2ea] transition-colors peer-checked:bg-[#00b4d8] peer-focus-visible:ring-2 peer-focus-visible:ring-[#00b4d8]/40 after:absolute after:top-0.5 after:left-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:after:translate-x-5 dark:bg-white/15" />
      </label>
      <p className="flex flex-wrap items-center gap-1.5 text-[#7890a3]">
        When credits drop below
        <select aria-label="Top up below" className={select} value={value.belowCredits} onChange={(e) => save({ belowCredits: Number(e.target.value) })}>
          {value.thresholds.map((t) => <option key={t} value={t}>{t.toLocaleString("en-US")}</option>)}
        </select>
        buy
        <select aria-label="Pack to buy" className={select} value={value.pack} onChange={(e) => save({ pack: Number(e.target.value) })}>
          {packs.map((p) => <option key={p.dollars} value={p.dollars}>${p.dollars} · {credits(p.micros)}</option>)}
        </select>
        with your saved card.
      </p>
      {value.lastError && !value.on && <p className="text-xs text-destructive">Turned off: {value.lastError}</p>}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

export default function BillingPage({ workspace }: { workspace: "sales" | "warranty" }) {
  const { user } = useAuth();
  const [contact, setContact] = useState(false);
  const [plan, setPlan] = useState<PlanInfo>();
  const [sub, setSub] = useState<Subscription>();
  const [wallet, setWallet] = useState<CreditSummary>();
  const [invoices, setInvoices] = useState<Invoice[]>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [period, setPeriod] = useState<Interval>("month");

  useEffect(() => {
    let active = true;
    const fail = (e: unknown) => { if (active) setError(errorMessage(e)); };
    const params = new URLSearchParams(window.location.search);
    const done = params.get("checkout") === "success" ? "Payment received. Your plan and credits update within a minute."
      : params.get("billing") === "changed" ? "Plan changed. This page updates within a minute; refresh to see it."
      : params.get("billing") === "cancelled" ? "Plan cancelled. It keeps working until the end of the paid period."
      : "";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of the Stripe return
    if (done) setNotice(done);
    api.get<PlanInfo>("/api/company/plan").then((v) => active && setPlan(v)).catch(fail);
    api.get<Subscription>("/api/billing").then((v) => {
      if (!active) return;
      setSub(v);
      if (v.canManage) api.get<{ invoices: Invoice[] }>("/api/billing/invoices").then((r) => active && setInvoices(r.invoices)).catch(fail);
    }).catch(fail);
    const refresh = () => api.get<CreditSummary>("/api/credits").then((v) => active && setWallet(v)).catch(fail);
    void refresh();
    const timer = setInterval(refresh, 30_000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  async function go(key: string, path: string, body: object) {
    setBusy(key); setError("");
    try {
      const { url } = await api.post<{ url: string }>(path, { ...body, workspace });
      window.location.assign(url);
    } catch (e) {
      setError(errorMessage(e)); setBusy("");
    }
  }

  const current = plan?.plans.find((p) => p.id === plan.plan);
  const canBuy = !!sub?.canManage && !!sub.configured;
  // A failed payment is settled, and a cancelled plan kept, in Manage billing first.
  const canSwitch = canBuy && !!sub?.live && sub.status !== "past_due" && !sub.cancelAtPeriodEnd && sub.plan !== "enterprise";
  const rank = (id: string) => sub?.prices.findIndex((p) => p.id === id) ?? -1;
  const trialEnds = user?.access?.inTrial && user.access.trialEndsAt;
  const byChannel = Object.entries(
    (wallet?.usage ?? []).reduce<Record<string, number>>((acc, row) => ({ ...acc, [row.channel]: (acc[row.channel] ?? 0) + row.micros }), {}),
  ).sort((a, b) => b[1] - a[1]);
  const usedTotal = byChannel.reduce((sum, [, micros]) => sum + micros, 0);
  // Display only: the same usage rows grouped by day for the bar chart.
  const byDay = Object.entries(
    (wallet?.usage ?? []).reduce<Record<string, number>>((acc, row) => ({ ...acc, [row.day]: (acc[row.day] ?? 0) + row.micros }), {}),
  ).sort((a, b) => a[0].localeCompare(b[0]));
  const dayMax = byDay.reduce((max, [, micros]) => Math.max(max, micros), 0);
  const monthly = current ? creditsPerMonth(current.limits, sub?.interval === "year") : 0;

  // Billing is the company admin's. Staff reach here only from an old link or a locked menu item.
  if (user && user.role !== "admin") {
    return (
      <PortalLayout workspace={workspace}>
        <div className="mx-auto max-w-xl p-4 sm:p-6">
          <div className={cn(designCard, "p-6")}>
            <h1 className="text-[22px] font-bold tracking-tight text-foreground">Billing</h1>
            <p className="mt-2 text-[14px] text-[#3d5468] dark:text-muted-foreground">
              Your company admin manages the plan, payments and credits. Ask them if you need a feature that is locked.
            </p>
          </div>
        </div>
      </PortalLayout>
    );
  }

  return (
    <PortalLayout workspace={workspace}>
      <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
        <div>
          <h1 className="text-[28px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">Billing</h1>
          <p className="mt-1.5 max-w-160 text-[15px] text-[#3d5468] dark:text-muted-foreground">One plan covers both Sales and Warranty. Emails, text messages and AI replies use credits.</p>
        </div>

        {notice && <p role="status" className="rounded-[14px] bg-[#e6f6ef] px-4 py-3 text-sm text-[#0f8a5f] dark:bg-emerald-500/10 dark:text-emerald-300">{notice}</p>}
        {error && <p role="alert" className="rounded-[14px] bg-[#fdecea] px-4 py-3 text-sm text-[#b42318] dark:bg-red-500/10 dark:text-red-300">{error}</p>}

        {/* Overview */}
        <div className="grid gap-4 md:grid-cols-3">
          <section className={cn(designCard, "flex h-full flex-col gap-3 p-5")}>
            <div className="flex items-center gap-3"><span className={iconTile}><BadgeCheck className="h-[18px] w-[18px]" /></span><h2 className={cardTitle}>Current plan</h2></div>
            {!sub || !plan ? <Skeleton className="h-8 w-32" /> : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[24px] font-bold tracking-tight text-foreground">{plan.name}</span>
                  {sub.status && <span className={cn(pillBase, sub.live && sub.status !== "past_due" ? pillOk : pillBad)}>{STATUS[sub.status] ?? sub.status}</span>}
                </div>
                <p className="text-[13px] text-[#7890a3]">
                  {sub.live && sub.currentPeriodEnd
                    ? `Billed ${sub.interval === "year" ? "yearly" : "monthly"} · ${sub.cancelAtPeriodEnd ? "Ends" : "Renews"} ${date(sub.currentPeriodEnd)}`
                    : trialEnds ? `Free trial ends ${date(trialEnds)}` : "No paid subscription"}
                </p>
                {sub.status === "past_due" && <p className="rounded-[14px] bg-[#fdecea] px-3 py-2 text-[13px] text-[#b42318] dark:bg-red-500/10 dark:text-red-300">{sub.plan === "enterprise" ? "An invoice is overdue. Pay it from Invoices below." : "Update your card in Manage billing."}</p>}
                {canBuy && sub.hasCustomer && sub.plan !== "enterprise" && (
                  <div className="mt-auto flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" className={softBtn} disabled={!!busy} onClick={() => go("portal", "/api/billing/portal", {})}>
                      {busy === "portal" && <Loader2 className="h-4 w-4 animate-spin" />} Manage billing
                    </Button>
                    {sub.live && !sub.cancelAtPeriodEnd && sub.plan !== "enterprise" && (
                      <Button variant="ghost" size="sm" className="rounded-full text-[#b42318] hover:bg-[#fdecea] hover:text-[#b42318] dark:text-red-300 dark:hover:bg-red-500/10" disabled={!!busy} onClick={() => go("cancel", "/api/billing/portal", { action: "cancel" })}>
                        {busy === "cancel" && <Loader2 className="h-4 w-4 animate-spin" />} Cancel plan
                      </Button>
                    )}
                  </div>
                )}
              </>
            )}
          </section>

          <section className={cn(designCard, "flex h-full flex-col gap-3 p-5")}>
            <div className="flex items-center gap-3"><span className={iconTileOk}><Coins className="h-[18px] w-[18px]" /></span><h2 className={cardTitle}>Credit balance</h2></div>
            {!wallet || !current ? <Skeleton className="h-8 w-28" /> : (
              <>
                <span className={cn("text-[24px] font-bold tracking-tight tabular-nums text-foreground", wallet.balance <= 0 && "text-[#b42318]")}>{credits(wallet.balance)}</span>
                {!!current.limits.monthlyCreditsMicros && monthly > 0 && (
                  <div className={barTrack}><div className={barFill} style={{ width: `${Math.max(0, Math.min(100, (wallet.balance / monthly) * 100))}%` }} /></div>
                )}
                <p className="text-[13px] text-[#7890a3]">
                  {current.limits.monthlyCreditsMicros ? `${credits(creditsPerMonth(current.limits, sub?.interval === "year"))} added each month` : "Trial credits are given once"}
                </p>
                {!!sub?.expiring.length && (
                  <ul className="space-y-0.5 text-[13px]">
                    {sub.expiring.slice(0, 3).map((g) => (
                      <li key={`${g.kind}-${g.expiresAt}`} className="flex justify-between gap-3">
                        <span className="text-[#3d5468] dark:text-muted-foreground">{credits(g.micros)} {g.kind === "pack" ? "bought" : g.kind}</span>
                        <span className="tabular-nums text-[#7890a3]">expire {date(g.expiresAt)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {wallet.canBuy && (
                  <div className="mt-auto flex flex-wrap gap-2">
                    {sub?.packs.map(({ dollars: pack, micros }) => (
                      <Button key={pack} size="sm" variant="outline" className={softBtn} disabled={!!busy} onClick={() => go(`pack${pack}`, "/api/credits/checkout", { pack })}>
                        {busy === `pack${pack}` && <Loader2 className="h-4 w-4 animate-spin" />} ${pack} · {credits(micros)}
                      </Button>
                    ))}
                  </div>
                )}
              </>
            )}
          </section>

          {wallet?.canBuy && sub && (
            <section className={cn(designCard, "flex h-full flex-col gap-3 p-5")}>
              <div className="flex items-center gap-3"><span className={iconTile}><RefreshCcw className="h-[18px] w-[18px]" /></span><h2 className={cardTitle}>Top up automatically</h2></div>
              <AutoRecharge packs={sub.packs} />
            </section>
          )}
        </div>

        {/* Plan limits */}
        <section className={cn(designCard, "p-5")}>
          <div className="mb-4 flex items-start gap-3">
            <span className={iconTile}><Gauge className="h-[18px] w-[18px]" /></span>
            <div>
              <h2 className={cardTitle}>Plan limits</h2>
              {!!sub?.today.length && <p className={cardSub}>Daily limits reset at midnight UTC. Ticket and booking messages are never held.</p>}
            </div>
          </div>
          {!plan || !current ? <Skeleton className="h-20 w-full" /> : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {LIMIT_ROWS.map(([key, label]) => <Meter key={key} label={label} used={plan.usage[key]} limit={plan.limits[key] ?? null} />)}
              {sub?.today.map((t) => <Meter key={t.channel} label={TODAY_LABEL[t.channel] ?? t.channel} used={t.used} limit={t.max} />)}
            </div>
          )}
        </section>

        {/* Plans */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-[20px] font-bold tracking-tight text-foreground">Plans</h2>
              {sub && !sub.configured && <p className="text-[13px] text-[#7890a3]">Online payment isn&apos;t set up yet. Contact AI for Homebuilders to change your plan.</p>}
              {sub?.configured && !sub.canManage && <p className="text-[13px] text-[#7890a3]">A company admin can change the plan.</p>}
              {sub?.live && canBuy && (
                <p className="text-[13px] text-[#7890a3]">
                  {sub.plan === "enterprise" ? "AI for Homebuilders manages your Enterprise plan. Contact us to change it."
                    : sub.cancelAtPeriodEnd ? "Your plan is cancelled. To keep it, open Manage billing."
                    : sub.status === "past_due" ? "Update your card in Manage billing before changing plans."
                    : "A change starts at once. Stripe shows the exact price before you confirm."}
                </p>
              )}
            </div>
            <div role="group" aria-label="Billing period" className="inline-flex rounded-xl bg-[#e4eef3] p-1 dark:bg-white/10">
              {(["month", "year"] as const).map((value) => (
                <button key={value} type="button" aria-pressed={period === value} onClick={() => setPeriod(value)}
                  className={cn("rounded-[10px] px-3 py-1.5 text-[13px] font-semibold transition-colors", period === value ? "bg-card text-foreground shadow-[0_1px_3px_rgba(14,36,56,.12)]" : "text-[#3d5468] hover:text-foreground dark:text-muted-foreground")}>
                  {value === "month" ? "Monthly" : "Yearly · 2 months free"}
                </button>
              ))}
            </div>
          </div>

          {!sub || !plan ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-72 rounded-[20px]" />)}</div> : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {sub.prices.map((price) => {
                const limits = plan.plans.find((p) => p.id === price.id)?.limits;
                const isCurrent = price.id === plan.plan;
                return (
                  <section key={price.id} className={cn(designCard, "flex flex-col gap-4 p-5", isCurrent && "border-[#00b4d8] shadow-[0_0_0_3px_rgba(0,180,216,.15)]")}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-[16px] font-bold text-foreground">{price.name}</h3>
                      {isCurrent && <span className={cn(pillBase, pillInfo)}>Current</span>}
                    </div>
                    <div>
                      {(() => {
                        const cents = period === "month" ? price.monthlyCents : price.yearlyCents;
                        return cents == null ? <span className="text-[26px] font-bold tracking-tight text-foreground">Custom</span> : (
                          <><span className="text-[26px] font-bold tracking-tight tabular-nums text-foreground">{usd(cents)}</span><span className="text-[13px] text-[#7890a3]"> / {period}</span></>
                        );
                      })()}
                      {price.id === "premium" && sub.setupFeeCents ? <p className="text-[12px] text-[#7890a3]">+ {usd(sub.setupFeeCents)} one-time setup</p> : null}
                    </div>
                    {limits && (
                      <ul className="space-y-2 text-[13px] text-[#3d5468] dark:text-muted-foreground">
                        {[
                          `${credits(creditsPerMonth(limits, period === "year"))} / month`,
                          `${count(limits.teamSeats)} team members`,
                          `${count(limits.kbDocuments)} knowledge base documents`,
                          limits.nurturedLeads === 0 ? null : `${count(limits.nurturedLeads)} leads in nurture`,
                        ].filter(Boolean).map((line) => (
                          <li key={line} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-[#00b4d8]" />{line}</li>
                        ))}
                      </ul>
                    )}
                    <div className="mt-auto pt-2">
                      {!price.selfServe ? (isCurrent ? <Button className={cn("w-full", softBtn)} variant="outline" disabled>Your plan</Button>
                        : <Button className={cn("w-full", softBtn)} variant="outline" onClick={() => setContact(true)}>Contact us</Button>)
                        : isCurrent && sub.live && (!canSwitch || period === sub.interval) ? <Button className={cn("w-full", softBtn)} variant="outline" disabled>Your plan</Button>
                        : canBuy && !sub.live ? (
                          <Button className={cn("w-full rounded-full", gradientBtn)} disabled={!!busy} onClick={() => go(price.id, "/api/billing/checkout", { plan: price.id, interval: period })}>
                            {busy === price.id && <Loader2 className="h-4 w-4 animate-spin" />} Choose {price.name}
                          </Button>
                        ) : canSwitch ? (
                          <Button className={cn("w-full", rank(price.id) > rank(plan.plan) ? cn("rounded-full", gradientBtn) : softBtn)} variant={rank(price.id) > rank(plan.plan) ? "default" : "outline"} disabled={!!busy}
                            onClick={() => go(price.id, "/api/billing/portal", { plan: price.id, interval: period })}>
                            {busy === price.id && <Loader2 className="h-4 w-4 animate-spin" />}
                            {isCurrent ? `Switch to ${period === "year" ? "yearly" : "monthly"}` : `${rank(price.id) > rank(plan.plan) ? "Upgrade" : "Downgrade"} to ${price.name}`}
                          </Button>
                        ) : null}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </section>

        <div className={cn("grid gap-4", sub?.canManage && "lg:grid-cols-2")}>
          {/* Usage */}
          <section className={cn(designCard, "p-5")}>
            <div className="mb-4 flex items-start gap-3">
              <span className={iconTile}><ChartColumn className="h-[18px] w-[18px]" /></span>
              <div>
                <h2 className={cardTitle}>Credit usage · last 30 days</h2>
                {wallet && !!wallet.usage.length && <p className={cardSub}>Total used: {credits(usedTotal)}</p>}
              </div>
            </div>
            {!wallet ? <Skeleton className="h-24 w-full" /> : !wallet.usage.length ? <p className="text-[13px] text-[#7890a3]">No credits used in the last 30 days.</p> : (
              <div className="space-y-4">
                <div className="flex h-[120px] items-end gap-1.5" aria-hidden="true">
                  {byDay.map(([day, micros]) => (
                    <div key={day} title={`${day}: ${credits(micros)}`} className="flex h-full flex-1 items-end">
                      <div className="w-full rounded-[6px_6px_2px_2px] bg-gradient-to-b from-[#00b4d8] to-[#00729e]" style={{ height: `${dayMax ? Math.max(4, (micros / dayMax) * 100) : 0}%` }} />
                    </div>
                  ))}
                </div>
                <div className="space-y-3">
                  {byChannel.map(([channel, micros]) => (
                    <div key={channel} className="space-y-1">
                      <div className="flex justify-between text-[13px]"><span className="text-[#3d5468] dark:text-muted-foreground">{channelName(channel)}</span><span className="tabular-nums text-[#7890a3]">{credits(micros)}</span></div>
                      <div className={barTrack}><div className={barFill} style={{ width: `${usedTotal ? (micros / usedTotal) * 100 : 0}%` }} /></div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {sub?.canManage && (
            <section className={cn(designCard, "overflow-hidden")}>
              <div className="flex items-start gap-3 px-5 pt-5">
                <span className={iconTile}><Receipt className="h-[18px] w-[18px]" /></span>
                <div>
                  <h2 className={cardTitle}>Invoices</h2>
                  <p className={cardSub}>Subscription invoices</p>
                </div>
              </div>
              <div className="p-2 pt-1">
                {!invoices ? <div className="p-3"><Skeleton className="h-24 w-full" /></div> : !invoices.length ? <p className="px-3 py-4 text-[13px] text-[#7890a3]">No invoices yet. They appear here after your first payment.</p> : (
                  <div className="max-h-80 overflow-auto">
                    <table className="w-full text-left text-sm">
                      <caption className="sr-only">Subscription invoices</caption>
                      <thead className="sticky top-0 bg-card">
                        <tr className="border-b"><th scope="col" className={th}>Date</th><th scope="col" className={th}>Invoice</th><th scope="col" className={th}>Status</th><th scope="col" className={cn(th, "text-right")}>Amount</th><th scope="col" className={th}><span className="sr-only">Download</span></th></tr>
                      </thead>
                      <tbody className="divide-y">
                        {invoices.map((inv) => (
                          <tr key={inv.id} className="hover:bg-[#f7fbfd] dark:hover:bg-white/3">
                            <td className="px-3 py-3 whitespace-nowrap tabular-nums text-foreground">{date(inv.date)}</td>
                            <td className="px-3 py-3 text-[#3d5468] dark:text-muted-foreground">{inv.number ?? "—"}</td>
                            <td className="px-3 py-3">{inv.status === "paid" ? <span className={cn(pillBase, pillOk)}>Paid</span> : inv.url ? <a href={inv.url} target="_blank" rel="noreferrer" className={cn(pillBase, pillWarn, "hover:opacity-90")}>Pay now</a> : <span className={cn(pillBase, pillWarn)}>Due</span>}</td>
                            <td className="px-3 py-3 text-right font-semibold tabular-nums text-foreground">{(inv.amountCents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })}</td>
                            <td className="px-3 py-3 text-right">
                              {(inv.pdf || inv.url) && (
                                <a href={inv.pdf || inv.url || undefined} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-full border border-[#d5e2ea] px-3 py-1 text-[12.5px] font-semibold text-[#0e2438] hover:bg-[#f7fbfd] dark:border-white/10 dark:text-foreground dark:hover:bg-white/5">
                                  <Download className="h-3.5 w-3.5" aria-hidden="true" /> {inv.pdf ? "PDF" : "View"}
                                </a>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      </div>
      <EnterpriseRequestDialog open={contact} onOpenChange={setContact} defaults={{ name: user?.name, email: user?.email, company: user?.companyName }} />
    </PortalLayout>
  );
}
