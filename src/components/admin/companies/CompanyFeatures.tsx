"use client";

import { useCallback, useEffect, useState } from "react";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Info, Loader2, MessageSquare, ShoppingBag, Wrench, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { Panel, plainButton } from "./company-info";

type Feature = { key: string; name: string; description: string; workspace: "warranty" | "sales" | null };
type FeatureState = {
  defaults: Record<string, boolean>;
  catalog: Feature[];
  overrides: Record<string, boolean>;
  resolved: Record<string, boolean>;
  workspaces: { warranty: boolean; sales: boolean };
};

const GROUPS: { workspace: Feature["workspace"]; title: string; icon: LucideIcon }[] = [
  { workspace: "warranty", title: "Warranty workspace", icon: Wrench },
  { workspace: "sales", title: "Sales workspace", icon: ShoppingBag },
];
const TEXTING_GROUPS: typeof GROUPS = [{ workspace: null, title: "Texting feature", icon: MessageSquare }];

/**
 * The Super Admin's on/off switches for one builder company. Turning a feature off hides it from the
 * builder and pauses it; nothing is deleted. Workspaces themselves are switched on the Setup tab.
 * `texting` shows only the text message switch, for the Texting tab.
 */
export function CompanyFeatures({ companyId, canManage, workspacesKey, texting = false }: { companyId: string; canManage: boolean; workspacesKey: string; texting?: boolean }) {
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
  const groups = texting ? TEXTING_GROUPS : GROUPS;
  // Restoring defaults touches only the switches shown here.
  const shown = new Set(state.catalog.filter((f) => groups.some((g) => g.workspace === f.workspace)).map((f) => f.key));
  const kept = Object.fromEntries(Object.entries(state.overrides).filter(([key]) => !shown.has(key)));
  const overrideCount = Object.keys(state.overrides).length - Object.keys(kept).length;

  const toggle = (f: Feature, on: boolean) => {
    const next = { ...state.overrides };
    if (on === state.defaults[f.key]) delete next[f.key];
    else next[f.key] = on;
    save(next, f.key, `${f.name} ${on ? "switched on" : "switched off"}.`);
  };

  return (
    <div className="space-y-[22px]">
      {!texting && (
        <div className="flex items-start gap-2.5 rounded-[14px] bg-[#00b4d8]/10 px-3.5 py-3 text-[13.5px] leading-normal text-[#0b4f6b] dark:text-[#90e0ef]">
          <Info className="mt-0.5 h-[18px] w-[18px] shrink-0" aria-hidden="true" />
          <p>Features start with the plan defaults. These switches can allow or restrict individual features. Turning a feature off keeps its data.</p>
        </div>
      )}
      <div className={`grid items-start gap-[22px] ${texting ? "" : "lg:grid-cols-2"}`}>
      {groups.map((g) => {
        const items = state.catalog.filter((f) => f.workspace === g.workspace);
        const workspaceOff = g.workspace ? !state.workspaces[g.workspace] : false;
        return (
          <Panel key={g.title} icon={g.icon} title={g.title} hint={workspaceOff ? "Workspace is off, so all of these are off" : undefined}>
            <ul className="divide-y divide-border">
              {items.map((f) => {
                const checked = state.resolved[f.key] === true;
                return (
                  <li key={f.key} className="py-3.5 first:pt-0 last:pb-0">
                    <label className={`flex items-center gap-3.5 ${workspaceOff ? "opacity-50" : ""}`}>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">{f.name}</span>
                        <span className="mt-0.5 block text-[12.5px] text-muted-foreground">{f.description}</span>
                        {typeof state.overrides[f.key] === "boolean" && <span className="block text-xs font-medium text-[#00729e] dark:text-[#90e0ef]">Custom override</span>}
                      </span>
                      {saving === f.key && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
                      <Switch
                        checked={checked}
                        disabled={!canManage || workspaceOff || saving !== null}
                        onCheckedChange={(v) => toggle(f, v)}
                        aria-label={f.name}
                      />
                    </label>
                  </li>
                );
              })}
            </ul>
          </Panel>
        );
      })}
      </div>
      {canManage && overrideCount > 0 && (
        <Button type="button" variant="outline" className={plainButton} disabled={saving !== null} onClick={() => save(kept, "reset", "Plan defaults restored.")}>
          Restore plan defaults ({overrideCount} override{overrideCount === 1 ? "" : "s"})
        </Button>
      )}
    </div>
  );
}
