"use client";

import { useCallback, useRef, useState, useEffect } from "react";
import { useAuth } from "@/contexts/AuthContext";
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Camera, Pencil, X, Check, CheckCircle2, AlertCircle } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { SignInEmailField } from "@/components/auth/SignInEmailField";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

type Channel = "email" | "text";
type AlertPrefs = Record<string, Record<Channel, boolean>>;
type Notify = (type: "success" | "error", text: string) => void;

const card = "rounded-xl border bg-card shadow-xs";

const ALERTS: { key: string; label: string; hint: string }[] = [
  { key: "announcements", label: "Announcements", hint: "News from your builder and community" },
  { key: "schedule", label: "Notification schedule", hint: "Reminders timed to your closing date" },
  { key: "maintenance", label: "Item maintenance", hint: "Maintenance due on your home's products" },
  { key: "replies", label: "Service request replies", hint: "Updates on your warranty requests" },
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
    <section className={card}>
      <div className="border-b px-5 py-4">
        <h2 className="text-lg font-bold text-foreground">Alert settings</h2>
        <p className="text-sm text-muted-foreground">Choose how we let you know. Changes save automatically.</p>
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <th className="px-5 py-2.5 font-medium">Alert</th>
            <th className="w-20 py-2.5 text-center font-medium">Email</th>
            <th className="w-20 py-2.5 pr-5 text-center font-medium">Text</th>
          </tr>
        </thead>
        <tbody>
          {ALERTS.map((a) => (
            <tr key={a.key} className="border-b last:border-0">
              <td className="px-5 py-3">
                <p className="font-medium text-foreground">{a.label}</p>
                <p className="text-muted-foreground">{a.hint}</p>
              </td>
              {(["email", "text"] as Channel[]).map((channel) => (
                <td key={channel} className={cn("py-3 text-center", channel === "text" && "pr-5")}>
                  <input
                    type="checkbox"
                    role="switch"
                    className="h-4 w-4 cursor-pointer accent-primary disabled:cursor-wait"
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
      {!hasPhone && (
        <p className="border-t px-5 py-3 text-sm text-muted-foreground">Add a mobile number above to get text alerts.</p>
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

        <div className="space-y-6">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground md:text-3xl">Profile</h1>
            <p className="mt-1 text-sm text-muted-foreground">Your details and how we keep in touch.</p>
          </div>

          <div className="grid gap-6 xl:grid-cols-5">
            <section className={cn(card, "flex flex-col items-center self-start p-6 text-center xl:col-span-2")}>
              <div className="relative">
                <Avatar className="h-28 w-28 border shadow-xs">
                  <AvatarImage src={user?.avatar} alt="" />
                  <AvatarFallback className="bg-secondary text-3xl text-primary">{initials(user?.name)}</AvatarFallback>
                </Avatar>
                <label
                  htmlFor="avatar-upload"
                  className="absolute right-0 bottom-0 cursor-pointer rounded-full bg-primary p-2 text-primary-foreground shadow-md transition-colors hover:bg-primary/90"
                >
                  <Camera className="h-4 w-4" aria-hidden="true" />
                  <span className="sr-only">Change photo</span>
                  <input id="avatar-upload" type="file" accept="image/*" className="sr-only" onChange={handleAvatarUpload} />
                </label>
              </div>
              <p className="mt-4 font-serif text-2xl font-semibold text-foreground">{user?.name}</p>
              <p className="text-sm text-muted-foreground">{user?.email}</p>
              <dl className="mt-5 w-full divide-y border-t text-sm">
                <div className="flex justify-between py-2.5">
                  <dt className="text-muted-foreground">Role</dt>
                  <dd className="font-medium text-foreground">{role}</dd>
                </div>
                {user?.companyName && (
                  <div className="flex justify-between gap-4 py-2.5">
                    <dt className="text-muted-foreground">{user.role === "homeowner" ? "Builder" : "Company"}</dt>
                    <dd className="truncate font-medium text-foreground">{user.companyName}</dd>
                  </div>
                )}
                <div className="flex justify-between py-2.5">
                  <dt className="text-muted-foreground">Mobile</dt>
                  <dd className="font-medium text-foreground tabular-nums">{user?.phone || "Not added"}</dd>
                </div>
              </dl>
            </section>

            <div className="space-y-6 xl:col-span-3">
              <section className={card}>
                <div className="flex items-center justify-between gap-4 border-b px-5 py-4">
                  <div>
                    <h2 className="text-lg font-bold text-foreground">Personal information</h2>
                    <p className="text-sm text-muted-foreground">Your name and contact details.</p>
                  </div>
                  {!isEditing ? (
                    <Button variant="outline" size="sm" className="gap-2" onClick={() => setIsEditing(true)}>
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                      Edit
                    </Button>
                  ) : (
                    <div className="flex gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="gap-2"
                        disabled={isSaving}
                        onClick={() => {
                          setIsEditing(false);
                          resetForm();
                        }}
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                        Cancel
                      </Button>
                      <Button size="sm" className="gap-2" disabled={isSaving} onClick={saveProfile}>
                        <Check className="h-4 w-4" aria-hidden="true" />
                        {isSaving ? "Saving…" : "Save"}
                      </Button>
                    </div>
                  )}
                </div>
                <div className="grid gap-5 p-5 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="fullName">Full name</Label>
                    <Input
                      id="fullName"
                      value={isEditing ? editedName : user?.name || ""}
                      onChange={(e) => setEditedName(e.target.value)}
                      disabled={!isEditing}
                      autoComplete="name"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="phone">Mobile number</Label>
                    <Input
                      id="phone"
                      type="tel"
                      value={isEditing ? editedPhone : user?.phone || ""}
                      onChange={(e) => setEditedPhone(e.target.value)}
                      disabled={!isEditing}
                      placeholder="(555) 555-0100"
                      autoComplete="tel"
                    />
                  </div>
                  <div className="space-y-2 md:col-span-2">
                    <SignInEmailField onNotify={notify} />
                  </div>
                </div>
              </section>

              {user?.role === "homeowner" && <AlertSettings onNotify={notify} hasPhone={!!user.phone} />}
            </div>
          </div>
        </div>
      </PortalLayout>
    </ProtectedRoute>
  );
}
