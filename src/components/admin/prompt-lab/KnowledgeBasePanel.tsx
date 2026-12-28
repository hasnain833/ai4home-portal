"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Loader2,
  Upload,
  Trash2,
  RefreshCw,
  Search,
  FileText,
  Globe,
  AlertCircle,
  ExternalLink,
  Home,
  FlaskConical,
} from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { api, errorMessage } from "@/lib/api";
import { warnNote } from "@/components/admin/prompt-lab/lab-ui";
import { plainButton, StatusPill, textLink, type Tone } from "@/components/admin/companies/company-info";

export type KbDocument = {
  id: string;
  name: string;
  size: string;
  category: string;
  status: string;
  scope: "PLATFORM" | "COMPANY" | "HELP" | "B2B" | "COACH";
  chunkCount: number;
  error: string | null;
  companyId: string | null;
  hasFile: boolean;
  /** Uploaded from this lab for testing; never retrieved by the live agent. */
  isSandbox?: boolean;
  createdAt: string;
};

export type KbProbeResult = {
  documentId: string;
  name: string;
  category: string;
  scope: "PLATFORM" | "COMPANY" | "HELP" | "B2B" | "COACH";
  score: number;
  text: string;
};

export type KbCommunity = {
  id: string;
  name: string;
  color: string;
};

type RetrievalStatus = {
  status: string;
  totalChunks?: number;
  embeddedChunks?: number;
  coverage?: number;
  detail?: string | null;
};

type Props = {
  agent: string;
  communityId?: string;
  onCommunityChange?: (id: string, name: string | null) => void;
};

const PLATFORM = "platform";

const PROBE_EXAMPLES: Record<string, string> = {
  warranty: "my AC isn't cooling",
  sales: "do you have move-in ready homes?",
  help: "how do I import leads?",
  b2b: "does it sync with Salesforce?",
  coach: "how do I answer \"rates are too high, we'll wait\"?",
};

const POLL_MS = 4000;
const BUSY_STATUSES = new Set(["PENDING", "INDEXING"]);
const STALE_AFTER_MS = 15 * 60 * 1000;

function looksStalled(doc: KbDocument) {
  return (
    BUSY_STATUSES.has(doc.status) &&
    Date.now() - new Date(doc.createdAt).getTime() > STALE_AFTER_MS
  );
}

function statusTone(status: string): Tone {
  if (status === "READY") return "green";
  if (status === "FAILED") return "red";
  return "amber";
}

