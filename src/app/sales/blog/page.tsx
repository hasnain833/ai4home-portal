"use client";

import { useState, useEffect, useCallback } from "react";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useAuth } from "@/contexts/AuthContext";
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { SALES_PERMISSION } from "@/lib/sales-permissions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Pencil,
  Sparkles,
  Search,
  Plus,
  Trash2,
  Calendar,
  Globe,
  BookOpen,
  FileText,
  Clock,
  Download,
  Check,
  CheckCircle2,
  ExternalLink,
  Send,
  SearchX,
  Library,
} from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { useDirty, useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import { apiFetch, errorMessage } from "@/lib/api";

type BlogStatus = "DRAFT" | "PENDING_REVIEW" | "APPROVED" | "SCHEDULED" | "PUBLISHED";

interface BlogPost {
  id: string;
  title: string;
  excerpt?: string | null;
  content: string;
  category: string;
  tags: string[];
  status: BlogStatus;
  aiAssisted: boolean;
  metaTitle?: string | null;
  metaDescription?: string | null;
  headings?: string[];
  citations?: { title: string; url: string }[] | null;
  kbCitations?: { documentId: string | null; name: string; category: string }[] | null;
  approvedAt?: string | null;
  /** Set when the post came from the AI4Home library; its text is locked. */
  platformContentId?: string | null;
  publishedAt?: string | null;
  slug?: string | null;
  readTime?: string;
  authorId?: string | null;
  updatedAt?: string;
}

interface LibraryArticle {
  id: string;
  title: string;
  excerpt: string | null;
  content: string;
  category: string;
  tags: string[];
  readTime: string;
  used: boolean;
}

const STATUS_STYLES: Record<BlogStatus, string> = {
  DRAFT: "bg-[#eef3f6] text-[#3d5468] dark:bg-muted dark:text-muted-foreground",
  PENDING_REVIEW: "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-950/40 dark:text-amber-300",
  APPROVED: "bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]",
  SCHEDULED: "bg-[#efecfc] text-[#6d5bd0] dark:bg-violet-950/40 dark:text-violet-300",
  PUBLISHED: "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300",
};

// Design (Sales Hub 11). Display only.
const STATUS_ICON: Record<BlogStatus, typeof FileText> = {
  DRAFT: Pencil,
  PENDING_REVIEW: Clock,
  APPROVED: CheckCircle2,
  SCHEDULED: Calendar,
  PUBLISHED: Globe,
};
const designCard =
  "rounded-[20px] border bg-card shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]";
const iconTile =
  "flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]";
const pillBase = "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-[3px] text-[11.5px] font-semibold whitespace-nowrap capitalize";
const AI_PILL = "bg-[#efecfc] text-[#6d5bd0] dark:bg-violet-950/40 dark:text-violet-300";
const rowBtn = "h-7 gap-1 rounded-full px-3 text-xs font-semibold text-[#00729e] dark:text-[#90e0ef]";
const iconBtn = "h-7 w-7 rounded-full text-[#7890a3] hover:bg-[#00b4d8]/10 hover:text-[#00729e]";

const fadeInUp = {
  hidden: { opacity: 0, y: 15 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.3 } },
};
const staggerContainer = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.05 } },
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function api<T = any>(path: string, options?: RequestInit) {
  return apiFetch<T>(`/api/sales/blog${path}`, { headers: { "Content-Type": "application/json" }, ...options });
}

