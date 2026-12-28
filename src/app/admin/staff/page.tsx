"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Loader2, Mail, Pencil, Send, Trash2, UserPlus, Users } from "lucide-react";
import { dangerText, Panel, pillButton, plainButton, primaryButton, StatusPill } from "@/components/admin/companies/company-info";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { useDirty, useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useQuery } from "@/lib/use-query";
import { sendJson } from "@/lib/b2b-store";

type Member = { id: string; name: string | null; email: string; adminPermissions: string[]; createdAt: string };
type Catalogue = Record<string, { label: string; description: string }>;
type Draft = { id: string | null; name: string; email: string; permissions: string[] };

const API = "/api/admin/super-staff";

/** AI4HB team members with access to chosen areas of the Super Admin portal. */
export default function StaffPage() {
  const { user } = useAuth();
  const confirm = useConfirm();
  const { data, loading, error: loadError, refresh: load } = useQuery<{ staff: Member[]; permissionCatalogue: Catalogue }>(
    user?.isSuperAdmin ? API : null,
  );
  const staff = data?.staff ?? [];
  const catalogue = data?.permissionCatalogue ?? {};
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const { dialog: draftGuard, confirmDiscard } = useUnsavedChanges({
    dirty: useDirty(draft, !!draft),
    itemName: draft?.id ? `${draft.name || draft.email}'s access` : "the invite",
  });
  const closeDraft = async () => {
    if (await confirmDiscard()) setDraft(null);
  };

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      if (draft.id) {
        await sendJson(`${API}/${draft.id}`, "PATCH", { name: draft.name, permissions: draft.permissions });
        toast.success("Access updated.");
      } else {
        const out = await sendJson<{ emailed: boolean }>(API, "POST", draft);
        if (out.emailed) toast.success(`Invite sent to ${draft.email}.`);
        else toast.warning("Account created, but the invite email didn't send. Use Resend invite.");
      }
      setDraft(null);
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const resend = async (m: Member) => {
    try {
      const out = await sendJson<{ emailed: boolean }>(`${API}/${m.id}/invite`, "POST");
      if (out.emailed) toast.success(`Invite sent to ${m.email}.`);
      else toast.error("The invite email didn't send.");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const remove = async (m: Member) => {
    const ok = await confirm({
      title: `Remove ${m.name || m.email}?`,
      description: "They lose access to the admin portal immediately and their login is deleted.",
      confirmText: "Remove",
    });
    if (!ok) return;
    try {
      await sendJson(`${API}/${m.id}`, "DELETE");
      toast.success("Staff member removed.");
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const toggle = (key: string) =>
    setDraft((d) =>
      d && {
        ...d,
        permissions: d.permissions.includes(key) ? d.permissions.filter((p) => p !== key) : [...d.permissions, key],
      },
    );

  return (
    <div className="space-y-[22px]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] leading-tight font-bold tracking-tight sm:text-[32px]">Staff</h1>
          <p className="mt-1 text-[15px] text-muted-foreground">
            Give AI4HB team members access to parts of this portal. Only you can add, change or remove staff.
          </p>
        </div>
        <Button
          className={primaryButton}
          onClick={() => setDraft({ id: null, name: "", email: "", permissions: [] })}
        >
          <UserPlus className="h-4 w-4" /> Invite staff
        </Button>
      </div>

      <Panel
        icon={Users}
        title="Team"
        hint="Staff sign in on the normal sign-in page and see only the areas ticked for them."
        aside={staff.length > 0 && <StatusPill tone="grey">{staff.length} member{staff.length === 1 ? "" : "s"}</StatusPill>}
      >
        <div className="divide-y divide-border">
          {loading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : loadError && staff.length === 0 ? (
            <ErrorState error={loadError} title="Staff couldn't be loaded" onRetry={load} />
          ) : staff.length === 0 ? (
            <EmptyState
              icon={UserPlus}
              title="No staff yet"
              description="Invite teammates and tick the areas of Super Admin each one can see."
              action={
                <Button className={primaryButton} onClick={() => setDraft({ id: null, name: "", email: "", permissions: [] })}>
                  Invite staff
                </Button>
              }
            />
          ) : (
            staff.map((m) => (
              <div key={m.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 lg:flex-row lg:items-center lg:gap-3.5">
                <div className="flex min-w-0 items-center gap-3.5 lg:w-60 lg:shrink-0">
                  <span aria-hidden="true" className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-[#00b4d8]/10 font-bold text-[#00729e] uppercase dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                    {(m.name || m.email).charAt(0)}
                  </span>
                  <div className="min-w-0">
                    <p className="font-bold wrap-break-word">{m.name || m.email}</p>
                    <p className="mt-0.5 text-[12.5px] wrap-anywhere text-muted-foreground">{m.email}</p>
                  </div>
                </div>
                <div className="flex min-w-0 flex-1 flex-wrap gap-2">
                  {m.adminPermissions.length === 0 ? (
                    <span className="inline-flex items-center rounded-full bg-[#eef3f6] px-2.5 py-[3px] text-[11.5px] font-semibold text-[#3d5468] dark:bg-white/10 dark:text-slate-300">No access yet</span>
                  ) : (
                    m.adminPermissions.map((p) => (
                      <StatusPill key={p} tone="grey">{catalogue[p]?.label || p}</StatusPill>
                    ))
                  )}
                </div>
                <div className="flex flex-wrap gap-2 lg:shrink-0">
                  <Button
                    variant="outline"
                    className={pillButton}
                    onClick={() => setDraft({ id: m.id, name: m.name || "", email: m.email, permissions: m.adminPermissions })}
                  >
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </Button>
                  <Button variant="outline" className={pillButton} onClick={() => resend(m)}>
                    <Mail className="h-3.5 w-3.5" /> Resend invite
                  </Button>
                  <Button
                    variant="outline"
                    className={`${pillButton} ${dangerText}`}
                    onClick={() => remove(m)}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Remove
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </Panel>

      {draftGuard}
      <Dialog open={!!draft} onOpenChange={(open) => !open && closeDraft()}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl lg:max-w-4xl dark:[color-scheme:dark]">
          <DialogHeader>
            <DialogTitle>{draft?.id ? "Edit access" : "Invite staff"}</DialogTitle>
            <DialogDescription>
              {draft?.id
                ? "Changes apply within about 30 seconds."
                : "They'll get an email to set their password."}
            </DialogDescription>
          </DialogHeader>
          {draft && (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="staff-name">Name</Label>
                  <Input id="staff-name" className="h-10 rounded-xl" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="staff-email">Email</Label>
                  <Input
                    id="staff-email"
                    className="h-10 rounded-xl"
                    type="email"
                    value={draft.email}
                    disabled={!!draft.id}
                    onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                  />
                </div>
              </div>
              <fieldset className="min-w-0">
                <legend className="mb-2 text-sm font-medium">Access</legend>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {Object.entries(catalogue).map(([key, p]) => {
                    const on = draft.permissions.includes(key);
                    return (
                      <label
                        key={key}
                        className={`flex min-w-0 cursor-pointer items-start gap-3 rounded-[14px] border p-3.5 transition-colors ${
                          on ? "border-[#00b4d8]/40 bg-[#00b4d8]/10" : "bg-[#f7fbfd] hover:border-[#00b4d8]/40 dark:bg-white/5"
                        }`}
                      >
                        <span className="min-w-0 flex-1">
                          <span className={`block text-sm font-semibold ${on ? "text-[#00729e] dark:text-[#90e0ef]" : ""}`}>{p.label}</span>
                          <span className="mt-0.5 block text-[12.5px] text-muted-foreground">{p.description}</span>
                        </span>
                        <Switch checked={on} onCheckedChange={() => toggle(key)} aria-label={p.label} />
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" className={plainButton} onClick={closeDraft} disabled={saving}>
              Cancel
            </Button>
            <Button
              className={primaryButton}
              onClick={save}
              disabled={saving || !draft?.name.trim() || !draft?.email.trim()}
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : !draft?.id && <Send className="h-4 w-4" />}
              {draft?.id ? "Save" : "Send invite"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
