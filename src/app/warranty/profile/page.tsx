"use client";

import { useCallback, useRef, useState, useEffect } from "react";
import { useAuth } from "@/contexts/AuthContext";
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Camera, Pencil, X, Check, CheckCircle2, AlertCircle, User as UserIcon, Bell } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { SignInEmailField } from "@/components/auth/SignInEmailField";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

type Channel = "email" | "text";
type AlertPrefs = Record<string, Record<Channel, boolean>>;
type Notify = (type: "success" | "error", text: string) => void;

const card =
  "rounded-[20px] border bg-card p-5 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)] md:p-[22px]";
const iconTile =
  "flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]";
const fieldLabel = "mb-1.5 block text-xs font-semibold text-[#7890a3]";
const readOnlyField =
  "rounded-xl border bg-[#f7fbfd] px-[13px] py-[11px] text-sm text-[#7890a3] dark:bg-muted/40 dark:text-muted-foreground";

const ALERTS: { key: string; label: string; hint: string }[] = [
  { key: "replies", label: "Service request replies", hint: "Updates on your warranty requests" },
  { key: "announcements", label: "Announcements", hint: "News from your builder" },
  { key: "maintenance", label: "Item maintenance", hint: "Reminders for your home's products" },
  { key: "schedule", label: "Notification schedule", hint: "Check-ins timed to your closing date" },
];

