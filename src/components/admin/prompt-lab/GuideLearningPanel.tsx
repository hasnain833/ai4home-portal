"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Loader2, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api";

type Step = { id: string; topicId: string; step: string; status: string; worked: number; failed: number };

const topicName = (id: string) => id.replaceAll("_", " ");

export default function GuideLearningPanel() {
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      setSteps((await api.get<{ steps: Step[] }>("/api/admin/warranty-guide")).steps);
    } catch (err) {
      setSteps([]);
      toast.error(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first load
    void load();
  }, [load]);

  const run = async (key: string, action: () => Promise<string>) => {
    setBusy(key);
    try {
      toast.success(await action());
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy("");
    }
  };

  const learn = () => run("learn", async () => {
    const r = await api.post<{ checked: number; drafted: number }>("/api/admin/warranty-guide/learn", {});
    return r.checked ? `Read ${r.checked} solved tickets, drafted ${r.drafted} new steps.` : "No new solved tickets with work notes.";
  });

  const review = (s: Step, approve: boolean) => run(s.id, async () => {
    await api.post(`/api/admin/warranty-guide/${s.id}/review`, { approve, step: edits[s.id] ?? s.step });
    return approve ? "Approved. The agent uses it within a minute." : "Removed.";
  });

  if (!steps) return <Loader2 className="mx-auto my-6 h-5 w-5 animate-spin text-muted-foreground" aria-label="Loading" />;

  const pending = steps.filter((s) => s.status === "PENDING");
  const used = steps.filter((s) => s.status !== "PENDING");

  return (
    <div className="space-y-5">
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-medium">Waiting for approval ({pending.length})</h3>
          <Button size="sm" className="gap-1.5" onClick={learn} disabled={Boolean(busy)}>
            {busy === "learn" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            Learn from solved tickets
          </Button>
        </div>
        {pending.length === 0 && (
          <p className="text-xs text-muted-foreground">Nothing to review. New steps are drafted from the work notes on solved tickets, and homeowners never see one before you approve it.</p>
        )}
        {pending.map((s) => (
          <div key={s.id} className="space-y-2 rounded-md border p-3">
            <p className="text-xs font-medium capitalize">{topicName(s.topicId)}</p>
            <Textarea aria-label={`Step for ${topicName(s.topicId)}`} rows={3} maxLength={600} value={edits[s.id] ?? s.step}
              onChange={(e) => setEdits((d) => ({ ...d, [s.id]: e.target.value }))} />
            <div className="flex gap-2">
              <Button size="sm" className="gap-1.5" disabled={Boolean(busy)} onClick={() => review(s, true)}><Check className="h-3.5 w-3.5" /> Approve</Button>
              <Button size="sm" variant="outline" className="gap-1.5" disabled={Boolean(busy)} onClick={() => review(s, false)}><X className="h-3.5 w-3.5" /> Reject</Button>
            </div>
          </div>
        ))}
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-medium">What works</h3>
        {used.length === 0 && <p className="text-xs text-muted-foreground">No results yet. They appear as homeowners try the steps.</p>}
        {used.map((s) => (
          <div key={s.id} className="flex items-start justify-between gap-3 border-b pb-2 text-xs last:border-0">
            <div className="min-w-0 space-y-0.5">
              <p className="font-medium capitalize">{topicName(s.topicId)}</p>
              <p className="text-muted-foreground">{s.step}</p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <Badge variant="outline">{s.worked + s.failed ? `Fixed ${s.worked} of ${s.worked + s.failed}` : "Not tried yet"}</Badge>
              {s.status === "APPROVED" && (
                <Button size="sm" variant="ghost" disabled={Boolean(busy)} onClick={() => review(s, false)}>Remove</Button>
              )}
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
