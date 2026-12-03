"use client";

import { useCallback, useEffect, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";

type Feature = { key: string; name: string; description: string; workspace: "warranty" | "sales" | null };
type FeatureState = {
  catalog: Feature[];
  overrides: Record<string, boolean>;
  resolved: Record<string, boolean>;
  workspaces: { warranty: boolean; sales: boolean };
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
  const off = Object.values(state.overrides).filter((v) => v === false).length;

  const toggle = (f: Feature, on: boolean) => {
    const next = { ...state.overrides };
    if (on) delete next[f.key];
    else next[f.key] = false;
    save(next, f.key, `${f.name} ${on ? "switched on" : "switched off"}.`);
  };

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        Switched-off features disappear for this builder (Admins and Staff see them as &ldquo;not included&rdquo;). Their data is kept and comes back when switched on.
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
                const checked = !workspaceOff && state.overrides[f.key] !== false;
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
      {canManage && off > 0 && (
        <Button type="button" variant="outline" size="sm" disabled={saving !== null} onClick={() => save({}, "reset", "All features switched on.")}>
          Switch everything back on ({off} off)
        </Button>
      )}
    </div>
  );
}
