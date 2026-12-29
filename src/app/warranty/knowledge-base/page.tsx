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

        <div className="space-y-6 p-4 sm:p-6 md:p-8 max-w-7xl mx-auto">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div>
              <h1 className="text-2xl md:text-3xl lg:text-4xl font-bold bg-linear-to-r from-primary to-primary/60 bg-clip-text text-transparent">
                Knowledge Base
              </h1>
              <p className="text-muted-foreground mt-1">
                {isAdmin
                  ? "View builder documents the warranty AI assistant answers from"
                  : "Upload KB documents for each community, or shared by all"}
              </p>
            </div>
          </div>

          {!isAdmin && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {/* Upload Zone */}
              <Card className="md:col-span-3 shadow-sm">
                <CardHeader>
                  <CardTitle className="text-lg">Upload Document</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="mb-4">
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="kb-community" className="text-sm font-medium">Select Community</label>
                      <Link href="/warranty/communities" className="text-xs font-semibold text-[#b48c3c] hover:underline">
                        Manage communities
                      </Link>
                    </div>
                    <Select value={selectedCommunityId || "__shared__"} onValueChange={(value) => setSelectedCommunityId(value === "__shared__" ? "" : value)}>
                      <SelectTrigger id="kb-community" className="h-10"><SelectValue /></SelectTrigger>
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
                    className={`border-2 border-dashed rounded-lg p-10 text-center cursor-pointer transition-colors ${
                      isDragActive
                        ? "border-primary bg-primary/5"
                        : "border-muted-foreground/25 hover:border-primary/50"
                    }`}>
                    <Upload className="mx-auto h-10 w-10 text-muted-foreground mb-4" />
                    <h3 className="font-medium text-lg mb-1">
                      Drag & Drop files here
                    </h3>
                    <p className="text-sm text-muted-foreground mb-4">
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
          <Card className="shadow-sm">
            <CardHeader>
              <CardTitle className="text-xl flex items-center gap-2">
                <FileText className="h-5 w-5 text-primary" /> Documents
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="mb-6 relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search by doc or community..."
                  className="pl-9 pr-4"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>

              <div className="overflow-x-auto rounded-lg border">
                <Table className="min-w-160">
                  <TableHeader>
                    <TableRow className="bg-muted/50">
                      <TableHead>Name</TableHead>
                      <TableHead>Community</TableHead>
                      <TableHead>Size</TableHead>
                      <TableHead>Uploaded</TableHead>
                      {!isAdmin && canEdit && (
                        <TableHead className="text-right">Actions</TableHead>
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <AnimatePresence>
                      {filteredDocuments.length === 0 ? (
                        <TableRow>
                          <TableCell
                            colSpan={5}
                            className="text-center py-8 text-muted-foreground">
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
                            className="border-b hover:bg-muted/30 transition-colors">
                            <TableCell className="font-medium">
                              <div className="flex items-center gap-2">
                                <FileText className="h-4 w-4 text-muted-foreground" />
                                <span className="truncate max-w-50">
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
                                  style={{
                                    borderColor: doc.community.color,
                                    color: doc.community.color,
                                  }}>
                                  {doc.community.name}
                                </Badge>
                              ) : (
                                <Badge
                                  variant="secondary"
                                  className="bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                                  Shared / Common
                                </Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-muted-foreground text-sm">
                              {doc.size}
                            </TableCell>
                            <TableCell className="text-muted-foreground text-sm">
                              {doc.uploaded}
                            </TableCell>
                            {!isAdmin && canEdit && (
                              <TableCell className="text-right">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => {
                                    setDeleteConfirmId(doc.id);
                                    setDeleteConfirmName(doc.name);
                                  }}
                                  className="text-red-600 h-8 w-8 p-0">
                                  <Trash2 className="h-4 w-4" />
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
          <DialogContent className="sm:max-w-md bg-card border border-border shadow-xl">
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
                onClick={() => setDeleteConfirmId(null)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                className="bg-red-600 hover:bg-red-700 text-white font-medium"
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
