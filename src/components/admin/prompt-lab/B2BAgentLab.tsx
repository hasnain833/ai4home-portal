"use client";

import { createPortal } from "react-dom";
import { LiveNote, SetLiveMenu } from "@/components/admin/prompt-lab/LiveStatus";
import { agentBubble, chatBox, LabHead, labBody, labCard, labGrid, pillPrimary, promptBox, Segment, userBubble, versionRow } from "@/components/admin/prompt-lab/lab-ui";
import { pillButton, plainButton, primaryButton, StatusPill } from "@/components/admin/companies/company-info";

import { useCallback, useEffect, useRef, useState } from "react";
import { BookOpen, Check, ChevronRight, Copy, Eye, FilePenLine, Loader2, MessagesSquare, Radio, RotateCcw, Save, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch, errorMessage } from "@/lib/api";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import KnowledgeBasePanel from "@/components/admin/prompt-lab/KnowledgeBasePanel";

const API = "/api/admin/b2b-prompt-lab";

type Draft = { systemTemplate: string; toolDescription: string; kbEmptyText: string };
type Version = Draft & {
  id: string;
  label: string | null;
  isActive: boolean;
  isLive: boolean;
  setLiveAt: string | null;
  setLiveByName: string | null;
  createdByName: string | null;
  createdAt: string;
};
type LabData = {
  defaults: Draft;
  livePrompts: Draft;
  versions: Version[];
  currentDraft: Version | null;
  live: { source: "code-default" | "live-version"; versionId: string | null; label: string | null; setLiveAt: string | null; setLiveByName: string | null };
};
type ChatReply = { action: string; message: string; summary: string; slotLabel: string | null; sources: string[]; blockedBecause: string | null };
type Turn = { role: "user" | "agent"; content: string } & Partial<Omit<ChatReply, "message">>;
type Props = {
  /** Header elements the Set live button and the live status are rendered into. */
  liveSlot: HTMLElement | null;
  noteSlot: HTMLElement | null;
  onMetaChange: (meta: { edited: boolean; versions: number }) => void;
  historyOpen: boolean;
  onHistoryOpenChange: (open: boolean) => void;
};

