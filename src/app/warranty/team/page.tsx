"use client";

import { useState, useEffect } from "react";
import { useConfirm } from "@/components/ui/confirm-dialog";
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
  Lock,
  User,
  Eye,
  EyeOff,
  Copy,
  CheckCircle,
  Shield,
  Pencil,
  Phone,
  UserRound,
} from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { useDirty, useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { motion } from "framer-motion";
import { api, errorMessage } from "@/lib/api";

interface StaffMember {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  role: string;
  createdAt: string;
  avatar?: string | null;
  // SRS §4.12: Sales permissions granted to this Builder Member.
  salesPermissions?: string[];
}

// Shape of the permission catalogue the server ships alongside the staff list, so
// the UI never keeps its own copy of the keys.
type PermissionCatalogue = Record<string, { label: string; description: string }>;

export default function TeamManagementPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [permissionCatalogue, setPermissionCatalogue] = useState<PermissionCatalogue>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState<unknown>(null);
  const [formError, setFormError] = useState("");
  const [success, setSuccess] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [newStaff, setNewStaff] = useState({
    name: "",
    email: "",
    phone: "",
    password: "",
  });

  // Edit staff state variables
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffMember | null>(null);
  const [editForm, setEditForm] = useState({
    name: "",
    email: "",
    phone: "",
    password: "",
    // SRS §4.12: which Sales features this member is authorized for.
    salesPermissions: [] as string[],
  });
  const [editFormError, setEditFormError] = useState("");
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);


  // Redirect if not admin or staff
  useEffect(() => {
    if (user && user.role !== "admin" && user.role !== "staff") {
      router.push("/warranty/dashboard");
    }
  }, [user, router]);

  const { dialog: addGuard, confirmDiscard: confirmDiscardAdd } = useUnsavedChanges({
    dirty: useDirty(newStaff, isDialogOpen),
    itemName: "the new staff member",
  });
  const { dialog: editGuard, confirmDiscard: confirmDiscardEdit } = useUnsavedChanges({
    dirty: useDirty(editForm, isEditDialogOpen),
    itemName: editForm.name ? `${editForm.name}'s details` : "this staff member",
  });
  const changeAddOpen = async (open: boolean) => {
    if (open || (await confirmDiscardAdd())) setIsDialogOpen(open);
  };
  const changeEditOpen = async (open: boolean) => {
    if (open || (await confirmDiscardEdit())) setIsEditDialogOpen(open);
  };

  const fetchStaff = async () => {
    try {
      setIsLoading(true);
      const data = await api.get<StaffMember[] | { staff?: StaffMember[]; permissionCatalogue?: PermissionCatalogue }>("/api/admin/staff");
      if (Array.isArray(data)) {
        setStaffList(data);
      } else {
        setStaffList(data.staff || []);
        setPermissionCatalogue(data.permissionCatalogue || {});
      }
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
      fetchStaff();
    }
  }, [user]);

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");

    if (!newStaff.name.trim() || !newStaff.email.trim()) {
      setFormError("Name and email are required");
      return;
    }

    try {
      const data = await api.post<{ notice?: string }>("/api/admin/staff", newStaff);
      setSuccess(data?.notice || `Invite sent to ${newStaff.email}. They'll set their own password.`);
      setNewStaff({ name: "", email: "", phone: "", password: "" });
      setIsDialogOpen(false);
      fetchStaff();
      setTimeout(() => setSuccess(""), 4000);
    } catch (e) {
      setFormError(errorMessage(e));
    }
  };

  const confirm = useConfirm();

  const handleDeleteStaff = async (staffId: string, staffName: string) => {
    if (!(await confirm({
      title: "Remove access?",
      description: `Are you sure you want to remove ${staffName}'s access?`,
      confirmText: "Remove access",
    }))) return;

    try {
      await api.delete("/api/admin/staff", { staffId });
      setSuccess(`${staffName}'s account has been removed.`);
      fetchStaff();
      setTimeout(() => setSuccess(""), 4000);
    } catch {
      setError("Failed to remove staff member.");
    }
  };

  const handleStartEdit = (staff: StaffMember) => {
    setEditingStaff(staff);
    setEditForm({
      name: staff.name || "",
      email: staff.email || "",
      phone: staff.phone || "",
      password: "", // empty by default
      salesPermissions: staff.salesPermissions || [],
    });
    setEditFormError("");
    setShowEditPassword(false);
    setIsEditDialogOpen(true);
  };

  const handleUpdateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setEditFormError("");

    if (!editingStaff) return;
    if (!editForm.name.trim() || !editForm.email.trim()) {
      setEditFormError("Name and email are required");
      return;
    }

    if (editForm.password && editForm.password.length < 8) {
      setEditFormError("Password must be at least 8 characters");
      return;
    }

    setIsUpdating(true);
    try {
      await api.put("/api/admin/staff", {
        staffId: editingStaff.id,
        name: editForm.name,
        email: editForm.email,
        phone: editForm.phone,
        password: editForm.password || undefined,
        salesPermissions: editForm.salesPermissions,
      });
      setSuccess(`Staff account for ${editForm.name} updated successfully!`);
      setIsEditDialogOpen(false);
      setEditingStaff(null);
      fetchStaff();
      setTimeout(() => setSuccess(""), 4000);
    } catch (e) {
      setEditFormError(errorMessage(e));
    } finally {
      setIsUpdating(false);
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
                Team Management
              </h1>
              <p className="mt-1.5 max-w-160 text-[15px] text-[#3d5468] dark:text-muted-foreground">
                {user.role === "admin"
                  ? "Manage warranty staff members. Only you can create or remove staff accounts."
                  : "View warranty staff members in your company."}
              </p>
            </div>

            {user.role === "admin" && (
              <Dialog open={isDialogOpen} onOpenChange={changeAddOpen}>
                <DialogTrigger asChild>
                  <Button data-tour="team-add" className="h-10 gap-2 rounded-xl px-4 font-semibold border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95">
                    <UserPlus className="h-4 w-4" />
                    Add Staff Member
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Add Staff Member</DialogTitle>
                    <DialogDescription>
                      We&apos;ll email them a link to set their own password.
                    </DialogDescription>
                  </DialogHeader>
                  <form onSubmit={handleCreateStaff} className="space-y-4 mt-2">
                    {formError && (
                      <Alert variant="destructive">
                        <AlertDescription>{formError}</AlertDescription>
                      </Alert>
                    )}
                    <div className="space-y-2">
                      <Label htmlFor="staff-name">Full Name</Label>
                      <div className="relative">
                        <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <Input
                          id="staff-name"
                          placeholder="Sarah Johnson"
                          className="pl-9"
                          value={newStaff.name}
                          onChange={(e) => setNewStaff({ ...newStaff, name: e.target.value })}
                        />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="staff-email">Email Address</Label>
                      <div className="relative">
                        <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <Input
                          id="staff-email"
                          type="email"
                          placeholder="sarah@yourcompany.com"
                          className="pl-9"
                          value={newStaff.email}
                          onChange={(e) => setNewStaff({ ...newStaff, email: e.target.value })}
                        />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="staff-phone">Mobile Phone (optional)</Label>
                      <div className="relative">
                        <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <Input
                          id="staff-phone"
                          type="tel"
                          placeholder="+1 (555) 123-4567"
                          className="pl-9"
                          value={newStaff.phone}
                          onChange={(e) => setNewStaff({ ...newStaff, phone: e.target.value })}
                        />
                      </div>
                      <p className="text-xs text-muted-foreground">Ticket assignments and visit updates are also sent by SMS.</p>
                    </div>
                    <DialogFooter>
                      <Button type="button" variant="outline" onClick={() => changeAddOpen(false)}>
                        Cancel
                      </Button>
                      <Button type="submit" className="rounded-xl font-semibold border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95">
                        Send Invite
                      </Button>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>
            )}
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

          {/* Security notice */}
          <Card className="mb-[22px] gap-0 rounded-[14px] border-0 bg-[#fdf1dc] py-0 shadow-none ring-0 dark:bg-amber-500/10">
            <CardContent className="px-3.5 py-3">
              <div className="flex items-start gap-2.5">
                <Shield className="h-[18px] w-[18px] text-[#a15c07] mt-px shrink-0 dark:text-amber-300" />
                <div className="text-[13px] text-[#7a4505] dark:text-amber-200">
                  <p className="font-bold">Controlled Access Policy</p>
                  <p className="mt-0.5">
                    {user.role === "admin" ? (
                      <>
                        Staff accounts can only be created by you (the Admin). Public signup is only for administrators. Staff log in via the same{" "}
                        <span className="font-bold">/login</span> page after setting a password from their invite email.
                      </>
                    ) : (
                      <>
                        Staff accounts can only be created by the Company Administrator. Public signup is only for administrators. Staff log in via the same{" "}
                        <span className="font-bold">/login</span> page using the credentials provided by the Admin.
                      </>
                    )}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>


          {/* Staff list */}
          <Card className="gap-0 rounded-[20px] border bg-card py-0 ring-0 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]">
            <CardHeader className="flex flex-row items-start gap-3 space-y-0 px-5 pt-5 pb-2 md:px-[22px]">
              <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                <Users className="h-[18px] w-[18px]" />
              </span>
              <div>
              <CardTitle className="text-[18px] leading-[1.1] font-bold tracking-tight">Current Staff Members</CardTitle>
              <CardDescription className="mt-0.5 text-[13px] text-[#7890a3]">
                {staffList.length} staff member{staffList.length !== 1 ? "s" : ""} in your company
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
              ) : loadError && staffList.length === 0 ? (
                <ErrorState error={loadError} title="Team members couldn't be loaded" onRetry={fetchStaff} />
              ) : staffList.length === 0 ? (
                <EmptyState
                  icon={Users}
                  title="No staff members yet"
                  description={
                    user.role === "admin"
                      ? "Invite the people who handle warranty claims with you. Each gets their own login."
                      : "An administrator will add staff members here."
                  }
                  action={
                    user.role === "admin" && (
                      <Button size="sm" onClick={() => setIsDialogOpen(true)}>
                        <UserPlus className="size-4" />
                        Add staff member
                      </Button>
                    )
                  }
                />
              ) : (

                <div className="divide-y">
                  {staffList.map((staff, index) => (
                    <motion.div
                      key={staff.id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: index * 0.05 }}
                      className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                    >
                      <div className="flex items-center gap-3">
                        {staff.avatar ? (
                          <img
                            src={staff.avatar}
                            alt={staff.name}
                            className="h-[38px] w-[38px] rounded-xl object-cover shrink-0"
                          />
                        ) : (
                          <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                            <UserRound className="h-[18px] w-[18px]" />
                          </span>
                        )}
                        <div>
                          <p className="font-bold text-foreground">{staff.name}</p>
                          <div className="flex items-center gap-2 mt-0.5">
                            <p className="text-[13px] text-[#7890a3]">{staff.email}</p>
                            <button
                              onClick={() => copyToClipboard(staff.email, staff.id)}
                              className="text-[#7890a3] hover:text-[#00729e] dark:hover:text-[#90e0ef] transition-colors"
                            >
                              {copiedId === staff.id ? (
                                <CheckCircle className="h-3.5 w-3.5 text-[#0f8a5f]" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                          {staff.phone && (
                            <p className="flex items-center gap-1.5 mt-0.5 text-[13px] text-[#7890a3]">
                              <Phone className="h-3.5 w-3.5" />
                              {staff.phone}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <Badge variant="secondary" className="rounded-full border-0 bg-[#00b4d8]/10 px-2.5 py-[3px] text-[11.5px] font-semibold text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                          Staff
                        </Badge>
                        <p className="text-[12px] text-[#7890a3] hidden sm:block">
                          Added {new Date(staff.createdAt).toLocaleDateString()}
                        </p>
                        {user.role === "admin" && (
                          <div className="flex items-center gap-1.5">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleStartEdit(staff)}
                              className="h-8 w-8 rounded-full border border-[#dbe8ef] bg-card p-0 text-[#7890a3] hover:bg-[#f7fbfd] hover:text-[#00729e] dark:border-white/10 dark:hover:bg-white/5 dark:hover:text-[#90e0ef]"
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDeleteStaff(staff.id, staff.name)}
                              className="h-8 w-8 rounded-full border border-[#dbe8ef] bg-card p-0 text-[#b42318] hover:bg-[#fdecea] hover:text-[#b42318] dark:border-white/10 dark:text-red-300 dark:hover:bg-red-500/10"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        )}
                      </div>

                    </motion.div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
          {addGuard}
          {editGuard}
          {/* Edit Staff Dialog */}
          {user.role === "admin" && (
            <Dialog open={isEditDialogOpen} onOpenChange={changeEditOpen}>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Edit Staff Member</DialogTitle>
                  <DialogDescription>
                    Update the details of the staff member. Leave the password field blank to keep the current password.
                  </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleUpdateStaff} className="space-y-4 mt-2">
                  {editFormError && (
                    <Alert variant="destructive">
                      <AlertDescription>{editFormError}</AlertDescription>
                    </Alert>
                  )}
                  <div className="space-y-2">
                    <Label htmlFor="edit-staff-name">Full Name</Label>
                    <div className="relative">
                      <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="edit-staff-name"
                        placeholder="Sarah Johnson"
                        className="pl-9"
                        value={editForm.name}
                        onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="edit-staff-email">Email Address</Label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="edit-staff-email"
                        type="email"
                        placeholder="sarah@yourcompany.com"
                        className="pl-9"
                        value={editForm.email}
                        onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="edit-staff-phone">Mobile Phone (optional)</Label>
                    <div className="relative">
                      <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="edit-staff-phone"
                        type="tel"
                        placeholder="+1 (555) 123-4567"
                        className="pl-9"
                        value={editForm.phone}
                        onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">Ticket assignments and visit updates are also sent by SMS.</p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="edit-staff-password">New Password (Optional)</Label>
                    <div className="relative">
                      <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                      <Input
                        id="edit-staff-password"
                        type={showEditPassword ? "text" : "password"}
                        placeholder="Leave blank to keep current password"
                        className="pl-9 pr-10"
                        value={editForm.password}
                        onChange={(e) => setEditForm({ ...editForm, password: e.target.value })}
                      />
                      <button
                        type="button"
                        onClick={() => setShowEditPassword(!showEditPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                      >
                        {showEditPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Only enter a password if you want to reset it for them.
                    </p>
                  </div>

                  {/* SRS §4.12 / §2.2: a Builder Member operates "per permissions
                      granted by the Builder Admin". Everything not ticked here is
                      refused server-side, not merely hidden. */}
                  {user?.hasSalesAccess && Object.keys(permissionCatalogue).length > 0 && (
                    <div className="space-y-2 border-t pt-4">
                      <Label>Sales permissions</Label>
                      <p className="text-xs text-muted-foreground -mt-1">
                        What this member may do in the Sales workspace. Leads,
                        calendar and scheduling are always available.
                      </p>
                      <div className="space-y-2 pt-1">
                        {Object.entries(permissionCatalogue).map(([key, meta]) => {
                          const checked = editForm.salesPermissions.includes(key);
                          return (
                            <label
                              key={key}
                              className="flex items-start gap-2.5 cursor-pointer rounded-md p-2 -mx-2 hover:bg-muted/50"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setEditForm((f) => ({
                                    ...f,
                                    salesPermissions: e.target.checked
                                      ? [...f.salesPermissions, key]
                                      : f.salesPermissions.filter((p) => p !== key),
                                  }))
                                }
                                className="mt-0.5 h-4 w-4 accent-[#00729e] shrink-0"
                              />
                              <span className="min-w-0">
                                <span className="block text-sm font-medium leading-tight">
                                  {meta.label}
                                </span>
                                <span className="block text-xs text-muted-foreground mt-0.5">
                                  {meta.description}
                                </span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <DialogFooter>
                    <Button type="button" variant="outline" onClick={() => changeEditOpen(false)}>
                      Cancel
                    </Button>
                    <Button type="submit" className="rounded-xl font-semibold border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95" disabled={isUpdating}>
                      {isUpdating ? "Saving Changes..." : "Save Changes"}
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          )}
        </motion.div>
      </div>
    </PortalLayout>
  );
}

