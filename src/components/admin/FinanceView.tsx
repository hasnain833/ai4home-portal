"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Activity, Banknote, Building2, ChartColumn, ChartPie, Coins, Download, List, Loader2, RefreshCw, Server, TrendingDown, TrendingUp, Zap, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, errorMessage } from "@/lib/api";
import { CompanyBars, CreditBars, CYAN, DailyChart, ICE, Legend, MARGIN, OCEAN, Ring, TrendChart } from "@/components/admin/FinanceCharts";
import { Kpi, Panel, plainButton, tableHead } from "@/components/admin/companies/company-info";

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
const CHANNEL_COLOR: Record<string, string> = { AI: OCEAN, SMS: CYAN, EMAIL: ICE };
const CAP = 0.3;

const usd = (cents: number | null) => (cents === null ? "—" : (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" }));
const num = (n: number) => Math.round(n).toLocaleString("en-US");
const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n * 100)}%`);
const profitColor = (cents: number | null) => (cents === null ? "" : cents < 0 ? "text-[#b42318] dark:text-rose-300" : "text-[#0f8a5f] dark:text-emerald-300");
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

function Section({ icon, title, sub, aside, children, flush }: { icon: LucideIcon; title: string; sub?: string; aside?: ReactNode; children: ReactNode; flush?: boolean }) {
  return (
    <Panel icon={icon} title={title} hint={sub} aside={aside}>
      <div className={flush ? "-mx-4 overflow-x-auto sm:-mx-[22px] dark:[color-scheme:dark]" : ""}>{children}</div>
    </Panel>
  );
}

function ShareBar({ share, stacked }: { share: number | null; stacked?: boolean }) {
  return (
    <div className={stacked ? "min-w-[110px] space-y-1.5" : "flex items-center justify-end gap-2.5"}>
      <span className={`tabular-nums ${share !== null && share > CAP ? "font-semibold text-[#b42318] dark:text-rose-300" : ""}`}>{pct(share)}</span>
      {share !== null && (
        <div className={`relative h-2 rounded bg-muted ${stacked ? "w-full" : "w-24"}`} aria-hidden>
          <div className={`absolute inset-y-0 left-0 rounded ${share > CAP ? "bg-[#b42318]" : "bg-gradient-to-r from-[#00729e] to-[#00b4d8]"}`} style={{ width: `${Math.min(share / 0.5, 1) * 100}%` }} />
          <div className="absolute -inset-y-1 w-0.5 bg-foreground" style={{ left: `${(CAP / 0.5) * 100}%` }} />
        </div>
      )}
    </div>
  );
}

/** Finance overview for the platform, or for one company when `company` is set. `toolbar` is where the month and buttons go when they sit outside the view. */
export function FinanceView({ endpoint, company = false, onLoaded, toolbar }: { endpoint: string; company?: boolean; onLoaded?: (data: FinanceData) => void; toolbar?: HTMLElement | null }) {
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

  const controls = (
    <div className={`flex flex-wrap items-center gap-2 ${toolbar === undefined ? "justify-end" : ""}`}>
      <Label htmlFor="finance-month" className="sr-only">Month</Label>
      <Input id="finance-month" type="month" value={month} max={thisMonth()} onChange={(e) => setMonth(e.target.value || thisMonth())} className="h-10 w-44 rounded-xl bg-card dark:[color-scheme:dark]" />
      <Button variant="outline" onClick={load} className={plainButton}><RefreshCw className="h-4 w-4" /> Refresh</Button>
      <Button variant="outline" onClick={() => data && exportCsv(data)} disabled={!data} className={plainButton}><Download className="h-4 w-4" /> Export CSV</Button>
    </div>
  );
  const legend = <Legend items={[["Revenue", OCEAN], [company ? "Usage cost" : "Usage + fixed cost", ICE], ["Margin %", MARGIN]]} />;

  return (
    <div className="space-y-[22px]">
      {toolbar === undefined ? controls : toolbar && createPortal(controls, toolbar)}

      {loading && !data ? (
        <div className="flex justify-center py-24 text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>
      ) : data && o ? (
        <>
          {o.stripeError && <p role="alert" className="rounded-[14px] bg-[#fdecea] px-4 py-3 text-sm text-[#8d1c13] dark:bg-rose-950/40 dark:text-rose-300">Stripe revenue could not be loaded: {o.stripeError}</p>}

          <div className={`grid gap-4 lg:gap-[22px] ${company ? "lg:grid-cols-3" : "sm:max-md:grid-cols-2 lg:grid-cols-2 min-[87.5rem]:grid-cols-4"}`}>
            <Kpi icon={Banknote} label="Revenue" value={usd(o.revenueCents)} hint={o.revenueCents === null ? "Stripe is not set up" : row ? `${row.plan} plan` : "Invoices and credit packs"} />
            <Kpi icon={Activity} label="Usage cost" value={usd(o.costCents)} hint={o.revenueCents ? `${pct(o.costCents / o.revenueCents)} of revenue` : "AI, email and texts"} />
            {!company && <Kpi icon={Server} label="Fixed costs" value={usd(o.fixedCents)} hint="Hosting and tools" />}
            <Kpi
              icon={(o.profitCents ?? 0) < 0 ? TrendingDown : TrendingUp}
              tone={(o.profitCents ?? 0) < 0 ? "red" : "green"}
              label="Profit"
              value={usd(o.profitCents)}
              hint={
                <>
                  <span className={o.margin !== null && o.margin < 0.6 ? "font-semibold text-[#b42318] dark:text-rose-300" : ""}>{pct(o.margin)} margin</span>, target 60–70%
                  {change !== null && <span className="block">{change >= 0 ? "▲" : "▼"} {usd(Math.abs(change))} vs last month</span>}
                </>
              }
            />
          </div>

          <div className="grid gap-[22px] xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <Section icon={ChartColumn} title="Last 6 months" sub={`Revenue against ${company ? "usage cost" : "usage + fixed cost"}. The orange line is the margin.`} aside={company ? undefined : legend}>
              <TrendChart trend={data.trend} fixedCents={o.fixedCents} />
              {company && legend}
            </Section>
            <Section icon={ChartPie} title="Usage cost by channel" sub="Sent messages and AI calls this month.">
              <Ring parts={data.actions.map((a) => ({ label: ACTION_UNIT[a.channel] ?? a.channel, cents: a.costCents, color: CHANNEL_COLOR[a.channel] ?? "#d9cfbd" }))} />
            </Section>
          </div>

          <Section icon={Activity} title="Usage cost per day" sub="Hover a bar for the day. The dashed line is the daily average.">
            <DailyChart days={data.daily} month={data.month} />
          </Section>

          {!company && (
            <Section icon={Building2} title="Companies" sub={`Click a name to see that company's finance. The dark line marks the ${CAP * 100}% cap.`} flush>
              {!data.companies.length ? <p className="py-12 text-center text-sm text-muted-foreground">No paying companies or usage this month.</p> : (
                <>
                <ul className="divide-y divide-border border-t min-[87.5rem]:hidden">
                  {data.companies.map((c) => (
                    <li key={c.id} className="space-y-3 px-4 py-4 sm:px-[22px]">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <Link href={`/admin/companies/${c.id}?tab=finance`} className="font-bold wrap-break-word hover:text-[#00729e] hover:underline dark:hover:text-[#90e0ef]">{c.name}</Link>
                          <p className="text-[12.5px] text-muted-foreground">{c.plan}{c.interval === "year" ? " (yearly)" : ""}{c.planPriceCents ? ` · ${usd(c.planPriceCents)} / month` : ""}</p>
                        </div>
                        <p className="shrink-0 text-right text-[12.5px] text-muted-foreground">Profit<b className={`block text-sm tabular-nums ${profitColor(c.profitCents)}`}>{usd(c.profitCents)}</b></p>
                      </div>
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:max-md:grid-cols-4 lg:grid-cols-4">
                        {[["Revenue", usd(c.revenueCents)], ["Usage cost", usd(c.costCents)], ["Credits used", num(c.creditsUsed)], ["Credits left", num(c.creditsLeft)]].map(([label, value]) => (
                          <div key={label}><dt className="text-[12.5px] text-muted-foreground">{label}</dt><dd className="tabular-nums">{value}</dd></div>
                        ))}
                      </dl>
                      {c.costShare !== null && <div className="text-sm"><p className="text-[12.5px] text-muted-foreground">Usage cost of plan price</p><ShareBar share={c.costShare} stacked /></div>}
                    </li>
                  ))}
                </ul>
                <div className="hidden min-[87.5rem]:block">
                  <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className={`pl-6 ${tableHead}`}>Company</TableHead>
                          <TableHead className={tableHead}>Plan</TableHead>
                          <TableHead className={`text-right whitespace-normal ${tableHead}`}>Plan price / month</TableHead>
                          <TableHead className={`text-right whitespace-normal ${tableHead}`}>Revenue</TableHead>
                          <TableHead className={`text-right whitespace-normal ${tableHead}`}>Usage cost</TableHead>
                          <TableHead className={tableHead}>Of plan price</TableHead>
                          <TableHead className={`text-right whitespace-normal ${tableHead}`}>Credits used</TableHead>
                          <TableHead className={`text-right whitespace-normal ${tableHead}`}>Credits left</TableHead>
                          <TableHead className={`pr-6 text-right ${tableHead}`}>Profit</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.companies.map((c) => (
                          <TableRow key={c.id}>
                            <TableCell className="pl-6 font-bold whitespace-normal"><Link href={`/admin/companies/${c.id}?tab=finance`} className="hover:text-[#00729e] dark:hover:text-[#90e0ef] hover:underline">{c.name}</Link></TableCell>
                            <TableCell>{c.plan}{c.interval === "year" ? " (yearly)" : ""}</TableCell>
                            <TableCell className="text-right tabular-nums">{c.planPriceCents ? usd(c.planPriceCents) : "—"}</TableCell>
                            <TableCell className="text-right tabular-nums">{usd(c.revenueCents)}</TableCell>
                            <TableCell className="text-right tabular-nums">{usd(c.costCents)}</TableCell>
                            <TableCell><ShareBar share={c.costShare} stacked /></TableCell>
                            <TableCell className="text-right tabular-nums">{num(c.creditsUsed)}</TableCell>
                            <TableCell className="text-right tabular-nums">{num(c.creditsLeft)}</TableCell>
                            <TableCell className={`pr-6 text-right font-bold tabular-nums ${profitColor(c.profitCents)}`}>{usd(c.profitCents)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                </div>
              </>
              )}
            </Section>
          )}

          <Section icon={List} title="Top sources of cost" sub="Which feature or agent spent the money, and on which AI model." flush>
            {!data.sources.length ? <p className="py-10 text-center text-sm text-muted-foreground">No usage this month.</p> : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className={`pl-6 ${tableHead}`}>Source</TableHead>
                    <TableHead className={tableHead}>Channel</TableHead>
                    <TableHead className={tableHead}>Model / provider</TableHead>
                    <TableHead className={`text-right ${tableHead}`}>Count</TableHead>
                    <TableHead className={`text-right ${tableHead}`}>Cost</TableHead>
                    <TableHead className={`pr-6 text-right ${tableHead}`}>Share of usage cost</TableHead>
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
            <div className="grid gap-[22px] xl:grid-cols-2">
              <Section icon={ChartColumn} title="Revenue vs cost per company" sub={`Red cost bar = over the ${CAP * 100}% cap.`}>
                <CompanyBars rows={data.companies} cap={CAP} />
              </Section>
              <Section icon={Coins} title="Credits used vs left" sub={`${num(data.credits.expiringIn30Days)} credits expire in the next 30 days.`}>
                <CreditBars rows={data.companies} />
              </Section>
            </div>
          )}

          <div className="grid gap-[22px] xl:grid-cols-2">
            <Section icon={Zap} title="Cost per action" flush>
              {!data.actions.length ? <p className="py-10 text-center text-sm text-muted-foreground">Nothing sent this month.</p> : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className={`pl-6 ${tableHead}`}>Action</TableHead>
                      <TableHead className={`text-right ${tableHead}`}>Sent</TableHead>
                      <TableHead className={`text-right ${tableHead}`}>Cost</TableHead>
                      <TableHead className={`text-right ${tableHead}`}>Average cost</TableHead>
                      <TableHead className={`pr-6 text-right ${tableHead}`}>Credits charged</TableHead>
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

            <Section icon={Coins} title="Credits">
              <div className="divide-y divide-border text-sm">
                {row && (
                  <>
                    <div className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"><span>Used this month</span><span className="tabular-nums">{num(row.creditsUsed)}</span></div>
                    <div className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"><span>Left now</span><span className="tabular-nums">{num(row.creditsLeft)}</span></div>
                    <div className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"><span>Cost share of plan price</span><ShareBar share={row.costShare} /></div>
                  </>
                )}
                {Object.entries(data.credits.outstanding).map(([kind, credits]) => (
                  <div key={kind} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"><span>Unused {kind} credits</span><span className="tabular-nums">{num(credits)}</span></div>
                ))}
                <div className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"><span>Expiring in the next 30 days</span><span className="tabular-nums">{num(data.credits.expiringIn30Days)}</span></div>
                <div className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"><span>Expired this month</span><span className="tabular-nums">{num(data.credits.expiredThisMonth)}</span></div>
              </div>
            </Section>
          </div>
        </>
      ) : null}
    </div>
  );
}