export default function KnowledgeBasePanel({
  agent,
  communityId = PLATFORM,
  onCommunityChange,
}: Props) {
  const confirm = useConfirm();
  const [documents, setDocuments] = useState<KbDocument[]>([]);
  const [communityDocs, setCommunityDocs] = useState<KbDocument[]>([]);
  const [communities, setCommunities] = useState<KbCommunity[]>([]);
  const [supportsCommunities, setSupportsCommunities] = useState(false);
  const [testCompany, setTestCompany] = useState<{ id: string; name: string } | null>(null);
  const [retrieval, setRetrieval] = useState<RetrievalStatus | null>(null);
  const [loading, setLoading] = useState(true);

  const [uploading, setUploading] = useState(false);
  const [uploadQueue, setUploadQueue] = useState<{ done: number; total: number; current: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [probeText, setProbeText] = useState("");
  const [probing, setProbing] = useState(false);
  const [probeResults, setProbeResults] = useState<KbProbeResult[] | null>(null);
  const [probeMethod, setProbeMethod] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await api.get<any>(
        `/api/admin/prompt-lab/kb?agent=${encodeURIComponent(agent)}` +
          `&communityId=${encodeURIComponent(communityId)}`,
      );
      setDocuments(Array.isArray(data.documents) ? data.documents : []);
      setCommunityDocs(Array.isArray(data.communityDocuments) ? data.communityDocuments : []);
      setCommunities(Array.isArray(data.communities) ? data.communities : []);
      setSupportsCommunities(Boolean(data.supportsCommunities));
      setTestCompany(data.testCompany || null);
      setRetrieval(data.retrieval || null);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [agent, communityId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reload on agent/community change
    setLoading(true);
    load();
  }, [load]);

  // Poll only while something is mid-ingestion, then stop.
  useEffect(() => {
    if (!documents.some((d) => BUSY_STATUSES.has(d.status))) return;
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [documents, load]);

  const uploadOne = async (file: File) => {
    const body = new FormData();
    body.append("file", file);
    body.append("agent", agent);
    // Uploading while a community is selected files the document against that
    // community as a sandbox document, rather than into the platform tier.
    body.append("communityId", communityId);
    return api.post("/api/admin/prompt-lab/kb/upload", body);
  };

  const uploadMany = async (files: File[]) => {
    if (!files.length) return;
    setUploading(true);
    setUploadQueue({ done: 0, total: files.length, current: files[0].name });

    const failures: string[] = [];
    for (let i = 0; i < files.length; i++) {
      setUploadQueue({ done: i, total: files.length, current: files[i].name });
      try {
        await uploadOne(files[i]);
      } catch (e) {
        failures.push(`${files[i].name}: ${e instanceof Error ? e.message : "failed"}`);
      }
      // Show each document as soon as its row exists.
      load();
    }

    const ok = files.length - failures.length;
    if (ok > 0) {
      toast.success(
        `${ok} document${ok === 1 ? "" : "s"} uploaded. Indexing now — long documents take a few minutes.`,
      );
    }
    for (const f of failures) toast.error(f);

    setUploadQueue(null);
    setUploading(false);
    if (fileRef.current) fileRef.current.value = "";
  };

  const remove = async (doc: KbDocument) => {
    const ok = await confirm({
      title: `Delete "${doc.name}"?`,
      description:
        agent === "b2b"
          ? "This removes it from the B2B knowledge base along with its indexed chunks. The B2B Sales Agent stops retrieving it."
          : "This removes it from the platform knowledge base along with its indexed chunks. Every company's agent stops retrieving it.",
      confirmText: "Delete",
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.delete(`/api/admin/prompt-lab/kb/${doc.id}?agent=${agent}`);
      toast.success("Document deleted");
      load();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const reindex = async (doc: KbDocument) => {
    try {
      await api.post(`/api/admin/prompt-lab/kb/${doc.id}/reindex?agent=${agent}`);
      toast.success(`Reindexing ${doc.name}`);
      load();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const openDocument = async (doc: KbDocument) => {
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    try {
      const data = await api.get<{ url?: string }>(`/api/admin/prompt-lab/kb/${doc.id}/url?agent=${encodeURIComponent(agent)}`);
      if (!data?.url) throw new Error("Could not open that document.");
      // A blocked popup leaves nothing to navigate; fall back to this tab.
      if (tab) tab.location.replace(data.url);
      else window.location.assign(data.url);
    } catch (e) {
      tab?.close();
      toast.error(errorMessage(e));
    }
  };

  const communityName = communities.find((c) => c.id === communityId)?.name || null;

  const probe = async (e: React.FormEvent) => {
    e.preventDefault();
    const question = probeText.trim();
    if (!question) return;
    setProbing(true);
    try {
      const data = await api.post<{ results?: KbProbeResult[]; method?: string }>("/api/admin/prompt-lab/kb/probe", {
        agent,
        question,
        communityId,
      });
      setProbeResults(data?.results || []);
      setProbeMethod(data?.method || null);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setProbing(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {/* Community under test */}
      {supportsCommunities && (
        <div className="shrink-0 rounded-[14px] border bg-[#f7fbfd] p-3.5 dark:bg-white/5">
          <Label htmlFor="kb-community">
            Test as a homeowner in
          </Label>
          <Select
            value={communityId}
            onValueChange={(v) =>
              onCommunityChange?.(v, communities.find((c) => c.id === v)?.name || null)
            }
            disabled={!onCommunityChange}
          >
            <SelectTrigger id="kb-community" className="mt-1.5 h-10! w-full rounded-xl bg-card *:data-[slot=select-value]:block *:data-[slot=select-value]:truncate">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={PLATFORM}>Platform (no community)</SelectItem>
              {communities.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground">
            {communityId === PLATFORM ? (
              <>
                <Globe className="mt-px h-3 w-3 shrink-0" />
                Platform documents are the default — every tenant&apos;s agent retrieves these, and
                nothing else is in play.
              </>
            ) : (
              <>
                <Home className="mt-px h-3 w-3 shrink-0" />
                Retrieval returns the platform documents <strong>plus</strong>
                {testCompany ? ` ${testCompany.name}'s` : " this tenant's"} documents filed under
                this community — exactly what a homeowner there would be answered from.
              </>
            )}
          </p>
          {communities.length === 0 && (
            <p className="mt-1 text-xs text-muted-foreground">
              {testCompany
                ? `${testCompany.name} has no communities yet.`
                : "No company exists to test communities against."}
            </p>
          )}
        </div>
      )}

      {/* Upload */}
      <div className="shrink-0 rounded-[14px] border bg-[#f7fbfd] p-3.5 dark:bg-white/5">
        <input
          ref={fileRef}
          type="file"
          multiple
          className="hidden"
          accept=".pdf,.docx,.xlsx,.txt,.csv"
          onChange={(e) => uploadMany(Array.from(e.target.files || []))}
        />
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!uploading) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!uploading) uploadMany(Array.from(e.dataTransfer.files || []));
          }}
          onClick={() => !uploading && fileRef.current?.click()}
          className={`cursor-pointer rounded-xl border border-dashed bg-card px-3 py-5 text-center transition-colors ${
            dragging ? "border-[#00b4d8] bg-[#00b4d8]/10" : "border-border hover:border-[#00b4d8]"
          } ${uploading ? "pointer-events-none opacity-60" : ""}`}
        >
          {uploadQueue ? (
            <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Uploading <strong>{uploadQueue.current}</strong> ({uploadQueue.done + 1} of{" "}
              {uploadQueue.total})
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              <span className="flex items-center justify-center gap-1.5 text-sm font-semibold text-foreground">
                <Upload className="h-4 w-4 text-[#00729e] dark:text-[#90e0ef]" />
                Drag &amp; drop files here, or click to browse
              </span>
              <span className="mt-1 block">
                Several at once is fine. PDF, DOCX, XLSX, TXT, or CSV, up to 25MB each.
              </span>
              {supportsCommunities && communityId !== PLATFORM && (
                <span className="mt-1.5 flex items-center justify-center gap-1.5 font-medium text-[#00729e] dark:text-[#90e0ef]">
                  <FlaskConical className="h-3 w-3" />
                  Uploads go to {communityName || "this community"} as test documents
                </span>
              )}
            </p>
          )}
        </div>
        {supportsCommunities && communityId !== PLATFORM ? (
          <p className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground">
            <FlaskConical className="mt-px h-3 w-3 shrink-0" />
            Test documents. They are retrieved here and in the Test Sandbox so you can check
            community-scoped answers, and <strong>never by the live agent</strong> — no real
            homeowner will ever be answered from them.
          </p>
        ) : (
          <p className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground">
            <Globe className="mt-px h-3 w-3 shrink-0" />
            Documents added here are retrieved by every company&apos;s agent, and stay until you
            delete them.
          </p>
        )}
      </div>

      {/* Retrieval health */}
      {retrieval && retrieval.status !== "SEMANTIC" && (
        <div className={`shrink-0 ${warnNote}`}>
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" />
            <span>
              Retrieval is <strong>{retrieval.status}</strong>
              {retrieval.detail ? `. ${retrieval.detail}` : "."}{" "}
              {retrieval.status !== "EMPTY" &&
                "Answers fall back to keyword matching until embeddings finish."}
            </span>
          </div>
          {typeof retrieval.coverage === "number" && (retrieval.totalChunks || 0) > 0 && (
            <div className="mt-1.5 flex items-center gap-2 pl-5.5">
              <div
                role="progressbar"
                aria-label="Chunks embedded"
                aria-valuenow={retrieval.coverage}
                aria-valuemin={0}
                aria-valuemax={100}
                className="h-1.5 flex-1 overflow-hidden rounded-full bg-amber-200 dark:bg-amber-900/60"
              >
                <div
                  className="h-full rounded-full bg-amber-500 transition-[width] duration-500 ease-out dark:bg-amber-400"
                  // A sliver of fill so "started" never renders as "nothing yet".
                  style={{
                    width: retrieval.coverage > 0 ? `${Math.max(2, Math.min(100, retrieval.coverage))}%` : 0,
                  }}
                />
              </div>
              <span className="shrink-0 text-xs tabular-nums text-amber-800/80 dark:text-amber-200/70">
                {(retrieval.embeddedChunks ?? 0).toLocaleString()} /{" "}
                {(retrieval.totalChunks ?? 0).toLocaleString()} chunks
              </span>
            </div>
          )}
        </div>
      )}

      {/* Probe */}
      <form onSubmit={probe} className="flex shrink-0 gap-2.5">
        <Input
          value={probeText}
          onChange={(e) => setProbeText(e.target.value)}
          placeholder={`Test retrieval — e.g. "${PROBE_EXAMPLES[agent] || PROBE_EXAMPLES.sales}"`}
          aria-label="Test retrieval"
          className="h-10 rounded-xl"
        />
        <Button type="submit" variant="outline" className={plainButton} disabled={probing}>
          {probing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
          Test
        </Button>
      </form>

      <div className="min-h-48 flex-1 space-y-4 overflow-y-auto pr-1 dark:[color-scheme:dark]">
        {/* Probe results */}
        {probeResults && (
          <div className="rounded-[14px] border">
            <div className="flex items-center justify-between border-b px-3.5 py-2.5">
              <span className="text-sm font-semibold">
                Retrieved {probeResults.length} passage{probeResults.length === 1 ? "" : "s"}
              </span>
              <div className="flex items-center gap-2">
                {probeMethod && (
                  <StatusPill tone="grey">{probeMethod}</StatusPill>
                )}
                <button
                  type="button"
                  className={`text-xs ${textLink}`}
                  onClick={() => setProbeResults(null)}
                >
                  Clear
                </button>
              </div>
            </div>
            {probeResults.length === 0 ? (
              <p className="px-3.5 py-3 text-[13px] text-muted-foreground">
                Nothing matched. The agent would answer this with no source material — which is
                what the no-KB fallback text is for.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {probeResults.map((r, i) => (
                  <li key={`${r.documentId}-${i}`} className="px-3.5 py-2.5">
                    <div className="mb-1 flex flex-wrap items-center gap-1.5">
                      <span className="min-w-0 truncate text-[13px] font-semibold">{r.name || "Untitled"}</span>
                      {supportsCommunities && (
                        <StatusPill tone="grey">
                          {r.scope === "PLATFORM" ? "Platform" : r.scope === "B2B" ? "B2B" : r.scope === "COACH" ? "Sales Coach" : "Community"}
                        </StatusPill>
                      )}
                      <span className="ml-auto font-mono text-xs text-muted-foreground">
                        {r.score.toFixed(3)}
                      </span>
                    </div>
                    <p className="line-clamp-4 text-[12.5px] leading-relaxed text-muted-foreground">
                      {r.text}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Documents */}
        {loading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            <DocGroup
              title={agent === "b2b" ? "B2B knowledge base" : "Platform knowledge base"}
              subtitle={agent === "b2b" ? "Only the B2B Sales Agent retrieves these. Builders' agents never see them." : "Every company's agent retrieves these"}
              icon={<Globe className="h-3.5 w-3.5" />}
              docs={documents}
              onOpen={openDocument}
              onDelete={remove}
              onReindex={reindex}
            />
            {/*
              The tenant's own documents for the community under test. Read-only
              on purpose: the lab owns the platform tier, and a super-admin
              deleting a builder's document from a testing screen would be a
              surprise nobody asked for. They are listed because a probe that
              returns nothing is otherwise ambiguous — empty community, or bad
              question?
            */}
            {supportsCommunities && communityId !== PLATFORM && (
              <DocGroup
                title={`${communityName || "Community"} documents`}
                subtitle={`Test uploads, plus ${testCompany?.name || "the tenant"}'s own (read-only)`}
                icon={<Home className="h-3.5 w-3.5" />}
                docs={communityDocs}
                onOpen={openDocument}
                onDelete={remove}
                onReindex={reindex}
                mutableOnly="sandbox"
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}

function DocGroup({
  title,
  subtitle,
  icon,
  docs,
  onOpen,
  onDelete,
  onReindex,
  mutableOnly,
}: {
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  docs: KbDocument[];
  onOpen: (d: KbDocument) => void;
  /** Omitted for groups the lab shows but does not own. */
  onDelete?: (d: KbDocument) => void;
  onReindex?: (d: KbDocument) => void;
  /** "sandbox" limits the controls to the lab's own test documents. */
  mutableOnly?: "sandbox";
}) {
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-baseline gap-x-2">
        <span className="flex items-center gap-1.5 text-sm font-semibold">
          {icon}
          {title}
        </span>
        <span className="min-w-0 flex-1 text-xs text-muted-foreground">{subtitle}</span>
        <span className="text-xs text-muted-foreground">{docs.length}</span>
      </div>
      {docs.length === 0 ? (
        <p className="rounded-xl border border-dashed px-3.5 py-3 text-[13px] text-muted-foreground">
          No documents yet.
        </p>
      ) : (
        <ul className="space-y-2">
          {docs.map((d) => {
            const mutable = mutableOnly === "sandbox" ? Boolean(d.isSandbox) : true;
            return (
            <li
              key={d.id}
              className={`flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 ${
                d.isSandbox ? "border-[#00b4d8]/40 bg-[#00b4d8]/5" : "border-border"
              }`}
            >
              <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1 basis-40">
                {d.hasFile ? (
                  <button
                    type="button"
                    onClick={() => onOpen(d)}
                    title={`Open ${d.name}`}
                    className="block max-w-full truncate text-left text-[13px] font-semibold hover:underline"
                  >
                    {d.name}
                  </button>
                ) : (
                  <p className="truncate text-[13px] font-semibold">{d.name}</p>
                )}
                <p className="text-xs text-muted-foreground">
                  {d.size}
                  {d.status === "READY" && ` · ${d.chunkCount} chunks`}
                  {BUSY_STATUSES.has(d.status) &&
                    !looksStalled(d) &&
                    " · extracting and embedding, this can take a few minutes"}
                  {looksStalled(d) &&
                    " · no progress for a while — the server may have restarted mid-index. Try Reindex."}
                  {d.error && ` · ${d.error}`}
                </p>
              </div>
              {d.isSandbox && (
                <Badge
                  variant="outline"
                  className="gap-1 border-[#00b4d8]/50 text-[10px] font-semibold text-[#00729e] dark:text-[#90e0ef]"
                  title="Test document — the live agent never retrieves this"
                >
                  <FlaskConical className="h-2.5 w-2.5" />
                  TEST
                </Badge>
              )}
              <StatusPill tone={statusTone(d.status)}>
                {d.status === "INDEXING" && <Loader2 className="mr-1 h-2.5 w-2.5 animate-spin" />}
                {d.status}
              </StatusPill>
              {d.hasFile && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 rounded-lg"
                  title="Open document"
                  aria-label={`Open ${d.name}`}
                  onClick={() => onOpen(d)}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </Button>
              )}
              {onReindex && mutable && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 rounded-lg"
                  title="Reindex"
                  aria-label={`Reindex ${d.name}`}
                  onClick={() => onReindex(d)}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </Button>
              )}
              {onDelete && mutable && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 rounded-lg text-[#b42318] hover:text-[#b42318] dark:text-rose-300 dark:hover:text-rose-300"
                  title="Delete"
                  aria-label={`Delete ${d.name}`}
                  onClick={() => onDelete(d)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
            </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
