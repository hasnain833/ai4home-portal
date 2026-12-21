"use client";

import { useCallback, useEffect, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";

type Feature = { key: string; name: string; description: string; workspace: "warranty" | "sales" | null };
type FeatureState = {
  defaults: Record<string, boolean>;
  catalog: Feature[];
  overrides: Record<string, boolean>;
  resolved: Record<string, boolean>;
  workspaces: { warranty: boolean; sales: boolean };
};

const GROUPS: { workspace: Feature["workspace"]; title: string }[] = [
  { workspace: "warranty", title: "Warranty workspace" },
  { workspace: "sales", title: "Sales workspace" },
];
const TEXTING_GROUPS: typeof GROUPS = [{ workspace: null, title: "Texting feature" }];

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
    <div className="space-y-4">
      {!texting && (
        <p className="text-sm text-muted-foreground">
          Features start with the plan defaults. These switches can allow or restrict individual features. Turning a feature off keeps its data.
        </p>
      )}
      <div className={`grid items-start gap-4 ${texting ? "" : "lg:grid-cols-2"}`}>
      {groups.map((g) => {
        const items = state.catalog.filter((f) => f.workspace === g.workspace);
        const workspaceOff = g.workspace ? !state.workspaces[g.workspace] : false;
        return (
          <div key={g.title} className="rounded-xl border border-border bg-card">
            <div className="flex items-center justify-between gap-2 border-b border-border px-5 py-4">
              <span className="text-[15px] font-semibold">{g.title}</span>
              {workspaceOff && <span className="text-[11px] text-muted-foreground">Workspace is off, so all of these are off</span>}
            </div>
            <ul className="divide-y divide-border">
              {items.map((f) => {
                const checked = state.resolved[f.key] === true;
                return (
                  <li key={f.key}>
                    <label className={`flex items-start gap-3 px-5 py-3 ${workspaceOff ? "opacity-50" : ""}`}>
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
      </div>
      {canManage && overrideCount > 0 && (
        <Button type="button" variant="outline" size="sm" disabled={saving !== null} onClick={() => save(kept, "reset", "Plan defaults restored.")}>
          Restore plan defaults ({overrideCount} override{overrideCount === 1 ? "" : "s"})
        </Button>
      )}
    </div>
  );
}
