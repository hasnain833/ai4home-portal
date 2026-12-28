"use client";

import { useState } from "react";
import { Loader2, Plus, Rss, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatusPill, dangerText, plainButton, primaryButton } from "@/components/admin/companies/company-info";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, errorMessage } from "@/lib/api";

interface NewsSource {
  url: string;
  label: string;
  enabled: boolean;
}

const API = "/api/admin/news-defaults";

function isHttpUrl(value: string) {
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/** "Sources" button on the News page: the RSS feeds the daily scrape reads. */
export default function NewsSourcesDialog() {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sources, setSources] = useState<NewsSource[]>([]);
  const [isCustomized, setIsCustomized] = useState(false);
  const [newUrl, setNewUrl] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [error, setError] = useState("");

  const openDialog = async () => {
    setOpen(true);
    setLoading(true);
    try {
      const data = await api.get<{ sources?: NewsSource[]; isCustomized?: boolean }>(API);
      setError("");
      setSources(data?.sources || []);
      setIsCustomized(!!data?.isCustomized);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  const addSource = () => {
    const url = newUrl.trim();
    if (!url) return;
    if (!isHttpUrl(url)) return toast.error("Enter a valid http(s) feed URL.");
    if (sources.some((s) => s.url.toLowerCase() === url.toLowerCase())) return toast.error("That source is already in the list.");
    setSources((prev) => [...prev, { url, label: newLabel.trim() || new URL(url).hostname, enabled: true }]);
    setNewUrl("");
    setNewLabel("");
  };

  const save = async () => {
    setSaving(true);
    try {
      await api.put(API, { sources });
      toast.success("News sources saved.");
      setOpen(false);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button variant="outline" className={plainButton} onClick={openDialog}>
        <Rss className="h-4 w-4" /> News sources
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        {/* minmax(0,1fr): a long feed URL truncates instead of widening the dialog past its edge. */}
        <DialogContent className="grid-cols-[minmax(0,1fr)] sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              News sources
              {!loading && !error && !isCustomized && <StatusPill tone="grey">Built-in list</StatusPill>}
            </DialogTitle>
            <DialogDescription>The RSS feeds the daily scrape reads. New articles wait under To review; builders only see what you publish.</DialogDescription>
          </DialogHeader>

          {loading ? (
            <Loader2 className="mx-auto my-8 h-5 w-5 animate-spin text-muted-foreground" />
          ) : error ? (
            <p className="rounded-[14px] bg-[#fdf1dc] px-3.5 py-3 text-[13.5px] text-[#7a4505] dark:bg-amber-950/40 dark:text-amber-200">{error}</p>
          ) : (
            <div className="space-y-4">
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {sources.length === 0 ? (
                  <p className="rounded-[14px] border p-3 text-[13px] text-muted-foreground">
                    No sources. Saving an empty list falls back to the built-in feed.
                  </p>
                ) : (
                  sources.map((s) => (
                    <div key={s.url} className="flex items-center gap-3 rounded-[14px] border p-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{s.label}</p>
                        <p className="truncate font-mono text-[11px] text-muted-foreground">{s.url}</p>
                      </div>
                      <label className="flex shrink-0 cursor-pointer items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={s.enabled}
                          onChange={() => setSources((prev) => prev.map((x) => (x.url === s.url ? { ...x, enabled: !x.enabled } : x)))}
                          className="h-4 w-4 accent-[#00729e]"
                        />
                        <span className="w-7 text-xs font-medium text-muted-foreground">{s.enabled ? "On" : "Off"}</span>
                      </label>
                      <Button
                        variant="outline"
                        size="icon"
                        className={`h-8 w-8 shrink-0 rounded-[10px] bg-card ${dangerText}`}
                        onClick={() => setSources((prev) => prev.filter((x) => x.url !== s.url))}
                        aria-label={`Remove ${s.label}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))
                )}
              </div>

              <div className="grid items-end gap-2 sm:grid-cols-[1fr_1.6fr_auto]">
                <div className="space-y-1.5">
                  <Label htmlFor="source-label" className="text-xs font-semibold">Label (optional)</Label>
                  <Input id="source-label" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} placeholder="e.g. National Housing" className="h-10 rounded-xl" maxLength={80} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="source-url" className="text-xs font-semibold">Feed URL (RSS/Atom)</Label>
                  <Input
                    id="source-url"
                    value={newUrl}
                    onChange={(e) => setNewUrl(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addSource();
                      }
                    }}
                    placeholder="https://example.com/feed.xml"
                    className="h-10 rounded-xl font-mono text-xs"
                  />
                </div>
                <Button onClick={addSource} variant="outline" className={plainButton}>
                  <Plus className="h-3.5 w-3.5" /> Add
                </Button>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" className={plainButton} onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={save} disabled={saving || loading || !!error} className={primaryButton}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save sources
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