// Homeowner alert settings. Each switch saves straight away (User.alertPrefs).
function AlertSettings({ onNotify, hasPhone }: { onNotify: Notify; hasPhone: boolean }) {
  const [prefs, setPrefs] = useState<AlertPrefs | null>(null);

  useEffect(() => {
    api
      .get<AlertPrefs>("/api/auth/alert-prefs")
      .then(setPrefs)
      .catch(() => onNotify("error", "Could not load your alert settings."));
  }, [onNotify]);

  // Saves go one at a time and each sends every setting, so quick clicks can't undo each other.
  const saving = useRef(Promise.resolve());
  const toggle = (key: string, channel: Channel) => {
    if (!prefs) return;
    const next = { ...prefs, [key]: { ...prefs[key], [channel]: !prefs[key][channel] } };
    setPrefs(next);
    saving.current = saving.current
      .then(() => api.put<AlertPrefs>("/api/auth/alert-prefs", next))
      .then(() => undefined)
      .catch(() => {
        onNotify("error", "Could not save your alert settings.");
        return api.get<AlertPrefs>("/api/auth/alert-prefs").then(setPrefs, () => undefined);
      });
  };

  return (
    <section className={cn(card, "self-start")}>
      <div className="mb-4 flex items-start gap-3">
        <span className={iconTile}>
          <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-lg leading-tight font-bold tracking-tight text-foreground">Alert settings</h2>
          <p className="mt-0.5 text-[13px] text-[#7890a3]">Choose how we let you know. Changes save automatically.</p>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[10.5px] tracking-[0.1em] text-[#7890a3] uppercase">
              <th className="px-3 pb-2.5 font-semibold">Alert</th>
              <th className="w-16 px-2 pb-2.5 text-center font-semibold">Email</th>
              <th className="w-16 px-2 pb-2.5 text-center font-semibold">Text</th>
            </tr>
          </thead>
          <tbody>
            {ALERTS.map((a) => (
              <tr key={a.key} className="border-t transition-colors hover:bg-[#f7fbfd] dark:hover:bg-muted/30">
                <td className="px-3 py-[13px]">
                  <p className="font-bold text-foreground">{a.label}</p>
                  <p className="text-xs text-[#7890a3]">{a.hint}</p>
                </td>
                {(["email", "text"] as Channel[]).map((channel) => (
                  <td key={channel} className="px-2 py-[13px] text-center">
                    <input
                      type="checkbox"
                      role="switch"
                      className="relative inline-block h-[22px] w-[38px] cursor-pointer appearance-none rounded-full bg-[#d6e4ec] align-middle transition-colors before:absolute before:top-[3px] before:left-[3px] before:h-4 before:w-4 before:rounded-full before:bg-white before:shadow-[0_1px_2px_rgba(0,0,0,.2)] before:transition-transform before:content-[''] checked:bg-[#00729e] checked:before:translate-x-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00b4d8] disabled:cursor-wait disabled:opacity-60 dark:bg-muted dark:checked:bg-[#00b4d8]"
                      aria-label={`${a.label} by ${channel}`}
                      checked={prefs?.[a.key]?.[channel] ?? false}
                      disabled={!prefs}
                      onChange={() => toggle(a.key, channel)}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!hasPhone && (
        <p className="mt-3 border-t pt-3 text-[13px] text-[#7890a3]">Add a mobile number above to get text alerts.</p>
      )}
    </section>
  );
}

const initials = (name?: string) =>
  name ? name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase() : "U";

export default function ProfilePage() {
  const { user, updateProfile, updateAvatar } = useAuth();
  const [isEditing, setIsEditing] = useState(false);
  const [editedName, setEditedName] = useState("");
  const [editedPhone, setEditedPhone] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [toastMessage, setToastMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const notify = useCallback<Notify>((type, text) => setToastMessage({ type, text }), []);

  const resetForm = useCallback(() => {
    setEditedName(user?.name || "");
    setEditedPhone(user?.phone || "");
  }, [user]);

  const saveProfile = async () => {
    setIsSaving(true);
    try {
      await updateProfile({ name: editedName, phone: editedPhone });
      notify("success", "Profile updated.");
      setIsEditing(false);
      return true;
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Failed to update profile.");
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const { dialog: unsavedDialog } = useUnsavedChanges({
    dirty: isEditing && (editedName !== (user?.name || "") || editedPhone !== (user?.phone || "")),
    itemName: "your profile",
    onSave: saveProfile,
  });

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => updateAvatar(reader.result as string);
      reader.readAsDataURL(file);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fill the form once the user loads
    if (user) resetForm();
  }, [user, resetForm]);

  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => setToastMessage(null), 3000);
      return () => clearTimeout(timer);
    }
  }, [toastMessage]);

  const role = user?.role ? user.role.charAt(0).toUpperCase() + user.role.slice(1) : "";

  return (
    <ProtectedRoute allowedRoles={["staff", "homeowner"]}>
      <PortalLayout>
        {unsavedDialog}
        <AnimatePresence>
          {toastMessage && (
            <motion.div
              role="status"
              initial={{ opacity: 0, y: -16, x: "-50%" }}
              animate={{ opacity: 1, y: 0, x: "-50%" }}
              exit={{ opacity: 0, y: -16, x: "-50%" }}
              className={cn(
                "fixed top-20 left-1/2 z-50 flex items-center gap-3 rounded-lg border px-4 py-3 shadow-lg",
                toastMessage.type === "success"
                  ? "border-green-200 bg-green-50 text-green-800 dark:bg-green-900/80 dark:text-green-200"
                  : "border-red-200 bg-red-50 text-red-800 dark:bg-red-900/80 dark:text-red-200",
              )}
            >
              {toastMessage.type === "success" ? <CheckCircle2 className="h-5 w-5" /> : <AlertCircle className="h-5 w-5" />}
              <span className="text-sm font-medium">{toastMessage.text}</span>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="space-y-[22px]">
          <div>
            <h1 className="text-[30px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">Profile</h1>
            <p className="mt-1.5 text-[15px] text-[#3d5468] dark:text-muted-foreground">Your details and how we keep in touch.</p>
          </div>

          <div className={cn("grid items-start gap-[22px]", user?.role === "homeowner" ? "lg:grid-cols-[3fr_2fr]" : "max-w-3xl")}>
            <section className={card}>
              <div className="mb-4 flex items-start gap-3">
                <span className={iconTile}>
                  <UserIcon className="h-[18px] w-[18px]" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-lg leading-tight font-bold tracking-tight text-foreground">Personal information</h2>
                  <p className="mt-0.5 text-[13px] text-[#7890a3]">Your name and contact details.</p>
                </div>
              </div>

              <div className="mb-5 flex items-center gap-4">
                <Avatar className="h-[72px] w-[72px]">
                  <AvatarImage src={user?.avatar} alt="" />
                  <AvatarFallback className="bg-[#3fd0ec] text-2xl font-bold text-[#050f1b]">{initials(user?.name)}</AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <p className="truncate text-[17px] font-bold text-foreground">{user?.name}</p>
                  <p className="truncate text-sm text-[#7890a3]">{[role, user?.companyName].filter(Boolean).join(" · ")}</p>
                  <label
                    htmlFor="avatar-upload"
                    className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-full border bg-card px-3 py-[5px] text-xs font-semibold text-[#00729e] transition-colors hover:bg-[#00b4d8]/10 focus-within:outline-2 focus-within:outline-[#00b4d8] dark:text-[#90e0ef]"
                  >
                    <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                    Change photo
                    <input id="avatar-upload" type="file" accept="image/*" className="sr-only" onChange={handleAvatarUpload} />
                  </label>
                </div>
              </div>

              <div className="grid gap-3.5 sm:grid-cols-2">
                <div>
                  <Label htmlFor="fullName" className={fieldLabel}>Full name</Label>
                  <Input
                    id="fullName"
                    className="h-11 rounded-xl focus-visible:border-[#00b4d8] focus-visible:ring-[#00b4d8]/20"
                    value={isEditing ? editedName : user?.name || ""}
                    onChange={(e) => setEditedName(e.target.value)}
                    disabled={!isEditing}
                    autoComplete="name"
                  />
                </div>
                <div>
                  <Label htmlFor="phone" className={fieldLabel}>Mobile number</Label>
                  <Input
                    id="phone"
                    type="tel"
                    className="h-11 rounded-xl tabular-nums focus-visible:border-[#00b4d8] focus-visible:ring-[#00b4d8]/20"
                    value={isEditing ? editedPhone : user?.phone || ""}
                    onChange={(e) => setEditedPhone(e.target.value)}
                    disabled={!isEditing}
                    placeholder="(555) 555-0100"
                    autoComplete="tel"
                  />
                </div>
                <div>
                  <span className={fieldLabel}>Role</span>
                  <div className={readOnlyField}>{role || "—"}</div>
                </div>
                {user?.companyName && (
                  <div>
                    <span className={fieldLabel}>{user.role === "homeowner" ? "Builder" : "Company"}</span>
                    <div className={cn(readOnlyField, "truncate")}>{user.companyName}</div>
                  </div>
                )}
                <div className="sm:col-span-2">
                  <SignInEmailField onNotify={notify} />
                </div>
              </div>

              <div className="mt-[18px] flex justify-end gap-2">
                {!isEditing ? (
                  <Button variant="outline" className="h-10 gap-2 rounded-xl text-[13.5px] font-semibold" onClick={() => setIsEditing(true)}>
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                    Edit
                  </Button>
                ) : (
                  <>
                    <Button
                      variant="ghost"
                      className="h-10 gap-2 rounded-xl text-[13.5px] font-semibold"
                      disabled={isSaving}
                      onClick={() => {
                        setIsEditing(false);
                        resetForm();
                      }}
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                      Cancel
                    </Button>
                    <Button
                      className="h-10 gap-2 rounded-xl border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-[13.5px] font-semibold text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95"
                      disabled={isSaving}
                      onClick={saveProfile}
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                      {isSaving ? "Saving…" : "Save"}
                    </Button>
                  </>
                )}
              </div>
            </section>

            {user?.role === "homeowner" && <AlertSettings onNotify={notify} hasPhone={!!user.phone} />}
          </div>
        </div>
      </PortalLayout>
    </ProtectedRoute>
  );
}
