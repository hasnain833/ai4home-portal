"use client";

import { useState, useEffect, useCallback } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2, Calendar, Clock, Copy } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { toast } from "sonner";
import { apiFetch, errorMessage } from "@/lib/api";
import { B2B_API, sendJson } from "@/lib/b2b-store";
import { useAuth } from "@/contexts/AuthContext";
import { AVAILABILITY_API, MyAvailabilityCard, bookingUrl, type AvailabilityData } from "@/components/admin/appointments/MyAvailabilityCard";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MembersAvailabilityList } from "@/components/admin/appointments/MembersAvailabilityList";
import { AppointmentsCalendar, EVERYONE } from "@/components/admin/appointments/AppointmentsCalendar";

type SalesAgentAppointment = {
  id: string;
  name: string;
  email: string;
  phone: string;
  preferredTime: string;
  status: string;
  source: "BOTPRESS" | "CAMPAIGN" | "WEBSITE_SALES" | "BOOKING_PAGE";
  notifications?: { adminSentAt: string | null; visitorSentAt: string | null; adminSmsSentAt: string | null; visitorSmsSentAt: string | null; lastError: string | null } | null;
  campaignName: string | null;
  startTime: string | null;
  assignedUserId: string | null;
  createdAt: string;
};

type CalendarPerson = { userId: string; name: string | null; provider: "GOOGLE" | "OUTLOOK"; email: string | null; error: string | null };
type Calendars = { providers: { GOOGLE: boolean; OUTLOOK: boolean }; me: CalendarPerson | null; team: CalendarPerson[]; people: { userId: string; name: string | null }[] };

const MODE_KEY = "ai4hb.appointments.mode";
const readMode = (): "list" | "calendar" => {
  try {
    return localStorage.getItem(MODE_KEY) === "calendar" ? "calendar" : "list";
  } catch {
    return "list";
  }
};

const CALENDAR_API = "/api/admin/calendar";
const PROVIDER_NAMES = { GOOGLE: "Google Calendar", OUTLOOK: "Outlook" } as const;
const UNASSIGNED = "__team";

const CAMPAIGN_STATUSES = ["PENDING", "CONFIRMED", "COMPLETED", "NO_SHOW", "CANCELLED"];
const STATUS_STYLES: Record<string, string> = {
  PENDING: "bg-amber-500/10 text-amber-600",
  CONFIRMED: "bg-green-500/10 text-green-600",
  COMPLETED: "bg-sky-500/10 text-sky-600",
  NO_SHOW: "bg-amber-500/10 text-amber-600",
  CANCELLED: "bg-zinc-500/10 text-zinc-500",
};

