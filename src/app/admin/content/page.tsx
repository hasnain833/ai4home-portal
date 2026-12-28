"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, FileText, Lightbulb, Loader2, Newspaper, PenLine, Sparkles, Undo2, X } from "lucide-react";
import { Tabs } from "radix-ui";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api";
import { useDirty, useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { sendJson } from "@/lib/b2b-store";
import NewsView from "@/components/admin/NewsView";
import { StatusPill, adminCard, chipClass, dangerText, fieldSelect, plainButton, primaryButton } from "@/components/admin/companies/company-info";

type Kind = "BLOG" | "IDEA";
type View = Kind | "NEWS";
type Status = "DRAFT" | "PUBLISHED" | "REJECTED";
type Item = {
  id: string;
  kind: Kind;
  status: Status;
  origin: "AI" | "MANUAL";
  title: string;
  excerpt: string | null;
  content: string;
  category: string;
  tags: string[];
  metaTitle: string | null;
  metaDescription: string | null;
  channel: string | null;
  suggestedFor: string | null;
  reason: string | null;
  publishedAt: string | null;
  publishedByName: string | null;
  updatedAt: string;
  usedBy: number;
};
type Editing = Partial<Item> & { kind: Kind; tagsText?: string };

const API = "/api/admin/content";
const VIEWS = [
  { value: "BLOG", label: "Blog articles", icon: FileText },
  { value: "NEWS", label: "News", icon: Newspaper },
  { value: "IDEA", label: "Calendar ideas", icon: Lightbulb },
] as const;
const STATUS_TABS: { value: Status; label: string }[] = [
  { value: "DRAFT", label: "To review" },
  { value: "PUBLISHED", label: "Published" },
  { value: "REJECTED", label: "Rejected" },
];
const CATEGORIES = ["Market Trends", "Home Design", "Finance", "Warranty & Support"];
const CHANNELS = ["Email", "SMS", "Blog", "Announcement"];
const mutedPill = "inline-flex items-center rounded-full bg-[#eef3f6] px-2.5 py-[3px] text-[11.5px] font-semibold text-[#3d5468] dark:bg-white/10 dark:text-slate-300";
const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });

