"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useConfirm } from "@/components/ui/confirm-dialog";
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { SALES_PERMISSION } from "@/lib/sales-permissions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Database,
  UploadCloud,
  FileText,
  Trash2,
  Loader2,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Clock,
  ExternalLink,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage, uploadWithProgress } from "@/lib/api";
import { useUploadQueue } from "@/lib/use-upload-queue";
import { UploadList } from "@/components/ui/upload-list";

type KbDoc = {
  id: string;
  name: string;
  size: string;
  category: string;
  status: "PENDING" | "INDEXING" | "READY" | "FAILED";
  chunkCount: number;
  error?: string | null;
  createdAt: string;
  hasFile?: boolean;
};


const CATEGORIES = [
  { value: "General", label: "General" },
  { value: "brand_voice", label: "Brand Voice" },
  { value: "community", label: "Community / Product" },
  { value: "pricing", label: "Pricing / Policy" },
  { value: "faq", label: "Sales FAQ" },
  { value: "compliance", label: "Compliance" },
];

const ACCEPTED = ".pdf,.docx,.xlsx,.csv,.txt,.md";
const ACCEPTED_MIME = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
  "text/plain",
  "text/markdown",
];

const statusBadge: Record<string, { cls: string; icon: React.ReactNode; label: string }> = {
  READY: {
    cls: "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300",
    icon: <CheckCircle2 className="h-3 w-3" />,
    label: "Indexed",
  },
  INDEXING: {
    cls: "bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]",
    icon: <Loader2 className="h-3 w-3 animate-spin" />,
    label: "Indexing",
  },
  PENDING: {
    cls: "bg-[#eef3f6] text-[#3d5468] dark:bg-muted dark:text-muted-foreground",
    icon: <Clock className="h-3 w-3" />,
    label: "Queued",
  },
  FAILED: {
    cls: "bg-[#fdecea] text-[#b42318] dark:bg-red-950/40 dark:text-red-300",
    icon: <AlertTriangle className="h-3 w-3" />,
    label: "Failed",
  },
};

// Design (Sales Hub 12). Display only.
const designCard =
  "rounded-[20px] border bg-card shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]";
const iconTile =
  "flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]";
const pillBase = "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-[3px] text-[11.5px] font-semibold whitespace-nowrap";
const th = "px-3 pt-4 pb-2.5 text-[10.5px] font-semibold tracking-[0.1em] whitespace-nowrap text-[#7890a3] uppercase";

function labelFor(value: string) {
  return CATEGORIES.find((c) => c.value === value)?.label || value;
}

