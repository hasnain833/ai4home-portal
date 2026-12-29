"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { useAuth } from "@/contexts/AuthContext";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { SALES_PERMISSION, hasSalesPermission } from "@/lib/sales-permissions";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
  Home,
  Plus,
  UploadCloud,
  RefreshCw,
  Loader2,
  Pencil,
  Trash2,
  Images,
  Star,
  Search,
  FileDown,
  ChevronLeft,
  ChevronRight,
  SearchX,
  Clock,
  FileSignature,
  BadgeCheck,
  MapPinned,
  ListFilter,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { useDirty, useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { tourDone } from "@/lib/onboarding";

type Status = "AVAILABLE" | "COMING_SOON" | "UNDER_CONTRACT" | "SOLD";

interface Photo {
  id: string;
  url: string;
  sortOrder: number;
}

interface SalesHome {
  id: string;
  communityId: string;
  community: { id: string; name: string; color: string };
  address: string;
  city: string | null;
  state: string | null;
  zipCode: string | null;
  lotNumber: string | null;
  planName: string | null;
  price: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  sqft: number | null;
  status: Status;
  moveIn: string | null;
  description: string | null;
  photos: Photo[];
}

interface Community {
  id: string;
  name: string;
  color: string;
  salesHomeCount?: number;
}

const STATUS_META: Record<Status, { label: string; cls: string }> = {
  AVAILABLE: {
    label: "Available",
    cls: "bg-[#e6f6ef] text-[#0f8a5f] border-transparent dark:bg-emerald-950/40 dark:text-emerald-300",
  },
  COMING_SOON: {
    label: "Coming soon",
    cls: "bg-[#00b4d8]/10 text-[#00729e] border-transparent dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]",
  },
  UNDER_CONTRACT: {
    label: "Under contract",
    cls: "bg-[#fdf1dc] text-[#a15c07] border-transparent dark:bg-amber-950/40 dark:text-amber-300",
  },
  SOLD: {
    label: "Sold",
    cls: "bg-[#eef3f6] text-[#3d5468] border-transparent dark:bg-muted dark:text-muted-foreground",
  },
};
const STATUSES = Object.keys(STATUS_META) as Status[];

// Design (Sales Hub 04): summary card icons and shared card style. Display only.
const STATUS_CARD: Record<Status, { icon: typeof Home; tone: string }> = {
  AVAILABLE: { icon: Home, tone: "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300" },
  COMING_SOON: { icon: Clock, tone: "bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]" },
  UNDER_CONTRACT: { icon: FileSignature, tone: "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-950/40 dark:text-amber-300" },
  SOLD: { icon: BadgeCheck, tone: "bg-[#efecfc] text-[#6d5bd0] dark:bg-violet-950/40 dark:text-violet-300" },
};
const designCard =
  "rounded-[20px] border bg-card shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]";
const filterTrigger = "h-11 gap-2 rounded-xl bg-card text-[13.5px] font-semibold focus:ring-[#00b4d8]/25";
const th = "px-3 pt-2 pb-2.5 text-[10.5px] font-semibold tracking-[0.1em] text-[#7890a3] uppercase whitespace-nowrap";
const PAGE_SIZE = 10;

// Column headings the importer understands (it also accepts common variants,
// e.g. "List Price", "Beds", "Floor Plan").
const TEMPLATE_HEADERS = [
  "Community", "Address", "City", "State", "Zip", "Lot", "Plan",
  "Price", "Beds", "Baths", "Sqft", "Status", "Move In", "Description",
];

type FormState = {
  communityId: string;
  address: string;
  city: string;
  state: string;
  zipCode: string;
  lotNumber: string;
  planName: string;
  price: string;
  bedrooms: string;
  bathrooms: string;
  sqft: string;
  status: Status;
  moveIn: string;
  description: string;
};

const EMPTY_FORM: FormState = {
  communityId: "",
  address: "",
  city: "",
  state: "",
  zipCode: "",
  lotNumber: "",
  planName: "",
  price: "",
  bedrooms: "",
  bathrooms: "",
  sqft: "",
  status: "AVAILABLE",
  moveIn: "",
  description: "",
};

const str = (v: string | number | null | undefined) => (v === null || v === undefined ? "" : String(v));
const money = (n: number) => `$${n.toLocaleString("en-US")}`;

export default function SalesHomesPage() {
  const { user } = useAuth();
  const confirm = useConfirm();
  const canManage = !!user && hasSalesPermission(user, SALES_PERMISSION.kbManage);

  const [homes, setHomes] = useState<SalesHome[]>([]);
  const [communities, setCommunities] = useState<Community[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);

  const [search, setSearch] = useState("");
  const [communityFilter, setCommunityFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);

  // Add / edit
  const [editing, setEditing] = useState<SalesHome | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [newCommunity, setNewCommunity] = useState("");
  const [addingCommunity, setAddingCommunity] = useState(false);

  // Photos
  const [photoHomeId, setPhotoHomeId] = useState<string | null>(null);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const photoHome = homes.find((h) => h.id === photoHomeId) || null;

  // Import
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importCommunity, setImportCommunity] = useState("none");
  const [importing, setImporting] = useState(false);
  const [sfImport, setSfImport] = useState({ object: "", addressField: "", communityField: "" });
  const [importResult, setImportResult] = useState<{
    created: number;
    updated: number;
    skipped: number;
    communitiesCreated: number;
    errors: { row: number; message: string }[];
  } | null>(null);

  // Fetches without touching `loading` first, so the mount effect sets state
  // only after the requests come back.
  const fetchAll = useCallback(async () => {
    try {
      // Communities are optional here; a failure there must not hide the homes.
      const [h, c] = await Promise.all([
        api.get<{ homes?: SalesHome[] }>("/api/sales/homes"),
        api.get<{ communities?: Community[] }>("/api/sales/communities").catch(() => null),
      ]);
      setHomes(h?.homes || []);
      if (c) setCommunities(c.communities || []);
      setLoadError(null);
    } catch (error) {
      setLoadError(error);
    } finally {
      setLoading(false);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    await fetchAll();
  }, [fetchAll]);

  useEffect(() => {
    const t = setTimeout(() => void fetchAll(), 0);
    return () => clearTimeout(t);
  }, [fetchAll]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return homes.filter((h) => {
      if (communityFilter !== "all" && h.communityId !== communityFilter) return false;
      if (statusFilter !== "all" && h.status !== statusFilter) return false;
      if (!q) return true;
      return [h.address, h.city, h.planName, h.lotNumber, h.community?.name]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [homes, search, communityFilter, statusFilter]);

  // Clamped rather than reset in an effect: a filter that shrinks the list
  // just lands on its last page.
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pageRows = visible.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const counts = useMemo(() => {
    const out: Record<string, number> = {};
    for (const h of homes) out[h.status] = (out[h.status] || 0) + 1;
    return out;
  }, [homes]);

  const replaceHome = (updated: SalesHome) =>
    setHomes((prev) => prev.map((h) => (h.id === updated.id ? updated : h)));

  // --- Add / edit ---

  const { dialog: homeGuard, confirmDiscard } = useUnsavedChanges({
    dirty: useDirty(form, formOpen),
    itemName: editing ? "this home" : "the new home",
  });
  const changeFormOpen = async (open: boolean) => {
    if (open || (await confirmDiscard())) setFormOpen(open);
  };

  const openCreate = () => {
    setEditing(null);
    setForm({ ...EMPTY_FORM, communityId: communityFilter !== "all" ? communityFilter : communities[0]?.id || "" });
    setFormOpen(true);
  };

  const openEdit = (h: SalesHome) => {
    setEditing(h);
    setForm({
      communityId: h.communityId,
      address: h.address,
      city: str(h.city),
      state: str(h.state),
      zipCode: str(h.zipCode),
      lotNumber: str(h.lotNumber),
      planName: str(h.planName),
      price: str(h.price),
      bedrooms: str(h.bedrooms),
      bathrooms: str(h.bathrooms),
      sqft: str(h.sqft),
      status: h.status,
      moveIn: str(h.moveIn),
      description: str(h.description),
    });
    setFormOpen(true);
  };

  const set = (k: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const addCommunity = async () => {
    const name = newCommunity.trim();
    if (!name) return;
    setAddingCommunity(true);
    try {
      const created = await api.post<Community>("/api/sales/communities", { name });
      setCommunities((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setForm((f) => ({ ...f, communityId: created.id }));
      setNewCommunity("");
      toast.success(`Added ${created.name}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setAddingCommunity(false);
    }
  };

  const saveHome = async () => {
    if (!form.communityId) return toast.error("Choose a community");
    if (!form.address.trim()) return toast.error("Address is required");
    setSaving(true);
    try {
      const saved = await (editing
        ? api.patch<SalesHome>(`/api/sales/homes/${editing.id}`, form)
        : api.post<SalesHome>("/api/sales/homes", form));
      if (editing) replaceHome(saved);
      else setHomes((prev) => [...prev, saved]);
      setFormOpen(false);
      toast.success(editing ? "Home updated" : "Home added");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const deleteHome = async (h: SalesHome) => {
    const ok = await confirm({
      title: "Delete this home?",
      description: `${h.address} and its ${h.photos.length} photo${h.photos.length === 1 ? "" : "s"} will be removed. The AI Assistant stops offering it right away.`,
      confirmText: "Delete",
    });
    if (!ok) return;
    try {
      await api.delete(`/api/sales/homes/${h.id}`);
    } catch (e) {
      return toast.error(errorMessage(e));
    }
    setHomes((prev) => prev.filter((x) => x.id !== h.id));
    toast.success("Home deleted");
  };

  const quickStatus = async (h: SalesHome, status: Status) => {
    await api.patch<SalesHome>(`/api/sales/homes/${h.id}`, { status }).then(replaceHome, (e) => toast.error(errorMessage(e)));
  };

  // --- Photos ---

  const uploadPhotos = async (files: FileList | null) => {
    if (!files?.length || !photoHome) return;
    setUploadingPhotos(true);
    try {
      const body = new FormData();
      Array.from(files).forEach((f) => body.append("files", f));
      replaceHome(await api.post<SalesHome>(`/api/sales/homes/${photoHome.id}/photos`, body));
      toast.success(`${files.length} photo${files.length === 1 ? "" : "s"} added`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setUploadingPhotos(false);
      if (photoInputRef.current) photoInputRef.current.value = "";
    }
  };

  const photoAction = async (photo: Photo, action: "cover" | "delete") => {
    if (!photoHome) return;
    if (action === "delete") {
      const ok = await confirm({ title: "Delete this photo?", confirmText: "Delete" });
      if (!ok) return;
    }
    const url = `/api/sales/homes/${photoHome.id}/photos/${photo.id}${action === "cover" ? "/cover" : ""}`;
    await (action === "cover" ? api.post<SalesHome>(url) : api.delete<SalesHome>(url)).then(replaceHome, (e) =>
      toast.error(errorMessage(e)),
    );
  };

  // --- Import ---

  const downloadTemplate = () => {
    const example = [
      "Descanso Walk", "1068 W. Foothill Blvd #12", "Claremont", "CA", "91711", "12", "Plan 2",
      "649900", "3", "2.5", "1850", "Available", "Now", "Corner homesite with a private patio",
    ];
    const csv = [TEMPLATE_HEADERS, example]
      .map((row) => row.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(","))
      .join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "homes-for-sale-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const runImport = async () => {
    if (!importFile) return toast.error("Choose a file to import");
    setImporting(true);
    setImportResult(null);
    try {
      const body = new FormData();
      body.append("file", importFile);
      if (importCommunity !== "none") body.append("communityId", importCommunity);
      const result = await api.post<NonNullable<typeof importResult>>("/api/sales/homes/import", body);
      setImportResult(result);
      toast.success(`Imported: ${result.created} added, ${result.updated} updated`);
      tourDone("homes-imported");
      await load();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setImporting(false);
    }
  };

  const runSalesforceImport = async () => {
    setImporting(true);
    setImportResult(null);
    try {
      const result = await api.post<NonNullable<typeof importResult>>("/api/sales/homes/import-salesforce", sfImport);
      setImportResult(result);
      toast.success(`Imported from Salesforce: ${result.created} added, ${result.updated} updated`);
      tourDone("homes-imported");
      await load();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setImporting(false);
    }
  };

  return (
    <ProtectedRoute allowedRoles={["admin", "staff"]}>
      <PortalLayout workspace="sales">
        <div className="space-y-6 max-w-7xl mx-auto">
          {/* Header */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-[28px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">
                Homes for Sale
              </h1>
              <p className="mt-1.5 max-w-2xl text-[15px] text-[#3d5468] dark:text-muted-foreground">
                The AI Assistant offers available and coming-soon homes to buyers, and shows their photos.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={load} className="h-10 gap-2 rounded-xl text-[13.5px] font-semibold">
                <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh
              </Button>
              {canManage && (
                <>
                  <Button
                    variant="outline"
                    className="h-10 gap-2 rounded-xl text-[13.5px] font-semibold"
                    data-tour="homes-import"
                    onClick={() => {
                      setImportFile(null);
                      setImportResult(null);
                      setImportOpen(true);
                    }}
                  >
                    <UploadCloud className="h-4 w-4" /> Import CSV
                  </Button>
                  <Button className="h-10 gap-2 rounded-xl border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-[13.5px] font-semibold text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95" onClick={openCreate}>
                    <Plus className="h-4 w-4" /> Add Home
                  </Button>
                </>
              )}
            </div>
          </div>

          {/* Status summary */}
          <div className="grid grid-cols-2 gap-3 md:gap-[22px] lg:grid-cols-4">
            {STATUSES.map((s) => {
              const Icon = STATUS_CARD[s].icon;
              return (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setStatusFilter(statusFilter === s ? "all" : s);
                  setPage(1);
                }}
                aria-pressed={statusFilter === s}
                className={cn(
                  designCard,
                  "flex items-center gap-3 p-4 text-left transition-colors hover:border-[#00b4d8]/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00b4d8] md:p-[22px]",
                  statusFilter === s && "border-[#00b4d8] ring-3 ring-[#00b4d8]/15",
                )}
              >
                <span className={cn("flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl", STATUS_CARD[s].tone)}>
                  <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-xs text-[#7890a3]">{STATUS_META[s].label}</span>
                  <span className="block text-2xl leading-tight font-bold text-foreground tabular-nums">{counts[s] || 0}</span>
                </span>
              </button>
              );
            })}
          </div>

          {/* List */}
          <Card className={cn(designCard, "gap-0 overflow-hidden py-0")}>
            {/* Filters (design: inside the homes card) */}
            <div className="flex flex-wrap items-center gap-2.5 px-5 pt-5 pb-3 md:px-[22px]">
            <div className="relative min-w-0 flex-1 basis-full sm:basis-60">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-[18px] w-[18px] -translate-y-1/2 text-[#7890a3]" />
              <Input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search address, plan, lot or community…"
                aria-label="Search homes"
                className="h-11 rounded-[14px] bg-card pl-10 text-sm focus-visible:border-[#00b4d8] focus-visible:ring-[#00b4d8]/20"
              />
            </div>
            <Select value={communityFilter} onValueChange={(v) => { setCommunityFilter(v); setPage(1); }}>
              <SelectTrigger aria-label="Community" className={cn(filterTrigger, "w-full sm:w-56")}><MapPinned className="h-4 w-4 text-[#7890a3]" /><SelectValue placeholder="All communities" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All communities</SelectItem>
                {communities.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setPage(1); }}>
              <SelectTrigger aria-label="Status" className={cn(filterTrigger, "w-full sm:w-44")}><ListFilter className="h-4 w-4 text-[#7890a3]" /><SelectValue placeholder="All statuses" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                {STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>{STATUS_META[s].label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

            <CardContent className="p-0 overflow-x-auto">
              {loading && homes.length === 0 ? (
                <div className="py-16 flex justify-center text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" /></div>
              ) : loadError && homes.length === 0 ? (
                <ErrorState error={loadError} title="Homes couldn't be loaded" onRetry={fetchAll} />
              ) : visible.length === 0 ? (
                homes.length === 0 ? (
                  <EmptyState
                    icon={Home}
                    title="No homes for sale yet"
                    description="The AI sales assistant can only offer homes listed here. Add your inventory one at a time, or import it from a CSV."
                    action={
                      canManage && (
                        <div className="flex flex-wrap justify-center gap-2">
                          <Button size="sm" onClick={openCreate}>
                            <Plus className="size-4" />
                            Add home
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            data-tour="homes-import"
                            onClick={() => {
                              setImportFile(null);
                              setImportResult(null);
                              setImportOpen(true);
                            }}
                          >
                            <UploadCloud className="size-4" />
                            Import CSV
                          </Button>
                        </div>
                      )
                    }
                  />
                ) : (
                  <EmptyState
                    icon={SearchX}
                    title="No homes match these filters"
                    description="Try a different search, or clear the filters to see every home."
                    action={
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setSearch("");
                          setCommunityFilter("all");
                          setStatusFilter("all");
                        }}
                      >
                        Clear filters
                      </Button>
                    }
                  />
                )
              ) : (
                <table className="w-full min-w-[880px] text-left text-sm">
                  <thead>
                    <tr>
                      <th className={cn(th, "pl-5 md:pl-[22px]")}>Home</th>
                      <th className={th}>Community</th>
                      <th className={th}>Price</th>
                      <th className={th}>Size</th>
                      <th className={th}>Status</th>
                      <th className={th}>Photos</th>
                      <th className={cn(th, "pr-5 md:pr-[22px]")}><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((h) => (
                      <tr key={h.id} className="border-t transition-colors hover:bg-[#f7fbfd] dark:hover:bg-muted/30">
                        <td className="py-[13px] pr-3 pl-5 md:pl-[22px]">
                          <div className="flex min-w-0 items-center gap-3">
                          <span className="flex h-[42px] w-14 shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-gradient-to-br from-[#cfe9f2] to-[#90e0ef] text-[#00729e]">
                            {h.photos[0] ? (
                              <img src={h.photos[0].url} alt="" className="h-full w-full object-cover" />
                            ) : (
                              <Home className="h-[18px] w-[18px]" aria-hidden="true" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-bold text-foreground">{h.address}</p>
                            <p className="truncate text-xs text-[#7890a3]">
                              {[
                                [h.city, h.state].filter(Boolean).join(", "),
                                h.planName && (/plan/i.test(h.planName) ? h.planName : `Plan ${h.planName}`),
                                h.lotNumber && `Lot ${h.lotNumber}`,
                                h.moveIn && `Move-in ${h.moveIn}`,
                              ].filter(Boolean).join(" · ") || "—"}
                            </p>
                          </div>
                          </div>
                        </td>
                        <td className="px-3 py-[13px]">
                          <span className="inline-flex items-center gap-1.5 text-[13px] text-[#3d5468] dark:text-muted-foreground">
                            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: h.community?.color || "#0F3B3D" }} />
                            {h.community?.name}
                          </span>
                        </td>
                        <td className="px-3 py-[13px] font-bold whitespace-nowrap text-foreground tabular-nums">{h.price != null ? money(h.price) : "—"}</td>
                        <td className="px-3 py-[13px] text-xs whitespace-nowrap text-[#3d5468] dark:text-muted-foreground">
                          {[
                            h.bedrooms != null && `${h.bedrooms} bd`,
                            h.bathrooms != null && `${h.bathrooms} ba`,
                            h.sqft != null && `${h.sqft.toLocaleString("en-US")} sf`,
                          ].filter(Boolean).join(" · ") || "—"}
                        </td>
                        <td className="px-3 py-[13px]">
                          {canManage ? (
                            <Select value={h.status} onValueChange={(v) => quickStatus(h, v as Status)}>
                              <SelectTrigger aria-label="Change status" className={`h-7 w-auto min-w-[120px] gap-1.5 rounded-full border px-2.5 text-[11.5px] font-semibold ${STATUS_META[h.status].cls}`}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {STATUSES.map((s) => (
                                  <SelectItem key={s} value={s}>{STATUS_META[s].label}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : (
                            <Badge variant="outline" className={`rounded-full px-2.5 py-[3px] text-[11.5px] font-semibold ${STATUS_META[h.status].cls}`}>{STATUS_META[h.status].label}</Badge>
                          )}
                        </td>
                        <td className="px-3 py-[13px]">
                          <Button variant="ghost" size="sm" className="h-8 gap-1.5 rounded-full text-[#3d5468] hover:bg-[#00b4d8]/10 hover:text-[#00729e] dark:text-muted-foreground" onClick={() => setPhotoHomeId(h.id)} aria-label={`Photos (${h.photos.length})`}>
                            <Images className="h-4 w-4" /> {h.photos.length}
                          </Button>
                        </td>
                        <td className="py-[13px] pr-5 pl-3 md:pr-[22px]">
                          {canManage && (
                            <div className="flex items-center justify-end gap-1">
                              <Button variant="outline" size="sm" className="h-8 gap-1.5 rounded-full px-3 text-xs font-semibold text-[#00729e] dark:text-[#90e0ef]" onClick={() => openEdit(h)} aria-label="Edit home">
                                <Pencil className="h-3.5 w-3.5" /> Edit
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 rounded-full text-[#7890a3] hover:bg-[#fdecea] hover:text-[#b42318]"
                                onClick={() => deleteHome(h)}
                                aria-label="Delete home"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
            {visible.length > PAGE_SIZE && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3.5 text-xs text-[#7890a3] md:px-[22px]">
                <span>
                  {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, visible.length)} of {visible.length} homes
                </span>
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" className="h-9 rounded-xl text-[13px] font-semibold" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)}>
                    <ChevronLeft className="h-4 w-4" /> Previous
                  </Button>
                  <span className="tabular-nums">Page {safePage} of {pageCount}</span>
                  <Button variant="outline" size="sm" className="h-9 rounded-xl text-[13px] font-semibold" disabled={safePage >= pageCount} onClick={() => setPage(safePage + 1)}>
                    Next <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}
          </Card>
        </div>

        {/* Add / edit */}
        {homeGuard}
        <Dialog open={formOpen} onOpenChange={changeFormOpen}>
          <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{editing ? "Edit home" : "Add a home"}</DialogTitle>
              <DialogDescription>Only the community and address are required.</DialogDescription>
            </DialogHeader>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label className="text-xs font-semibold">Community</Label>
                <Select value={form.communityId} onValueChange={(v) => setForm((f) => ({ ...f, communityId: v }))}>
                  <SelectTrigger><SelectValue placeholder="Choose a community" /></SelectTrigger>
                  <SelectContent>
                    {communities.map((c) => (
                      <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <div className="flex gap-2">
                  <Input
                    value={newCommunity}
                    onChange={(e) => setNewCommunity(e.target.value)}
                    placeholder="…or add a new community"
                    className="h-8 text-xs"
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void addCommunity();
                      }
                    }}
                  />
                  <Button type="button" variant="outline" size="sm" className="h-8" disabled={!newCommunity.trim() || addingCommunity} onClick={addCommunity}>
                    {addingCommunity ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Add"}
                  </Button>
                </div>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label className="text-xs font-semibold">Address</Label>
                <Input value={form.address} onChange={set("address")} placeholder="1068 W. Foothill Blvd #12" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">City</Label>
                <Input value={form.city} onChange={set("city")} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">State</Label>
                  <Input value={form.state} onChange={set("state")} />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Zip</Label>
                  <Input value={form.zipCode} onChange={set("zipCode")} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Plan</Label>
                <Input value={form.planName} onChange={set("planName")} placeholder="Plan 2" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Lot / homesite</Label>
                <Input value={form.lotNumber} onChange={set("lotNumber")} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Price ($)</Label>
                <Input value={form.price} onChange={set("price")} inputMode="numeric" placeholder="649900" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Status</Label>
                <Select value={form.status} onValueChange={(v) => setForm((f) => ({ ...f, status: v as Status }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>{STATUS_META[s].label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Beds</Label>
                  <Input value={form.bedrooms} onChange={set("bedrooms")} inputMode="decimal" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Baths</Label>
                  <Input value={form.bathrooms} onChange={set("bathrooms")} inputMode="decimal" />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Sq ft</Label>
                  <Input value={form.sqft} onChange={set("sqft")} inputMode="numeric" />
                </div>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label className="text-xs font-semibold">Move-in</Label>
                <Input value={form.moveIn} onChange={set("moveIn")} placeholder="Now, Spring 2027, Q2…" />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label className="text-xs font-semibold">Description</Label>
                <Textarea value={form.description} onChange={set("description")} rows={3} placeholder="Features the assistant can mention to buyers" />
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => changeFormOpen(false)}>Cancel</Button>
              <Button onClick={saveHome} disabled={saving} className="bg-[#0F3B3D] hover:bg-[#0F3B3D]/90 text-white">
                {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                {editing ? "Save changes" : "Add home"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Photos */}
        <Dialog open={!!photoHome} onOpenChange={(open) => !open && setPhotoHomeId(null)}>
          <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Photos — {photoHome?.address}</DialogTitle>
              <DialogDescription>
                The first photo is the cover. The AI Assistant shows these when a buyer asks to see this home.
              </DialogDescription>
            </DialogHeader>

            {photoHome && photoHome.photos.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">No photos yet.</p>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {photoHome?.photos.map((p, i) => (
                  <div key={p.id} className="group relative aspect-4/3 overflow-hidden rounded-lg border bg-slate-100 dark:bg-slate-800">
                    <img src={p.url} alt="" className="h-full w-full object-cover" />
                    {i === 0 && (
                      <span className="absolute left-2 top-2 rounded-full bg-[#b48c3c] px-2 py-0.5 text-[10px] font-semibold text-white">Cover</span>
                    )}
                    {canManage && (
                      <div className="absolute inset-x-0 bottom-0 flex justify-end gap-1 bg-linear-to-t from-black/60 to-transparent p-2 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
                        {i !== 0 && (
                          <Button size="sm" variant="secondary" className="h-7 gap-1 text-[11px]" onClick={() => photoAction(p, "cover")}>
                            <Star className="h-3.5 w-3.5" /> Cover
                          </Button>
                        )}
                        <Button size="sm" variant="destructive" className="h-7 w-7 p-0" onClick={() => photoAction(p, "delete")} aria-label="Delete photo">
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {canManage && (
              <DialogFooter>
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  multiple
                  className="hidden"
                  onChange={(e) => uploadPhotos(e.target.files)}
                />
                <Button onClick={() => photoInputRef.current?.click()} disabled={uploadingPhotos} className="gap-2 bg-[#0F3B3D] hover:bg-[#0F3B3D]/90 text-white">
                  {uploadingPhotos ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
                  Upload photos
                </Button>
              </DialogFooter>
            )}
          </DialogContent>
        </Dialog>

        {/* Import */}
        <Dialog open={importOpen} onOpenChange={setImportOpen}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Import homes</DialogTitle>
              <DialogDescription>
                A CSV or Excel file with one home per row. A Community column puts each row in its community — new ones are
                created. Rows that match an existing home (same community and address) update it.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4">
              <Button variant="outline" size="sm" className="gap-2" onClick={downloadTemplate}>
                <FileDown className="h-4 w-4" /> Download template
              </Button>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">File</Label>
                <Input type="file" accept=".csv,.xlsx" onChange={(e) => setImportFile(e.target.files?.[0] || null)} />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Community for rows without one</Label>
                <Select value={importCommunity} onValueChange={setImportCommunity}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None — use the file&apos;s Community column</SelectItem>
                    {communities.map((c) => (
                      <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {user?.role === "admin" && user.features?.["sales.salesforce"] !== false && (
                <div className="space-y-2 border-t pt-4">
                  <Label className="text-xs font-semibold">Or import from Salesforce</Label>
                  <p className="text-xs text-muted-foreground">
                    Enter the API names of the object that holds your inventory and its address and community text fields.
                  </p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <Input aria-label="Object API name" placeholder="Object, e.g. Lot__c" value={sfImport.object} onChange={(e) => setSfImport({ ...sfImport, object: e.target.value.trim() })} />
                    <Input aria-label="Address field API name" placeholder="Address field" value={sfImport.addressField} onChange={(e) => setSfImport({ ...sfImport, addressField: e.target.value.trim() })} />
                    <Input aria-label="Community field API name" placeholder="Community field" value={sfImport.communityField} onChange={(e) => setSfImport({ ...sfImport, communityField: e.target.value.trim() })} />
                  </div>
                  <Button variant="outline" size="sm" className="gap-2" onClick={runSalesforceImport} disabled={importing || !sfImport.object || !sfImport.addressField || !sfImport.communityField}>
                    {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
                    Import from Salesforce
                  </Button>
                </div>
              )}

              {importResult && (
                <div className="rounded-lg border bg-muted/40 p-3 text-xs space-y-1">
                  <p className="font-semibold">
                    {importResult.created} added · {importResult.updated} updated · {importResult.skipped} skipped
                    {importResult.communitiesCreated > 0 && ` · ${importResult.communitiesCreated} new communit${importResult.communitiesCreated === 1 ? "y" : "ies"}`}
                  </p>
                  {importResult.errors.length > 0 && (
                    <ul className="max-h-32 overflow-y-auto text-rose-600 dark:text-rose-400">
                      {importResult.errors.map((e) => (
                        <li key={e.row}>Row {e.row}: {e.message}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setImportOpen(false)}>Close</Button>
              <Button onClick={runImport} disabled={!importFile || importing} className="gap-2 bg-[#0F3B3D] hover:bg-[#0F3B3D]/90 text-white">
                {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
                Import
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </PortalLayout>
    </ProtectedRoute>
  );
}
