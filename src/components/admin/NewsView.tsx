"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, ExternalLink, Loader2, Newspaper, PenLine, RefreshCcw, Sparkles, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api";
import { useDirty, useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { sendJson } from "@/lib/b2b-store";
import NewsSourcesDialog from "@/components/admin/NewsSourcesDialog";
import { Panel, StatusPill, adminCard, chipClass, dangerText, plainButton, primaryButton, textLink } from "@/components/admin/companies/company-info";

type Status = "CANDIDATE" | "DRAFT" | "PUBLISHED" | "REJECTED";
type Post = {
  id: string;
  status: Status;
  origin: "SCRAPED" | "AI" | "MANUAL";
  title: string;
  summary: string;
  originalUrl: string;
  source: string;
  sources: { id: string; title: string; url: string; source: string }[] | null;
  articleDate: string;
  publishedAt: string | null;
  publishedByName: string | null;
};
type Editing = { id?: string; title: string; summary: string; originalUrl: string; source: string };

const API = "/api/admin/news";
const TABS: { value: Status; label: string }[] = [
  { value: "CANDIDATE", label: "To review" },
  { value: "DRAFT", label: "Drafts" },
  { value: "PUBLISHED", label: "Published" },
  { value: "REJECTED", label: "Rejected" },
];
const ORIGIN: Record<Post["origin"], string> = { SCRAPED: "Scraped", AI: "AI combined", MANUAL: "Written" };
const mutedPill = "inline-flex items-center rounded-full bg-[#eef3f6] px-2.5 py-[3px] text-[11.5px] font-semibold text-[#3d5468] dark:bg-white/10 dark:text-slate-300";
const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });

