"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Download, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, errorMessage } from "@/lib/api";
import { CompanyBars, CreditBars, DailyChart, GOLD, Legend, NAVY, Ring, TrendChart } from "@/components/admin/FinanceCharts";

interface CompanyRow {
  id: string;
  name: string;
  plan: string;
  interval: string | null;
  planPriceCents: number;
  revenueCents: number | null;
  costCents: number;
  creditsUsed: number;
  creditsLeft: number;
  costShare: number | null;
  profitCents: number | null;
}

export interface FinanceData {
  month: string;
  pricing: Record<string, number>;
  overview: { revenueCents: number | null; costCents: number; fixedCents: number; profitCents: number | null; margin: number | null; stripeError: string | null };
  companies: CompanyRow[];
  trend: { month: string; revenueCents: number | null; costCents: number }[];
  daily: number[];
  sources: { channel: string; model: string | null; source: string | null; count: number; costCents: number }[];
  actions: { channel: string; count: number; units: number; costCents: number; creditsCharged: number }[];
  credits: { outstanding: Record<string, number>; expiringIn30Days: number; expiredThisMonth: number };
}

const ACTION_UNIT: Record<string, string> = { EMAIL: "Email", SMS: "Text segment", AI: "AI call" };
const CHANNEL_COLOR: Record<string, string> = { AI: NAVY, SMS: GOLD, EMAIL: "#a3b0c2" };
const CAP = 0.3;

const usd = (cents: number | null) => (cents === null ? "—" : (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" }));
const num = (n: number) => Math.round(n).toLocaleString("en-US");
const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n * 100)}%`);
const thisMonth = () => new Date().toISOString().slice(0, 7);

function exportCsv(data: FinanceData) {
  const head = ["Company", "Plan", "Interval", "Plan price", "Revenue", "Usage cost", "% of price", "Credits used", "Credits left", "Profit"];
  const rows = data.companies.map((c) => [
    c.name, c.plan, c.interval ?? "", c.planPriceCents / 100, c.revenueCents === null ? "" : c.revenueCents / 100,
    c.costCents / 100, c.costShare === null ? "" : Math.round(c.costShare * 100), Math.round(c.creditsUsed), Math.round(c.creditsLeft),
    c.profitCents === null ? "" : c.profitCents / 100,
  ]);
  const csv = [head, ...rows].map((r) => r.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(",")).join("\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  link.download = `finance-${data.month}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