export default function SalesKnowledgeBasePage() {
  const [docs, setDocs] = useState<KbDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const uploads = useUploadQueue();
  const uploading = uploads.busy;
  const [category, setCategory] = useState("General");
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadDocs = useCallback(async () => {
    try {
      setDocs(await api.get<typeof docs>("/api/sales/kb"));
    } catch {
      // surfaced via toast on actions
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount/change
    loadDocs();
  }, [loadDocs]);

  // Auto-refresh while any document is still indexing so status flips to Indexed live.
  useEffect(() => {
    const inProgress = docs.some((d) => d.status === "PENDING" || d.status === "INDEXING");
    if (!inProgress) return;
    const t = setInterval(loadDocs, 4000);
    return () => clearInterval(t);
  }, [docs, loadDocs]);

  const uploadFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    const { done } = await uploads.run(
      arr,
      (file, { signal, onProgress }) => {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("category", category);
        return uploadWithProgress("/api/sales/kb/upload", fd, { signal, onProgress });
      },
      {
        validate: (file) =>
          // Extension wins: Windows sends .xlsx as a generic ZIP often enough
          // that a MIME-only check rejects perfectly good workbooks.
          !(/\.(pdf|docx|xlsx|csv|txt|md)$/i.test(file.name) || ACCEPTED_MIME.includes(file.type))
            ? /\.xls$/i.test(file.name)
              ? "Save legacy .xls workbooks as .xlsx first."
              : "Only PDF, DOCX, XLSX, CSV, TXT or MD files are allowed."
            : file.size > 25 * 1024 * 1024
              ? "Files must be smaller than 25 MB."
              : null,
      },
    );
    if (fileInputRef.current) fileInputRef.current.value = "";
    // Indexing runs in the background after upload; the list below shows it and refreshes itself.
    if (done > 0) loadDocs();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    if (e.dataTransfer.files?.length) uploadFiles(e.dataTransfer.files);
  };

  const handleView = async (id: string) => {
    try {
      const { url } = await api.get<{ url: string }>(`/api/sales/kb/${id}/download`);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const confirm = useConfirm();

  const handleDelete = async (id: string, name: string) => {
    if (!(await confirm({
      title: "Remove from knowledge base?",
      description: `Remove "${name}"? It stops being used for AI retrieval.`,
      confirmText: "Remove",
    }))) return;
    try {
      await api.delete(`/api/sales/kb/${id}`);
      toast.success("Document removed.");
      setDocs((prev) => prev.filter((d) => d.id !== id));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const readyCount = docs.filter((d) => d.status === "READY").length;
  const totalChunks = docs.reduce((s, d) => s + (d.chunkCount || 0), 0);

  return (
    <ProtectedRoute allowedRoles={["admin", "staff"]} requiredPermission={SALES_PERMISSION.kbManage}>
      <PortalLayout workspace="sales">
        <div className="mx-auto max-w-7xl space-y-[22px]">
          {/* Header */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-[28px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">
                Sales Knowledge Base
              </h1>
              <p className="mt-1.5 flex max-w-160 items-center gap-1.5 text-[15px] text-[#3d5468] dark:text-muted-foreground">
                <Database className="h-4 w-4 shrink-0" />
                Upload brand, product &amp; policy docs — indexed for the Sales AI features.
              </p>
            </div>
            <Button variant="outline" onClick={loadDocs} className="h-10 gap-2 rounded-xl text-[13.5px] font-semibold">
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh
            </Button>
          </div>

          {/* Uploader */}
          <section className={`${designCard} p-5 md:p-[22px]`}>
            <div className="mb-4 flex flex-wrap items-start gap-3">
              <span className={iconTile}><Upload className="h-[18px] w-[18px]" aria-hidden="true" /></span>
              <div className="min-w-[60%] flex-1">
                <h2 className="text-lg leading-tight font-bold tracking-tight text-foreground">Upload Documents</h2>
                <p className="mt-0.5 text-[13px] text-[#7890a3]">
                  PDF, DOCX, XLSX, CSV, or TXT up to 25MB. Files are virus-scanned, stored privately, then chunked, embedded, and indexed automatically. Spreadsheets are indexed a row at a time, with the column headers kept on every row.
                </p>
              </div>
              <div className="w-full space-y-1 sm:w-60">
                <Label className="sr-only">Category</Label>
                <Select value={category} onValueChange={setCategory}>
                  <SelectTrigger className="h-10 w-full rounded-xl text-[13.5px] font-semibold" aria-label="Category">
                    <span className="text-[#7890a3]">Category:</span> <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map((c) => (
                      <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <p className="mb-3 text-xs text-[#7890a3]">
              Tag documents so AI features can scope retrieval (e.g. the blog drafter uses Brand Voice; FAQs answer questions).
            </p>

            <div
              onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
              onDragLeave={() => setDragActive(false)}
              data-tour="skb-upload"
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-[1.5px] border-dashed p-7 text-center text-[#3d5468] transition-colors dark:text-muted-foreground ${
                dragActive ? "border-[#00b4d8] bg-[#00b4d8]/10" : "border-[#00729e]/35 bg-[#f7fbfd] hover:border-[#00b4d8] dark:bg-muted/30"
              }`}
            >
              <span className="mb-2.5 flex h-[46px] w-[46px] items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <UploadCloud className="h-5 w-5" />}
              </span>
              {uploading ? (
                <p className="font-bold text-foreground">Uploading…</p>
              ) : (
                <>
                  <p className="font-bold text-foreground">Drag &amp; drop files here, or click to browse</p>
                  <p className="mt-1 text-xs text-[#7890a3]">PDF · DOCX · XLSX · CSV · TXT · MD</p>
                </>
              )}
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={ACCEPTED}
                className="hidden"
                onChange={(e) => e.target.files && uploadFiles(e.target.files)}
              />
            </div>
            <UploadList className="mt-3" items={uploads.items} onCancel={uploads.cancel} onDismiss={uploads.clear} />
          </section>

          {/* Document list */}
          <section className={`${designCard} overflow-hidden`}>
            <div className="flex items-start gap-3 px-5 pt-[18px] pb-1.5 md:px-[22px]">
              <span className={iconTile}><Database className="h-[18px] w-[18px]" aria-hidden="true" /></span>
              <div className="min-w-0">
                <h2 className="text-lg leading-tight font-bold tracking-tight text-foreground">Documents</h2>
                <p className="mt-0.5 text-[13px] text-[#7890a3]">
                  {docs.length > 0
                    ? `${docs.length} file${docs.length === 1 ? "" : "s"} power the Sales AI · ${readyCount}/${docs.length} indexed · ${totalChunks} chunks`
                    : "Files that power the Sales AI."}
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              {loading ? (
                <div className="py-16 flex justify-center text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" /></div>
              ) : docs.length === 0 ? (
                <div className="mx-5 mt-3 mb-5 rounded-[14px] border border-dashed py-14 text-center text-sm text-[#7890a3] md:mx-[22px]">
                  No documents yet. Upload your brand, product, and policy files to power the Sales AI.
                </div>
              ) : (
                <table className="w-full min-w-190 text-left text-sm">
                  <thead>
                    <tr>
                      <th className={`${th} pl-5 md:pl-[22px]`}>Document</th>
                      <th className={th}>Category</th>
                      <th className={th}>Status</th>
                      <th className={th}>Size</th>
                      <th className={th}>Uploaded</th>
                      <th className={`${th} pr-5 md:pr-[22px]`}><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {docs.map((d) => {
                      const b = statusBadge[d.status] || statusBadge.PENDING;
                      return (
                        <tr key={d.id} className="border-t transition-colors hover:bg-[#f7fbfd] dark:hover:bg-muted/30">
                          <td className="py-3 pr-3 pl-5 md:pl-[22px]">
                            <div className="flex items-center gap-3">
                              <span className={`flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-xl ${b.cls}`}>
                                <FileText className="h-4 w-4" aria-hidden="true" />
                              </span>
                              <b className="min-w-0 break-words font-bold text-foreground">{d.name}</b>
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <span className={`${pillBase} bg-[#eef3f6] text-[#3d5468] dark:bg-muted dark:text-muted-foreground`}>{labelFor(d.category)}</span>
                          </td>
                          <td className="px-3 py-3">
                            <span title={d.status === "FAILED" && d.error ? d.error : undefined} className={`${pillBase} ${b.cls}`}>
                              {b.icon}
                              {b.label}{d.status === "READY" ? ` · ${d.chunkCount}` : ""}
                            </span>
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-[#3d5468] tabular-nums dark:text-muted-foreground">{d.size}</td>
                          <td className="px-3 py-3 whitespace-nowrap text-[#3d5468] tabular-nums dark:text-muted-foreground">{new Date(d.createdAt).toLocaleDateString()}</td>
                          <td className="py-3 pr-5 pl-3 md:pr-[22px]">
                            <div className="flex items-center justify-end gap-1.5">
                              {d.hasFile !== false && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-7 gap-1 rounded-full px-3 text-xs font-semibold text-[#00729e] dark:text-[#90e0ef]"
                                  title="Open the stored file (link expires shortly)"
                                  onClick={() => handleView(d.id)}
                                >
                                  <ExternalLink className="h-3 w-3" /> Open
                                </Button>
                              )}
                              <Button variant="ghost" size="icon" aria-label={`Remove ${d.name}`} className="h-7 w-7 rounded-full text-[#7890a3] hover:bg-[#fdecea] hover:text-[#b42318]" onClick={() => handleDelete(d.id, d.name)}>
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </section>

        </div>
      </PortalLayout>
    </ProtectedRoute>
  );
}
