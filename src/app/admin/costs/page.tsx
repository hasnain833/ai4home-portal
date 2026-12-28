"use client";

import { useCallback, useState } from "react";
import { ChartColumn, Coins, Loader2, Server, Settings } from "lucide-react";
import { Tabs } from "radix-ui";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, errorMessage } from "@/lib/api";
import { AiModels } from "@/components/admin/AiModels";
import { HubRatesForm } from "@/components/admin/HubRatesForm";
import { FinanceView, type FinanceData } from "@/components/admin/FinanceView";
import { Panel, primaryButton } from "@/components/admin/companies/company-info";

const PRICING_FIELDS = [
  { key: "EMAIL", label: "Email (per email)", help: "Brevo bills per plan: divide the monthly cost by the emails it includes." },
  { key: "TELNYX_SMS", label: "Telnyx (per segment)", help: "Telnyx long-code list price is $0.004." },
  { key: "FAILED_SEND", label: "Rejected send", help: "Normally free. Raise it only if the provider bills for these." },
];
const TABS = [["overview", "Overview", ChartColumn], ["settings", "Settings", Settings]] as const;
const TAB_CLASS =
  "inline-flex h-11 shrink-0 items-center gap-2 border-b-2 border-transparent px-2.5 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#00b4d8] data-[state=active]:border-[#00b4d8] data-[state=active]:font-bold data-[state=active]:text-[#00729e] sm:px-3.5 dark:data-[state=active]:text-[#90e0ef]";

export default function AdminFinancePage() {
  const [tab, setTab] = useState<"overview" | "settings">("overview");
  const [version, setVersion] = useState(0);
  const [fixed, setFixed] = useState("");
  const [rates, setRates] = useState<Record<string, number> | null>(null);
  const [saving, setSaving] = useState("");
  // The overview draws its month, Refresh and Export buttons here, beside the title.
  const [toolbar, setToolbar] = useState<HTMLElement | null>(null);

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
    <Tabs.Root value={tab} onValueChange={(v) => setTab(v as typeof tab)} className="w-full min-w-0">
      <div className="mb-[22px] flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] leading-tight font-bold tracking-tight sm:text-[32px]">Finance</h1>
          <p className="mt-1 text-[15px] text-muted-foreground">Revenue, real costs and profit. Only the Super Admin sees this page.</p>
        </div>
        <div ref={setToolbar} hidden={tab !== "overview"} />
      </div>

      <Tabs.List aria-label="Finance sections" className="no-scrollbar mb-[22px] flex gap-1 overflow-x-auto border-b border-border">
        {TABS.map(([id, label, Icon]) => (
          <Tabs.Trigger key={id} value={id} className={TAB_CLASS}><Icon className="h-[18px] w-[18px]" aria-hidden="true" /> {label}</Tabs.Trigger>
        ))}
      </Tabs.List>

      {/* Kept mounted so switching tabs does not reload Stripe. */}
      <Tabs.Content value="overview" forceMount className="outline-none data-[state=inactive]:hidden">
        <FinanceView key={version} endpoint="/api/admin/finance" onLoaded={loaded} toolbar={toolbar} />
      </Tabs.Content>

      <Tabs.Content value="settings" className="space-y-[22px] outline-none">
        <div className="grid gap-[22px] xl:grid-cols-2">
          <Panel icon={Server} title="Fixed costs" hint="Hosting, the Brevo plan, Telnyx numbers and other tools, per month.">
            <div className="space-y-3.5">
              <div className="space-y-1.5">
                <Label htmlFor="fixed-costs">Monthly total (USD)</Label>
                <Input id="fixed-costs" type="number" min={0} step={0.01} value={fixed} onChange={(e) => setFixed(e.target.value)} className="h-10 rounded-xl" />
              </div>
              <Button disabled={!!saving} onClick={() => save("fixed", () => api.put("/api/admin/finance/fixed-costs", { monthlyCents: Math.round(Number(fixed) * 100) }))} className={primaryButton}>
                {saving === "fixed" && <Loader2 className="h-4 w-4 animate-spin" />} Save
              </Button>
            </div>
          </Panel>

          <AiModels />
        </div>

        <Panel
          icon={Coins}
          title="Provider rates"
          hint="What each unit costs us, in millionths of a dollar (1250 is $0.00125). Changes apply to new sends only."
          aside={
            <Button disabled={!!saving || !rates} onClick={() => save("rates", () => api.patch("/api/admin/messaging/pricing", { pricing: rates }))} className={primaryButton}>
              {saving === "rates" && <Loader2 className="h-4 w-4 animate-spin" />} Save rates
            </Button>
          }
        >
          <div className="grid gap-x-[22px] gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            {rates && PRICING_FIELDS.map(({ key, label, help }) => (
              <div key={key} className="space-y-1.5">
                <Label htmlFor={`rate-${key}`}>{label}</Label>
                <Input id={`rate-${key}`} type="number" min="0" value={rates[key] ?? 0} onChange={(e) => setRates((r) => ({ ...(r || {}), [key]: Number(e.target.value) }))} className="h-10 rounded-xl" />
                <p className="text-xs font-medium tabular-nums">${((rates[key] ?? 0) / 1_000_000).toFixed(6)}</p>
                <p className="text-xs leading-snug text-muted-foreground">{help}</p>
              </div>
            ))}
          </div>
        </Panel>

        <HubRatesForm endpoint="/api/admin/hub-rates" />
      </Tabs.Content>
    </Tabs.Root>
  );
}