function Figure({ op, label, value, hint, gold }: { op?: string; label: string; value: string; hint?: string; gold?: boolean }) {
  return (
    <div className="border-[#2a3850] lg:border-l lg:px-5 lg:first:border-l-0 lg:first:pl-0">
      <p className="text-sm text-[#9aa5b5]">{op && <b className="mr-1 text-[#d4af6c]">{op}</b>}{label}</p>
      <p className={`mt-1 font-serif text-4xl font-semibold tabular-nums ${gold ? "text-[#d4af6c]" : ""}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-[#9aa5b5]">{hint}</p>}
    </div>
  );
}

function Section({ title, sub, children, flush }: { title: string; sub?: string; children: ReactNode; flush?: boolean }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="font-serif text-2xl">{title}</CardTitle>
        {sub && <p className="text-sm text-muted-foreground">{sub}</p>}
      </CardHeader>
      <CardContent className={flush ? "overflow-x-auto p-0" : ""}>{children}</CardContent>
    </Card>
  );
}

function ShareBar({ share }: { share: number | null }) {
  return (
    <div className="flex items-center justify-end gap-2.5">
      <span className={`tabular-nums ${share !== null && share > CAP ? "font-semibold text-rose-600" : ""}`}>{pct(share)}</span>
      {share !== null && (
        <div className="relative h-2 w-24 rounded bg-muted" aria-hidden>
          <div className={`absolute inset-y-0 left-0 rounded ${share > CAP ? "bg-rose-600" : "bg-[#b48c3c]"}`} style={{ width: `${Math.min(share / 0.5, 1) * 100}%` }} />
          <div className="absolute -inset-y-1 w-0.5 bg-[#0e1623]" style={{ left: `${(CAP / 0.5) * 100}%` }} />
        </div>
      )}
    </div>
  );
}

/** Finance overview for the platform, or for one company when `company` is set. */
export function FinanceView({ endpoint, company = false, onLoaded }: { endpoint: string; company?: boolean; onLoaded?: (data: FinanceData) => void }) {
  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState<FinanceData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const body = await api.get<FinanceData>(`${endpoint}?month=${month}`);
      setData(body);
      onLoaded?.(body);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [endpoint, month, onLoaded]);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  const o = data?.overview;
  const row = company ? data?.companies[0] : undefined;
  const prev = data?.trend.at(-2);
  const prevProfit = prev && prev.revenueCents !== null && o ? prev.revenueCents - prev.costCents - o.fixedCents : null;
  const change = o?.profitCents != null && prevProfit !== null ? o.profitCents - prevProfit : null;
  const margin = Math.min(Math.max(o?.margin ?? 0, 0), 1) * 100;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Label htmlFor="finance-month" className="sr-only">Month</Label>
        <Input id="finance-month" type="month" value={month} max={thisMonth()} onChange={(e) => setMonth(e.target.value || thisMonth())} className="w-40" />
        <Button variant="outline" onClick={load} className="gap-2"><RefreshCw className="h-4 w-4" /> Refresh</Button>
        <Button variant="outline" onClick={() => data && exportCsv(data)} disabled={!data} className="gap-2"><Download className="h-4 w-4" /> Export CSV</Button>
      </div>

      {loading && !data ? (
        <div className="flex justify-center py-24 text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>
      ) : data && o ? (
        <>
          {o.stripeError && <p role="alert" className="rounded-md border border-rose-300 px-4 py-3 text-sm text-rose-700">Stripe revenue could not be loaded: {o.stripeError}</p>}

          <div className={`grid items-start gap-6 rounded-xl bg-[#0e1623] p-6 text-white sm:grid-cols-2 ${company ? "lg:grid-cols-[1fr_1fr_1fr_1.3fr]" : "lg:grid-cols-[1fr_1fr_1fr_1fr_1.3fr]"}`}>
            <Figure label="Revenue" value={usd(o.revenueCents)} hint={o.revenueCents === null ? "Stripe is not set up" : row ? `${row.plan} plan` : "Invoices and credit packs"} />
            <Figure op="−" label="Usage cost" value={usd(o.costCents)} hint={o.revenueCents ? `${pct(o.costCents / o.revenueCents)} of revenue` : "AI, email and texts"} />
            {!company && <Figure op="−" label="Fixed costs" value={usd(o.fixedCents)} hint="Hosting and tools" />}
            <Figure op="=" label="Profit" value={usd(o.profitCents)} gold hint={change === null ? undefined : `${change >= 0 ? "▲" : "▼"} ${usd(Math.abs(change))} vs last month`} />
            <div className="border-[#2a3850] sm:col-span-2 lg:col-span-1 lg:border-l lg:pl-6">
              <p className="text-sm text-[#9aa5b5]">Margin</p>
              <p className={`mt-1 font-serif text-4xl font-semibold tabular-nums ${o.margin !== null && o.margin < 0.6 ? "text-rose-400" : ""}`}>{pct(o.margin)}</p>
              <div className="relative mt-3 h-2.5 rounded-full bg-[#243145]" role="img" aria-label={`Margin ${pct(o.margin)}, target 60 to 70%`}>
                <div className="absolute inset-y-0 left-0 rounded-full bg-[#d4af6c]" style={{ width: `${margin}%` }} />
                <div className="absolute -inset-y-1 left-[60%] w-[10%] bg-[#3d5a80]/80" />
              </div>
              <div className="mt-1.5 flex justify-between text-[11px] text-[#8b97a8]"><span>0%</span><span>target 60–70%</span><span>100%</span></div>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
            <Section title="Last 6 months" sub={`Revenue against ${company ? "usage cost" : "usage + fixed cost"}. The gold line is the margin.`}>
              <TrendChart trend={data.trend} fixedCents={o.fixedCents} />
              <Legend items={[["Revenue", NAVY], [company ? "Usage cost" : "Usage + fixed cost", "#a3b0c2"], ["Margin %", GOLD]]} />
            </Section>
            <Section title="Usage cost by channel" sub="Sent messages and AI calls this month.">
              <Ring parts={data.actions.map((a) => ({ label: ACTION_UNIT[a.channel] ?? a.channel, cents: a.costCents, color: CHANNEL_COLOR[a.channel] ?? "#d9cfbd" }))} />
            </Section>
          </div>

          <Section title="Usage cost per day" sub="Hover a bar for the day. The dashed line is the daily average.">
            <DailyChart days={data.daily} month={data.month} />
          </Section>

          <Section title="Top sources of cost" sub="Which feature or agent spent the money, and on which AI model." flush>
            {!data.sources.length ? <p className="py-10 text-center text-sm text-muted-foreground">No usage this month.</p> : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-6">Source</TableHead>
                    <TableHead>Channel</TableHead>
                    <TableHead>Model / provider</TableHead>
                    <TableHead className="text-right">Count</TableHead>
                    <TableHead className="text-right">Cost</TableHead>
                    <TableHead className="pr-6 text-right">Share of usage cost</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.sources.map((s) => (
                    <TableRow key={`${s.channel}-${s.model}-${s.source}`}>
                      <TableCell className="pl-6 font-medium">{s.source ? s.source.replaceAll("-", " ") : "Other"}</TableCell>
                      <TableCell>{ACTION_UNIT[s.channel] ?? s.channel}</TableCell>
                      <TableCell className="text-muted-foreground">{s.model ?? "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">{num(s.count)}</TableCell>
                      <TableCell className="text-right tabular-nums">{usd(s.costCents)}</TableCell>
                      <TableCell className="pr-6 text-right tabular-nums">{o.costCents ? pct(s.costCents / o.costCents) : "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Section>

          {!company && (
            <>
              <div className="grid gap-6 lg:grid-cols-2">
                <Section title="Revenue vs cost per company" sub={`Red cost bar = over the ${CAP * 100}% cap.`}>
                  <CompanyBars rows={data.companies} cap={CAP} />
                </Section>
                <Section title="Credits used vs left" sub={`${num(data.credits.expiringIn30Days)} credits expire in the next 30 days.`}>
                  <CreditBars rows={data.companies} />
                </Section>
              </div>

              <Section title="Companies" sub={`Click a name to see that company's finance. The dark line marks the ${CAP * 100}% cap.`} flush>
                {!data.companies.length ? <p className="py-12 text-center text-sm text-muted-foreground">No paying companies or usage this month.</p> : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="pl-6">Company</TableHead>
                        <TableHead>Plan</TableHead>
                        <TableHead className="text-right">Plan price / month</TableHead>
                        <TableHead className="text-right">Revenue</TableHead>
                        <TableHead className="text-right">Usage cost</TableHead>
                        <TableHead className="text-right">Of plan price</TableHead>
                        <TableHead className="text-right">Credits used</TableHead>
                        <TableHead className="text-right">Credits left</TableHead>
                        <TableHead className="pr-6 text-right">Profit</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.companies.map((c) => (
                        <TableRow key={c.id}>
                          <TableCell className="pl-6 font-medium"><Link href={`/admin/companies/${c.id}?tab=finance`} className="hover:text-[#b48c3c] hover:underline">{c.name}</Link></TableCell>
                          <TableCell>{c.plan}{c.interval === "year" ? " (yearly)" : ""}</TableCell>
                          <TableCell className="text-right tabular-nums">{c.planPriceCents ? usd(c.planPriceCents) : "—"}</TableCell>
                          <TableCell className="text-right tabular-nums">{usd(c.revenueCents)}</TableCell>
                          <TableCell className="text-right tabular-nums">{usd(c.costCents)}</TableCell>
                          <TableCell className="text-right"><ShareBar share={c.costShare} /></TableCell>
                          <TableCell className="text-right tabular-nums">{num(c.creditsUsed)}</TableCell>
                          <TableCell className="text-right tabular-nums">{num(c.creditsLeft)}</TableCell>
                          <TableCell className={`pr-6 text-right tabular-nums ${c.profitCents !== null && c.profitCents < 0 ? "text-rose-600" : ""}`}>{usd(c.profitCents)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </Section>
            </>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <Section title="Cost per action" flush>
              {!data.actions.length ? <p className="py-10 text-center text-sm text-muted-foreground">Nothing sent this month.</p> : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-6">Action</TableHead>
                      <TableHead className="text-right">Sent</TableHead>
                      <TableHead className="text-right">Cost</TableHead>
                      <TableHead className="text-right">Average cost</TableHead>
                      <TableHead className="pr-6 text-right">Credits charged</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.actions.map((a) => {
                      const per = a.channel === "SMS" ? a.units : a.count;
                      return (
                        <TableRow key={a.channel}>
                          <TableCell className="pl-6">{ACTION_UNIT[a.channel] ?? a.channel}</TableCell>
                          <TableCell className="text-right tabular-nums">{num(per)}</TableCell>
                          <TableCell className="text-right tabular-nums">{usd(a.costCents)}</TableCell>
                          <TableCell className="text-right tabular-nums">{per ? `$${(a.costCents / 100 / per).toFixed(4)}` : "—"}</TableCell>
                          <TableCell className="pr-6 text-right tabular-nums">{num(a.creditsCharged)}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </Section>

            <Section title="Credits">
              <div className="space-y-3 text-sm">
                {row && (
                  <>
                    <div className="flex justify-between"><span>Used this month</span><span className="tabular-nums">{num(row.creditsUsed)}</span></div>
                    <div className="flex justify-between"><span>Left now</span><span className="tabular-nums">{num(row.creditsLeft)}</span></div>
                    <div className="flex justify-between"><span>Cost share of plan price</span><ShareBar share={row.costShare} /></div>
                  </>
                )}
                {Object.entries(data.credits.outstanding).map(([kind, credits]) => (
                  <div key={kind} className="flex justify-between"><span>Unused {kind} credits</span><span className="tabular-nums">{num(credits)}</span></div>
                ))}
                <div className="flex justify-between"><span>Expiring in the next 30 days</span><span className="tabular-nums">{num(data.credits.expiringIn30Days)}</span></div>
                <div className="flex justify-between"><span>Expired this month</span><span className="tabular-nums">{num(data.credits.expiredThisMonth)}</span></div>
              </div>
            </Section>
          </div>
        </>
      ) : null}
    </div>
  );
}
