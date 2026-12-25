"use client";

import { useEffect, useState } from "react";
import { Check, CreditCard, Download, Loader2, Wallet } from "lucide-react";
import PortalLayout from "@/components/layout/PortalLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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

function Meter({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const pct = limit === null ? 0 : limit === 0 ? 100 : Math.min(100, (used / limit) * 100);
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-sm"><span>{label}</span><span className="tabular-nums text-muted-foreground">{used.toLocaleString()} / {limit === null ? "Unlimited" : limit.toLocaleString()}</span></div>
      <div className="h-1.5 rounded-full bg-muted"><div className={cn("h-full rounded-full", pct >= 100 ? "bg-destructive" : "bg-primary")} style={{ width: `${pct}%` }} /></div>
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
  const select = "h-8 rounded-md border border-input bg-background px-2 text-sm";
  return (
    <div className="space-y-2 border-t pt-3 text-sm">
      <label className="flex items-center gap-2 font-medium">
        <input type="checkbox" className="size-4 accent-[#0F3B3D]" checked={value.on} onChange={(e) => save({ on: e.target.checked })} />
        Top up automatically
      </label>
      <p className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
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

  // Billing is the company admin's. Staff reach here only from an old link or a locked menu item.
  if (user && user.role !== "admin") {
    return (
      <PortalLayout workspace={workspace}>
        <div className="mx-auto max-w-xl p-4 sm:p-6">
          <div className="rounded-xl border bg-card p-6 shadow-xs">
            <h1 className="text-xl font-bold text-foreground">Billing</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Your company admin manages the plan, payments and credits. Ask them if you need a feature that is locked.
            </p>
          </div>
        </div>
      </PortalLayout>
    );
  }

  return (
    <PortalLayout workspace={workspace}>
      <div className="mx-auto max-w-6xl space-y-8 p-4 sm:p-6">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold bg-linear-to-r from-primary to-primary/60 bg-clip-text text-transparent dark:from-[#b48c3c] dark:to-[#d4af6c]">Billing</h1>
          <p className="mt-1 text-sm text-muted-foreground">One plan covers both Sales and Warranty. Emails, text messages and AI replies use credits.</p>
        </div>

        {notice && <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-400">{notice}</p>}
        {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</p>}

        {/* Overview */}
        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <CardContent className="flex h-full flex-col gap-3 p-5">
              <div className="flex items-center gap-2 text-sm text-muted-foreground"><CreditCard className="h-4 w-4" /> Current plan</div>
              {!sub || !plan ? <Skeleton className="h-8 w-32" /> : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-2xl font-semibold">{plan.name}</span>
                    {sub.status && <Badge variant={sub.live && sub.status !== "past_due" ? "secondary" : "destructive"}>{STATUS[sub.status] ?? sub.status}</Badge>}
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {sub.live && sub.currentPeriodEnd
                      ? `Billed ${sub.interval === "year" ? "yearly" : "monthly"} · ${sub.cancelAtPeriodEnd ? "Ends" : "Renews"} ${date(sub.currentPeriodEnd)}`
                      : trialEnds ? `Free trial ends ${date(trialEnds)}` : "No paid subscription"}
                  </p>
                  {sub.status === "past_due" && <p className="text-sm text-destructive">{sub.plan === "enterprise" ? "An invoice is overdue. Pay it from Invoices below." : "Update your card in Manage billing."}</p>}
                  {canBuy && sub.hasCustomer && sub.plan !== "enterprise" && (
                    <div className="mt-auto flex flex-wrap gap-2">
                      <Button variant="outline" size="sm" disabled={!!busy} onClick={() => go("portal", "/api/billing/portal", {})}>
                        {busy === "portal" && <Loader2 className="h-4 w-4 animate-spin" />} Manage billing
                      </Button>
                      {sub.live && !sub.cancelAtPeriodEnd && sub.plan !== "enterprise" && (
                        <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" disabled={!!busy} onClick={() => go("cancel", "/api/billing/portal", { action: "cancel" })}>
                          {busy === "cancel" && <Loader2 className="h-4 w-4 animate-spin" />} Cancel plan
                        </Button>
                      )}
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex h-full flex-col gap-3 p-5">
              <div className="flex items-center gap-2 text-sm text-muted-foreground"><Wallet className="h-4 w-4" /> Credit balance</div>
              {!wallet || !current ? <Skeleton className="h-8 w-28" /> : (
                <>
                  <span className={cn("text-2xl font-semibold", wallet.balance <= 0 && "text-destructive")}>{credits(wallet.balance)}</span>
                  <p className="text-sm text-muted-foreground">
                    {current.limits.monthlyCreditsMicros ? `${credits(creditsPerMonth(current.limits, sub?.interval === "year"))} added each month` : "Trial credits are given once"}
                  </p>
                  {!!sub?.expiring.length && (
                    <ul className="space-y-0.5 text-sm">
                      {sub.expiring.slice(0, 3).map((g) => (
                        <li key={`${g.kind}-${g.expiresAt}`} className="flex justify-between gap-3">
                          <span>{credits(g.micros)} {g.kind === "pack" ? "bought" : g.kind}</span>
                          <span className="tabular-nums text-muted-foreground">expire {date(g.expiresAt)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {wallet.canBuy && (
                    <div className="mt-auto flex flex-wrap gap-2">
                      {sub?.packs.map(({ dollars: pack, micros }) => (
                        <Button key={pack} size="sm" variant="outline" disabled={!!busy} onClick={() => go(`pack${pack}`, "/api/credits/checkout", { pack })}>
                          {busy === `pack${pack}` && <Loader2 className="h-4 w-4 animate-spin" />} ${pack} · {credits(micros)}
                        </Button>
                      ))}
                    </div>
                  )}
                  {wallet.canBuy && sub && <AutoRecharge packs={sub.packs} />}
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-3 p-5">
              <div className="text-sm text-muted-foreground">Plan limits</div>
              {!plan || !current ? <Skeleton className="h-20 w-full" /> : LIMIT_ROWS.map(([key, label]) => <Meter key={key} label={label} used={plan.usage[key]} limit={plan.limits[key] ?? null} />)}
              {sub?.today.map((t) => <Meter key={t.channel} label={TODAY_LABEL[t.channel] ?? t.channel} used={t.used} limit={t.max} />)}
              {!!sub?.today.length && <p className="text-xs text-muted-foreground">Daily limits reset at midnight UTC. Ticket and booking messages are never held.</p>}
            </CardContent>
          </Card>
        </div>

        {/* Plans */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">Plans</h2>
              {sub && !sub.configured && <p className="text-sm text-muted-foreground">Online payment isn&apos;t set up yet. Contact AI for Homebuilders to change your plan.</p>}
              {sub?.configured && !sub.canManage && <p className="text-sm text-muted-foreground">A company admin can change the plan.</p>}
              {sub?.live && canBuy && (
                <p className="text-sm text-muted-foreground">
                  {sub.cancelAtPeriodEnd ? "Your plan is cancelled. To keep it, open Manage billing."
                    : sub.status === "past_due" ? "Update your card in Manage billing before changing plans."
                    : "A change starts at once. Stripe shows the exact price before you confirm."}
                </p>
              )}
            </div>
            <div role="group" aria-label="Billing period" className="inline-flex rounded-lg border bg-muted p-1">
              {(["month", "year"] as const).map((value) => (
                <button key={value} type="button" aria-pressed={period === value} onClick={() => setPeriod(value)}
                  className={cn("rounded-md px-3 py-1.5 text-sm font-medium transition-colors", period === value ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}>
                  {value === "month" ? "Monthly" : "Yearly · 2 months free"}
                </button>
              ))}
            </div>
          </div>

          {!sub || !plan ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-72" />)}</div> : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {sub.prices.map((price) => {
                const limits = plan.plans.find((p) => p.id === price.id)?.limits;
                const isCurrent = price.id === plan.plan;
                return (
                  <Card key={price.id} className={cn("flex flex-col", isCurrent && "ring-2 ring-primary")}>
                    <CardContent className="flex flex-1 flex-col gap-4 p-5">
                      <div className="flex items-center justify-between">
                        <h3 className="font-semibold">{price.name}</h3>
                        {isCurrent && <Badge>Current</Badge>}
                      </div>
                      <div>
                        {(() => {
                          const cents = period === "month" ? price.monthlyCents : price.yearlyCents;
                          return cents == null ? <span className="text-3xl font-bold">Custom</span> : (
                            <><span className="text-3xl font-bold tabular-nums">{usd(cents)}</span><span className="text-sm text-muted-foreground"> / {period}</span></>
                          );
                        })()}
                        {price.id === "premium" && sub.setupFeeCents ? <p className="text-xs text-muted-foreground">+ {usd(sub.setupFeeCents)} one-time setup</p> : null}
                      </div>
                      {limits && (
                        <ul className="space-y-2 text-sm">
                          {[
                            `${credits(creditsPerMonth(limits, period === "year"))} / month`,
                            `${count(limits.teamSeats)} team members`,
                            `${count(limits.kbDocuments)} knowledge base documents`,
                            limits.nurturedLeads === 0 ? null : `${count(limits.nurturedLeads)} leads in nurture`,
                          ].filter(Boolean).map((line) => (
                            <li key={line} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{line}</li>
                          ))}
                        </ul>
                      )}
                      <div className="mt-auto pt-2">
                        {!price.selfServe ? (isCurrent ? <Button className="w-full" variant="outline" disabled>Your plan</Button>
                          : <Button className="w-full" variant="outline" onClick={() => setContact(true)}>Contact us</Button>)
                          : isCurrent && sub.live && (!canSwitch || period === sub.interval) ? <Button className="w-full" variant="outline" disabled>Your plan</Button>
                          : canBuy && !sub.live ? (
                            <Button className="w-full" disabled={!!busy} onClick={() => go(price.id, "/api/billing/checkout", { plan: price.id, interval: period })}>
                              {busy === price.id && <Loader2 className="h-4 w-4 animate-spin" />} Choose {price.name}
                            </Button>
                          ) : canSwitch ? (
                            <Button className="w-full" variant={rank(price.id) > rank(plan.plan) ? "default" : "outline"} disabled={!!busy}
                              onClick={() => go(price.id, "/api/billing/portal", { plan: price.id, interval: period })}>
                              {busy === price.id && <Loader2 className="h-4 w-4 animate-spin" />}
                              {isCurrent ? `Switch to ${period === "year" ? "yearly" : "monthly"}` : `${rank(price.id) > rank(plan.plan) ? "Upgrade" : "Downgrade"} to ${price.name}`}
                            </Button>
                          ) : null}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </section>

        {/* Usage */}
        <section className="space-y-4">
          <h2 className="text-lg font-semibold">Credit usage · last 30 days</h2>
          <Card>
            <CardContent className="p-5">
              {!wallet ? <Skeleton className="h-24 w-full" /> : !wallet.usage.length ? <p className="text-sm text-muted-foreground">No credits used in the last 30 days.</p> : (
                <div className="max-w-xl">
                  <div className="space-y-3">
                    <div><div className="text-sm text-muted-foreground">Total used</div><div className="text-2xl font-semibold tabular-nums">{credits(usedTotal)}</div></div>
                    {byChannel.map(([channel, micros]) => (
                      <div key={channel} className="space-y-1">
                        <div className="flex justify-between text-sm"><span>{channelName(channel)}</span><span className="tabular-nums text-muted-foreground">{credits(micros)}</span></div>
                        <div className="h-1.5 rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${usedTotal ? (micros / usedTotal) * 100 : 0}%` }} /></div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </section>

        {sub?.canManage && (
          <section className="space-y-4">
            <h2 className="text-lg font-semibold">Invoices</h2>
            <Card>
              <CardContent className="p-5">
                {!invoices ? <Skeleton className="h-24 w-full" /> : !invoices.length ? <p className="text-sm text-muted-foreground">No invoices yet. They appear here after your first payment.</p> : (
                  <div className="max-h-80 overflow-y-auto rounded-md border">
                    <table className="w-full text-left text-sm">
                      <caption className="sr-only">Subscription invoices</caption>
                      <thead className="sticky top-0 bg-muted text-xs text-muted-foreground">
                        <tr><th scope="col" className="px-3 py-2 font-medium">Date</th><th scope="col" className="px-3 py-2 font-medium">Invoice</th><th scope="col" className="px-3 py-2 font-medium">Status</th><th scope="col" className="px-3 py-2 text-right font-medium">Amount</th><th scope="col" className="px-3 py-2"><span className="sr-only">Download</span></th></tr>
                      </thead>
                      <tbody className="divide-y">
                        {invoices.map((inv) => (
                          <tr key={inv.id}>
                            <td className="px-3 py-2 tabular-nums">{date(inv.date)}</td>
                            <td className="px-3 py-2">{inv.number ?? "—"}</td>
                            <td className="px-3 py-2">{inv.status === "paid" ? "Paid" : inv.url ? <a href={inv.url} target="_blank" rel="noreferrer" className="font-medium text-primary hover:underline">Pay now</a> : "Due"}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{(inv.amountCents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })}</td>
                            <td className="px-3 py-2 text-right">
                              {(inv.pdf || inv.url) && (
                                <a href={inv.pdf || inv.url || undefined} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                                  <Download className="h-4 w-4" aria-hidden="true" /> {inv.pdf ? "PDF" : "View"}
                                </a>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </section>
        )}
      </div>
      <EnterpriseRequestDialog open={contact} onOpenChange={setContact} defaults={{ name: user?.name, email: user?.email, company: user?.companyName }} />
    </PortalLayout>
  );
}
