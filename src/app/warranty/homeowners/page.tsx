"use client";

import { useState, useEffect, useRef } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useRouter } from "next/navigation";
import PortalLayout from "@/components/layout/PortalLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Users,
  UserPlus,
  Trash2,
  Mail,
  User,
  Copy,
  CheckCircle,
  Home,
  Phone,
  Pencil,
  Camera,
  Loader2,
  Ticket,
} from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { useDirty, useUnsavedChanges } from "@/lib/use-unsaved-changes";
import Link from "next/link";
import { motion } from "framer-motion";
import { invalidate, QUERY_KEYS } from "@/lib/use-query";
import { api, errorMessage } from "@/lib/api";

interface Homeowner {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  role: string;
  createdAt: string;
  property?: {
    id: string;
    address: string;
    city?: string | null;
    state?: string | null;
    coverageTerm?: string | null;
    photoUrl?: string | null;
    community?: { name: string } | null;
  } | null;
}

type Tone = "ok" | "warn" | "off";

const TONE_BADGE: Record<Tone, string> = {
  ok: "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-500/15 dark:text-emerald-300",
  warn: "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-500/15 dark:text-amber-300",
  off: "bg-[#eef3f6] text-[#3d5468] dark:bg-white/10 dark:text-slate-300",
};

// Design (Warranty Care 07). Display only: expired coverage shows in red.
const EXPIRED_BADGE = "bg-[#fdecea] text-[#b42318] dark:bg-red-500/15 dark:text-red-300";

const DAY = 24 * 60 * 60 * 1000;

// Coverage is always one year from closing; coverageTerm holds the end date.
function warrantyState(property: Homeowner["property"]): { label: string; tone: Tone } {
  if (!property) return { label: "No property", tone: "off" };
  if (!property.coverageTerm) return { label: "No coverage", tone: "off" };
  const left = new Date(property.coverageTerm).getTime() - Date.now();
  if (left < 0) return { label: "Expired", tone: "off" };
  if (left <= 30 * DAY) return { label: `Expires in ${Math.max(1, Math.ceil(left / DAY))} days`, tone: "warn" };
  return { label: `Covered · ${Math.round(left / (30 * DAY))} mo left`, tone: "ok" };
}

