"use client";

import { useState, useEffect } from "react";
import { toast } from "sonner";
import Link from "next/link";
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/contexts/AuthContext";
import { useQuery, fetchKey, invalidate, QUERY_KEYS } from "@/lib/use-query";
import { api, errorMessage } from "@/lib/api";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Building2,
  Plus,
  Search,
  Calendar,
  X,
  Loader2,
  Pencil,
  Trash2,
  AlertTriangle,
  Ticket as TicketIcon,
  SearchX,
} from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";

// Design (Warranty Care 03). Display only.
const designCard = "gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]";
const iconTile = "flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]";
const pillBase = "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-[3px] text-[11.5px] font-semibold whitespace-nowrap";
const pillOk = "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-500/15 dark:text-emerald-300";
const pillWarn = "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-500/15 dark:text-amber-300";
const pillMute = "bg-[#eef3f6] text-[#3d5468] dark:bg-white/10 dark:text-slate-300";
const pillInfo = "bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]";
const th = "h-auto px-3 pt-4 pb-2.5 text-[10.5px] font-semibold tracking-[0.1em] whitespace-nowrap text-[#7890a3] uppercase";
const gradientBtn = "border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95";
const iconBtn = "h-8 w-8 rounded-full border border-[#dbe8ef] bg-card text-[#7890a3] hover:bg-[#f7fbfd] hover:text-[#00729e] dark:border-white/10 dark:hover:bg-white/5 dark:hover:text-[#90e0ef]";
import { ErrorState } from "@/components/ui/error-state";
import { useDirty, useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { motion, AnimatePresence } from "framer-motion";
import {
  HomesCsvImport,
  COMMUNITY_TYPE_LABELS,
  type CommunityInfo,
} from "@/components/warranty/CommunitiesPanel";

interface HomeownerInfo {
  name: string | null;
  email: string;
}

interface Property {
  id: string;
  address: string;
  city: string | null;
  state: string | null;
  zipCode: string | null;
  units: number | null;
  coeDate: string | null;
  coverageTerm: string | null;
  homeownerId: string;
  homeowner?: HomeownerInfo;
  communityId: string | null;
  community?: {
    id: string;
    name: string;
    type: CommunityInfo["type"];
    color: string;
  } | null;
  // Tickets not yet resolved for this home, dispatched ones included. Absent on
  // the homeowner's own view of the endpoint.
  openTicketCount?: number;
  createdAt: string;
}

const NO_HOMEOWNERS: HomeownerSelect[] = [];
const NO_COMMUNITIES: CommunityInfo[] = [];

interface HomeownerSelect {
  id: string;
  name: string | null;
  email: string;
}



const staggerContainer = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.05, delayChildren: 0.1 } },
};

const fadeInUp = {
  hidden: { opacity: 0, y: 15 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.4 } },
};

// Coverage is always one year; the server derives the real end date from the
// COE date, so this is display only.
const COVERAGE_TERM_YEARS = 1;

// Scoped ticket view for one home. The address rides along so the chip there can
// name the home even when it has no tickets to read an address from.
const ticketsHref = (p: { id: string; address: string }) =>
  `/warranty/tickets?propertyId=${encodeURIComponent(p.id)}&address=${encodeURIComponent(p.address)}`;

const EMPTY_FORM = {
  address: "",
  city: "",
  stateVal: "",
  zipCode: "",
  units: "",
  coeDate: "",
  homeownerId: "",
  communityId: "",
};

