"use client";

import Link from "next/link";
import { useAuth } from "@/contexts/AuthContext";
import { tourDone } from "@/lib/onboarding";
import { toast } from "sonner";
import { api, errorMessage, uploadWithProgress } from "@/lib/api";
import { useUploadQueue } from "@/lib/use-upload-queue";
import { UploadList } from "@/components/ui/upload-list";
import { useState, useRef, useEffect, useCallback } from "react";
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import {
  Upload,
  FileText,
  Trash2,
  Search,
  File,
  CloudUpload,
  Database,
  FileSpreadsheet,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

// Types
interface Community {
  id: string;
  name: string;
  color: string;
}

interface Document {
  id: string;
  name: string;
  size: string;
  sizeBytes: number;
  uploaded: string;
  status: string;
  error?: string | null;
  community?: { id: string; name: string; color: string } | null;
}

const BUSY = ["PENDING", "INDEXING"];

export default function KnowledgeBasePage() {
  const { user } = useAuth();
  const canEdit = user?.features?.["warranty.knowledgeBaseEdit"] !== false;
  const isAdmin = false; // Changed to false to allow Admin full CRUD access like staff
  const [documents, setDocuments] = useState<Document[]>([]);
  const [communities, setCommunities] = useState<Community[]>([]);
  const [search, setSearch] = useState("");
  const uploads = useUploadQueue();
  const uploading = uploads.busy;
  const [selectedCommunityId, setSelectedCommunityId] = useState<string>("");
  const [isDragActive, setIsDragActive] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Delete Confirmation State
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [deleteConfirmName, setDeleteConfirmName] = useState<string>("");

  const fetchData = async () => {
    try {
      // Each list loads on its own, so one failing still shows the other.
      const [data, payload] = await Promise.all([
        api.get<{ id: string; name: string; size: string; createdAt: string; status: string; error?: string | null; community?: Document["community"] }[]>("/api/knowledge-base").catch(() => null),
        api.get<Community[] | { communities?: Community[] }>("/api/communities").catch(() => null),
      ]);

      if (data) {
        setDocuments(
          data.map((d) => ({
            id: d.id,
            name: d.name,
            size: d.size,
            sizeBytes: 0,
            uploaded: new Date(d.createdAt).toLocaleDateString(),
            status: d.status,
            error: d.error,
            community: d.community,
          })),
        );
      }

      if (payload) {
        setCommunities(Array.isArray(payload) ? payload : (payload.communities ?? []));
      }
    } catch (error) {
      console.error("Failed to load data:", error);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount/change
    fetchData();
  }, []);

  // Refresh only while a document is still being read.
  const reading = documents.some((d) => BUSY.includes(d.status));
  useEffect(() => {
    if (!reading) return;
    const timer = setInterval(fetchData, 4000);
    return () => clearInterval(timer);
  }, [reading]);

  const filteredDocuments = documents.filter(
    (doc) =>
      doc.name.toLowerCase().includes(search.toLowerCase()) ||
      doc.community?.name.toLowerCase().includes(search.toLowerCase()),
  );

  const showToast = (type: "success" | "error" | "info", text: string) => {
    toast[type](text);
  };

  const handleMultipleFilesUpload = async (files: FileList | File[]) => {
    if (isAdmin) return;
    const fileArray = Array.from(files);
    if (fileArray.length === 0) return;

    type Uploaded = Omit<Document, "sizeBytes" | "uploaded"> & { createdAt: string };
    await uploads.run<Uploaded>(
      fileArray,
      (file, { signal, onProgress }) => {
        const formData = new FormData();
        formData.append("file", file);
        formData.append("communityId", selectedCommunityId);
        return uploadWithProgress<Uploaded>("/api/knowledge-base", formData, { signal, onProgress });
      },
      {
        validate: (file) =>
          !/\.(pdf|docx|xlsx|csv)$/i.test(file.name)
            ? /\.xls$/i.test(file.name)
              ? "Save legacy .xls workbooks as .xlsx first."
              : "Only PDF, DOCX, XLSX and CSV files are allowed."
            : file.size > 10 * 1024 * 1024
              ? "Files must be smaller than 10 MB."
              : null,
        onUploaded: (file, d) => {
          tourDone("kb-upload");
          setDocuments((prev) => [
            {
              id: d.id,
              name: d.name,
              size: d.size,
              sizeBytes: file.size,
              uploaded: new Date(d.createdAt).toLocaleDateString(),
              status: d.status,
              error: d.error,
              community: d.community,
            },
            ...prev,
          ]);
        },
      },
    );
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleDeleteDocument = async (id: string, name: string) => {
    if (!canEdit) return;
    if (isAdmin) return;
    try {
      await api.delete(`/api/knowledge-base?id=${id}`);
      setDocuments((prev) => prev.filter((doc) => doc.id !== id));
      showToast("info", `${name} has been deleted`);
    } catch (error) {
      showToast("error", errorMessage(error));
    }
  };

  // Drag and drop handlers
  const handleDrag = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setIsDragActive(true);
    } else if (e.type === "dragleave") {
      setIsDragActive(false);
    }
  }, []);

  // A plain handler: it must see the current community on every drop.
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(false);

    if (isAdmin) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleMultipleFilesUpload(e.dataTransfer.files);
    }
  };

  return (
    <ProtectedRoute allowedRoles={["admin", "staff"]}>
      <PortalLayout>

        <div className="space-y-[22px] p-4 sm:p-6 md:p-8 max-w-7xl mx-auto">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-[28px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">
                Knowledge Base
              </h1>
              <p className="mt-1.5 max-w-160 text-[15px] text-[#3d5468] dark:text-muted-foreground">
                {isAdmin
                  ? "View builder documents the warranty AI assistant answers from"
                  : "Upload KB documents for each community, or shared by all"}
              </p>
            </div>
          </div>

          {!isAdmin && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-[22px]">
              {/* Upload Zone */}
              <Card className="md:col-span-3 gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
                <CardHeader className="flex flex-row flex-wrap items-start gap-3 space-y-0 px-5 pt-5 pb-4 md:px-[22px] md:pt-[22px]">
                  <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                    <Upload className="h-[18px] w-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <CardTitle className="text-[18px] leading-[1.1] font-bold tracking-tight">Upload Document</CardTitle>
                    <p className="mt-0.5 text-[13px] text-[#7890a3]">The warranty AI assistant answers homeowners from these documents.</p>
                  </div>
                  <Link href="/warranty/communities" className="rounded-xl px-2 py-1.5 text-[12px] font-semibold text-[#00729e] hover:bg-[#00b4d8]/10 dark:text-[#90e0ef]">
                    Manage communities
                  </Link>
                </CardHeader>
                <CardContent className="px-5 pb-5 md:px-[22px] md:pb-[22px]">
                  <div className="mb-3.5 flex flex-wrap items-center gap-2.5">
                    <label htmlFor="kb-community" className="text-[12px] font-semibold text-[#3d5468] dark:text-muted-foreground">Select Community:</label>
                    <Select value={selectedCommunityId || "__shared__"} onValueChange={(value) => setSelectedCommunityId(value === "__shared__" ? "" : value)}>
                      <SelectTrigger id="kb-community" className="h-10 w-full rounded-xl border-[#dbe8ef] bg-card text-[13.5px] sm:w-auto sm:min-w-72 dark:border-white/10"><SelectValue /></SelectTrigger>
                      <SelectContent align="start">
                        <SelectItem value="__shared__">Shared / Common (All Communities)</SelectItem>
                        {communities.map((community) => <SelectItem key={community.id} value={community.id}>{community.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>

                  <div
                    onDragEnter={handleDrag}
                    onDragLeave={handleDrag}
                    onDragOver={handleDrag}
                    onDrop={handleDrop}
                    data-tour="kb-upload"
                    onClick={() => {
                      fileInputRef.current?.click();
                    }}
                    className={`border-[1.5px] border-dashed rounded-2xl p-7 text-center cursor-pointer transition-colors ${
                      isDragActive
                        ? "border-[#00729e] bg-[#00b4d8]/10"
                        : "border-[#00729e]/35 bg-[#f7fbfd] hover:bg-[#00b4d8]/5 dark:bg-white/5"
                    }`}>
                    <span className="mx-auto mb-2.5 flex h-[46px] w-[46px] items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                      <CloudUpload className="h-5 w-5" />
                    </span>
                    <h3 className="font-bold text-[16px] text-foreground">
                      Drag & Drop files here
                    </h3>
                    <p className="mt-1 text-[12px] text-[#7890a3]">
                      or click to browse (PDF, DOCX, XLSX or CSV — max 10MB)
                    </p>

                  </div>
                  <UploadList
                    className="mt-3"
                    items={uploads.items}
                    onCancel={uploads.cancel}
                    onDismiss={uploads.clear}
                  />
                  <input
                    type="file"
                    ref={fileInputRef}
                    className="hidden"
                    accept=".pdf,.docx,.xlsx,.csv"
                    multiple
                    onChange={(e) => {
                      if (e.target.files)
                        handleMultipleFilesUpload(e.target.files);
                    }}
                    disabled={uploading}
                  />
                </CardContent>
              </Card>
            </div>
          )}

          {/* Documents Table */}
          <Card className="overflow-hidden gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
            <CardHeader className="flex flex-row flex-wrap items-start gap-3 space-y-0 px-5 pt-[18px] pb-1.5 md:px-[22px]">
              <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                <Database className="h-[18px] w-[18px]" />
              </span>
              <div className="min-w-0 flex-1">
                <CardTitle className="text-[18px] leading-[1.1] font-bold tracking-tight">Documents</CardTitle>
                <p className="mt-0.5 text-[13px] text-[#7890a3]">
                  {filteredDocuments.length} document{filteredDocuments.length !== 1 ? "s" : ""}
                </p>
              </div>
              <div className="relative w-full sm:w-auto sm:min-w-[260px]">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-[#7890a3]" />
                <Input
                  placeholder="Search by doc or community..."
                  className="h-10 rounded-[14px] border-[#dbe8ef] bg-card pl-9 pr-4 dark:border-white/10"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </CardHeader>
            <CardContent className="px-0 pb-0">

              <div className="overflow-x-auto">
                <Table className="min-w-160">
                  <TableHeader>
                    <TableRow className="border-0 hover:bg-transparent">
                      <TableHead className="h-auto px-3 pt-4 pb-2.5 text-[10.5px] font-semibold tracking-[0.1em] whitespace-nowrap text-[#7890a3] uppercase pl-5 md:pl-[22px]">Name</TableHead>
                      <TableHead className="h-auto px-3 pt-4 pb-2.5 text-[10.5px] font-semibold tracking-[0.1em] whitespace-nowrap text-[#7890a3] uppercase">Community</TableHead>
                      <TableHead className="h-auto px-3 pt-4 pb-2.5 text-[10.5px] font-semibold tracking-[0.1em] whitespace-nowrap text-[#7890a3] uppercase">Size</TableHead>
                      <TableHead className="h-auto px-3 pt-4 pb-2.5 text-[10.5px] font-semibold tracking-[0.1em] whitespace-nowrap text-[#7890a3] uppercase">Uploaded</TableHead>
                      {!isAdmin && canEdit && (
                        <TableHead className="h-auto px-3 pt-4 pb-2.5 text-[10.5px] font-semibold tracking-[0.1em] whitespace-nowrap text-[#7890a3] uppercase pr-5 text-right md:pr-[22px]">Actions</TableHead>
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <AnimatePresence>
                      {filteredDocuments.length === 0 ? (
                        <TableRow>
                          <TableCell
                            colSpan={5}
                            className="text-center py-8 text-[#7890a3]">
                            No documents found
                          </TableCell>
                        </TableRow>
                      ) : (
                        filteredDocuments.map((doc) => (
                          <motion.tr
                            key={doc.id}
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            className="border-t border-[#dbe8ef] hover:bg-[#f7fbfd] transition-colors dark:border-white/10 dark:hover:bg-white/5">
                            <TableCell className="py-3 pl-5 font-bold md:pl-[22px]">
                              <div className="flex items-center gap-2.5">
                                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                                  {/\.(xlsx|csv)$/i.test(doc.name) ? <FileSpreadsheet className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
                                </span>
                                <span className="truncate max-w-64">
                                  {doc.name}
                                </span>
                                {doc.status !== "READY" && (
                                  <Badge variant={doc.status === "FAILED" ? "destructive" : "secondary"} title={doc.error || undefined}>
                                    {doc.status === "FAILED" ? "Could not be read" : "Reading…"}
                                  </Badge>
                                )}
                              </div>
                            </TableCell>
                            <TableCell>
                              {doc.community ? (
                                <Badge
                                  variant="outline"
                                  className="gap-1.5 rounded-full border-0 px-2.5 py-[3px] text-[11.5px] font-semibold"
                                  style={{
                                    backgroundColor: `color-mix(in srgb, ${doc.community.color} 10%, transparent)`,
                                    color: doc.community.color,
                                  }}>
                                  <span className="h-[7px] w-[7px] rounded-full" style={{ backgroundColor: doc.community.color }} />
                                  {doc.community.name}
                                </Badge>
                              ) : (
                                <Badge
                                  variant="secondary"
                                  className="rounded-full border-0 bg-[#eef3f6] px-2.5 py-[3px] text-[11.5px] font-semibold text-[#3d5468] dark:bg-white/10 dark:text-slate-300">
                                  Shared / Common
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-[#3d5468] text-sm tabular-nums dark:text-muted-foreground">
                              {doc.size}
                            </TableCell>
                            <TableCell className="text-[#3d5468] text-sm tabular-nums dark:text-muted-foreground">
                              {doc.uploaded}
                            </TableCell>
                            {!isAdmin && canEdit && (
                              <TableCell className="pr-5 text-right md:pr-[22px]">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => {
                                    setDeleteConfirmId(doc.id);
                                    setDeleteConfirmName(doc.name);
                                  }}
                                  className="h-8 w-8 rounded-full border border-[#dbe8ef] bg-card p-0 text-[#b42318] hover:bg-[#fdecea] hover:text-[#b42318] dark:border-white/10 dark:text-red-300 dark:hover:bg-red-500/10">
                                  <Trash2 className="h-[15px] w-[15px]" />
                                </Button>
                              </TableCell>
                            )}
                          </motion.tr>
                        ))
                      )}
                    </AnimatePresence>
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Delete Document Confirmation Dialog */}
        <Dialog
          open={deleteConfirmId !== null}
          onOpenChange={(open) => {
            if (!open) setDeleteConfirmId(null);
          }}>
          <DialogContent className="sm:max-w-md rounded-[24px] bg-card border border-border shadow-xl">
            <DialogHeader>
              <DialogTitle className="text-lg font-bold text-foreground">
                Delete Document
              </DialogTitle>
              <DialogDescription className="text-sm text-muted-foreground mt-2">
                Are you sure you want to delete{" "}
                <span className="font-semibold text-foreground">
                  {deleteConfirmName}
                </span>
                ? This action cannot be undone.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="mt-4 gap-2 sm:gap-0">
              <Button
                variant="outline"
                className="rounded-xl"
                onClick={() => setDeleteConfirmId(null)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                className="rounded-xl bg-[#b42318] hover:bg-[#9a1d14] text-white font-semibold"
                onClick={() => {
                  if (deleteConfirmId) {
                    handleDeleteDocument(deleteConfirmId, deleteConfirmName);
                    setDeleteConfirmId(null);
                  }
                }}>
                Delete
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </PortalLayout>
    </ProtectedRoute>
  );
}