export default function HomeownersManagementPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [homeowners, setHomeowners] = useState<Homeowner[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState<unknown>(null);
  const [formError, setFormError] = useState("");
  const [success, setSuccess] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Delete Confirmation State
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [deleteConfirmName, setDeleteConfirmName] = useState<string>("");

  const [newHomeowner, setNewHomeowner] = useState({
    name: "",
    email: "",
    phone: "",
    password: "",
  });

  // Phone edit for an existing homeowner — needed so warranty SMS can reach them.
  const [phoneEdit, setPhoneEdit] = useState<{ id: string; name: string; value: string } | null>(null);
  const [phoneError, setPhoneError] = useState("");

  const savePhone = async () => {
    if (!phoneEdit) return;
    setPhoneError("");
    try {
      const data = await api.patch<{ phone?: string | null }>(`/api/homeowners/${phoneEdit.id}`, { phone: phoneEdit.value });
      setHomeowners((prev) => prev.map((h) => (h.id === phoneEdit.id ? { ...h, phone: data?.phone ?? null } : h)));
      setSuccess(`Phone number updated for ${phoneEdit.name}.`);
      setPhoneEdit(null);
      setTimeout(() => setSuccess(""), 4000);
    } catch (e) {
      setPhoneError(errorMessage(e));
    }
  };

  // Redirect if not admin or staff
  useEffect(() => {
    if (user && user.role !== "admin" && user.role !== "staff") {
      router.push("/warranty/dashboard");
    }
  }, [user, router]);

  const { dialog: homeownerGuard, confirmDiscard } = useUnsavedChanges({
    dirty: useDirty(newHomeowner, isDialogOpen),
    itemName: "the new homeowner",
  });
  const changeDialogOpen = async (open: boolean) => {
    if (open || (await confirmDiscard())) setIsDialogOpen(open);
  };

  const fetchHomeowners = async () => {
    try {
      setIsLoading(true);
      setHomeowners(await api.get<Homeowner[]>("/api/homeowners"));
      setLoadError(null);
    } catch (e) {
      setLoadError(e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (user?.role === "admin" || user?.role === "staff") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount/change
      fetchHomeowners();
    }
  }, [user]);

  const handleCreateHomeowner = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");

    if (!newHomeowner.name.trim() || !newHomeowner.email.trim()) {
      setFormError("Name and Email are required");
      return;
    }

    try {
      const data = await api.post<{ notice?: string }>("/api/homeowners", newHomeowner);
      setSuccess(data?.notice || `Homeowner ${newHomeowner.name} added. A welcome email with a set-password link is on its way.`);
      setNewHomeowner({ name: "", email: "", phone: "", password: "" });
      setIsDialogOpen(false);
      fetchHomeowners();
      invalidate(QUERY_KEYS.homeownerOptions);
      setTimeout(() => setSuccess(""), 5000);
    } catch (e) {
      setFormError(errorMessage(e));
    }
  };

  const handleDeleteHomeowner = async (homeownerId: string, homeownerName: string) => {
    try {
      await api.delete("/api/homeowners", { homeownerId });
      setSuccess(`${homeownerName} has been removed.`);
      fetchHomeowners();
      invalidate(QUERY_KEYS.homeownerOptions);
      setTimeout(() => setSuccess(""), 4000);
    } catch {
      setError("Failed to remove homeowner.");
    }
  };

  // Details dialog, opened by clicking a row.
  const [viewId, setViewId] = useState<string | null>(null);
  const viewed = homeowners.find((h) => h.id === viewId) ?? null;
  const viewedWarranty = warrantyState(viewed?.property);

  // House photo: one exterior shot per property, shown only in the details dialog.
  const photoInput = useRef<HTMLInputElement>(null);
  const photoTarget = useRef<Homeowner | null>(null);
  const [photoBusyId, setPhotoBusyId] = useState<string | null>(null);

  const pickPhoto = (homeowner: Homeowner) => {
    photoTarget.current = homeowner;
    photoInput.current?.click();
  };

  const housePhotoRequest = async (homeowner: Homeowner, file?: File) => {
    setError("");
    setPhotoBusyId(homeowner.id);
    try {
      let body: FormData | undefined;
      if (file) {
        body = new FormData();
        body.append("file", file);
      }
      const url = `/api/homeowners/${homeowner.id}/house-photo`;
      const data = await (file ? api.post<Homeowner["property"]>(url, body) : api.delete<Homeowner["property"]>(url));
      setHomeowners((prev) => prev.map((h) => (h.id === homeowner.id ? { ...h, property: data } : h)));
      if (file) {
        setSuccess(`House photo saved for ${homeowner.name}.`);
        setTimeout(() => setSuccess(""), 4000);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPhotoBusyId(null);
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  if (!user || (user.role !== "admin" && user.role !== "staff")) return null;

  return (
    <PortalLayout>
    <div className="container mx-auto py-8 px-4 max-w-5xl">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
      >
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 mb-[22px]">
          <div>
            <h1 className="text-[28px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">
              Homeowners
            </h1>
            <p className="mt-1.5 max-w-160 text-[15px] text-[#3d5468] dark:text-muted-foreground">
              Homeowners who can use the warranty chat and report claims on their home.
            </p>
          </div>

          {homeownerGuard}
          <Dialog open={isDialogOpen} onOpenChange={changeDialogOpen}>
            <DialogTrigger asChild>
              <Button className="h-10 gap-2 rounded-xl px-4 font-semibold border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95">
                <UserPlus className="h-4 w-4" />
                Add Homeowner
              </Button>
            </DialogTrigger>
            <DialogContent className="rounded-[24px] bg-card">
              <DialogHeader>
                <DialogTitle>Add Homeowner</DialogTitle>
                <DialogDescription>
                  We&apos;ll email the homeowner a welcome link to set their own password.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleCreateHomeowner} className="space-y-4 mt-2">
                {formError && (
                  <Alert variant="destructive">
                    <AlertDescription>{formError}</AlertDescription>
                  </Alert>
                )}
                <div className="space-y-2">
                  <Label htmlFor="name">Full Name</Label>
                  <div className="relative">
                    <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="name"
                      placeholder="John Doe"
                      className="pl-9"
                      value={newHomeowner.name}
                      onChange={(e) => setNewHomeowner({ ...newHomeowner, name: e.target.value })}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="email">Email Address</Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="email"
                      type="email"
                      placeholder="john@example.com"
                      className="pl-9"
                      value={newHomeowner.email}
                      onChange={(e) => setNewHomeowner({ ...newHomeowner, email: e.target.value })}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="phone">Mobile Phone (optional)</Label>
                  <div className="relative">
                    <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="phone"
                      type="tel"
                      placeholder="+1 (555) 123-4567"
                      className="pl-9"
                      value={newHomeowner.phone}
                      onChange={(e) => setNewHomeowner({ ...newHomeowner, phone: e.target.value })}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">Ticket and visit updates are also sent by SMS to this number.</p>
                </div>
                <DialogFooter>
                  <Button type="button" variant="outline" className="rounded-xl" onClick={() => changeDialogOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" className="rounded-xl font-semibold border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95">
                    Add Homeowner
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        {/* Success / Error messages */}
        {success && (
          <Alert className="mb-6 rounded-[14px] border-0 bg-[#e6f6ef] text-[#0b6b4a] dark:bg-emerald-500/10 dark:text-emerald-300">
            <CheckCircle className="h-4 w-4 text-[#0f8a5f] mr-2" />
            <AlertDescription>{success}</AlertDescription>
          </Alert>
        )}
        {error && (
          <Alert variant="destructive" className="mb-6 rounded-[14px] border-0 bg-[#fdecea] dark:bg-red-500/10">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {/* Homeowners list */}
        <Card className="gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
          <CardHeader className="flex flex-row items-start gap-3 space-y-0 px-5 pt-5 pb-2 md:px-[22px]">
            <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
              <User className="h-[18px] w-[18px]" />
            </span>
            <div>
            <CardTitle className="text-[18px] leading-[1.1] font-bold tracking-tight">Current Homeowners</CardTitle>
            <CardDescription className="mt-0.5 text-[13px] text-[#7890a3]">
              {homeowners.length} homeowner{homeowners.length !== 1 ? "s" : ""} registered
            </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="px-5 pb-3 md:px-[22px]">
            {isLoading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-16 bg-muted animate-pulse rounded-lg" />
                ))}
              </div>
            ) : loadError && homeowners.length === 0 ? (
              <ErrorState error={loadError} title="Homeowners couldn't be loaded" onRetry={fetchHomeowners} />
            ) : homeowners.length === 0 ? (
              <EmptyState
                icon={Users}
                title="No homeowners yet"
                description="Add a homeowner to give them access to the warranty chat and their home's claims."
                action={
                  <Button size="sm" className="rounded-xl font-semibold border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95" onClick={() => setIsDialogOpen(true)}>
                    Add homeowner
                  </Button>
                }
              />
            ) : (
              <div className="divide-y">
                {homeowners.map((homeowner, index) => (
                  <motion.div
                    key={homeowner.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: index * 0.05 }}
                    onClick={() => setViewId(homeowner.id)}
                    className="-mx-2 flex flex-wrap items-center justify-between gap-3 rounded-xl px-2 py-3.5 transition-colors cursor-pointer hover:bg-[#f7fbfd] dark:hover:bg-white/5"
                  >
                    <div className="flex min-w-0 items-center gap-3.5">
                      <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                        <Home className="h-[18px] w-[18px]" />
                      </span>
                      <div className="min-w-0">
                        {/* The whole row opens the details; this button is the keyboard route in. */}
                        <button type="button" className="font-bold text-foreground text-left hover:underline">
                          {homeowner.name}
                        </button>
                        <div className="flex items-center gap-2 mt-0.5">
                          <p className="text-[12px] text-[#7890a3]">{homeowner.email}</p>
                          <button
                            onClick={(e) => { e.stopPropagation(); copyToClipboard(homeowner.email, homeowner.id); }}
                            className="text-[#7890a3] hover:text-[#00729e] dark:hover:text-[#90e0ef] transition-colors"
                          >
                            {copiedId === homeowner.id ? (
                              <CheckCircle className="h-3.5 w-3.5 text-[#0f8a5f]" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                        <button
                          onClick={(e) => { e.stopPropagation(); setPhoneError(""); setPhoneEdit({ id: homeowner.id, name: homeowner.name, value: homeowner.phone || "" }); }}
                          className={`flex items-center gap-1.5 mt-0.5 text-[12px] transition-colors hover:text-[#00729e] dark:hover:text-[#90e0ef] ${homeowner.phone ? "text-[#7890a3]" : "font-semibold text-[#00729e] dark:text-[#90e0ef]"}`}
                        >
                          <Phone className="h-3.5 w-3.5" />
                          {homeowner.phone || "Add phone"}
                          <Pencil className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5" onClick={(e) => e.stopPropagation()}>
                      {(() => {
                        const w = warrantyState(homeowner.property);
                        return (
                          <span className={`rounded-full border-0 px-2.5 py-[3px] text-[11.5px] font-semibold whitespace-nowrap ${w.label === "Expired" ? EXPIRED_BADGE : TONE_BADGE[w.tone]}`}>
                            {w.label}
                          </span>
                        );
                      })()}
                      <Badge variant="secondary" className="hidden sm:inline-flex rounded-full border-0 px-2.5 py-[3px] text-[11.5px] font-semibold whitespace-nowrap bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-500/15 dark:text-emerald-300">
                        Homeowner
                      </Badge>
                      <p className="text-[12px] text-[#7890a3] hidden sm:block">
                        Added {new Date(homeowner.createdAt).toLocaleDateString()}
                      </p>
                      {user.role === "admin" && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setDeleteConfirmId(homeowner.id);
                            setDeleteConfirmName(homeowner.name);
                          }}
                          className="h-8 w-8 rounded-full border border-[#dbe8ef] bg-card p-0 text-[#b42318] hover:bg-[#fdecea] hover:text-[#b42318] dark:border-white/10 dark:text-red-300 dark:hover:bg-red-500/10"
                        >
                          <Trash2 className="h-[15px] w-[15px]" />
                        </Button>
                      )}
                    </div>
                  </motion.div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
        <input
          ref={photoInput}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file && photoTarget.current) housePhotoRequest(photoTarget.current, file);
          }}
        />
      </motion.div>
    </div>

    {/* Homeowner Details Dialog — the only place the house photo shows */}
    <Dialog open={viewed !== null} onOpenChange={(open) => { if (!open) setViewId(null); }}>
      <DialogContent className="sm:max-w-md p-0 gap-0 overflow-hidden rounded-[24px] bg-card">
        {viewed && (
          <>
            <div className="relative h-52 bg-[#f7fbfd] dark:bg-white/5 flex items-center justify-center">
              {viewed.property?.photoUrl ? (
                <img src={viewed.property.photoUrl} alt={`House at ${viewed.property.address}`} className="absolute inset-0 h-full w-full object-cover" />
              ) : viewed.property ? (
                <button
                  type="button"
                  onClick={() => pickPhoto(viewed)}
                  disabled={photoBusyId === viewed.id}
                  className="flex flex-col items-center gap-2 border-[1.5px] border-dashed border-[#00729e]/35 rounded-2xl px-6 py-4 text-sm font-semibold text-[#00729e] hover:bg-[#00b4d8]/5 transition-colors dark:text-[#90e0ef]"
                >
                  <Camera className="h-6 w-6" />
                  Add house photo
                </button>
              ) : (
                <div className="text-center text-sm text-muted-foreground px-6">
                  <Home className="h-8 w-8 mx-auto mb-2 opacity-40" />
                  No property assigned yet.{" "}
                  <Link href="/warranty/properties" className="font-semibold text-[#00729e] underline dark:text-[#90e0ef]">Add one in Properties</Link>
                </div>
              )}
              <span className={`absolute left-3 top-3 px-2.5 py-1 rounded-full text-xs font-semibold ${viewedWarranty.label === "Expired" ? EXPIRED_BADGE : TONE_BADGE[viewedWarranty.tone]}`}>
                {viewedWarranty.label}
              </span>
              {photoBusyId === viewed.id && (
                <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                  <Loader2 className="h-8 w-8 animate-spin text-white" />
                </div>
              )}
              {viewed.property?.photoUrl && photoBusyId !== viewed.id && (
                <div className="absolute right-3 bottom-3 flex gap-2">
                  <Button size="sm" variant="secondary" className="rounded-xl" onClick={() => housePhotoRequest(viewed)}>Remove</Button>
                  <Button size="sm" className="gap-1.5 rounded-xl font-semibold border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95" onClick={() => pickPhoto(viewed)}>
                    <Camera className="h-4 w-4" /> Change
                  </Button>
                </div>
              )}
            </div>

            <div className="p-5 space-y-4">
              <DialogHeader className="text-left space-y-0.5">
                <DialogTitle className="text-lg font-bold tracking-tight">{viewed.name}</DialogTitle>
                <DialogDescription>
                  {viewed.property
                    ? [viewed.property.address, viewed.property.city, viewed.property.state].filter(Boolean).join(", ")
                    : "No property assigned"}
                </DialogDescription>
                {viewed.property?.community?.name && (
                  <p className="text-xs text-muted-foreground">{viewed.property.community.name}</p>
                )}
              </DialogHeader>

              <div className="space-y-1.5 text-sm">
                <p className="flex items-center gap-2"><Mail className="h-3.5 w-3.5 text-muted-foreground" />{viewed.email}</p>
                <p className="flex items-center gap-2">
                  <Phone className="h-3.5 w-3.5 text-muted-foreground" />
                  {viewed.phone || <span className="text-muted-foreground">No phone</span>}
                </p>
                {viewed.property?.coverageTerm && (
                  <p className="flex items-center gap-2 text-muted-foreground">
                    <CheckCircle className="h-3.5 w-3.5" />
                    Warranty ends {new Date(viewed.property.coverageTerm).toLocaleDateString(undefined, { dateStyle: "medium", timeZone: "UTC" })}
                  </p>
                )}
              </div>

              {viewed.property && (
                <div className="border-t pt-3">
                  <Button variant="outline" size="sm" className="gap-1.5 rounded-full border-[#dbe8ef] text-[#00729e] hover:bg-[#f7fbfd] hover:text-[#00729e] dark:border-white/10 dark:text-[#90e0ef]" asChild>
                    <Link href={`/warranty/tickets?propertyId=${viewed.property.id}`}>
                      <Ticket className="h-4 w-4" /> View tickets
                    </Link>
                  </Button>
                </div>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>

    {/* Edit Phone Dialog */}
    <Dialog open={phoneEdit !== null} onOpenChange={(open) => { if (!open) setPhoneEdit(null); }}>
      <DialogContent className="sm:max-w-md rounded-[24px] bg-card">
        <DialogHeader>
          <DialogTitle>Mobile phone</DialogTitle>
          <DialogDescription>
            Ticket and visit updates for {phoneEdit?.name} are also sent by SMS to this number. Leave empty to stop SMS.
          </DialogDescription>
        </DialogHeader>
        {phoneError && (
          <Alert variant="destructive">
            <AlertDescription>{phoneError}</AlertDescription>
          </Alert>
        )}
        <Input
          type="tel"
          placeholder="+1 (555) 123-4567"
          value={phoneEdit?.value ?? ""}
          onChange={(e) => setPhoneEdit((p) => (p ? { ...p, value: e.target.value } : p))}
          onKeyDown={(e) => { if (e.key === "Enter") savePhone(); }}
        />
        <DialogFooter>
          <Button variant="outline" className="rounded-xl" onClick={() => setPhoneEdit(null)}>Cancel</Button>
          <Button className="rounded-xl font-semibold border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95" onClick={savePhone}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    {/* Delete Homeowner Confirmation Dialog */}
    <Dialog open={deleteConfirmId !== null} onOpenChange={(open) => { if (!open) setDeleteConfirmId(null); }}>
      <DialogContent className="sm:max-w-md rounded-[24px] bg-card border border-border shadow-xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold text-foreground">Remove Homeowner</DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground mt-2">
            Are you sure you want to remove <span className="font-semibold text-foreground">{deleteConfirmName}</span>? This action cannot be undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="mt-4 gap-2 sm:gap-0">
          <Button variant="outline" className="rounded-xl" onClick={() => setDeleteConfirmId(null)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            className="rounded-xl bg-[#b42318] hover:bg-[#9a1d14] text-white font-semibold"
            onClick={() => {
              if (deleteConfirmId) {
                handleDeleteHomeowner(deleteConfirmId, deleteConfirmName);
                setDeleteConfirmId(null);
              }
            }}
          >
            Remove
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </PortalLayout>
  );
}
