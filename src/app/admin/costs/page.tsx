"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, errorMessage } from "@/lib/api";
import { AiModels } from "@/components/admin/AiModels";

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

interface FinanceData {
  month: string;
  pricing: Record<string, number>;
  overview: { revenueCents: number | null; costCents: number; fixedCents: number; profitCents: number | null; margin: number | null; stripeError: string | null };
  companies: CompanyRow[];
  actions: { channel: string; count: number; units: number; costCents: number; creditsCharged: number }[];
  credits: { outstanding: Record<string, number>; expiringIn30Days: number; expiredThisMonth: number };
}

const PRICING_FIELDS = [
  { key: "EMAIL", label: "Email (per email)", help: "Brevo bills per plan: divide the monthly cost by the emails it includes." },
  { key: "TELNYX_SMS", label: "Telnyx (per segment)", help: "Telnyx long-code list price is $0.004." },
  { key: "FAILED_SEND", label: "Rejected send", help: "Normally free. Raise it only if the provider bills for these." },
];
const ACTION_UNIT: Record<string, string> = { EMAIL: "Email", SMS: "Text segment", AI: "AI call" };
const CAP = 0.3;

const usd = (cents: number | null) => (cents === null ? "—" : (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" }));
const num = (n: number) => Math.round(n).toLocaleString("en-US");
const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n * 100)}%`);
const thisMonth = () => new Date().toISOString().slice(0, 7);

function Stat({ label, value, hint, bad }: { label: string; value: string; hint?: string; bad?: boolean }) {
  return (
    <Card>
      <CardContent className="p-5">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className={`mt-1 text-2xl font-semibold tabular-nums ${bad ? "text-rose-600" : ""}`}>{value}</p>
        {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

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

export default function AdminFinancePage() {
  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState<FinanceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [fixed, setFixed] = useState("");
  const [rates, setRates] = useState<Record<string, number> | null>(null);
  const [saving, setSaving] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const body = await api.get<FinanceData>(`/api/admin/finance?month=${month}`);
      setData(body);
      setRates(body.pricing);
      setFixed(String(body.overview.fixedCents / 100));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  const save = async (key: string, send: () => Promise<unknown>) => {
    setSaving(key);
    try {
      await send();
      toast.success("Saved");
      await load();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving("");
    }
  };

  const o = data?.overview;
  const outstanding = data ? Object.entries(data.credits.outstanding) : [];

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-6">
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold md:text-3xl">Finance</h1>
          <p className="mt-1 text-sm text-muted-foreground">Revenue, real costs and profit. Only the Super Admin sees this page.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Label htmlFor="finance-month" className="sr-only">Month</Label>
          <Input id="finance-month" type="month" value={month} max={thisMonth()} onChange={(e) => setMonth(e.target.value || thisMonth())} className="w-40" />
          <Button variant="outline" onClick={load} className="gap-2"><RefreshCw className="h-4 w-4" /> Refresh</Button>
          <Button variant="outline" onClick={() => data && exportCsv(data)} disabled={!data} className="gap-2"><Download className="h-4 w-4" /> Export CSV</Button>
        </div>
      </div>

      {loading && !data ? (
        <div className="flex justify-center py-24 text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>
      ) : data && o ? (
        <>
          {o.stripeError && <p role="alert" className="rounded-md border border-rose-300 px-4 py-3 text-sm text-rose-700">Stripe revenue could not be loaded: {o.stripeError}</p>}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Stat label="Revenue" value={usd(o.revenueCents)} hint={o.revenueCents === null ? "Stripe is not set up" : "Paid invoices and credit packs"} />
            <Stat label="Usage cost" value={usd(o.costCents)} hint="AI, email and texts" />
            <Stat label="Fixed costs" value={usd(o.fixedCents)} hint="Set below" />
            <Stat label="Profit" value={usd(o.profitCents)} bad={o.profitCents !== null && o.profitCents < 0} />
            <Stat label="Margin" value={pct(o.margin)} hint="Target 60–70%" bad={o.margin !== null && o.margin < 0.6} />
          </div>

          <Card>
            <CardHeader><CardTitle className="text-base">Companies</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto p-0">
              {!data.companies.length ? <p className="py-12 text-center text-sm text-muted-foreground">No paying companies or usage this month.</p> : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Company</TableHead>
                      <TableHead>Plan</TableHead>
                      <TableHead className="text-right">Plan price / month</TableHead>
                      <TableHead className="text-right">Revenue</TableHead>
                      <TableHead className="text-right">Usage cost</TableHead>
                      <TableHead className="text-right">Of plan price</TableHead>
                      <TableHead className="text-right">Credits used</TableHead>
                      <TableHead className="text-right">Credits left</TableHead>
                      <TableHead className="text-right">Profit</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.companies.map((c) => (
                      <TableRow key={c.id}>
                        <TableCell className="font-medium">{c.name}</TableCell>
                        <TableCell>{c.plan}{c.interval === "year" ? " (yearly)" : ""}</TableCell>
                        <TableCell className="text-right tabular-nums">{c.planPriceCents ? usd(c.planPriceCents) : "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{usd(c.revenueCents)}</TableCell>
                        <TableCell className="text-right tabular-nums">{usd(c.costCents)}</TableCell>
                        <TableCell className={`text-right tabular-nums ${c.costShare !== null && c.costShare > CAP ? "font-semibold text-rose-600" : ""}`}>{pct(c.costShare)}</TableCell>
                        <TableCell className="text-right tabular-nums">{num(c.creditsUsed)}</TableCell>
                        <TableCell className="text-right tabular-nums">{num(c.creditsLeft)}</TableCell>
                        <TableCell className={`text-right tabular-nums ${c.profitCents !== null && c.profitCents < 0 ? "text-rose-600" : ""}`}>{usd(c.profitCents)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader><CardTitle className="text-base">Cost per action</CardTitle></CardHeader>
              <CardContent className="overflow-x-auto p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Action</TableHead>
                      <TableHead className="text-right">Sent</TableHead>
                      <TableHead className="text-right">Cost</TableHead>
                      <TableHead className="text-right">Average cost</TableHead>
                      <TableHead className="text-right">Credits charged</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.actions.map((a) => {
                      const per = a.channel === "SMS" ? a.units : a.count;
                      return (
                        <TableRow key={a.channel}>
                          <TableCell>{ACTION_UNIT[a.channel] ?? a.channel}</TableCell>
                          <TableCell className="text-right tabular-nums">{num(per)}</TableCell>
                          <TableCell className="text-right tabular-nums">{usd(a.costCents)}</TableCell>
                          <TableCell className="text-right tabular-nums">{per ? `$${(a.costCents / 100 / per).toFixed(4)}` : "—"}</TableCell>
                          <TableCell className="text-right tabular-nums">{num(a.creditsCharged)}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base">Credits</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm">
                {outstanding.map(([kind, credits]) => (
                  <div key={kind} className="flex justify-between"><span>Unused {kind} credits</span><span className="tabular-nums">{num(credits)}</span></div>
                ))}
                <div className="flex justify-between"><span>Expiring in the next 30 days</span><span className="tabular-nums">{num(data.credits.expiringIn30Days)}</span></div>
                <div className="flex justify-between"><span>Expired this month</span><span className="tabular-nums">{num(data.credits.expiredThisMonth)}</span></div>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader><CardTitle className="text-base">Fixed costs</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">Hosting, the Brevo plan, Telnyx numbers and other tools, per month.</p>
                <div className="flex items-end gap-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="fixed-costs">Monthly total (USD)</Label>
                    <Input id="fixed-costs" type="number" min={0} step={0.01} value={fixed} onChange={(e) => setFixed(e.target.value)} className="w-40" />
                  </div>
                  <Button disabled={!!saving} onClick={() => save("fixed", () => api.put("/api/admin/finance/fixed-costs", { monthlyCents: Math.round(Number(fixed) * 100) }))} className="gap-2">
                    {saving === "fixed" && <Loader2 className="h-4 w-4 animate-spin" />} Save
                  </Button>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base">Provider rates</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-muted-foreground">What each unit costs us, in millionths of a dollar (1250 is $0.00125). Changes apply to new sends only.</p>
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
                  {rates && PRICING_FIELDS.map(({ key, label, help }) => (
                    <div key={key} className="space-y-1.5">
                      <Label htmlFor={`rate-${key}`} className="text-xs font-semibold">{label}</Label>
                      <Input id={`rate-${key}`} type="number" min="0" value={rates[key] ?? 0} onChange={(e) => setRates((r) => ({ ...(r || {}), [key]: Number(e.target.value) }))} />
                      <p className="text-[11px] font-medium">${((rates[key] ?? 0) / 1_000_000).toFixed(6)}</p>
                      <p className="text-[11px] leading-snug text-muted-foreground">{help}</p>
                    </div>
                  ))}
                </div>
                <Button disabled={!!saving} onClick={() => save("rates", () => api.patch("/api/admin/messaging/pricing", { pricing: rates }))} className="gap-2">
                  {saving === "rates" && <Loader2 className="h-4 w-4 animate-spin" />} Save rates
                </Button>
              </CardContent>
            </Card>
          </div>

          <AiModels />
        </>
      ) : null}
    </div>
  );
}
