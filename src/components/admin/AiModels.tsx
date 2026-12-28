"use client";

import { useEffect, useState } from "react";
import { Bot, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { api, errorMessage } from "@/lib/api";
import { fieldSelect, Panel, primaryButton } from "@/components/admin/companies/company-info";

type Tier = "main" | "fast";
type Models = { options: { id: string; name: string }[]; current: Record<Tier, string>; server: Record<Tier, string> };

const TIERS: { id: Tier; label: string; help: string }[] = [
  { id: "main", label: "Main model", help: "Writes the agents' replies, campaigns and content." },
  { id: "fast", label: "Fast model", help: "Short background decisions, such as sorting a message. Cheaper and quicker." },
];

/** Which Claude models every agent uses. Super Admin only. */
export function AiModels() {
  const [state, setState] = useState<Models | null>(null);
  const [draft, setDraft] = useState<Record<Tier, string> | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get<Models>("/api/admin/ai-models").then(setState).catch((e) => toast.error(errorMessage(e)));
  }, []);

  if (!state) return null;
  const chosen = draft ?? state.current;
  const save = async () => {
    setSaving(true);
    try {
      setState(await api.put<Models>("/api/admin/ai-models", chosen));
      setDraft(null);
      toast.success("AI models saved. Every agent switches within 30 seconds.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel icon={Bot} title="AI models" hint="Used by every agent for every company. A new model gets a small test call before it is saved.">
      <div className="space-y-3.5">
        <div className="grid gap-4 sm:grid-cols-2">
          {TIERS.map(({ id, label, help }) => (
            <div key={id} className="space-y-1.5">
              <Label htmlFor={`model-${id}`}>{label}</Label>
              <select
                id={`model-${id}`}
                className={`${fieldSelect} truncate`}
                value={chosen[id]}
                disabled={saving}
                onChange={(e) => setDraft({ ...chosen, [id]: e.target.value })}
              >
                {!state.options.some((o) => o.id === chosen[id]) && <option value={chosen[id]} disabled>{chosen[id]} (server setting)</option>}
                {state.options.map((o) => <option key={o.id} value={o.id}>{o.name}{o.id === state.server[id] ? " (server default)" : ""}</option>)}
              </select>
              <p className="text-xs leading-snug text-muted-foreground">{help}</p>
            </div>
          ))}
        </div>
        <Button onClick={save} disabled={saving || !draft} className={primaryButton}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save models
        </Button>
      </div>
    </Panel>
  );
}