/** Super Admin → Content: news, blog articles and calendar ideas. Builders only get what is published here. */
export default function AdminContentPage() {
  const [view, setView] = useState<View>("NEWS");
  const kind: Kind = view === "IDEA" ? "IDEA" : "BLOG";
  const [tab, setTab] = useState<Status>("DRAFT");
  const [items, setItems] = useState<Item[] | null>(null);
  const [counts, setCounts] = useState<Partial<Record<Status, number>>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [topic, setTopic] = useState("");
  const [editing, setEditing] = useState<Editing | null>(null);
  const { dialog: editGuard, confirmDiscard } = useUnsavedChanges({
    dirty: useDirty(editing, !!editing),
    itemName: editing?.title ? `"${editing.title}"` : "this item",
  });
  const closeEditing = async () => {
    if (await confirmDiscard()) setEditing(null);
  };
  const [preview, setPreview] = useState<Item | null>(null);

  // ?kind=BLOG / IDEA / NEWS opens that tab (old /admin/news links send NEWS).
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("kind");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of the URL
    if (wanted === "BLOG" || wanted === "IDEA" || wanted === "NEWS") setView(wanted);
  }, []);

  const load = useCallback(async () => {
    if (view === "NEWS") return;
    try {
      const data = await apiFetch<{ items: Item[]; counts: Partial<Record<Status, number>> }>(`${API}?kind=${kind}&status=${tab}`);
      setItems(data.items);
      setCounts(data.counts);
    } catch (e) {
      toast.error(errorText(e));
      setItems([]);
    }
  }, [view, kind, tab]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reload on tab change, as on News
    void load();
  }, [load]);

  const run = async (key: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(key);
    try {
      await fn();
      if (done) toast.success(done);
      await load();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const setStatus = (item: Item, status: Status, done: string) =>
    run(item.id, () => sendJson(`${API}/${item.id}`, "PATCH", { status }), done);

  const generate = () =>
    run("generate", async () => {
      await sendJson(`${API}/generate`, "POST", { kind, topic });
      setTopic("");
      setTab("DRAFT");
    }, kind === "BLOG" ? "AI article ready to review." : "AI ideas ready to review.");

  const openEditor = (item?: Item) =>
    setEditing(item ? { ...item, tagsText: item.tags.join(", ") } : { kind, title: "", content: "", category: "Market Trends", channel: "Email", tagsText: "" });

  const save = (publish: boolean) => {
    if (!editing) return;
    const body = {
      kind: editing.kind,
      title: editing.title,
      content: editing.content,
      ...(editing.kind === "BLOG"
        ? { excerpt: editing.excerpt || "", category: editing.category, tags: editing.tagsText || "", metaTitle: editing.metaTitle || "", metaDescription: editing.metaDescription || "" }
        : { channel: editing.channel, reason: editing.reason || "", suggestedFor: editing.suggestedFor ? editing.suggestedFor.slice(0, 10) : null }),
    };
    return run("save", async () => {
      const id = editing.id ?? (await sendJson<{ item: Item }>(API, "POST", body)).item.id;
      await sendJson(`${API}/${id}`, "PATCH", { ...body, ...(publish ? { status: "PUBLISHED" } : {}) });
      setEditing(null);
      setTab(publish ? "PUBLISHED" : "DRAFT");
    }, publish ? "Published. Builders can use it now." : "Saved.");
  };

  return (
    <div className="space-y-[22px]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[26px] leading-tight font-bold tracking-tight sm:text-[32px]">Content</h1>
          <p className="mt-1 max-w-3xl text-[15px] text-muted-foreground">
            Housing news, articles and ideas. Builders only see what you publish.
          </p>
        </div>
        {view !== "NEWS" && (
          <Button className={primaryButton} onClick={() => openEditor()}>
            <PenLine className="h-4 w-4" /> {kind === "BLOG" ? "Write an article" : "Write an idea"}
          </Button>
        )}
      </div>

      <Tabs.Root value={view} onValueChange={(v) => { setView(v as View); setItems(null); }}>
        <Tabs.List aria-label="Content type" className="no-scrollbar flex gap-1 overflow-x-auto border-b border-border">
          {VIEWS.map(({ value, label, icon: Icon }) => (
            <Tabs.Trigger
              key={value}
              value={value}
              className="-mb-px inline-flex shrink-0 items-center gap-2 border-b-2 border-transparent px-2.5 py-[11px] text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#00b4d8] data-[state=active]:border-[#00b4d8] data-[state=active]:font-bold data-[state=active]:text-[#00729e] sm:px-3.5 dark:data-[state=active]:text-[#90e0ef]"
            >
              <Icon className="h-[18px] w-[18px] max-[359px]:hidden" aria-hidden="true" /> {label}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
      </Tabs.Root>

      {view === "NEWS" ? <NewsView /> : <>
      <div role="group" aria-label="Status" className="flex flex-wrap gap-2">
        {STATUS_TABS.map((t) => (
          <button
            key={t.value}
            type="button"
            aria-pressed={tab === t.value}
            onClick={() => { if (t.value !== tab) { setTab(t.value); setItems(null); } }}
            className={chipClass(tab === t.value)}
          >
            {t.label}{counts[t.value] ? ` (${counts[t.value]})` : ""}
          </button>
        ))}
      </div>

      <section className={`${adminCard} p-4 sm:p-[22px]`}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1 space-y-1.5">
            <Label htmlFor="content-topic" className="text-xs leading-normal font-semibold">{kind === "BLOG" ? "What should the article be about? (optional)" : "Any theme for this batch of ideas? (optional)"}</Label>
            <Input
              id="content-topic"
              className="h-10 rounded-xl"
              value={topic}
              maxLength={500}
              disabled={busy === "generate"}
              onChange={(e) => setTopic(e.target.value)}
              placeholder={kind === "BLOG" ? "e.g. what first-time buyers should know about new construction" : "e.g. spring buying season"}
            />
          </div>
          <Button className={primaryButton} disabled={!!busy} onClick={generate}>
            {busy === "generate" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {kind === "BLOG" ? "Generate article" : "Generate 6 ideas"}
          </Button>
        </div>
        <p className="mt-2.5 text-[13px] text-muted-foreground">
          The AI uses this season and the news you published in the last 14 days. It writes for builders in general: no cities, prices or community names.
          Builders get the text word for word, with their company name filled in where you write <span className="font-mono text-xs">{"{{companyName}}"}</span>.
        </p>
      </section>

      {!items ? (
        <Loader2 className="mx-auto my-10 h-5 w-5 animate-spin text-muted-foreground" />
      ) : !items.length ? (
        <p className={`${adminCard} px-4 py-12 text-center text-sm text-muted-foreground`}>
          {tab === "DRAFT" ? "Nothing to review. Generate with AI or write one yourself." : "Nothing here yet."}
        </p>
      ) : (
        <div className="grid gap-[22px] lg:grid-cols-2">
          {items.map((item) => (
            <article key={item.id} className={`${adminCard} flex flex-col p-4 sm:p-[22px]`}>
                <div className="mb-3 flex flex-wrap items-center gap-2 text-[12.5px] text-muted-foreground">
                  <StatusPill tone="grey">{item.kind === "BLOG" ? item.category : item.channel}</StatusPill>
                  <span className={mutedPill}>{item.origin === "AI" ? "AI draft" : "Written"}</span>
                  {item.status === "PUBLISHED" && <StatusPill tone="green">Used by {item.usedBy} builder{item.usedBy === 1 ? "" : "s"}</StatusPill>}
                  <span className="ml-auto">
                    {item.status === "PUBLISHED" && item.publishedAt
                      ? `Published ${day(item.publishedAt)}${item.publishedByName ? ` by ${item.publishedByName}` : ""}`
                      : item.kind === "IDEA" && item.suggestedFor ? `For ${day(item.suggestedFor)}` : day(item.updatedAt)}
                  </span>
                </div>
                <h2 className="text-[17px] leading-[1.3] font-bold tracking-tight wrap-break-word">{item.title}</h2>
                <p className="mt-2 line-clamp-4 whitespace-pre-line text-sm leading-[1.55] wrap-break-word text-muted-foreground">
                  {item.kind === "BLOG" ? item.excerpt || item.content : item.content}
                </p>
                {item.kind === "IDEA" && item.reason && <p className="mt-2 text-[12.5px] wrap-break-word text-muted-foreground"><span className="font-semibold text-foreground">Why now:</span> {item.reason}</p>}
                <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
                  {item.status !== "PUBLISHED" && (
                    <Button className={`${primaryButton} h-9! px-3.5`} disabled={!!busy} onClick={() => setStatus(item, "PUBLISHED", "Published. Builders can use it now.")}>
                      <Check className="h-4 w-4" /> Publish
                    </Button>
                  )}
                  {item.status !== "PUBLISHED" && (
                    <Button variant="outline" className={`${plainButton} h-9! px-3.5`} onClick={() => openEditor(item)}>
                      <PenLine className="h-4 w-4" /> Edit
                    </Button>
                  )}
                  {item.kind === "BLOG" && (
                    <Button variant="outline" className={`${plainButton} h-9! px-3.5`} onClick={() => setPreview(item)}>Read</Button>
                  )}
                  {item.status === "PUBLISHED" && (
                    <Button variant="outline" className={`${plainButton} h-9! px-3.5`} disabled={!!busy} onClick={() => setStatus(item, "DRAFT", "Unpublished. Builders can't add it any more; copies already taken stay.")}>
                      <Undo2 className="h-4 w-4" /> Unpublish
                    </Button>
                  )}
                  {item.status === "DRAFT" && (
                    <Button variant="outline" className={`${plainButton} ${dangerText} h-9! px-3.5`} disabled={!!busy} onClick={() => setStatus(item, "REJECTED", "Rejected.")}>
                      <X className="h-4 w-4" /> Reject
                    </Button>
                  )}
                  {item.status === "REJECTED" && (
                    <>
                      <Button variant="outline" className={`${plainButton} h-9! px-3.5`} disabled={!!busy} onClick={() => setStatus(item, "DRAFT", "Moved back to review.")}>
                        <Undo2 className="h-4 w-4" /> Back to review
                      </Button>
                      <Button variant="outline" className={`${plainButton} ${dangerText} h-9! px-3.5`} disabled={!!busy} onClick={() => run(item.id, () => sendJson(`${API}/${item.id}`, "DELETE"), "Deleted.")}>
                        <X className="h-4 w-4" /> Delete
                      </Button>
                    </>
                  )}
                </div>
            </article>
          ))}
        </div>
      )}
      </>}

      {/* Read a full article */}
      <Dialog open={!!preview} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{preview?.title}</DialogTitle>
            {preview?.excerpt && <DialogDescription>{preview.excerpt}</DialogDescription>}
          </DialogHeader>
          <p className="whitespace-pre-wrap text-sm leading-relaxed">{preview?.content}</p>
        </DialogContent>
      </Dialog>

      {/* Write or edit */}
      {editGuard}
      <Dialog open={!!editing} onOpenChange={(open) => !open && closeEditing()}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing?.id ? "Edit" : "Write"} {editing?.kind === "BLOG" ? "article" : "calendar idea"}</DialogTitle>
            <DialogDescription>
              Builders get exactly this text. Write <span className="font-mono">{"{{companyName}}"}</span> where their name belongs, and leave out cities, prices and community names.
            </DialogDescription>
          </DialogHeader>
          {editing && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="c-title" className="text-xs font-semibold">{editing.kind === "BLOG" ? "Title" : "Topic"}</Label>
                <Input id="c-title" className="h-10 rounded-xl" value={editing.title || ""} maxLength={200} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
              </div>
              {editing.kind === "BLOG" ? (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="c-excerpt" className="text-xs font-semibold">Excerpt</Label>
                    <Input id="c-excerpt" className="h-10 rounded-xl" value={editing.excerpt || ""} maxLength={500} onChange={(e) => setEditing({ ...editing, excerpt: e.target.value })} />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="c-category" className="text-xs font-semibold">Category</Label>
                      <select id="c-category" className={fieldSelect} value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value })}>
                        {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="c-tags" className="text-xs font-semibold">Tags (comma-separated)</Label>
                      <Input id="c-tags" className="h-10 rounded-xl" value={editing.tagsText || ""} onChange={(e) => setEditing({ ...editing, tagsText: e.target.value })} />
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="c-mt" className="text-xs font-semibold">SEO title</Label>
                      <Input id="c-mt" className="h-10 rounded-xl" value={editing.metaTitle || ""} maxLength={120} onChange={(e) => setEditing({ ...editing, metaTitle: e.target.value })} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="c-md" className="text-xs font-semibold">SEO description</Label>
                      <Input id="c-md" className="h-10 rounded-xl" value={editing.metaDescription || ""} maxLength={320} onChange={(e) => setEditing({ ...editing, metaDescription: e.target.value })} />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="c-body" className="text-xs font-semibold">Article (Markdown, ## for headings)</Label>
                    <Textarea id="c-body" rows={14} className="rounded-xl font-mono text-xs" value={editing.content || ""} onChange={(e) => setEditing({ ...editing, content: e.target.value })} />
                  </div>
                </>
              ) : (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="c-channel" className="text-xs font-semibold">Channel</Label>
                      <select id="c-channel" className={fieldSelect} value={editing.channel || "Email"} onChange={(e) => setEditing({ ...editing, channel: e.target.value })}>
                        {CHANNELS.map((c) => <option key={c}>{c}</option>)}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="c-date" className="text-xs font-semibold">Suggested date</Label>
                      <Input id="c-date" className="h-10 rounded-xl" type="date" value={editing.suggestedFor ? editing.suggestedFor.slice(0, 10) : ""} onChange={(e) => setEditing({ ...editing, suggestedFor: e.target.value || null })} />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="c-reason" className="text-xs font-semibold">Why now</Label>
                    <Input id="c-reason" className="h-10 rounded-xl" value={editing.reason || ""} maxLength={1000} onChange={(e) => setEditing({ ...editing, reason: e.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="c-outline" className="text-xs font-semibold">Outline</Label>
                    <Textarea id="c-outline" rows={7} className="rounded-xl" value={editing.content || ""} onChange={(e) => setEditing({ ...editing, content: e.target.value })} />
                  </div>
                </>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" className={plainButton} disabled={busy === "save"} onClick={() => save(false)}>Save</Button>
            <Button className={primaryButton} disabled={busy === "save" || !editing?.title?.trim() || !editing?.content?.trim()} onClick={() => save(true)}>
              {busy === "save" && <Loader2 className="h-4 w-4 animate-spin" />} Publish
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