const EDITOR_TABS = [["prompt", "Prompt"], ["kb", "Knowledge base", BookOpen]] as const;
const EMPTY_DRAFT: Draft = { systemTemplate: "", toolDescription: "", kbEmptyText: "" };
const ACTION_LABELS: Record<string, string> = { reply: "Reply", book: "Book meeting", handoff: "Hand off to a person", not_interested: "Not interested" };
const post = <T,>(path: string, body: object = {}) =>
  apiFetch<T>(`${API}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const pickDraft = ({ systemTemplate, toolDescription, kbEmptyText }: Draft): Draft => ({ systemTemplate, toolDescription, kbEmptyText });

function PromptSection({ title, hint, value, onChange, height }: { title: string; hint: string; value: string; onChange: (value: string) => void; height: string }) {
  return (
    <details className="group shrink-0 rounded-xl border">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-1.5 px-3.5 py-2.5 text-[13px] font-semibold [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" />
        {title}
        <span className="font-normal text-muted-foreground">— {hint}</span>
      </summary>
      <div className="px-3.5 pb-3.5">
        <Textarea aria-label={title} value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false} className={`${promptBox} ${height} min-h-0`} />
      </div>
    </details>
  );
}

export default function B2BAgentLab({ liveSlot, noteSlot, onMetaChange, historyOpen, onHistoryOpenChange }: Props) {
  const confirm = useConfirm();
  const [data, setData] = useState<LabData | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [tab, setTab] = useState<"prompt" | "kb">("prompt");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [leadName, setLeadName] = useState("Dana Cole");
  const [companyName, setCompanyName] = useState("Ridge Homes");
  const chatRef = useRef<HTMLDivElement>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    const result = await apiFetch<LabData>(API);
    setData(result);
    return result;
  }, []);

  useEffect(() => {
    let active = true;
    apiFetch<LabData>(API)
      .then((result) => {
        if (!active) return;
        setData(result);
        setDraft(pickDraft(result.currentDraft || result.livePrompts));
      })
      .catch((e) => toast.error(errorMessage(e)));
    return () => { active = false; };
  }, []);

  const edited = !!data && (Object.keys(EMPTY_DRAFT) as (keyof Draft)[]).some((key) => draft[key] !== data.defaults[key]);
  const versionCount = data?.versions.length ?? 0;
  useEffect(() => { onMetaChange({ edited, versions: versionCount }); }, [edited, versionCount, onMetaChange]);

  // Keep the newest message in view as the conversation grows.
  useEffect(() => {
    chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight, behavior: "smooth" });
  }, [turns, sending]);

  const update = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) toast.success(ok);
      return true;
    } catch (e) {
      toast.error(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveVersion = () => run(async () => {
    const out = await post<{ warnings: string[] }>("/versions", { ...draft, label });
    setLabel("");
    await load();
    out.warnings.forEach((w) => toast.warning(w));
  }, "Saved. Real leads keep the live prompt until you set this one live.");

  // Unsaved = the editor differs from the last saved draft (or the live prompt when there is none).
  const savedDraft = data ? pickDraft(data.currentDraft || data.livePrompts) : null;
  const dirty = !!savedDraft && (Object.keys(EMPTY_DRAFT) as (keyof Draft)[]).some((k) => draft[k] !== savedDraft[k]);
  const { dialog: unsavedDialog } = useUnsavedChanges({
    dirty,
    itemName: "the B2B agent prompt",
    onSave: saveVersion,
  });

  const setLive = async (version: Version) => {
    const ok = await confirm({
      title: `Put "${version.label || "this version"}" live?`,
      description: "The agent replies to real builders with no review, and it will use this prompt within about 30 seconds.",
      confirmText: "Set live",
      destructive: false,
    });
    if (!ok) return;
    await run(async () => {
      await post(`/versions/${version.id}/set-live`, { acknowledgeWarnings: true });
      await load();
      onHistoryOpenChange(false);
    }, "Prompt is live.");
  };

  const revert = async () => {
    const ok = await confirm({
      title: "Go back to the shipped prompt?",
      description: "Real leads will get the prompt that ships in code. Your saved versions stay in Versions.",
      confirmText: "Revert",
    });
    if (ok) await run(async () => { await post("/revert-to-defaults"); await load(); }, "Reverted to the shipped prompt.");
  };

  const openVersion = (version: Version) => run(async () => {
    await post(`/versions/${version.id}/set-current`);
    setDraft(pickDraft(version));
    await load();
    onHistoryOpenChange(false);
  });

  const deleteVersion = async (version: Version) => {
    const ok = await confirm({ title: `Delete "${version.label || "this version"}"?`, description: "This can't be undone.", confirmText: "Delete" });
    if (ok) await run(async () => { await apiFetch(`${API}/versions/${version.id}`, { method: "DELETE" }); await load(); });
  };

  const testContext = { leadName, companyName };

  const openPreview = () => run(async () => {
    const out = await post<{ prompt: string }>("/preview", { ...draft, ...testContext });
    setPreview(out.prompt);
  });

  const copyForRelease = async () => {
    try {
      await navigator.clipboard.writeText([
        "=== B2B_AGENT_SYSTEM ===", draft.systemTemplate, "",
        "=== B2B_AGENT_TOOL_DESCRIPTION ===", draft.toolDescription, "",
        "=== B2B_AGENT_KB_EMPTY_TEXT ===", draft.kbEmptyText,
      ].join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Could not copy to the clipboard.");
    }
  };

  const send = async () => {
    const text = input.trim();
    if (!text || sending) return;
    const next: Turn[] = [...turns, { role: "user", content: text }];
    setTurns(next);
    setInput("");
    setSending(true);
    try {
      const { message, ...details } = await post<ChatReply>("/chat", {
        ...draft,
        ...testContext,
        messages: next.map(({ role, content }) => ({ role, content })),
      });
      setTurns([...next, { role: "agent", content: message, ...details }]);
    } catch (e) {
      toast.error(errorMessage(e));
      setTurns(turns);
      setInput(text);
    } finally {
      setSending(false);
    }
  };

  if (!data) {
    return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading</p>;
  }

  const { live } = data;

  return (
    <>
      {unsavedDialog}
      {liveSlot && createPortal(
        <SetLiveMenu live={live} busy={busy} onRevert={revert} onChooseVersion={() => onHistoryOpenChange(true)} />,
        liveSlot,
      )}
      {noteSlot && createPortal(<LiveNote live={live} edited={edited} unsaved={dirty} />, noteSlot)}

      <div className={labGrid}>
        <section className={labCard}>
          <LabHead icon={FilePenLine} title="Prompt" aside={<Segment label="Editor view" items={EDITOR_TABS} value={tab} onChange={setTab} />} />
          <div className={labBody}>
            {tab === "kb" ? (
              <KnowledgeBasePanel agent="b2b" />
            ) : (
              <>
                <p className="shrink-0 text-[13px] text-muted-foreground">Lead details, open meeting times, knowledge-base passages and channel rules are added automatically. Prices and percentages that aren&apos;t in a knowledge-base document are always blocked.</p>
                <Textarea
                  aria-label="B2B sales agent system prompt"
                  value={draft.systemTemplate}
                  onChange={(e) => update({ systemTemplate: e.target.value })}
                  spellCheck={false}
                  className={promptBox}
                />
                <PromptSection title="Booking & escalation rules" hint="when it books, hands off, or marks a lead not interested" value={draft.toolDescription} onChange={(toolDescription) => update({ toolDescription })} height="h-40" />
                <PromptSection title="When the knowledge base finds nothing" hint="used when no document matches the message" value={draft.kbEmptyText} onChange={(kbEmptyText) => update({ kbEmptyText })} height="h-28" />
                <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                  <Input aria-label="Version name" value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)} placeholder="Name this version, e.g. softer pricing handoff" className="h-10 min-w-50 flex-1 rounded-xl" />
                  <Button variant="outline" className={plainButton} onClick={() => { setDraft(pickDraft(data.livePrompts)); toast.success("Reset to the prompt running in production."); }}>
                    <RotateCcw className="h-4 w-4" /> Reset
                  </Button>
                  <Button className={primaryButton} disabled={busy} onClick={saveVersion}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save draft
                  </Button>
                  <Button variant="outline" className={plainButton} onClick={copyForRelease}>
                    {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} Copy for release
                  </Button>
                </div>
              </>
            )}
          </div>
        </section>

        <section className={labCard}>
          <LabHead
            icon={MessagesSquare}
            title="Test conversation"
            hint={<>Uses the prompt on the left, the product guide and the B2B knowledge base (other agents can&apos;t see these documents). Nothing is sent, booked or saved.</>}
            aside={
              <Button variant="outline" className={pillButton} disabled={!turns.length} onClick={() => setTurns([])}>
                <RotateCcw className="h-3.5 w-3.5" /> Reset chat
              </Button>
            }
          />
          <div className="flex shrink-0 flex-wrap items-end gap-2.5">
            <div className="min-w-32 flex-1 space-y-1.5">
              <Label htmlFor="b2b-lab-lead">Lead</Label>
              <Input id="b2b-lab-lead" className="h-10 rounded-xl" value={leadName} maxLength={120} onChange={(e) => setLeadName(e.target.value)} />
            </div>
            <div className="min-w-32 flex-1 space-y-1.5">
              <Label htmlFor="b2b-lab-company">Company</Label>
              <Input id="b2b-lab-company" className="h-10 rounded-xl" value={companyName} maxLength={120} onChange={(e) => setCompanyName(e.target.value)} />
            </div>
            <Button variant="outline" disabled={busy} onClick={openPreview} className={plainButton}>
              <Eye className="h-4 w-4" /> Rendered prompt
            </Button>
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-3.5">
            <div ref={chatRef} className={chatBox}>
              {turns.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">Send a message as a builder replying to your campaign.</p>}
              {turns.map((turn, i) => (
                <div key={i} className={turn.role === "user" ? userBubble : agentBubble}>
                  {turn.action && (
                    <div className="mb-1 flex flex-wrap items-center gap-1.5">
                      <StatusPill tone="grey">{ACTION_LABELS[turn.action] || turn.action}</StatusPill>
                      {turn.slotLabel && <span className="text-xs text-muted-foreground">{turn.slotLabel}</span>}
                    </div>
                  )}
                  <p className="whitespace-pre-wrap wrap-break-word">{turn.content}</p>
                  {turn.blockedBecause && <p className="mt-1.5 text-xs font-medium text-[#b42318] dark:text-rose-300">Would be blocked and handed off: {turn.blockedBecause}.</p>}
                  {!!turn.sources?.length && <p className="mt-1.5 text-xs text-muted-foreground">Documents found: {turn.sources.join(", ")}</p>}
                  {turn.summary && <p className="mt-1 text-xs text-muted-foreground">Team note: {turn.summary}</p>}
                </div>
              ))}
              {sending && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
            </div>
            <div className="flex shrink-0 gap-2.5">
              <Input
                aria-label="Message from the lead"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void send(); } }}
                placeholder="Type as a builder replying to your campaign..."
                className="h-10 rounded-xl"
              />
              <Button className={`${primaryButton} shrink-0`} disabled={sending || !input.trim()} onClick={send}><Send className="h-4 w-4" /> Send</Button>
            </div>
          </div>
        </section>
      </div>

      <Dialog open={historyOpen} onOpenChange={onHistoryOpenChange}>
        <DialogContent className="max-h-[85vh] overflow-y-auto dark:[color-scheme:dark] sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Prompt history</DialogTitle>
            <DialogDescription>Open a version to edit or test it, which doesn&apos;t change what real leads get. Only Set live does that.</DialogDescription>
          </DialogHeader>
          {data.versions.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No saved versions yet. Save a prompt first, then set it live from here.</p>
          ) : (
            <ul className="min-w-0 space-y-2.5">
              {data.versions.map((v) => (
                <li key={v.id} className={versionRow}>
                  <div className="min-w-0 flex-1 basis-52">
                    <p className="truncate text-sm font-semibold">{v.label || "Untitled version"}</p>
                    <p className="mt-0.5 text-[12.5px] text-muted-foreground">{new Date(v.createdAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}{v.createdByName ? ` · ${v.createdByName}` : ""}</p>
                  </div>
                  {v.isLive && <StatusPill tone="green">Live</StatusPill>}
                  <Button variant="outline" className={pillButton} disabled={busy} onClick={() => openVersion(v)}>Open</Button>
                  {!v.isLive && <Button className={pillPrimary} disabled={busy} onClick={() => setLive(v)}><Radio className="h-3.5 w-3.5" /> Set live</Button>}
                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full text-[#b42318] hover:bg-[#b42318]/10 hover:text-[#b42318] dark:text-rose-300" aria-label={`Delete ${v.label || "version"}`} disabled={busy || v.isLive} onClick={() => deleteVersion(v)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={preview !== null} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto dark:[color-scheme:dark] sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Rendered prompt</DialogTitle>
            <DialogDescription>What the AI receives, with the test lead filled in.</DialogDescription>
          </DialogHeader>
          <pre className="whitespace-pre-wrap wrap-break-word rounded-xl border bg-[#f7fbfd] p-4 font-mono text-xs leading-relaxed dark:bg-white/5">{preview}</pre>
        </DialogContent>
      </Dialog>
    </>
  );
}