export default function SalesAgentAppointmentsPage() {
  const [appointments, setAppointments] = useState<SalesAgentAppointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [confirming, setConfirming] = useState<SalesAgentAppointment | null>(null);
  const [meetingTime, setMeetingTime] = useState("");
  const [savingMeeting, setSavingMeeting] = useState(false);
  const [calendars, setCalendars] = useState<Calendars | null>(null);
  const [availability, setAvailability] = useState<AvailabilityData | null>(null);
  const { user } = useAuth();
  const [mode, setMode] = useState<"list" | "calendar">(readMode);
  // Back from connecting a calendar: open the tab that shows it.
  const [tab, setTab] = useState(() =>
    typeof window !== "undefined" && new URLSearchParams(window.location.search).has("calendar") ? "availability" : "meetings",
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const changeMode = (next: "list" | "calendar") => {
    setMode(next);
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      /* per-viewer convenience only */
    }
  };

  const loadAvailability = useCallback(async () => {
    try {
      setAvailability(await apiFetch<AvailabilityData>(AVAILABILITY_API));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }, []);

  const loadCalendars = useCallback(async () => {
    try {
      setCalendars(await apiFetch<Calendars>(CALENDAR_API));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }, []);

  const load = useCallback(async () => {
    try {
      setAppointments(await apiFetch<SalesAgentAppointment[]>("/api/admin/sales-agent-appointments"));
      setLoadError(null);
    } catch (error) {
      setLoadError(error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get("calendar");
    if (result === "connected") toast.success("Calendar connected. New meetings assigned to you will appear in it.");
    if (result === "failed") toast.error("The calendar couldn't be connected. Please try again.");
    if (result) window.history.replaceState(null, "", window.location.pathname);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load
    load();
    void loadCalendars();
    void loadAvailability();
  }, [load, loadCalendars, loadAvailability]);

  const setAssignee = async (id: string, value: string) => {
    try {
      await sendJson(`/api/admin/sales-agent-appointments/${id}/assignee`, "PATCH", { userId: value === UNASSIGNED ? null : value });
      await load();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const team = calendars?.people || [];
  const personName = (userId: string | null) => (userId ? team.find((p) => p.userId === userId)?.name || "Former team member" : "Whole team");

  const setStatus = async (id: string, status: string) => {
    const appointment = appointments.find((item) => item.id === id);
    if (status === "CONFIRMED" && appointment && !appointment.startTime) {
      setMeetingTime("");
      setConfirming(appointment);
      return;
    }
    try {
      await sendJson(`/api/admin/sales-agent-appointments/${id}/status`, "PATCH", { status });
      await load();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const confirmMeeting = async () => {
    const start = new Date(meetingTime);
    if (!confirming || !meetingTime || !Number.isFinite(start.getTime())) return;
    setSavingMeeting(true);
    try {
      await sendJson(`/api/admin/sales-agent-appointments/${confirming.id}/status`, "PATCH", { status: "CONFIRMED", startTime: start.toISOString() });
      setConfirming(null);
      await load();
      toast.success("Meeting confirmed and time reserved.");
    } catch (error) { toast.error(errorMessage(error)); }
    finally { setSavingMeeting(false); }
  };

  const assigneeControl = (apt: SalesAgentAppointment) =>
    apt.source !== "BOTPRESS" && team.length ? (
      <Select value={apt.assignedUserId || UNASSIGNED} onValueChange={(value) => setAssignee(apt.id, value)}>
        <SelectTrigger size="sm" aria-label={`Assigned person for ${apt.name}`} className="w-auto min-w-36 text-xs"><SelectValue>{personName(apt.assignedUserId)}</SelectValue></SelectTrigger>
        <SelectContent align="start">
          <SelectItem value={UNASSIGNED}>Whole team</SelectItem>
          {team.map((p) => <SelectItem key={p.userId} value={p.userId}>{p.name || "Team member"}</SelectItem>)}
        </SelectContent>
      </Select>
    ) : (
      <span className="text-xs text-muted-foreground">{apt.source === "BOTPRESS" ? "—" : personName(apt.assignedUserId)}</span>
    );

  const statusControl = (apt: SalesAgentAppointment) =>
    apt.source !== "BOTPRESS" ? (
      <Select value={apt.status} onValueChange={(status) => setStatus(apt.id, status)}>
        <SelectTrigger size="sm" aria-label={`Appointment status for ${apt.name}`} className={`w-auto min-w-36 rounded-full border-transparent text-xs font-semibold ${STATUS_STYLES[apt.status] || ""}`}><SelectValue /></SelectTrigger>
        <SelectContent align="start">{CAMPAIGN_STATUSES.map((status) => <SelectItem key={status} value={status}>{status.replace(/_/g, " ")}</SelectItem>)}</SelectContent>
      </Select>
    ) : (
      <span className="inline-flex items-center px-2 py-1 rounded-full bg-green-500/10 text-green-500 text-[10px] font-bold uppercase tracking-wider">
        {apt.status}
      </span>
    );

  const sourceLabel = (apt: SalesAgentAppointment) =>
    apt.source === "BOTPRESS" ? "Botpress" : apt.source === "WEBSITE_SALES" ? "Website Sales" : apt.source === "BOOKING_PAGE" ? `${personName(apt.assignedUserId)}'s booking page` : apt.campaignName || "Campaign";
  const selected = appointments.find((a) => a.id === selectedId) || null;
  // Super Staff start on their own meetings; the Super Admin on everyone's.
  const defaultPerson = !user?.isSuperAdmin && team.some((p) => p.userId === user?.id) ? (user?.id as string) : EVERYONE;

  const now = new Date();
  const upcoming = appointments.filter((a) => a.status === "CONFIRMED" && a.startTime && new Date(a.startTime) >= now);
  const stats = [
    { label: "Upcoming meetings", value: upcoming.length },
    { label: "Waiting for a time", value: appointments.filter((a) => a.status === "PENDING").length },
    { label: "Not assigned yet", value: upcoming.filter((a) => a.source !== "BOTPRESS" && !a.assignedUserId).length },
  ];
  const myLink = availability?.me?.active ? bookingUrl(availability.me.slug) : null;
  const copyMyLink = async () => {
    if (!myLink) return;
    try {
      await navigator.clipboard.writeText(myLink);
      toast.success("Booking link copied.");
    } catch {
      toast.error("Couldn't copy. Select the link and copy it instead.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Appointments</h1>
          <p className="text-muted-foreground mt-2">Meetings with the platform team, and when each of you can be booked.</p>
        </div>
        {myLink && (
          <button
            type="button"
            onClick={copyMyLink}
            className="flex min-w-0 max-w-full items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-left text-xs hover:border-[#b48c3c]"
          >
            <span className="text-muted-foreground">Your booking link</span>
            <span className="truncate font-mono">{myLink.replace(/^https?:\/\//, "")}</span>
            <Copy className="h-3.5 w-3.5 shrink-0 text-[#b48c3c]" />
          </button>
        )}
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="meetings">Meetings</TabsTrigger>
          <TabsTrigger value="availability">My availability</TabsTrigger>
          {user?.isSuperAdmin && <TabsTrigger value="team">Team hours</TabsTrigger>}
        </TabsList>

        <TabsContent value="availability" className="mt-6 space-y-6">
          {availability && user && (
            <MyAvailabilityCard
              key={availability.me?.slug ?? "new"}
              data={availability}
              myName={user.name || user.email || "Super Admin"}
              onSaved={loadAvailability}
            />
          )}
          <CalendarCard calendars={calendars} reload={loadCalendars} />
          {user?.isSuperAdmin && <AvailabilityCard />}
        </TabsContent>

        {user?.isSuperAdmin && (
          <TabsContent value="team" className="mt-6">
            {availability && <MembersAvailabilityList data={availability} myUserId={user.id} onSaved={loadAvailability} />}
          </TabsContent>
        )}


        <TabsContent value="meetings" className="mt-6 space-y-6">
      <div className="grid gap-3 sm:grid-cols-3">
        {stats.map((s) => (
          <div key={s.label} className="rounded-xl border border-border/80 bg-card px-4 py-3 shadow-sm">
            <p className="text-xs text-muted-foreground">{s.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{loading ? "–" : s.value}</p>
          </div>
        ))}
      </div>
      <Card className="border border-border/80 shadow-sm">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <CardTitle>Requests & Appointments</CardTitle>
            <CardDescription>Each booking shows where it came from: a booking page, Website Sales, Botpress, or the campaign&apos;s name.</CardDescription>
          </div>
          <div className="flex rounded-md border border-border p-0.5">
            {(["list", "calendar"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => changeMode(m)}
                className={`rounded px-2.5 py-1 text-xs font-medium capitalize ${mode === m ? "bg-[#b48c3c]/10 text-[#b48c3c]" : "text-muted-foreground"}`}
              >
                {m}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          {mode === "calendar" && !loading && !(loadError && appointments.length === 0) ? (
            <AppointmentsCalendar
              key={defaultPerson}
              appointments={appointments}
              people={team}
              defaultPerson={defaultPerson}
              meetingMinutes={availability?.team.slotDuration || 30}
              statusStyles={STATUS_STYLES}
              onSelect={setSelectedId}
            />
          ) : loading ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : loadError && appointments.length === 0 ? (
            <ErrorState error={loadError} title="Appointments couldn't be loaded" onRetry={load} />
          ) : appointments.length === 0 ? (
            <EmptyState
              className="rounded-lg border-2 border-dashed"
              icon={Calendar}
              title="No appointments booked yet"
              description="Meetings that leads book through the sales agent or a campaign booking link show up here."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-muted-foreground uppercase bg-muted/50">
                  <tr>
                    <th className="px-4 py-3 font-medium rounded-tl-lg">Date Booked</th>
                    <th className="px-4 py-3 font-medium">Name</th>
                    <th className="px-4 py-3 font-medium">Contact</th>
                    <th className="px-4 py-3 font-medium">Source</th>
                    <th className="px-4 py-3 font-medium">Time</th>
                    <th className="px-4 py-3 font-medium">Assigned to</th>
                    <th className="px-4 py-3 font-medium rounded-tr-lg">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {appointments.map((apt) => (
                    <tr key={apt.id} className="hover:bg-muted/30 transition-colors">
                      <td className="px-4 py-3 whitespace-nowrap">
                        {new Date(apt.createdAt).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}
                      </td>
                      <td className="px-4 py-3 font-medium">{apt.name}</td>
                      <td className="px-4 py-3 text-muted-foreground">
                        <div>{apt.email}</div>
                        <div className="text-xs">{apt.phone}</div>
                      </td>
                      <td className="px-4 py-3">
                        {apt.source !== "BOTPRESS" ? (
                          <span className="inline-flex max-w-45 items-center truncate px-2 py-1 rounded-md bg-violet-500/10 text-violet-600 dark:text-violet-400 text-xs font-medium" title={sourceLabel(apt)}>
                            {sourceLabel(apt)}
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-1 rounded-md bg-sky-500/10 text-sky-600 dark:text-sky-400 text-xs font-medium">
                            Botpress
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center px-2 py-1 rounded-md bg-[#b48c3c]/10 text-[#b48c3c] text-xs font-medium whitespace-nowrap">
                          {apt.startTime ? new Date(apt.startTime).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : apt.preferredTime}
                        </span>
                        {apt.notifications && <p className="mt-1 text-xs text-muted-foreground" title={apt.notifications.lastError || undefined}>
                          Email: {apt.notifications.adminSentAt && apt.notifications.visitorSentAt ? "sent to both" : "pending"} · SMS: {apt.notifications.adminSmsSentAt && apt.notifications.visitorSmsSentAt ? "sent to both" : "pending"}
                          {apt.notifications.lastError ? " (retry queued)" : ""}
                        </p>}
                      </td>
                      <td className="px-4 py-3">{assigneeControl(apt)}</td>
                      <td className="px-4 py-3">{statusControl(apt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
        </TabsContent>
      </Tabs>
      <Dialog open={!!selected} onOpenChange={(open) => { if (!open) setSelectedId(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{selected?.name}</DialogTitle>
            <DialogDescription>
              {selected?.startTime
                ? new Date(selected.startTime).toLocaleString("en-US", { weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
                : selected?.preferredTime}
            </DialogDescription>
          </DialogHeader>
          {selected && (
            <div className="space-y-3 text-sm">
              <p className="text-muted-foreground">
                {selected.email}
                {selected.phone ? ` · ${selected.phone}` : ""}
              </p>
              <p>Booked via <span className="font-medium">{sourceLabel(selected)}</span></p>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs text-muted-foreground">Assigned to</span> {assigneeControl(selected)}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs text-muted-foreground">Status</span> {statusControl(selected)}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={!!confirming} onOpenChange={(open) => { if (!open && !savingMeeting) setConfirming(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm consultation</DialogTitle>
            <DialogDescription>Choose the time agreed with {confirming?.name}. This reserves the time in the platform calendar. Contact the visitor directly to confirm the arrangements.</DialogDescription>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">Requested: {confirming?.preferredTime}</p>
          <Label htmlFor="consultation-time">Agreed time ({Intl.DateTimeFormat().resolvedOptions().timeZone})</Label>
          <Input id="consultation-time" type="datetime-local" value={meetingTime} onChange={(event) => setMeetingTime(event.target.value)} disabled={savingMeeting} />
          <DialogFooter>
            <Button variant="outline" disabled={savingMeeting} onClick={() => setConfirming(null)}>Cancel</Button>
            <Button disabled={!meetingTime || savingMeeting} onClick={() => void confirmMeeting()}>Confirm and reserve time</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

type Availability = {
  dayStart: string;
  dayEnd: string;
  slotDuration: number;
  bufferMinutes: number;
  workingDays: string;
  timezone: string;
  meetingLink?: string;
};

/**
 * Team-wide meeting settings: length, gap and the default meeting link apply to every member.
 * The hours here are only used for members who haven't set their own (and when nobody has).
 */
function AvailabilityCard() {
  const [form, setForm] = useState<Availability | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiFetch<Availability>(`${B2B_API}/availability`)
      .then(setForm)
      .catch((e) => toast.error(errorMessage(e)));
  }, []);

  if (!form) return null;

  const save = async () => {
    setSaving(true);
    try {
      setForm(await sendJson<Availability>(`${B2B_API}/availability`, "PUT", form));
      toast.success("Availability saved.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="border border-border/80 shadow-sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Clock className="h-4 w-4 text-[#b48c3c]" /> Meeting settings for everyone
        </CardTitle>
        <CardDescription>Apply to every member&apos;s meetings. Only you can change these.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="availability-length" className="text-xs">Meeting length (min)</Label>
            <Input id="availability-length" type="number" min={10} max={240} value={form.slotDuration} onChange={(e) => setForm({ ...form, slotDuration: Number(e.target.value) })} className="h-9 text-sm" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="availability-gap" className="text-xs">Gap between (min)</Label>
            <Input id="availability-gap" type="number" min={0} max={120} value={form.bufferMinutes} onChange={(e) => setForm({ ...form, bufferMinutes: Number(e.target.value) })} className="h-9 text-sm" />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="availability-meeting-link" className="text-xs">Meeting link (optional, goes in invites and reminders)</Label>
          <Input id="availability-meeting-link" type="url" value={form.meetingLink || ""} onChange={(e) => setForm({ ...form, meetingLink: e.target.value })} placeholder="https://" className="h-9 text-sm" />
        </div>
        <Button size="sm" className="bg-[#b48c3c] text-white hover:bg-[#b48c3c]/90" disabled={saving} onClick={save}>
          {saving && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />} Save
        </Button>
      </CardContent>
    </Card>
  );
}

/** Your own Google or Outlook calendar: meetings assigned to you go into it, and its busy times block open slots. */
function CalendarCard({ calendars, reload }: { calendars: Calendars | null; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  if (!calendars) return null;
  const { me, team, providers } = calendars;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast.error(errorMessage(e));
      setBusy(false);
    }
  };
  const connect = (provider: "GOOGLE" | "OUTLOOK") =>
    run(async () => {
      const { url } = await sendJson<{ url: string }>(`${CALENDAR_API}/connect`, "POST", { provider });
      window.location.href = url;
    });
  const disconnect = () =>
    run(async () => {
      await sendJson(CALENDAR_API, "DELETE");
      await reload();
      setBusy(false);
      toast.success("Calendar disconnected. Its AI4Home meetings were removed from it.");
    });
  const others = team.filter((p) => p.userId !== me?.userId);

  return (
    <Card className="border border-border/80 shadow-sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Calendar className="h-4 w-4 text-[#b48c3c]" /> Your calendar
        </CardTitle>
        <CardDescription>
          Connect your Google or Outlook calendar. Busy times there are kept out of the open times, and each new meeting goes to a free team member and into their calendar.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {me ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3">
            <div className="text-sm">
              <p>
                Connected to <span className="font-medium">{PROVIDER_NAMES[me.provider]}</span>
                {me.email ? <span className="text-muted-foreground"> · {me.email}</span> : null}
              </p>
              {me.error && <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">{me.error} Until then you aren&apos;t offered for new meetings.</p>}
            </div>
            <div className="flex gap-2">
              {me.error && (
                <Button size="sm" className="bg-[#b48c3c] text-white hover:bg-[#b48c3c]/90" disabled={busy} onClick={() => connect(me.provider)}>
                  Reconnect
                </Button>
              )}
              <Button variant="outline" size="sm" disabled={busy} onClick={disconnect}>
                {busy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />} Disconnect
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {(["GOOGLE", "OUTLOOK"] as const).map((provider) => (
              <Button key={provider} variant="outline" size="sm" disabled={busy || !providers[provider]} onClick={() => connect(provider)}>
                Connect {PROVIDER_NAMES[provider]}
              </Button>
            ))}
            {!providers.GOOGLE && !providers.OUTLOOK && (
              <p className="w-full text-xs text-muted-foreground">Calendar sign-in isn&apos;t set up on this portal yet (Google and Microsoft app keys).</p>
            )}
          </div>
        )}
        <div className="text-xs text-muted-foreground">
          {team.length === 0
            ? "No one has connected a calendar yet. Open times come from each member's own hours and the meetings already booked."
            : others.length
              ? `Also connected: ${others.map((p) => `${p.name || p.email || "Team member"} (${PROVIDER_NAMES[p.provider]}${p.error ? ", needs reconnecting" : ""})`).join(", ")}.`
              : "You're the only one connected, so new meetings go to you."}
        </div>
      </CardContent>
    </Card>
  );
}
