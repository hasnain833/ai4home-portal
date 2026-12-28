"use client";

import { useEffect, useState } from "react";
import { BookOpen, FilePenLine, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import KnowledgeBasePanel from "@/components/admin/prompt-lab/KnowledgeBasePanel";
import { LabHead, labBody, labCard, promptBox, Segment, tokenChip } from "@/components/admin/prompt-lab/lab-ui";
import { chipClass, plainButton, primaryButton } from "@/components/admin/companies/company-info";
import { api, errorMessage } from "@/lib/api";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";

type Placeholder = { token: string; description: string; required: boolean };
type CoachPrompt = {
  key: string;
  label: string;
  description: string;
  placeholders: Placeholder[];
  defaultPrompt: string;
  prompt: string;
  isDefault: boolean;
};

const EDITOR_TABS = [["prompt", "Prompts"], ["kb", "Knowledge base", BookOpen]] as const;
const API = "/api/admin/sales-coach/prompts";

/** Prompt Lab tab for the builders' Sales Coach: four prompts (save = live for every builder) and its shared knowledge base. */
export default function SalesCoachLab() {
  const [saved, setSaved] = useState<CoachPrompt[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [active, setActive] = useState("buyer");
  const [tab, setTab] = useState<"prompt" | "kb">("prompt");
  const [saving, setSaving] = useState(false);

  const load = () =>
    api.get<{ prompts: CoachPrompt[] }>(API)
      .then((data) => {
        setSaved(data.prompts);
        setDrafts(Object.fromEntries(data.prompts.map((p) => [p.key, p.prompt])));
      })
      .catch((e) => toast.error(errorMessage(e)));

  useEffect(() => {
    void load();
  }, []);

  const current = saved?.find((p) => p.key === active);
  const dirtyKeys = (saved ?? []).filter((p) => drafts[p.key] !== p.prompt).map((p) => p.key);

  const save = async (prompts: Record<string, string>) => {
    setSaving(true);
    try {
      await api.put(API, { prompts });
      toast.success("Saved — the next role-play message uses it");
      await load();
      return true;
    } catch (e) {
      toast.error(errorMessage(e));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const { dialog: unsavedDialog } = useUnsavedChanges({
    dirty: dirtyKeys.length > 0,
    itemName:
      dirtyKeys.length === 1
        ? `the "${saved?.find((p) => p.key === dirtyKeys[0])?.label ?? dirtyKeys[0]}" coach prompt`
        : `${dirtyKeys.length} Sales Coach prompts`,
    onSave: () => save(Object.fromEntries(dirtyKeys.map((k) => [k, drafts[k]]))),
  });

  return (
    <section className={`${labCard} flex-1`}>
      {unsavedDialog}
      <LabHead
        icon={FilePenLine}
        title="Sales Coach"
        hint="Builders on Premium use it in Sales Hub, Sales Coach."
        aside={<Segment label="Editor view" items={EDITOR_TABS} value={tab} onChange={setTab} />}
      />

      <div className={labBody}>
        {tab === "kb" ? (
          <>
            <p className="shrink-0 text-[13px] text-muted-foreground">
              General home-selling material for every builder: objection scripts, discovery guides, fair-housing
              basics. Only the Sales Coach reads these. Each builder&apos;s own sales knowledge base supplies their
              homes, prices and incentives.
            </p>
            <KnowledgeBasePanel agent="coach" />
          </>
        ) : !saved || !current ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : (
          <>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {saved.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setActive(p.key)}
                  aria-pressed={active === p.key}
                  className={chipClass(active === p.key)}
                >
                  {p.label}
                  {dirtyKeys.includes(p.key) ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-[#d9822b]" title="Unsaved changes" />
                  ) : (
                    !p.isDefault && <span className="h-1.5 w-1.5 rounded-full bg-[#00b4d8]" title="Edited" />
                  )}
                </button>
              ))}
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5">
              <p className="min-w-0 flex-1 basis-60 text-[13px] text-muted-foreground">{current.description}</p>
              <Button
                variant="outline"
                className={plainButton}
                disabled={saving || (current.isDefault && drafts[active] === current.defaultPrompt)}
                onClick={() => save({ [active]: "" })}
              >
                <RotateCcw className="h-4 w-4" /> Reset to built-in
              </Button>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              {current.placeholders.map((p) => (
                <code
                  key={p.token}
                  title={p.description}
                  className={`${tokenChip} text-muted-foreground`}
                >
                  {`{{${p.token}}}`}
                  {p.required && "*"}
                </code>
              ))}
              <span className="text-xs text-muted-foreground">* must stay in the prompt</span>
            </div>

            <Textarea
              value={drafts[active] ?? ""}
              onChange={(e) => setDrafts({ ...drafts, [active]: e.target.value })}
              aria-label={`${current.label} prompt`}
              className={`${promptBox} min-h-80`}
            />

            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5">
              <p className="text-[13px] text-muted-foreground">
                Scenarios, the scoring rubric and its weights stay in code.
              </p>
              <Button
                className={primaryButton}
                disabled={saving || !dirtyKeys.length}
                onClick={() => save(Object.fromEntries(dirtyKeys.map((k) => [k, drafts[k]])))}
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                Save &amp; go live{dirtyKeys.length > 1 ? ` (${dirtyKeys.length})` : ""}
              </Button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
