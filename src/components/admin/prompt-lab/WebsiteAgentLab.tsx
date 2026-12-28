"use client";

import { type ReactNode, useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { Button } from "@/components/ui/button";
import { FilePenLine, History, Loader2, RotateCcw } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { badNote, LabHead, labBody, labCard, promptBox } from "@/components/admin/prompt-lab/lab-ui";
import { pillButton, plainButton, primaryButton, StatusPill } from "@/components/admin/companies/company-info";

type Inquiry = { id: string; type: string; payload: { email?: string; name?: string }; adminSentAt: string | null; visitorSentAt: string | null; adminSmsSentAt: string | null; visitorSmsSentAt: string | null; attempts: number; nextAttemptAt: string; lastError: string | null };
type Conversation = { id: string; page: string; messages: { role: string; content: string }[]; draft: Record<string, string>; submittedAt: string | null; lastError: string | null; updatedAt: string };
type Activity = { prompt: string; defaultPrompt: string; warrantyPrompt: string; warrantyDefaultPrompt: string; productGuide: string; configuration: Record<string, boolean>; conversations: Conversation[]; inquiries: Inquiry[]; events: { action: string; targetId: string | null; metadata: unknown; createdAt: string }[] };
const endpoint = "/api/admin/prompt-lab/website-agent";
const json = (body: object, method = "PUT") => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

type PromptCardProps = { id: string; title: string; label: string; value: string; saved: string | null; busy: boolean; failed: boolean; onChange: (value: string) => void; onDefault: () => void; onSave: () => void; children: ReactNode };

function PromptCard({ id, title, label, value, saved, busy, failed, onChange, onDefault, onSave, children }: PromptCardProps) {
  return (
    <section className={labCard}>
      <LabHead
        icon={FilePenLine}
        title={title}
        hint={<label htmlFor={id}>{label}</label>}
        aside={
          <Button variant="outline" className={pillButton} disabled={busy || saved === null} onClick={onDefault}>
            <RotateCcw className="h-3.5 w-3.5" /> Load default
          </Button>
        }
      />
      <div className={labBody}>
        {saved === null ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            {!failed && <Loader2 className="h-4 w-4 animate-spin" />}
            {failed ? "Prompt unavailable." : "Loading..."}
          </p>
        ) : (
          <>
            <Textarea id={id} value={value} onChange={(event) => onChange(event.target.value)} maxLength={20000} rows={12} className={`${promptBox} min-h-80`} />
            {children}
            <div className="flex justify-end">
              <Button className={primaryButton} disabled={busy || value.trim() === saved} onClick={onSave}>Save &amp; go live</Button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

export default function WebsiteAgentLab() {
  const [data, setData] = useState<Activity | null>(null);
  const [prompt, setPrompt] = useState("");
  const [warrantyPrompt, setWarrantyPrompt] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  // Refreshes activity only: an unsaved edit in either prompt survives it.
  const load = useCallback(async () => {
    try { const result = await apiFetch<Activity>(endpoint); setData((old) => old ? { ...result, prompt: old.prompt, warrantyPrompt: old.warrantyPrompt } : result); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to load activity."); }
  }, []);
  useEffect(() => {
    let active = true;
    apiFetch<Activity>(endpoint).then((result) => {
      if (active) { setData(result); setPrompt(result.prompt); setWarrantyPrompt(result.warrantyPrompt); setError(""); }
    }).catch((e) => { if (active) setError(e instanceof Error ? e.message : "Unable to load activity."); });
    return () => { active = false; };
  }, []);
  const save = async (which: "sales" | "warranty") => {
    const value = which === "sales" ? prompt : warrantyPrompt;
    setBusy(true); setNotice("");
    try {
      await apiFetch(endpoint, json(which === "sales" ? { prompt: value } : { warrantyPrompt: value }));
      const stored = value.trim() || (which === "sales" ? data?.defaultPrompt : data?.warrantyDefaultPrompt) || "";
      if (which === "sales") setPrompt(stored); else setWarrantyPrompt(stored);
      setData((old) => old && (which === "sales" ? { ...old, prompt: stored } : { ...old, warrantyPrompt: stored }));
      setNotice(`${which === "sales" ? "Sales" : "Warranty"} prompt saved. New replies use these instructions.`);
      return true;
    }
    catch (e) { setError(e instanceof Error ? e.message : "Save failed."); return false; }
    finally { setBusy(false); }
  };
  const salesDirty = !!data && prompt.trim() !== data.prompt;
  const warrantyDirty = !!data && warrantyPrompt.trim() !== data.warrantyPrompt;
  const { dialog: unsavedDialog } = useUnsavedChanges({
    dirty: salesDirty || warrantyDirty,
    itemName: "the Website agent prompts",
    onSave: async () => (!salesDirty || await save("sales")) && (!warrantyDirty || await save("warranty")),
  });
  const retry = async (id: string) => {
    setBusy(true); setNotice("");
    try { const result = await apiFetch<{ failed?: boolean; skipped?: boolean }>(`${endpoint}/inquiries/${id}/retry`, json({}, "POST")); setNotice(result.skipped ? "Another attempt is running; refresh shortly." : result.failed ? "Attempt completed with errors. See the error below." : "Attempt completed. Provider acceptance statuses are shown below."); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Retry failed."); }
    finally { setBusy(false); }
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-[22px]">
      {unsavedDialog}
      {error && <p role="alert" className={badNote}>{error}</p>}
      {notice && <p role="status" className="rounded-xl bg-[#e6f6ef] px-3.5 py-2.5 text-[13px] text-[#0a6445] dark:bg-emerald-950/40 dark:text-emerald-200">{notice}</p>}
      <div className="grid gap-[22px] xl:grid-cols-2">
      <PromptCard id="website-prompt" title="Sales agent prompt" label="Conversation style and public product guidance" value={prompt} saved={data ? data.prompt : null} busy={busy} failed={!!error} onChange={setPrompt} onDefault={() => { if (data) setPrompt(data.defaultPrompt); }} onSave={() => void save("sales")}>
        <p className="text-[13px] text-muted-foreground">Consultation requests require visitor approval. Preferred meeting times remain subject to team confirmation.</p>
        <p className="text-[13px] text-muted-foreground">The built-in product guide and privacy rules are added to every reply automatically. Keep customer details and credentials out of this public-facing prompt.</p>
        {data && <details className="text-[13px] text-muted-foreground">
          <summary className="cursor-pointer">Built-in platform knowledge</summary>
          <pre className="mt-2 max-h-64 overflow-y-auto whitespace-pre-wrap rounded-xl border p-3 font-sans leading-relaxed">{data.productGuide}</pre>
        </details>}
      </PromptCard>
      <PromptCard id="website-warranty-prompt" title="Warranty agent prompt" label="How the website Warranty Assistant troubleshoots and when it logs a ticket" value={warrantyPrompt} saved={data ? data.warrantyPrompt : null} busy={busy} failed={!!error} onChange={setWarrantyPrompt} onDefault={() => { if (data) setWarrantyPrompt(data.warrantyDefaultPrompt); }} onSave={() => void save("warranty")}>
        <p className="text-[13px] text-muted-foreground">Used while the website Warranty Assistant helps a visitor. Safety steps, the 911 rules, no coverage promises and never asking for an email or address are added automatically and can&apos;t be removed here.</p>
        <p className="text-[13px] text-muted-foreground">Website only: the warranty agent homeowners use in the portal is not affected.</p>
      </PromptCard>
      <section className={`${labCard} xl:col-span-2`}>
        <LabHead
          icon={History}
          title="Website activity"
          hint="Review website conversations and consultation notifications. Requests remain pending until the team confirms a meeting time."
          aside={<Button variant="outline" className={plainButton} disabled={busy} onClick={() => void load()}>Refresh activity</Button>}
        />
        <div className="min-w-0 space-y-3.5 text-sm">
          {data ? <>
        <div className="flex flex-wrap gap-2">{Object.entries(data.configuration).map(([key, configured]) => <StatusPill key={key} tone={configured ? "green" : "red"}>{key}: {configured ? "configured" : "missing"}</StatusPill>)}</div>
        <p className="text-xs text-muted-foreground">Configuration checks confirm presence only. They do not prove provider access, worker synchronization, or delivery.</p>
        <details open><summary className="cursor-pointer font-semibold">Notification attempts ({data.inquiries.length} recent inquiries)</summary>
          <p className="my-2 text-xs text-muted-foreground">Accepted means the sending provider accepted the message; inbox receipt and handset delivery are not verified. SMS is attempted once; further SMS attempts require the retry button. Pending emails retry automatically.</p>
          <div className="max-h-96 space-y-2.5 overflow-auto dark:[color-scheme:dark]">{data.inquiries.map((item) => <div key={item.id} className="space-y-1 rounded-[14px] border px-3.5 py-3 text-[13px]">
            <p className="text-sm font-semibold">{item.payload.name || item.payload.email} · {item.type === "CONSULTATION" ? "Product Consultation" : item.type}</p><p className="break-all text-xs text-muted-foreground">{item.id}</p>
            <p>Team email: {item.adminSentAt ? "accepted" : "pending"} · Visitor email: {item.visitorSentAt ? "accepted" : "pending"}</p>
            {["CONSULTATION", "BOOKING"].includes(item.type) && <p>Team SMS: {item.adminSmsSentAt ? "accepted" : "not sent"} · Visitor SMS: {item.visitorSmsSentAt ? "accepted" : "not sent"} · Automatic SMS retries off</p>}
            <p>Attempts: {item.attempts}{(!item.adminSentAt || !item.visitorSentAt) ? ` · Next email retry eligible: ${new Date(item.nextAttemptAt).toLocaleString()}` : ""}</p>
            {item.lastError && <p className="whitespace-pre-wrap text-[#b42318] dark:text-rose-300">{item.lastError}</p>}
            <Button variant="outline" className={`${pillButton} mt-1.5`} disabled={busy} onClick={() => void retry(item.id)}>Retry pending notifications</Button>
          </div>)}{!data.inquiries.length && <p className="py-2 text-sm">No inquiries recorded.</p>}</div>
        </details>
        <details><summary className="cursor-pointer font-semibold">Website conversations ({data.conversations.length} recent)</summary>
          <div className="mt-2.5 max-h-[36rem] space-y-2.5 overflow-auto dark:[color-scheme:dark]">{data.conversations.map((chat) => <details key={chat.id} className="space-y-1 rounded-[14px] border px-3.5 py-3 text-[13px]"><summary className="cursor-pointer break-all">{chat.draft.name || "Visitor"} · {chat.submittedAt ? "Request submitted" : "Conversation"} · {new Date(chat.updatedAt).toLocaleString()}</summary>
            <p className="my-2 break-all text-xs">Conversation: {chat.id} · Page: {chat.page}</p>{chat.lastError && <p className="text-[#b42318] dark:text-rose-300">{chat.lastError}</p>}
            {chat.messages.map((message, index) => <p key={index} className="my-2 whitespace-pre-wrap"><strong>{message.role === "user" ? "Visitor" : "Assistant"}:</strong> {message.content}</p>)}
          </details>)}</div>
        </details>
        <details><summary className="cursor-pointer font-semibold">API activity ({data.events.length} recent events)</summary><div className="mt-2.5 max-h-80 space-y-2.5 overflow-auto dark:[color-scheme:dark]">{data.events.map((event, index) => <div key={index} className="rounded-[14px] border px-3.5 py-3 text-xs break-all"><p>{new Date(event.createdAt).toLocaleString()} · {event.action}</p><p>Conversation: {event.targetId || "none"}</p><pre className="whitespace-pre-wrap">{JSON.stringify(event.metadata, null, 2)}</pre></div>)}</div></details>

          </> : <p className="text-sm text-muted-foreground">{error ? "Activity unavailable." : "Loading activity…"}</p>}
        </div>
      </section>
      </div>
    </div>
  );
}
