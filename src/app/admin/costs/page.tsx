"use client";

import { useCallback, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, errorMessage } from "@/lib/api";
import { AiModels } from "@/components/admin/AiModels";
import { HubRatesForm } from "@/components/admin/HubRatesForm";
import { FinanceView, type FinanceData } from "@/components/admin/FinanceView";

const PRICING_FIELDS = [
  { key: "EMAIL", label: "Email (per email)", help: "Brevo bills per plan: divide the monthly cost by the emails it includes." },
  { key: "TELNYX_SMS", label: "Telnyx (per segment)", help: "Telnyx long-code list price is $0.004." },
  { key: "FAILED_SEND", label: "Rejected send", help: "Normally free. Raise it only if the provider bills for these." },
];
const TABS = [["overview", "Overview"], ["settings", "Settings"]] as const;

export default function AdminFinancePage() {
  const [tab, setTab] = useState<"overview" | "settings">("overview");
  const [version, setVersion] = useState(0);
  const [fixed, setFixed] = useState("");
  const [rates, setRates] = useState<Record<string, number> | null>(null);
  const [saving, setSaving] = useState("");

  const loaded = useCallback((body: FinanceData) => {
    setRates(body.pricing);
    setFixed(String(body.overview.fixedCents / 100));
  }, []);

  const save = async (key: string, send: () => Promise<unknown>) => {
    setSaving(key);
    try {
      await send();
      toast.success("Saved");
      setVersion((v) => v + 1);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving("");
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 md:p-6">
      <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-serif text-3xl font-semibold md:text-4xl">Finance</h1>
          <p className="mt-1 text-sm text-muted-foreground">Revenue, real costs and profit. Only the Super Admin sees this page.</p>
        </div>
        <div role="tablist" aria-label="Finance sections" className="flex rounded-full bg-muted p-1">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`rounded-full px-5 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#b48c3c] ${tab === id ? "bg-[#0e1623] text-white" : "text-muted-foreground hover:text-foreground"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Kept mounted so switching tabs does not reload Stripe. */}
      <div hidden={tab !== "overview"}>
        <FinanceView key={version} endpoint="/api/admin/finance" onLoaded={loaded} />
      </div>

      {tab === "settings" && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-[1fr_2fr]">
            <Card>
              <CardHeader><CardTitle className="font-serif text-2xl">Fixed costs</CardTitle></CardHeader>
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
              <CardHeader><CardTitle className="font-serif text-2xl">Provider rates</CardTitle></CardHeader>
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
                <Button disabled={!!saving || !rates} onClick={() => save("rates", () => api.patch("/api/admin/messaging/pricing", { pricing: rates }))} className="gap-2">
                  {saving === "rates" && <Loader2 className="h-4 w-4 animate-spin" />} Save rates
                </Button>
              </CardContent>
            </Card>
          </div>

          <AiModels />

          <section className="space-y-3">
            <div>
              <h2 className="font-serif text-2xl font-semibold">Dashboard savings rates</h2>
              <p className="text-sm text-muted-foreground">Used for every builder&apos;s Warranty and Sales dashboards. Set a company&apos;s own rates on its page, under Dashboard rates.</p>
            </div>
            <HubRatesForm endpoint="/api/admin/hub-rates" />
          </section>
        </div>
      )}
    </div>
  );
}
