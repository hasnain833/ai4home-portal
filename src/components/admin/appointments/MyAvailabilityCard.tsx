"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Panel, pillButton, plainButton, primaryButton } from "@/components/admin/companies/company-info";
import { Clock, Copy, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { errorMessage } from "@/lib/api";
import { sendJson } from "@/lib/b2b-store";
import { DayPicker, TimezoneSelect } from "./availability-fields";

export const AVAILABILITY_API = "/api/admin/calendar/availability";

export type BookingProfile = {
  userId: string;
  slug: string;
  displayName: string;
  active: boolean;
  workingDays: string;
  dayStart: string;
  dayEnd: string;
  timezone: string;
  meetingLink: string;
};

export type TeamAvailability = { dayStart: string; dayEnd: string; workingDays: string; timezone: string; slotDuration: number };

export type TeamMember = { userId: string; name: string; email: string | null; isSuperAdmin: boolean; profile: BookingProfile | null };

export type AvailabilityData = { team: TeamAvailability; me: BookingProfile | null; members?: TeamMember[] };

/** Same rule as the server's normalizeSlug, for the live link preview. */
export const toSlug = (text: string) =>
  text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");

export const bookingUrl = (slug: string) => `${typeof window === "undefined" ? "" : window.location.origin}/meet/${slug}`;

/** A new profile starts from the team hours and the person's name. */
export const draftFrom = (profile: BookingProfile | null, team: TeamAvailability, name: string): Omit<BookingProfile, "userId"> =>
  profile ?? {
    slug: toSlug(name),
    displayName: name,
    active: true,
    workingDays: team.workingDays,
    dayStart: team.dayStart,
    dayEnd: team.dayEnd,
    timezone: team.timezone,
    meetingLink: "",
  };

/** The hours and link form, used for your own profile and (Super Admin) for anyone's. */
export function AvailabilityForm({
  idPrefix,
  initial,
  userId,
  onSaved,
  onCancel,
}: {
  idPrefix: string;
  initial: Omit<BookingProfile, "userId">;
  userId?: string;
  onSaved: (profile: BookingProfile) => void;
  onCancel?: () => void;
}) {
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const slug = toSlug(form.slug || form.displayName);
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });

  const save = async () => {
    setSaving(true);
    try {
      const saved = await sendJson<BookingProfile>(AVAILABILITY_API, "PUT", { ...form, slug, ...(userId ? { userId } : {}) });
      setForm(saved);
      onSaved(saved);
      toast.success("Availability saved.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(bookingUrl(slug));
      toast.success("Booking link copied.");
    } catch {
      toast.error("Couldn't copy. Select the link and copy it instead.");
    }
  };

  return (
    <div className="space-y-4">
      <label className="flex items-center justify-between gap-3 text-sm">
        <span>
          <span className="font-semibold">Take bookings</span>
          {!form.active && <span className="block text-xs text-muted-foreground">(no new meetings go to you; booked ones stay)</span>}
        </span>
        <Switch checked={form.active} onCheckedChange={(v) => set({ active: v === true })} aria-label="Take bookings" />
      </label>
      <DayPicker value={form.workingDays} onChange={(workingDays) => set({ workingDays })} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-from`} className="text-xs leading-normal font-semibold">From</Label>
          <Input id={`${idPrefix}-from`} type="time" value={form.dayStart} onChange={(e) => set({ dayStart: e.target.value })} className="h-10 rounded-xl" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-to`} className="text-xs leading-normal font-semibold">To</Label>
          <Input id={`${idPrefix}-to`} type="time" value={form.dayEnd} onChange={(e) => set({ dayEnd: e.target.value })} className="h-10 rounded-xl" />
        </div>
        <div className="min-w-0 space-y-1.5 sm:col-span-2">
          <Label htmlFor={`${idPrefix}-timezone`} className="text-xs leading-normal font-semibold">Time zone</Label>
          <TimezoneSelect id={`${idPrefix}-timezone`} value={form.timezone} onChange={(timezone) => set({ timezone })} />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-name`} className="text-xs leading-normal font-semibold">Name bookers see</Label>
          <Input id={`${idPrefix}-name`} value={form.displayName} onChange={(e) => set({ displayName: e.target.value })} maxLength={80} className="h-10 rounded-xl" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-slug`} className="text-xs leading-normal font-semibold">Link name</Label>
          <Input id={`${idPrefix}-slug`} value={form.slug} onChange={(e) => set({ slug: e.target.value })} maxLength={40} placeholder={toSlug(form.displayName)} className="h-10 rounded-xl" />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-meeting-link`} className="text-xs leading-normal font-semibold">Your meeting link (optional, replaces the team link in your invites)</Label>
        <Input id={`${idPrefix}-meeting-link`} type="url" value={form.meetingLink} onChange={(e) => set({ meetingLink: e.target.value })} placeholder="https://" className="h-10 rounded-xl" />
      </div>
      {slug && (
        <div className="flex min-w-0 items-center gap-2 rounded-[14px] border bg-[#f7fbfd] px-3 py-2 text-sm dark:bg-white/5">
          <span className="min-w-0 flex-1 truncate font-mono text-xs">{bookingUrl(slug)}</span>
          <Button type="button" variant="outline" className={`${pillButton} shrink-0`} onClick={copy} aria-label="Copy booking link">
            <Copy className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}
      <div className="flex gap-2">
        <Button className={primaryButton} disabled={saving} onClick={save}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save
        </Button>
        {onCancel && <Button variant="outline" className={plainButton} disabled={saving} onClick={onCancel}>Cancel</Button>}
      </div>
    </div>
  );
}

/** Your own bookable hours and personal booking link. */
export function MyAvailabilityCard({ data, myName, onSaved }: { data: AvailabilityData; myName: string; onSaved: () => void }) {
  return (
    <Panel
      icon={Clock}
      title="My hours"
      hint="The days and hours you take meetings. Your booking link only offers these times, and team booking links send you meetings inside them. Meeting length and gap are the same for everyone."
    >
      <AvailabilityForm idPrefix="my-availability" initial={draftFrom(data.me, data.team, myName)} onSaved={onSaved} />
    </Panel>
  );
}