/** Super Admin → Content → News: builders only see what is published here. */
export default function NewsView() {
  const [tab, setTab] = useState<Status>("CANDIDATE");
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [counts, setCounts] = useState<Partial<Record<Status, number>>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const { dialog: editGuard, confirmDiscard } = useUnsavedChanges({
    dirty: useDirty(editing, !!editing),
    itemName: editing?.title ? `"${editing.title}"` : "this news item",
  });
  const closeEditing = async () => {
    if (await confirmDiscard()) setEditing(null);
  };

  const load = useCallback(async (status: Status) => {
    try {
      const data = await apiFetch<{ posts: Post[]; counts: Partial<Record<Status, number>> }>(`${API}?status=${status}`);
      setPosts(data.posts);
      setCounts(data.counts);
    } catch (e) {
      toast.error(errorText(e));
      setPosts([]);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reload on tab change
    setSelected([]);
    void load(tab);
  }, [tab, load]);

  const run = async (key: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(key);
    try {
      await fn();
      if (done) toast.success(done);
      setSelected([]);
      await load(tab);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const setStatus = (post: Post, status: Status, done: string) =>
    run(post.id, () => sendJson(`${API}/${post.id}`, "PATCH", { status }), done);

  const fetchNow = () =>
    run("fetch", async () => {
      const r = await sendJson<{ saved: number; failedSources: number }>(`${API}/fetch`, "POST", {});
      toast.success(r.saved ? `${r.saved} new article${r.saved === 1 ? "" : "s"} to review.` : "No new articles.");
      if (r.failedSources) toast.warning(`${r.failedSources} source${r.failedSources === 1 ? "" : "s"} couldn't be read.`);
      setTab("CANDIDATE");
    });

  const combine = () =>
    run("combine", async () => {
      const { post } = await sendJson<{ post: Post }>(`${API}/combine`, "POST", { ids: selected });
      setTab("DRAFT");
      setEditing({ id: post.id, title: post.title, summary: post.summary, originalUrl: post.originalUrl, source: post.source });
    }, "AI draft ready. Review it, then publish.");

  const save = (publish: boolean) => {
    if (!editing) return;
    const body = { title: editing.title, summary: editing.summary, originalUrl: editing.originalUrl, source: editing.source };
    return run("save", async () => {
      const id = editing.id ?? (await sendJson<{ post: Post }>(API, "POST", body)).post.id;
      await sendJson(`${API}/${id}`, "PATCH", { ...body, ...(publish ? { status: "PUBLISHED" } : {}) });
      setEditing(null);
      if (publish) setTab("PUBLISHED");
      else if (!editing.id) setTab("DRAFT");
    }, publish ? "Published. Builders can see it now." : "Saved as a draft.");
  };

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  return (
    <div className="space-y-[22px]">
      <div role="group" aria-label="Status" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button key={t.value} type="button" aria-pressed={tab === t.value} onClick={() => setTab(t.value)} className={chipClass(tab === t.value)}>
            {t.label}{counts[t.value] ? ` (${counts[t.value]})` : ""}
          </button>
        ))}
      </div>

      <Panel
        icon={Newspaper}
        title="Housing news"
        hint="Review the scraped housing news, combine related stories into one post with AI, or write your own. Published news also feeds builders' news campaigns and the AI on this page."
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button className={primaryButton} onClick={() => setEditing({ title: "", summary: "", originalUrl: "", source: "AI for Homebuilders" })}>
            <PenLine className="h-4 w-4" /> Write a post
          </Button>
          <Button variant="outline" className={plainButton} disabled={!!busy} onClick={fetchNow}>
            {busy === "fetch" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />} Fetch now
          </Button>
          <NewsSourcesDialog />
          {tab === "CANDIDATE" && (
            <Button variant="outline" className={`${plainButton} sm:ml-auto`} disabled={selected.length < 2 || !!busy} onClick={combine}>
              {busy === "combine" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              Combine with AI{selected.length ? ` (${selected.length})` : ""}
            </Button>
          )}
        </div>
        {tab === "CANDIDATE" && (
          <p className="mt-2.5 text-[13px] text-muted-foreground">Tick two or more related stories to combine them into one post. The AI writes a draft; you edit and publish it.</p>
        )}
      </Panel>

      {!posts ? (
        <Loader2 className="mx-auto my-10 h-5 w-5 animate-spin text-muted-foreground" />
      ) : !posts.length ? (
        <p className={`${adminCard} px-4 py-12 text-center text-sm text-muted-foreground`}>
          {tab === "CANDIDATE" ? "Nothing to review. New articles arrive every morning, or press Fetch now." : "Nothing here yet."}
        </p>
      ) : (
        <div className="grid gap-[22px] lg:grid-cols-2">
          {posts.map((p) => (
            <article key={p.id} className={`${adminCard} flex flex-col p-4 sm:p-[22px] ${selected.includes(p.id) ? "ring-2 ring-[#00b4d8]" : ""}`}>
                <div className="flex items-start gap-3">
                  {tab === "CANDIDATE" && (
                    <Checkbox checked={selected.includes(p.id)} onCheckedChange={() => toggle(p.id)} aria-label={`Select ${p.title}`} className="mt-[3px]" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="mb-3 flex flex-wrap items-center gap-2 text-[12.5px] text-muted-foreground">
                      <StatusPill tone="grey">{p.source}</StatusPill>
                      {p.origin !== "SCRAPED" && <span className={mutedPill}>{ORIGIN[p.origin]}</span>}
                      <span className="ml-auto">
                        {p.status === "PUBLISHED" && p.publishedAt
                          ? `Published ${day(p.publishedAt)}${p.publishedByName ? ` by ${p.publishedByName}` : ""}`
                          : day(p.articleDate)}
                      </span>
                    </div>
                  </div>
                </div>
                <h2 className="text-[17px] leading-[1.3] font-bold tracking-tight wrap-break-word">{p.title}</h2>
                <p className="mt-2 text-sm leading-[1.55] wrap-break-word whitespace-pre-line text-muted-foreground">{p.summary}</p>
                {p.sources?.length ? (
                  <div className="mt-2 text-[12.5px] wrap-break-word text-muted-foreground">
                    Sources:{" "}
                    {p.sources.map((s, i) => (
                      <a key={s.id} href={s.url} target="_blank" rel="noreferrer" className="hover:underline">
                        {i ? ", " : ""}{s.source}
                      </a>
                    ))}
                  </div>
                ) : null}
                <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
                  {p.status !== "PUBLISHED" && (
                    <Button className={`${primaryButton} h-9! px-3.5`} disabled={!!busy} onClick={() => setStatus(p, "PUBLISHED", "Published. Builders can see it now.")}>
                      <Check className="h-4 w-4" /> Publish
                    </Button>
                  )}
                  {p.status !== "PUBLISHED" && (
                    <Button variant="outline" className={`${plainButton} h-9! px-3.5`} onClick={() => setEditing({ id: p.id, title: p.title, summary: p.summary, originalUrl: p.originalUrl, source: p.source })}>
                      <PenLine className="h-4 w-4" /> Edit
                    </Button>
                  )}
                  {p.status === "PUBLISHED" && (
                    <Button variant="outline" className={`${plainButton} h-9! px-3.5`} disabled={!!busy} onClick={() => setStatus(p, "DRAFT", "Unpublished. Builders no longer see it.")}>
                      <Undo2 className="h-4 w-4" /> Unpublish
                    </Button>
                  )}
                  {p.status === "REJECTED" && (
                    <Button variant="outline" className={`${plainButton} h-9! px-3.5`} disabled={!!busy} onClick={() => setStatus(p, "DRAFT", "Moved to drafts.")}>
                      <Undo2 className="h-4 w-4" /> Move to drafts
                    </Button>
                  )}
                  {(p.status === "CANDIDATE" || p.status === "DRAFT") && (
                    <Button variant="outline" className={`${plainButton} ${dangerText} h-9! px-3.5`} disabled={!!busy}
                      onClick={() => p.status === "CANDIDATE" ? setStatus(p, "REJECTED", "Rejected.") : run(p.id, () => sendJson(`${API}/${p.id}`, "DELETE"), "Draft deleted.")}>
                      <X className="h-4 w-4" /> {p.status === "CANDIDATE" ? "Reject" : "Delete"}
                    </Button>
                  )}
                  {p.originalUrl && (
                    <a href={p.originalUrl} target="_blank" rel="noreferrer" className={`ml-auto flex items-center gap-1 text-[13px] ${textLink}`}>
                      Original <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
            </article>
          ))}
        </div>
      )}

      {editGuard}
      <Dialog open={!!editing} onOpenChange={(open) => !open && closeEditing()}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing?.id ? "Edit post" : "Write a post"}</DialogTitle>
          </DialogHeader>
          {editing && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="news-title" className="text-xs font-semibold">Headline</Label>
                <Input id="news-title" className="h-10 rounded-xl" value={editing.title} maxLength={200} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="news-summary" className="text-xs font-semibold">Text builders will read</Label>
                <Textarea id="news-summary" className="rounded-xl" rows={9} value={editing.summary} maxLength={5000} onChange={(e) => setEditing({ ...editing, summary: e.target.value })} />
              </div>
              <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
                <div className="space-y-1.5">
                  <Label htmlFor="news-url" className="text-xs font-semibold">Link to the original (optional)</Label>
                  <Input id="news-url" className="h-10 rounded-xl" type="url" placeholder="https://" value={editing.originalUrl} onChange={(e) => setEditing({ ...editing, originalUrl: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="news-source" className="text-xs font-semibold">Source label</Label>
                  <Input id="news-source" className="h-10 rounded-xl" value={editing.source} maxLength={120} onChange={(e) => setEditing({ ...editing, source: e.target.value })} />
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" className={plainButton} disabled={busy === "save"} onClick={() => save(false)}>Save draft</Button>
            <Button className={primaryButton} disabled={busy === "save" || !editing?.title.trim() || !editing?.summary.trim()} onClick={() => save(true)}>
              {busy === "save" && <Loader2 className="h-4 w-4 animate-spin" />} Publish
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