export default function PropertiesPage() {
  const { user } = useAuth();
  const isHomeowner = user?.role === "homeowner";
  const canManage = user?.role === "admin" || user?.role === "staff";

  const [properties, setProperties] = useState<Property[]>([]);
  // Cached and shared with the tickets page's create-ticket form.
  const { data: homeowners = NO_HOMEOWNERS } = useQuery<HomeownerSelect[]>(
    canManage ? QUERY_KEYS.homeownerOptions : null,
  );
  const { data: communityData } = useQuery<{ communities?: CommunityInfo[]; maxHomes?: number }>(
    canManage ? QUERY_KEYS.communities : null,
  );
  const communities = communityData?.communities ?? NO_COMMUNITIES;
  const maxHomes = communityData?.maxHomes || 50;
  const [communityFilter, setCommunityFilter] = useState<string>("all");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [searchQuery, setSearchQuery] = useState("");

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProperty, setEditingProperty] = useState<Property | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Property | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Fixed reference point for coverage maths — see getCoverageState below.
  const [now] = useState(() => Date.now());

  // Form state
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState("");


  const fetchProperties = async () => {
    setLoading(true);
    try {
      setProperties(await api.get<Property[]>("/api/properties"));
      setLoadError(null);
    } catch (e) {
      setLoadError(e);
    } finally {
      setLoading(false);
    }
  };

  // After a property changes: refresh the community counts shown here, and
  // drop the cached property list the tickets page uses.
  const afterPropertyChange = () => {
    fetchKey(QUERY_KEYS.communities, { force: true }).catch(() => {});
    invalidate(QUERY_KEYS.properties);
  };

  // Kicked off inside the effect and guarded, so the effect body never sets
  // state synchronously and a slow response cannot land after unmount.
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!cancelled) await fetchProperties();
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [canManage]);

  const openAddModal = () => {
    setEditingProperty(null);
    setForm(EMPTY_FORM);
    setFormError("");
    setIsModalOpen(true);
  };

  const openEditModal = (p: Property) => {
    setEditingProperty(p);
    setForm({
      address: p.address,
      city: p.city || "",
      stateVal: p.state || "",
      zipCode: p.zipCode || "",
      units: p.units != null ? String(p.units) : "",
      coeDate: p.coeDate ? new Date(p.coeDate).toISOString().split("T")[0] : "",
      homeownerId: p.homeownerId,
      communityId: p.communityId || "",
    });
    setFormError("");
    setIsModalOpen(true);
  };

  const { dialog: propertyGuard, confirmDiscard } = useUnsavedChanges({
    dirty: useDirty(form, isModalOpen),
    itemName: editingProperty ? "this property" : "the new property",
  });
  const cancelModal = async () => {
    if (await confirmDiscard()) closeModal();
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingProperty(null);
    setForm(EMPTY_FORM);
    setFormError("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    setSubmitting(true);

    if (!form.address) {
      setFormError("Property Address is required.");
      setSubmitting(false);
      return;
    }

    if (canManage && !form.homeownerId) {
      setFormError("Please select a homeowner.");
      setSubmitting(false);
      return;
    }

    if (!form.communityId) {
      setFormError("Please choose a community — every home belongs to one.");
      setSubmitting(false);
      return;
    }

    const body = {
      address: form.address,
      city: form.city || null,
      state: form.stateVal || null,
      zipCode: form.zipCode || null,
      units: form.units || null,
      coeDate: form.coeDate || null,
      homeownerId: form.homeownerId || undefined,
      communityId: form.communityId,
    };

    try {
      const saved = editingProperty
        ? await api.patch<Property>(`/api/properties/${editingProperty.id}`, body)
        : await api.post<Property>("/api/properties", body);
      if (editingProperty) {
        setProperties((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
        toast.success("Property updated successfully!");
      } else {
        setProperties((prev) => [saved, ...prev]);
        toast.success("Property registered successfully!");
      }
      closeModal();
      // A home moving in or out changes the n/50 counts.
      afterPropertyChange();
    } catch (e) {
      setFormError(errorMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/api/properties/${deleteTarget.id}`);
      setProperties((prev) => prev.filter((p) => p.id !== deleteTarget.id));
      toast.success("Property deleted.");
      setDeleteTarget(null);
      afterPropertyChange();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setDeleting(false);
    }
  };

  // Coverage runs for exactly one year from the COE date, so a property is
  // either inside that year or past it — there are no longer warranty tiers.
  const getCoverageState = (coverageTerm: string | null) => {
    if (!coverageTerm) return { label: "No Coverage", active: false, endsOn: null };
    const end = new Date(coverageTerm);
    const active = end.getTime() >= now;
    return {
      label: active ? "Coverage Active" : "Coverage Expired",
      active,
      endsOn: end.toLocaleDateString(),
    };
  };

  // One home per homeowner, so anyone who already has one is not offered again.
  const takenHomeownerIds = new Set(properties.map((p) => p.homeownerId));
  const homeownersWithoutHome = homeowners.filter((h) => !takenHomeownerIds.has(h.id));

  const filteredProperties = properties.filter((p) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      p.address.toLowerCase().includes(q) ||
      (p.city && p.city.toLowerCase().includes(q)) ||
      (p.community?.name && p.community.name.toLowerCase().includes(q)) ||
      (p.homeowner?.name && p.homeowner.name.toLowerCase().includes(q));
    const matchesCommunity = communityFilter === "all" || p.communityId === communityFilter;
    return matchesSearch && matchesCommunity;
  });

  return (
    <ProtectedRoute allowedRoles={["admin", "staff", "homeowner"]}>
      <PortalLayout>

        <motion.div
          variants={staggerContainer}
          initial="hidden"
          animate="visible"
          className="space-y-6 p-4 sm:p-6 md:p-8 max-w-7xl mx-auto"
        >
          {/* Header */}
          <motion.div variants={fadeInUp} className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
            <div>
              <h1 className="text-[28px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">
                {isHomeowner ? "My Covered Properties" : "Builder Properties"}
              </h1>
              <p className="mt-1.5 max-w-160 text-[15px] text-[#3d5468] dark:text-muted-foreground">
                {isHomeowner
                  ? "Track active warranty coverages, COE milestones, and property specifications."
                  : "Manage all properties under builder warranty coverage."}
              </p>
            </div>
            <div className="flex flex-wrap gap-2 self-start sm:self-auto">
            {canManage && (
              <HomesCsvImport
                disabled={communities.length === 0}
                onImported={() => {
                  void fetchProperties();
                  afterPropertyChange();
                }}
                showToast={toast.success}
              />
            )}
            {(isHomeowner || canManage) && (
              <Button
                onClick={openAddModal}
                className={`h-10 gap-2 rounded-xl px-4 font-semibold self-start sm:self-auto ${gradientBtn}`}
              >
                <Plus className="h-4 w-4" /> Add Property
              </Button>
            )}
            </div>
          </motion.div>

          {/* Properties Grid or Table */}
          {loading ? (
            <div className="space-y-4">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-40 w-full" />
            </div>
          ) : loadError && properties.length === 0 ? (
            <ErrorState
              className="rounded-2xl border bg-card"
              error={loadError}
              title="Properties couldn't be loaded"
              onRetry={fetchProperties}
            />
          ) : isHomeowner ? (
            // HOMEOWNER CARD GRID
            <motion.div variants={fadeInUp} className="grid gap-6 grid-cols-1 md:grid-cols-2">
              {properties.length > 0 ? (
                properties.map((p) => {
                  const coverage = getCoverageState(p.coverageTerm);
                  return (
                    <motion.div key={p.id} whileHover={{ y: -4 }} transition={{ duration: 0.2 }}>
                      <Card className={`${designCard} overflow-hidden transition-shadow hover:shadow-lg`}>
                        <div className="px-5 pt-5 pb-4 border-b">
                          <div className="flex justify-between items-start gap-4">
                            <div className="flex items-center gap-3">
                              <span className={iconTile}>
                                <Building2 className="h-[18px] w-[18px]" />
                              </span>
                              <div>
                                <h3 className="font-bold text-foreground text-lg leading-tight tracking-tight">{p.address}</h3>
                                <p className="text-[13px] text-[#7890a3] mt-0.5">
                                  {p.city || ""}, {p.state || ""} {p.zipCode || ""}
                                </p>
                              </div>
                            </div>
                            <span className={`${pillBase} ${coverage.active ? pillOk : pillMute}`}>
                              {coverage.label}
                            </span>
                          </div>
                        </div>
                        <CardContent className="pt-5 space-y-4">
                          <div className="grid grid-cols-2 gap-4 text-sm dark:border-slate-800 pb-4">
                            <div>
                              <span className="block text-[10.5px] font-semibold tracking-[0.1em] text-[#7890a3] uppercase">Warranty Start (COE)</span>
                              <span className="font-semibold text-foreground flex items-center gap-1.5 mt-1">
                                <Calendar className="h-4 w-4 text-[#00729e] dark:text-[#90e0ef]" />
                                {p.coeDate ? new Date(p.coeDate).toLocaleDateString(undefined, { timeZone: "UTC" }) : "N/A"}
                              </span>
                            </div>
                            <div>
                              <span className="block text-[10.5px] font-semibold tracking-[0.1em] text-[#7890a3] uppercase">Coverage Ends</span>
                              <span className="font-semibold text-[#00729e] dark:text-[#90e0ef] mt-1 block">
                                {coverage.endsOn ?? "N/A"}
                              </span>
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    </motion.div>
                  );
                })
              ) : (
                <EmptyState
                  className="col-span-2 rounded-[20px] border bg-card"
                  icon={Building2}
                  title="No properties on your account yet"
                  description="Add your home to see its warranty coverage dates and report issues against it."
                  action={
                    <Button size="sm" onClick={openAddModal}>
                      <Plus className="size-4" />
                      Add property
                    </Button>
                  }
                />
              )}
            </motion.div>
          ) : (
            // ADMIN / STAFF TABLE WITH CRUD
            <motion.div variants={fadeInUp} className="space-y-5">
              <div className="flex flex-col sm:flex-row gap-2.5 rounded-[20px] border bg-card p-4 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
                <div className="relative flex-1">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7890a3]" />
                  <Input
                    placeholder="Search by address, community, homeowner name, or city..."
                    className="h-11 rounded-[14px] pl-10"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>
                <Select value={communityFilter} onValueChange={setCommunityFilter}>
                  <SelectTrigger className="h-11! rounded-xl sm:w-64">
                    <SelectValue placeholder="All communities" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All communities</SelectItem>
                    {communities.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name} ({c.homeCount}/{maxHomes})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <Card className={`${designCard} overflow-hidden`}>
                <div className="flex items-start gap-3 px-5 pt-5 pb-2 md:px-[22px]">
                  <span className={iconTile}><Building2 className="h-[18px] w-[18px]" /></span>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-[18px] leading-[1.1] font-bold tracking-tight text-foreground">Properties</h2>
                    <p className="mt-0.5 text-[13px] text-[#7890a3]">Homes under warranty coverage</p>
                  </div>
                  <span className={`${pillBase} ${pillInfo}`}>{filteredProperties.length}</span>
                </div>
                <CardContent className="p-0 overflow-x-auto">
                  {filteredProperties.length > 0 ? (
                    <Table className="min-w-225 md:min-w-full">
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead className={`${th} pl-5 md:pl-[22px]`}>Property Address</TableHead>
                          <TableHead className={th}>Community</TableHead>
                          <TableHead className={th}>City &amp; Zip</TableHead>
                          <TableHead className={th}>Units</TableHead>
                          <TableHead className={th}>Homeowner</TableHead>
                          <TableHead className={th}>Coverage Term</TableHead>
                          <TableHead className={th}>Tickets</TableHead>
                          <TableHead className={`${th} text-right pr-5 md:pr-[22px]`}>Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredProperties.map((p) => {
                          const coverage = getCoverageState(p.coverageTerm);
                          return (
                            <TableRow key={p.id} className="hover:bg-[#f7fbfd] dark:hover:bg-white/3">
                              <TableCell className="py-3 pl-5 font-semibold text-foreground md:pl-[22px]">
                                <div className="flex items-center gap-2.5">
                                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                                    <Building2 className="h-4 w-4" />
                                  </span>
                                  {p.address}
                                </div>
                              </TableCell>
                              <TableCell>
                                {p.community ? (
                                  <div className="flex flex-col">
                                    <span className="flex items-center gap-[7px] font-medium text-foreground">
                                      <span
                                        className="h-[9px] w-[9px] rounded-full shrink-0"
                                        style={{ backgroundColor: p.community.color }}
                                      />
                                      {p.community.name}
                                    </span>
                                    <span className="text-[12px] text-[#7890a3]">
                                      {COMMUNITY_TYPE_LABELS[p.community.type]}
                                    </span>
                                  </div>
                                ) : (
                                  <span className={`${pillBase} ${pillWarn}`}>Unassigned</span>
                                )}
                              </TableCell>
                              <TableCell className="text-[#3d5468] dark:text-muted-foreground">
                                {p.city || "N/A"}{p.zipCode ? `, ${p.zipCode}` : ""}
                              </TableCell>
                              <TableCell className="tabular-nums text-[#3d5468] dark:text-muted-foreground">
                                {p.units ?? "N/A"}
                              </TableCell>
                              <TableCell>
                                <div className="flex flex-col">
                                  <span className="font-medium text-foreground">{p.homeowner?.name || "N/A"}</span>
                                  <span className="text-[12px] text-[#7890a3]">{p.homeowner?.email}</span>
                                </div>
                              </TableCell>
                              <TableCell>
                                <span
                                  className={`${pillBase} ${coverage.active ? pillOk : pillMute}`}
                                  title={coverage.label}
                                >
                                  {coverage.endsOn ?? "N/A"}
                                </span>
                              </TableCell>
                              <TableCell>
                                {p.openTicketCount ? (
                                  <Link
                                    href={ticketsHref(p)}
                                    title={`View ${p.openTicketCount} open ticket${p.openTicketCount === 1 ? "" : "s"} for ${p.address}`}
                                    className={`${pillBase} ${pillInfo} hover:opacity-85`}
                                  >
                                    <TicketIcon className="h-3.5 w-3.5" />
                                    {p.openTicketCount} open
                                  </Link>
                                ) : (
                                  <span className="text-[12px] text-[#7890a3]">
                                    None open
                                  </span>
                                )}
                              </TableCell>
                              <TableCell className="text-right pr-5 md:pr-[22px]">
                                <div className="flex items-center justify-end gap-1.5">
                                  <Button
                                    asChild
                                    variant="ghost"
                                    size="icon"
                                    className={iconBtn}
                                    title="View tickets for this property"
                                  >
                                    <Link href={ticketsHref(p)}>
                                      <TicketIcon className="h-4 w-4" />
                                    </Link>
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className={iconBtn}
                                    onClick={() => openEditModal(p)}
                                    title="Edit property"
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 rounded-full border border-[#dbe8ef] bg-card text-[#b42318] hover:bg-[#fdecea] hover:text-[#b42318] dark:border-white/10 dark:text-red-300 dark:hover:bg-red-500/10"
                                    onClick={() => setDeleteTarget(p)}
                                    title="Delete property"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  ) : properties.length > 0 ? (
                    <EmptyState
                      icon={SearchX}
                      title="No properties match your search"
                      description="Check the spelling, or clear the search to see every property."
                      action={
                        <Button variant="outline" size="sm" onClick={() => setSearchQuery("")}>
                          Clear search
                        </Button>
                      }
                    />
                  ) : communities.length === 0 ? (
                    <EmptyState
                      icon={Building2}
                      title="Add a community first"
                      description="Every property belongs to a community. Create your first community, then add or import its homes here."
                      action={
                        <Button size="sm" asChild>
                          <Link href="/warranty/communities">Go to Communities</Link>
                        </Button>
                      }
                    />
                  ) : (
                    <EmptyState
                      icon={Building2}
                      title="No properties yet"
                      description="Add homes one at a time, or import a CSV of closed homes to put them under warranty coverage."
                      action={
                        <Button size="sm" onClick={openAddModal}>
                          <Plus className="size-4" />
                          Add property
                        </Button>
                      }
                    />
                  )}
                </CardContent>
              </Card>
            </motion.div>
          )}

          {/* Add / Edit Property Modal */}
          {propertyGuard}
          <AnimatePresence>
            {isModalOpen && (
              <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50 overflow-y-auto">
                <motion.div
                  initial={{ scale: 0.95, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.95, opacity: 0 }}
                  className="bg-card rounded-[24px] p-6 w-full max-w-lg shadow-2xl relative border"
                >
                  <button
                    onClick={cancelModal}
                    className="absolute right-4 top-4 p-1.5 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-full text-gray-400 hover:text-gray-600 transition"
                  >
                    <X className="h-5 w-5" />
                  </button>

                  <div className="flex items-center gap-3 mb-5 border-b pb-4">
                    <span className={iconTile}>
                      <Building2 className="h-[18px] w-[18px]" />
                    </span>
                    <div>
                      <h3 className="text-lg font-bold tracking-tight text-foreground">
                        {editingProperty ? "Edit Property" : "Register Property"}
                      </h3>
                      <p className="text-[13px] text-[#7890a3]">
                        {editingProperty ? "Update the property details below." : "Add a new property to warranty coverage."}
                      </p>
                    </div>
                  </div>

                  <form onSubmit={handleSubmit} className="space-y-4">
                    {/* Homeowner selector — admin/staff only */}
                    {canManage && (
                      <div className="space-y-1.5">
                        <Label className="font-semibold">Homeowner</Label>
                        <Select
                          value={form.homeownerId}
                          onValueChange={(val) => setForm((f) => ({ ...f, homeownerId: val }))}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Select homeowner..." />
                          </SelectTrigger>
                          <SelectContent>
                            {(editingProperty ? homeowners : homeownersWithoutHome).map((h) => (
                              <SelectItem key={h.id} value={h.id}>
                                {h.name || h.email} — {h.email}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {!editingProperty && homeownersWithoutHome.length === 0 && (
                          <p className="text-xs text-amber-600">
                            Every homeowner already has a home. A homeowner can only have one.
                          </p>
                        )}
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <Label className="font-semibold">Community</Label>
                      <Select
                        value={form.communityId}
                        onValueChange={(val) => setForm((f) => ({ ...f, communityId: val }))}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select community..." />
                        </SelectTrigger>
                        <SelectContent>
                          {communities.map((c) => {
                            // A full community stays visible but unselectable,
                            // unless this home is already in it.
                            const full = c.isFull && editingProperty?.communityId !== c.id;
                            return (
                              <SelectItem key={c.id} value={c.id} disabled={full}>
                                {c.name} — {COMMUNITY_TYPE_LABELS[c.type]} ({c.homeCount}/{maxHomes}
                                {full ? ", full" : ""})
                              </SelectItem>
                            );
                          })}
                        </SelectContent>
                      </Select>
                      {communities.length === 0 && (
                        <p className="text-xs text-amber-600">
                          No communities yet — add one under Communities above.
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="address" className="font-semibold">Street Address</Label>
                      <Input
                        id="address"
                        placeholder="e.g. 123 Main St"
                        value={form.address}
                        onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                        required
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="city" className="font-semibold">City</Label>
                        <Input
                          id="city"
                          placeholder="Dallas"
                          value={form.city}
                          onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="state" className="font-semibold">State</Label>
                        <Input
                          id="state"
                          placeholder="TX"
                          value={form.stateVal}
                          onChange={(e) => setForm((f) => ({ ...f, stateVal: e.target.value }))}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="zipCode" className="font-semibold">Zip Code</Label>
                        <Input
                          id="zipCode"
                          placeholder="75001"
                          value={form.zipCode}
                          onChange={(e) => setForm((f) => ({ ...f, zipCode: e.target.value }))}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="units" className="font-semibold">No. of Units</Label>
                        <Input
                          id="units"
                          type="number"
                          min="1"
                          step="1"
                          placeholder="e.g. 2"
                          value={form.units}
                          onChange={(e) => setForm((f) => ({ ...f, units: e.target.value }))}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="coeDate" className="font-semibold">COE Date (Warranty Activation)</Label>
                        <div className="relative">
                          <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400 pointer-events-none" />
                          <Input
                            id="coeDate"
                            type="date"
                            className="pl-9"
                            value={form.coeDate}
                            disabled={isHomeowner}
                            onChange={(e) => setForm((f) => ({ ...f, coeDate: e.target.value }))}
                          />
                        </div>
                        {isHomeowner && (
                          <p className="text-xs text-gray-400 dark:text-slate-500">
                            Your builder sets this from your closing records.
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="coverageTermYears" className="font-semibold">Coverage Term (Years)</Label>
                        <Input
                          id="coverageTermYears"
                          type="number"
                          value={COVERAGE_TERM_YEARS}
                          disabled
                          readOnly
                          className="bg-gray-100 text-gray-500 cursor-not-allowed dark:bg-gray-800 dark:text-slate-400"
                        />
                        <p className="text-xs text-gray-400 dark:text-slate-500">
                          Fixed at 1 year — coverage ends one year after the COE date.
                        </p>
                      </div>
                    </div>

                    {formError && (
                      <div className="text-[#b42318] bg-[#fdecea] p-3 rounded-[14px] text-sm font-semibold dark:bg-red-500/10 dark:text-red-300">
                        {formError}
                      </div>
                    )}

                    <div className="flex gap-3 justify-end pt-3 border-t">
                      <Button type="button" variant="ghost" onClick={cancelModal} className="text-gray-600">
                        Cancel
                      </Button>
                      <Button
                        type="submit"
                        disabled={submitting}
                        className={`rounded-xl font-semibold gap-2 ${gradientBtn}`}
                      >
                        {submitting ? (
                          <><Loader2 className="h-4 w-4 animate-spin" /> Saving...</>
                        ) : editingProperty ? "Update Property" : "Register Property"}
                      </Button>
                    </div>
                  </form>
                </motion.div>
              </div>
            )}
          </AnimatePresence>

          {/* Delete Confirmation Modal */}
          <AnimatePresence>
            {deleteTarget && (
              <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
                <motion.div
                  initial={{ scale: 0.95, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.95, opacity: 0 }}
                  className="bg-card rounded-[24px] p-6 w-full max-w-sm shadow-2xl border"
                >
                  <div className="flex items-center gap-3 mb-4">
                    <div className="flex h-[38px] w-[38px] items-center justify-center rounded-xl bg-[#fdecea] text-[#b42318] dark:bg-red-500/15 dark:text-red-300">
                      <AlertTriangle className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="font-bold text-gray-900 dark:text-gray-100">Delete Property</h3>
                      <p className="text-xs text-gray-500">This action cannot be undone.</p>
                    </div>
                  </div>
                  <p className="text-sm text-gray-600 dark:text-gray-300 mb-5">
                    Are you sure you want to delete <span className="font-semibold">{deleteTarget.address}</span>?
                  </p>
                  <div className="flex gap-3 justify-end">
                    <Button variant="ghost" onClick={() => setDeleteTarget(null)} disabled={deleting}>
                      Cancel
                    </Button>
                    <Button
                      variant="destructive"
                      onClick={handleDelete}
                      disabled={deleting}
                      className="gap-2"
                    >
                      {deleting ? <><Loader2 className="h-4 w-4 animate-spin" /> Deleting...</> : "Delete Property"}
                    </Button>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>
        </motion.div>
      </PortalLayout>
    </ProtectedRoute>
  );
}