export default function BlogDraftingPage() {
  const confirm = useConfirm();
  const { user } = useAuth();
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [activeTab, setActiveTab] = useState<string>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  // Editor state
  const [editorOpen, setEditorOpen] = useState(false);
  const [selectedPost, setSelectedPost] = useState<BlogPost | null>(null);
  const [editorTitle, setEditorTitle] = useState("");
  const [editorExcerpt, setEditorExcerpt] = useState("");
  const [editorContent, setEditorContent] = useState("");
  const [editorCategory, setEditorCategory] = useState("Market Trends");
  const [editorTags, setEditorTags] = useState("");
  const [editorMetaTitle, setEditorMetaTitle] = useState("");
  const [editorMetaDesc, setEditorMetaDesc] = useState("");
  const [saving, setSaving] = useState(false);

  // AI4Home library
  const [library, setLibrary] = useState<LibraryArticle[] | null>(null);
  const [reading, setReading] = useState<LibraryArticle | null>(null);
  const locked = !!selectedPost?.platformContentId;

  // Note: no synchronous setState here (loading starts true) so this is safe to
  // call directly from an effect without triggering cascading renders.
  const fetchPosts = useCallback(async () => {
    try {
      const data = await api("");
      setPosts(data);
      setLoadError(null);
    } catch (e) {
      setLoadError(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount/change
    fetchPosts();
  }, [fetchPosts]);

  const openLibrary = async () => {
    try {
      setLibrary(await api<LibraryArticle[]>("/library"));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const addArticle = (article: LibraryArticle) =>
    withBusy(article.id, async () => {
      await api(`/library/${article.id}/use`, { method: "POST" });
      toast.success("Added to your drafts. Approve it, then publish.");
      setReading(null);
      setLibrary(null);
      await fetchPosts();
    });

  const openEditor = (post: BlogPost) => {
    setSelectedPost(post || null);
    setEditorTitle(post?.title || "");
    setEditorExcerpt(post?.excerpt || "");
    setEditorContent(post?.content || "");
    setEditorCategory(post?.category || "Market Trends");
    setEditorTags((post?.tags || []).join(", "));
    setEditorMetaTitle(post?.metaTitle || "");
    setEditorMetaDesc(post?.metaDescription || "");
    setEditorOpen(true);
  };

  const handleSave = async () => {
    if (!selectedPost) return;
    if (!editorTitle.trim()) return toast.error("Title is required.");
    const body = JSON.stringify({
      title: editorTitle,
      excerpt: editorExcerpt,
      content: editorContent,
      category: editorCategory,
      tags: editorTags.split(",").map((t) => t.trim()).filter(Boolean),
      metaTitle: editorMetaTitle,
      metaDescription: editorMetaDesc,
    });
    try {
      setSaving(true);
      await api(`/${selectedPost.id}`, { method: "PATCH", body });
      toast.success("Post updated.");
      setEditorOpen(false);
      await fetchPosts();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const editorDirty = useDirty(
    [editorTitle, editorExcerpt, editorContent, editorCategory, editorTags, editorMetaTitle, editorMetaDesc],
    editorOpen && !locked,
  );
  const { dialog: editorGuard, confirmDiscard } = useUnsavedChanges({
    dirty: editorDirty,
    itemName: editorTitle.trim() ? `"${editorTitle.trim()}"` : "this post",
  });
  const changeEditorOpen = async (open: boolean) => {
    if (open || (await confirmDiscard())) setEditorOpen(open);
  };

  const withBusy = async (id: string, fn: () => Promise<void>) => {
    try {
      setBusyId(id);
      await fn();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (post: BlogPost) => {
    if (
      await confirm({ title: "Delete blog post?", description: "This can't be undone.", confirmText: "Delete" })
    ) {
      await withBusy(post.id, async () => {
        await api(`/${post.id}`, { method: "DELETE" });
        toast.success("Deleted.");
        await fetchPosts();
      });
    }
  };

  const handleApprove = (post: BlogPost) =>
    withBusy(post.id, async () => {
      await api(`/${post.id}/approve`, { method: "POST" });
      toast.success("Approved — ready to publish, export, or schedule.");
      await fetchPosts();
    });

  const handlePublish = (post: BlogPost) =>
    withBusy(post.id, async () => {
      await api(`/${post.id}/publish`, { method: "POST" });
      toast.success("Published to your hosted blog.");
      await fetchPosts();
    });

  const handleExport = (post: BlogPost, format: "md" | "html") =>
    withBusy(post.id, async () => {
      const res = await fetch(`/api/sales/blog/${post.id}/export?format=${format}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.message || "Export failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${post.slug || post.id}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    });

  const filtered = posts.filter((post) => {
    const s = searchTerm.toLowerCase();
    const matches =
      post.title.toLowerCase().includes(s) ||
      (post.excerpt || "").toLowerCase().includes(s) ||
      post.tags.some((t) => t.toLowerCase().includes(s));
    if (activeTab === "all") return matches;
    return matches && post.status === activeTab.toUpperCase();
  });

  const publicBlogUrl = user?.companyId ? `/blog/${user.companyId}` : "";
  const getPublicPostUrl = (post: BlogPost) =>
    user?.companyId && post.slug ? `/blog/${user.companyId}/${post.slug}` : "";

  return (
    <ProtectedRoute allowedRoles={["admin", "staff"]} requiredPermission={SALES_PERMISSION.blogManage}>
      <PortalLayout workspace="sales">
        <motion.div variants={staggerContainer} initial="hidden" animate="visible" className="mx-auto max-w-7xl space-y-[22px]">
          <motion.div variants={fadeInUp} className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-160">
              <h1 className="text-[28px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">
                Blog
              </h1>
              <p className="mt-1.5 text-[15px] text-[#3d5468] dark:text-muted-foreground">
                Add articles written and approved by the AI for Homebuilders team, with your company name filled in. Approve, then publish to your hosted blog or export.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {publicBlogUrl && (
                <Button asChild variant="outline" className="h-10 gap-2 rounded-xl text-[13.5px] font-semibold">
                  <a href={publicBlogUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="h-4 w-4" /> View blog
                  </a>
                </Button>
              )}
              <Button onClick={openLibrary} className="h-10 gap-2 rounded-xl border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-[13.5px] font-semibold text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95">
                <Plus className="h-4 w-4" /> From AI4Home
              </Button>
            </div>
          </motion.div>

          <motion.div variants={fadeInUp} className="grid grid-cols-1 items-start gap-[22px] xl:grid-cols-[3fr_2fr]">
            <section className={`${designCard} min-w-0 p-5 md:p-[22px]`}>
              <div className="mb-[22px] flex flex-wrap items-center gap-3">
                <div className="relative min-w-0 flex-1 basis-60">
                  <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#7890a3]" />
                  <Input placeholder="Search posts or tags..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} className="h-11 rounded-[14px] pl-10" />
                </div>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
                  {([
                    ["all", "All"],
                    ["draft", "Drafts"],
                    ["approved", "Approved"],
                    ["published", "Published"],
                  ] as const).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setActiveTab(value)}
                      aria-pressed={activeTab === value}
                      className={`rounded-full border px-3.5 py-[7px] text-[13px] font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-[#00b4d8] ${
                        activeTab === value
                          ? "border-[#0e2438] bg-[#0e2438] text-white dark:border-[#00b4d8] dark:bg-[#00b4d8]/20 dark:text-[#90e0ef]"
                          : "bg-card text-[#3d5468] hover:border-[#00b4d8] dark:text-muted-foreground"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                {loading ? (
                  <div className="space-y-3" aria-busy="true" aria-label="Loading posts">
                    {[1, 2, 3].map((i) => (
                      <Skeleton key={i} className="h-20 w-full rounded-[14px]" />
                    ))}
                  </div>
                ) : (
                  <AnimatePresence mode="popLayout">
                    {filtered.length > 0 ? (
                      <div className="divide-y">
                        {filtered.map((post) => (
                          <motion.div
                            key={post.id}
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -10 }}
                            className="flex flex-wrap items-start gap-3 py-3.5 first:pt-0 last:pb-0"
                          >
                            {(() => {
                              const StatusIcon = STATUS_ICON[post.status] || FileText;
                              return (
                                <span className={`flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl ${STATUS_STYLES[post.status]}`}>
                                  <StatusIcon className="h-[18px] w-[18px]" aria-hidden="true" />
                                </span>
                              );
                            })()}
                            <div className="min-w-50 flex-1 space-y-1">
                              <h3 className="cursor-pointer font-bold text-foreground transition-colors hover:text-[#00729e] dark:hover:text-[#90e0ef]" onClick={() => openEditor(post)}>
                                {post.title}
                              </h3>
                              <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[#7890a3]">
                                <span>{post.category}</span>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1">
                                  <Calendar className="h-3 w-3" />
                                  {post.publishedAt ? `Published ${new Date(post.publishedAt).toLocaleDateString()}` : "Not scheduled"}
                                </span>
                                {post.readTime && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" /> {post.readTime}</span>
                                  </>
                                )}
                              </p>
                              {post.excerpt && <p className="line-clamp-2 text-[13px] leading-relaxed text-[#3d5468] dark:text-muted-foreground">{post.excerpt}</p>}
                              {(post.tags.length > 0 || (Array.isArray(post.citations) && post.citations.length > 0) || (Array.isArray(post.kbCitations) && post.kbCitations.length > 0)) && (
                                <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11.5px] text-[#7890a3]">
                                  {post.tags.map((t, i) => (
                                    <span key={i} className="rounded-full bg-[#eef3f6] px-2 py-0.5 text-[#3d5468] dark:bg-muted dark:text-muted-foreground">#{t}</span>
                                  ))}
                                  {Array.isArray(post.citations) && post.citations.length > 0 && (
                                    <span className="inline-flex items-center gap-1"><Globe className="h-3 w-3" />{post.citations.length} source citation{post.citations.length > 1 ? "s" : ""}</span>
                                  )}
                                  {Array.isArray(post.kbCitations) && post.kbCitations.length > 0 && (
                                    <span className="inline-flex items-center gap-1" title={post.kbCitations.map((c) => c.name).join(", ")}>
                                      <BookOpen className="h-3 w-3" />{post.kbCitations.length} KB document{post.kbCitations.length > 1 ? "s" : ""} referenced
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
                              <span className={`${pillBase} ${STATUS_STYLES[post.status]}`}>
                                {post.status.replace("_", " ")}
                              </span>
                              {post.platformContentId ? (
                                <span className={`${pillBase} ${AI_PILL}`}>
                                  <Sparkles className="h-3 w-3" /> From AI4Home
                                </span>
                              ) : post.aiAssisted && (
                                <span className={`${pillBase} ${AI_PILL}`}>
                                  <Sparkles className="h-3 w-3" /> AI Draft
                                </span>
                              )}
                              {post.status === "PUBLISHED" && getPublicPostUrl(post) && (
                                <Button asChild variant="outline" size="sm" className={rowBtn} title="View published post">
                                  <a href={getPublicPostUrl(post)} target="_blank" rel="noopener noreferrer">
                                    <ExternalLink className="h-3 w-3" /> View
                                  </a>
                                </Button>
                              )}
                              {(post.status === "DRAFT" || post.status === "PENDING_REVIEW") && (
                                <Button variant="outline" size="sm" disabled={busyId === post.id} className={rowBtn} onClick={() => handleApprove(post)} title="Approve (required before publishing)">
                                  <CheckCircle2 className="h-3 w-3" /> Approve
                                </Button>
                              )}
                              {(post.status === "APPROVED") && (
                                <Button variant="outline" size="sm" disabled={busyId === post.id} className={`${rowBtn} text-[#0f8a5f] hover:bg-[#e6f6ef] hover:text-[#0f8a5f]`} onClick={() => handlePublish(post)} title="Publish to hosted blog">
                                  <Send className="h-3 w-3" /> Publish
                                </Button>
                              )}
                              <Button variant="outline" size="sm" className={rowBtn} onClick={() => openEditor(post)} title={post.platformContentId ? "Read" : "Edit"}>
                                {post.platformContentId ? <><BookOpen className="h-3 w-3" /> Read</> : <><Pencil className="h-3 w-3" /> Edit</>}
                              </Button>
                              {post.approvedAt && (
                                <>
                                  <Button variant="ghost" size="icon" disabled={busyId === post.id} className={iconBtn} onClick={() => handleExport(post, "md")} title="Export Markdown" aria-label="Export Markdown">
                                    <Download className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button variant="ghost" size="icon" disabled={busyId === post.id} className={iconBtn} onClick={() => handleExport(post, "html")} title="Export HTML" aria-label="Export HTML">
                                    <FileText className="h-3.5 w-3.5" />
                                  </Button>
                                </>
                              )}
                              <Button variant="ghost" size="icon" disabled={busyId === post.id} className={`${iconBtn} hover:bg-[#fdecea] hover:text-[#b42318]`} onClick={() => handleDelete(post)} title="Delete" aria-label="Delete">
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </motion.div>
                        ))}
                      </div>
                    ) : loadError && posts.length === 0 ? (
                      <ErrorState error={loadError} title="Blog posts couldn't be loaded" onRetry={fetchPosts} />
                    ) : posts.length > 0 ? (
                      <EmptyState
                        icon={SearchX}
                        title="No posts match"
                        description="Try a different search, or show all posts."
                        action={
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setSearchTerm("");
                              setActiveTab("all");
                            }}
                          >
                            Show all posts
                          </Button>
                        }
                      />
                    ) : (
                      <EmptyState
                        className="rounded-[14px] border border-dashed"
                        icon={FileText}
                        title="No blog posts yet"
                        description="Pick a ready-made article from the AI for Homebuilders library. Your company name is filled in for you."
                        action={
                          <Button size="sm" onClick={openLibrary}>
                            <Plus className="size-4" />
                            Browse articles
                          </Button>
                        }
                      />
                    )}
                  </AnimatePresence>
                )}
              </div>
            </section>

            <section className={`${designCard} p-5 md:p-[22px]`}>
              <div className="mb-4 flex items-start gap-3">
                <span className={iconTile}><Library className="h-[18px] w-[18px]" aria-hidden="true" /></span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg leading-tight font-bold tracking-tight text-foreground">From AI4Home</h2>
                  <p className="mt-0.5 text-[13px] text-[#7890a3]">Articles from AI4Home, ready to post.</p>
                </div>
              </div>
              <p className="rounded-[14px] bg-[#00b4d8]/10 px-3.5 py-3 text-[13px] text-[#005f84] dark:text-[#90e0ef]">
                Written and approved by the AI for Homebuilders team. Your company name is filled in for you.
              </p>
              <Button variant="ghost" onClick={openLibrary} className="mt-3 h-10 gap-2 rounded-xl px-3 text-[13.5px] font-semibold text-[#00729e] hover:bg-[#00b4d8]/10 dark:text-[#90e0ef]">
                <BookOpen className="h-4 w-4" /> Browse articles
              </Button>
            </section>
          </motion.div>
        </motion.div>

        {/* AI4Home library */}
        <Dialog open={!!library} onOpenChange={(open) => !open && setLibrary(null)}>
          <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2"><Sparkles className="h-5 w-5 text-[#00b4d8]" /> Articles from AI4Home</DialogTitle>
              <DialogDescription>Written and approved by the AI for Homebuilders team. Your company name is filled in; the text can&apos;t be changed.</DialogDescription>
            </DialogHeader>
            {library?.length === 0 ? (
              <EmptyState
                size="sm"
                icon={FileText}
                title="No articles in the library yet"
                description="New ones appear here when the AI for Homebuilders team publishes them."
              />
            ) : (
              <div className="divide-y rounded-[14px] border">
                {library?.map((a) => (
                  <div key={a.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`${pillBase} bg-[#eef3f6] text-[#3d5468] normal-case dark:bg-muted dark:text-muted-foreground`}>{a.category}</span>
                        <span className="text-[11.5px] text-[#7890a3]">{a.readTime}</span>
                      </div>
                      <p className="font-bold text-foreground">{a.title}</p>
                      {a.excerpt && <p className="text-xs text-muted-foreground">{a.excerpt}</p>}
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      <Button variant="outline" size="sm" className={rowBtn} onClick={() => setReading(a)}>Read</Button>
                      <Button size="sm" className="h-7 rounded-full border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] px-3 text-xs font-semibold text-white hover:opacity-95" disabled={a.used || busyId === a.id} onClick={() => addArticle(a)}>
                        {a.used ? "Added" : "Use this"}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </DialogContent>
        </Dialog>

        <Dialog open={!!reading} onOpenChange={(open) => !open && setReading(null)}>
          <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{reading?.title}</DialogTitle>
              {reading?.excerpt && <DialogDescription>{reading.excerpt}</DialogDescription>}
            </DialogHeader>
            <p className="whitespace-pre-wrap text-sm leading-relaxed">{reading?.content}</p>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setReading(null)}>Close</Button>
              {reading && !reading.used && (
                <Button className="rounded-xl border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] font-semibold text-white hover:opacity-95" disabled={busyId === reading.id} onClick={() => addArticle(reading)}>Use this</Button>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Editor modal */}
        {editorGuard}
        <Dialog open={editorOpen} onOpenChange={changeEditorOpen}>
          <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto pr-2">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                {locked ? <BookOpen className="h-5 w-5 text-[#00729e]" /> : <Pencil className="h-5 w-5 text-[#00729e]" />} {locked ? "Article from AI4Home" : "Edit Post"}
              </DialogTitle>
              <DialogDescription>
                {locked
                  ? "Approved by the AI for Homebuilders team and published exactly as written, so it can't be edited."
                  : `Markdown is supported in the body. ${selectedPost && ["APPROVED", "SCHEDULED", "PUBLISHED"].includes(selectedPost.status) ? "Editing content will send this post back to review." : "Drafts must be approved before publishing or export."}`}
              </DialogDescription>
            </DialogHeader>
            <fieldset disabled={locked} className="space-y-4 pt-2">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-[#7890a3]">Title *</Label>
                <Input value={editorTitle} onChange={(e) => setEditorTitle(e.target.value)} placeholder="Enter a catching title..." />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-[#7890a3]">Excerpt / Subtitle</Label>
                <Input value={editorExcerpt} onChange={(e) => setEditorExcerpt(e.target.value)} placeholder="Short summary for cards & SEO" />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-[#7890a3]">Category</Label>
                  <Select value={editorCategory} onValueChange={setEditorCategory}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Home Design">Home Design</SelectItem>
                      <SelectItem value="Finance">Finance</SelectItem>
                      <SelectItem value="Warranty & Support">Warranty & Support</SelectItem>
                      <SelectItem value="Market Trends">Market Trends</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-[#7890a3]">Tags (comma-separated)</Label>
                  <Input value={editorTags} onChange={(e) => setEditorTags(e.target.value)} placeholder="ROI, energy, DIY" />
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-[#7890a3]">SEO Meta Title</Label>
                  <Input value={editorMetaTitle} onChange={(e) => setEditorMetaTitle(e.target.value)} placeholder="≤ 60 chars" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-[#7890a3]">SEO Meta Description</Label>
                  <Input value={editorMetaDesc} onChange={(e) => setEditorMetaDesc(e.target.value)} placeholder="≤ 160 chars" />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-[#7890a3]">Body (Markdown)</Label>
                <Textarea rows={12} className="rounded-xl border font-mono text-xs focus-visible:ring-1 focus-visible:ring-[#00b4d8]" placeholder="## Start drafting in markdown..." value={editorContent} onChange={(e) => setEditorContent(e.target.value)} />
              </div>
            </fieldset>
            <DialogFooter className="pt-2">
              <Button type="button" variant="ghost" onClick={() => changeEditorOpen(false)} disabled={saving}>{locked ? "Close" : "Cancel"}</Button>
              {!locked && (
                <Button onClick={handleSave} disabled={saving} className="gap-2 rounded-xl border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] font-semibold text-white hover:opacity-95">
                  <Check className="h-4 w-4" /> Save Changes
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>


      </PortalLayout>
    </ProtectedRoute>
  );
}
