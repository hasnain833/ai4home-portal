"use client";

import { useCallback, useEffect, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";

type Feature = { key: string; name: string; description: string; workspace: "warranty" | "sales" | null };
type FeatureState = {
  plan: string;
  plans: { id: string; name: string }[];
  defaults: Record<string, boolean>;
  catalog: Feature[];
  overrides: Record<string, boolean>;
  resolved: Record<string, boolean>;
  workspaces: { warranty: boolean; sales: boolean };
  setupFee: { cents: number | null; paidAt: string | null };
};

const GROUPS: { workspace: Feature["workspace"]; title: string }[] = [
  { workspace: "warranty", title: "Warranty workspace" },
  { workspace: "sales", title: "Sales workspace" },
  { workspace: null, title: "Messaging" },
];

/**
 * The Super Admin's on/off switches for one builder company. Turning a feature off hides it from the
 * builder and pauses it; nothing is deleted. Workspaces themselves are switched from the Workspaces chips.
 */
export function CompanyFeatures({ companyId, canManage, workspacesKey }: { companyId: string; canManage: boolean; workspacesKey: string }) {
  const [state, setState] = useState<FeatureState | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const url = `/api/admin/companies/${companyId}/features`;

  const load = useCallback(async () => {
    try {
      setState(await api.get<FeatureState>(url));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }, [url]);

  // Reload when the workspace switches change, so greyed-out groups stay right.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load and workspace changes
    load();
  }, [load, workspacesKey]);

  const save = async (overrides: Record<string, boolean>, busyKey: string, done: string) => {
    setSaving(busyKey);
    try {
      setState(await api.put<FeatureState>(url, { overrides }));
      toast.success(done);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(null);
    }
  };

  if (!state) return <p className="text-xs text-muted-foreground">Loading features…</p>;
  const overrideCount = Object.keys(state.overrides).length;

  const changePlan = async (plan: string) => {
    setSaving("plan");
    try {
      setState(await api.patch<FeatureState>(`/api/admin/companies/${companyId}/plan`, { plan }));
      toast.success("Company plan updated.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(null);
    }
  };

  const changeSetupFee = async (dollars: number | null) => {
    setSaving("setupFee");
    try {
      setState(await api.patch<FeatureState>(`/api/admin/companies/${companyId}/setup-fee`, { dollars }));
      toast.success(dollars === null ? "Setup fee removed." : "Setup fee saved.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(null);
    }
  };

  const toggle = (f: Feature, on: boolean) => {
    const next = { ...state.overrides };
    if (on === state.defaults[f.key]) delete next[f.key];
    else next[f.key] = on;
    save(next, f.key, `${f.name} ${on ? "switched on" : "switched off"}.`);
  };

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <label htmlFor={`plan-${companyId}`} className="text-sm font-medium">Company plan</label>
        <select
          id={`plan-${companyId}`}
          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring"
          value={state.plan}
          disabled={!canManage || saving !== null}
          onChange={(event) => changePlan(event.target.value)}
        >
          {state.plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name}</option>)}
        </select>
        <p className="text-xs text-muted-foreground">Plan changes apply immediately. Existing feature overrides are kept. A paid Stripe subscription sets the plan on its next update. Enterprise: set the plan here and bill by Stripe invoice.</p>
      </div>
      <form
        key={`${state.setupFee.cents}`}
        className="space-y-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          const raw = String(new FormData(event.currentTarget).get("setupFee") || "").trim();
          changeSetupFee(raw === "" ? null : Number(raw));
        }}
      >
        <label htmlFor={`setup-fee-${companyId}`} className="text-sm font-medium">Premium setup fee (USD)</label>
        {state.setupFee.paidAt ? (
          <p className="text-sm">${(state.setupFee.cents ?? 0) / 100} paid on {new Date(state.setupFee.paidAt).toLocaleDateString()}.</p>
        ) : (
          <div className="flex gap-2">
            <input
              id={`setup-fee-${companyId}`}
              name="setupFee"
              type="number"
              min={500}
              max={1500}
              step={1}
              placeholder="No setup fee"
              defaultValue={state.setupFee.cents === null ? "" : state.setupFee.cents / 100}
              disabled={!canManage || saving !== null}
              className="h-10 w-40 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring"
            />
            {canManage && <Button type="submit" variant="outline" disabled={saving !== null}>Save fee</Button>}
          </div>
        )}
        <p className="text-xs text-muted-foreground">Charged once when the builder subscribes to Premium. $500 to $1,500; leave empty for none.</p>
      </form>
      <p className="text-xs text-muted-foreground">
        Features start with the plan defaults. These switches can allow or restrict individual features. Turning a feature off keeps its data.
      </p>
      {GROUPS.map((g) => {
        const items = state.catalog.filter((f) => f.workspace === g.workspace);
        const workspaceOff = g.workspace ? !state.workspaces[g.workspace] : false;
        return (
          <div key={g.title} className="rounded-lg border border-border">
            <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/40 px-3 py-2">
              <span className="text-xs font-semibold">{g.title}</span>
              {workspaceOff && <span className="text-[11px] text-muted-foreground">Workspace is off, so all of these are off</span>}
            </div>
            <ul className="divide-y divide-border">
              {items.map((f) => {
                const checked = state.resolved[f.key] === true;
                return (
                  <li key={f.key}>
                    <label className={`flex items-start gap-3 px-3 py-2 ${workspaceOff ? "opacity-50" : ""}`}>
                      <Checkbox
                        className="mt-0.5"
                        checked={checked}
                        disabled={!canManage || workspaceOff || saving !== null}
                        onCheckedChange={(v) => toggle(f, v === true)}
                        aria-label={f.name}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">{f.name}</span>
                        <span className="block text-xs text-muted-foreground">{f.description}</span>
                        {typeof state.overrides[f.key] === "boolean" && <span className="block text-xs text-muted-foreground">Custom override</span>}
                      </span>
                      {saving === f.key && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
      {canManage && overrideCount > 0 && (
        <Button type="button" variant="outline" size="sm" disabled={saving !== null} onClick={() => save({}, "reset", "Plan defaults restored.")}>
          Restore plan defaults ({overrideCount} overrides)
        </Button>
      )}
    </div>
  );
}
