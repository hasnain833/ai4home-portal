"use client";

import { useEffect, useState } from "react";
import { BookOpen, FilePenLine, Loader2, MessagesSquare, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { HelpChatPanel } from "@/components/layout/HelpChat";
import KnowledgeBasePanel from "@/components/admin/prompt-lab/KnowledgeBasePanel";
import { LabHead, labBody, labCard, labGrid, promptBox, Segment, tokenChip } from "@/components/admin/prompt-lab/lab-ui";
import { plainButton, primaryButton } from "@/components/admin/companies/company-info";
import { api, errorMessage } from "@/lib/api";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";

type Placeholder = { token: string; description: string };
type HelpAgent = { prompt: string; isDefault: boolean; defaultPrompt: string; placeholders: Placeholder[] };

const EDITOR_TABS = [["prompt", "Prompt"], ["kb", "Knowledge base", BookOpen]] as const;

export default function HelpAgentLab() {
  const [agent, setAgent] = useState<HelpAgent | null>(null);
  const [prompt, setPrompt] = useState("");
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<"prompt" | "kb">("prompt");

  useEffect(() => {
    api.get<HelpAgent>("/api/admin/help-agent")
      .then((data) => {
        setAgent(data);
        setPrompt(data.prompt);
      })
      .catch((e) => toast.error(errorMessage(e)));
  }, []);

  const save = async (value: string) => {
    setSaving(true);
    try {
      const data = await api.put<{ isDefault: boolean }>("/api/admin/help-agent", { prompt: value });
      const next = value.trim() ? value : agent!.defaultPrompt;
      setAgent({ ...agent!, prompt: next, isDefault: data.isDefault });
      setPrompt(next);
      toast.success(data.isDefault ? "Using the built-in prompt" : "Saved — builders get it on their next question");
      return true;
    } catch (e) {
      toast.error(errorMessage(e));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const dirty = agent !== null && prompt !== agent.prompt;
  const { dialog: unsavedDialog } = useUnsavedChanges({
    dirty,
    itemName: "the Help agent prompt",
    onSave: () => save(prompt),
  });

  return (
    <div className={labGrid}>
      {unsavedDialog}
      <section className={labCard}>
        <LabHead icon={FilePenLine} title="Prompt" aside={<Segment label="Editor view" items={EDITOR_TABS} value={tab} onChange={setTab} />} />
        <div className={labBody}>
          {tab === "kb" ? (
            <KnowledgeBasePanel agent="help" />
          ) : !agent ? (
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          ) : (
            <>
              <div className="flex shrink-0 flex-wrap gap-1.5">
                {agent.placeholders.map((p) => (
                  <code
                    key={p.token}
                    title={p.description}
                    className={`${tokenChip} text-muted-foreground`}
                  >
                    {`{{${p.token}}}`}
                  </code>
                ))}
              </div>
              <Textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                aria-label="Help Agent prompt"
                className={promptBox}
              />
              <p className="shrink-0 text-[13px] text-muted-foreground">
                <code>{"{{portalGuide}}"}</code> adds the built-in guide to every page and workflow in the portal.
                Upload docs on the Knowledge base tab for anything else.
              </p>
              <div className="flex shrink-0 flex-wrap justify-end gap-2.5">
                <Button
                  variant="outline"
                  className={plainButton}
                  onClick={() => save("")}
                  disabled={saving || (agent.isDefault && !dirty)}
                >
                  <RotateCcw className="h-4 w-4" /> Reset to built-in
                </Button>
                <Button className={primaryButton} onClick={() => save(prompt)} disabled={saving || !dirty}>
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  Save &amp; go live
                </Button>
              </div>
            </>
          )}
        </div>
      </section>

      <section className={labCard}>
        <LabHead icon={MessagesSquare} title="Test the Help Agent" hint="Uses the prompt on the left, saved or not." />
        {/* The chat is the same one builders open from Help; only its colors follow this page. */}
        <HelpChatPanel
          draftPrompt={dirty ? prompt : undefined}
          className="min-h-96 flex-1 max-xl:max-h-[36rem] xl:min-h-0 [&_.justify-end>div]:bg-[#00729e] [&_button[type=submit]]:h-10 [&_button[type=submit]]:w-10 [&_button[type=submit]]:rounded-xl [&_button[type=submit]]:bg-[#00729e] [&_textarea]:rounded-xl"
        />
      </section>
    </div>
  );
}
