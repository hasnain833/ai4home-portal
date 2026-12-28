"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Gauge, Loader2 } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Panel, plainButton, primaryButton } from "@/components/admin/companies/company-info";

type Hub = "warranty" | "sales";
type HubRates = Record<Hub, Record<string, number>>;
type Payload = { rates: HubRates; base: HubRates; overridden?: Record<Hub, boolean> };

const FIELDS: Record<Hub, [string, string, string][]> = {
  warranty: [
    ["hourlyRate", "Staff rate ($ an hour)", "What one hour of warranty staff costs, with benefits."],
    ["requestValue", "Request handled ($ each)", "Cost to take one homeowner request: look up the home, check coverage, reply."],
    ["afterHoursValue", "After-hours request ($ each)", "Extra cost of answering outside 9 am to 5 pm or on weekends, such as on-call pay."],
    ["nonEnglishValue", "Non-English contact ($ each)", "Cost of a translator or bilingual staff for one homeowner who writes in another language."],
    ["agentResolvedHours", "Agent resolved (hours saved)", "Staff time on an issue the agent fixed in the chat. 0.25 = 15 minutes."],
    ["escalatedHours", "Escalated ticket (hours saved)", "Staff time to write up one ticket for a trade. 0.4 = 24 minutes."],
    ["wastedTripShare", "Wasted trips avoided (0 to 1)", "Share of visits where a clear ticket saves a trip with the wrong trade or part. 0.2 = 20%."],
    ["truckRoll", "Truck roll ($ each)", "What one trade visit to the home costs."],
    ["reminderHours", "Reminder (hours saved)", "Staff time on one reminder call or message. 0.1 = 6 minutes."],
    ["firstFixValue", "First-time fix ($ each)", "Saved when the trade finishes in one visit: no return trip, no repeat call."],
  ],
  sales: [
    ["hourlyRate", "Salesperson rate ($ an hour)", "What one hour of a salesperson costs, with benefits."],
    ["engageHours", "Engage a lead (hours)", "Time to first reach a lead, qualify it and enter it in the CRM."],
    ["followUpHours", "One follow-up (hours)", "Time for one follow-up call or message. 0.1 = 6 minutes."],
    ["appointmentHours", "Book an appointment (hours)", "Time to set up one appointment. 0.75 = 45 minutes."],
    ["grossProfit", "Gross profit per sale ($)", "What the builder earns on one home sold, after building costs."],
    ["fteHours", "Working hours a month", "Hours one full-time salesperson works in a month."],
    ["personAttempts", "Salesperson attempts per lead", "How many times a salesperson usually tries a lead before giving up."],
  ],
};

const toDraft = (r: HubRates) =>
  Object.fromEntries((["warranty", "sales"] as Hub[]).map((h) => [h, Object.fromEntries(Object.entries(r[h]).map(([k, v]) => [k, String(v)]))])) as Record<Hub, Record<string, string>>;

/** Rates behind the hub dashboards' modeled savings. Without a company, edits the platform-wide rates. */
export function HubRatesForm({ endpoint, company }: { endpoint: string; company?: boolean }) {
  const [data, setData] = useState<Payload | null>(null);
  const [draft, setDraft] = useState<Record<Hub, Record<string, string>> | null>(null);
  const [saving, setSaving] = useState(false);

  const show = (p: Payload) => {
    setData(p);
    setDraft(toDraft(p.rates));
  };

  const load = useCallback(async () => {
    try {
      show(await api.get<Payload>(endpoint));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }, [endpoint]);

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  const save = async (rates: Record<Hub, Record<string, string>> | null) => {
    setSaving(true);
    try {
      show(await api.put<Payload>(endpoint, { rates: rates ?? {} }));
      toast.success(rates ? "Rates saved." : company ? "This company now uses the platform rates." : "Rates reset to the built-in defaults.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  if (!data || !draft) return <Loader2 className="mx-auto my-10 h-5 w-5 animate-spin text-muted-foreground" />;
  const custom = company && (data.overridden?.warranty || data.overridden?.sales);

  return (
    <Panel
      icon={Gauge}
      title="Dashboard savings rates"
      hint={
        company
          ? custom
            ? "This company has its own rates. Fields that differ from the platform rate show the platform value below them."
            : "This company uses the platform rates. Change a field only when this builder's real numbers are far from average, for example gross profit per home."
          : "These rates price the work the AI agents did, as if the builder's own team had done it. Every builder uses them unless their company page has its own rates, under Dashboard rates."
      }
      aside={<Button className={primaryButton} disabled={saving} onClick={() => save(draft)}>{saving ? "Saving…" : "Save rates"}</Button>}
    >
      <div className="space-y-6">
      {(["warranty", "sales"] as Hub[]).map((hub) => (
        <fieldset key={hub} className="space-y-4">
          <legend className="mb-3 text-base font-bold">{hub === "warranty" ? "Warranty dashboard" : "Sales dashboard"}</legend>
          <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            {FIELDS[hub].map(([key, label, hint]) => {
              const id = `rate-${hub}-${key}`;
              const differs = company && Number(draft[hub][key]) !== data.base[hub][key];
              return (
                <div key={key} className="grid content-start gap-1.5">
                  <Label htmlFor={id}>{label}</Label>
                  <Input
                    id={id}
                    className="h-10 rounded-xl"
                    type="number"
                    min={0}
                    step="any"
                    inputMode="decimal"
                    value={draft[hub][key] ?? ""}
                    aria-describedby={`${id}-hint`}
                    onChange={(e) => setDraft((d) => d && { ...d, [hub]: { ...d[hub], [key]: e.target.value } })}
                  />
                  <p id={`${id}-hint`} className="text-xs leading-snug text-muted-foreground">
                    {hint}
                    {differs && <span className="mt-0.5 block font-medium text-[#a15c07] dark:text-amber-300">Platform rate: {data.base[hub][key]}</span>}
                  </p>
                </div>
              );
            })}
          </div>
        </fieldset>
      ))}
      <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
        <Button variant="outline" className={plainButton} disabled={saving} onClick={() => save(null)}>
          {company ? "Use platform rates" : "Reset to built-in defaults"}
        </Button>
        <Button className={primaryButton} disabled={saving} onClick={() => save(draft)}>{saving ? "Saving…" : "Save rates"}</Button>
      </div>
      </div>
    </Panel>
  );
}
