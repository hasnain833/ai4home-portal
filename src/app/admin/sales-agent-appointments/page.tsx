"use client";

import { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Calendar, CalendarCheck, CalendarDays, CalendarRange, CalendarSync, CircleCheck, Clock, Hourglass, Link2, List, Loader2, Settings2, Users } from "lucide-react";
import { Tabs } from "radix-ui";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { toast } from "sonner";
import { apiFetch, errorMessage } from "@/lib/api";
import { B2B_API, sendJson, titleCase } from "@/lib/b2b-store";
import { useAuth } from "@/contexts/AuthContext";
import { AVAILABILITY_API, MyAvailabilityCard, bookingUrl, type AvailabilityData } from "@/components/admin/appointments/MyAvailabilityCard";
import { Kpi, Panel, StatusPill, dangerText, pillButton, plainButton, primaryButton, tableHead } from "@/components/admin/companies/company-info";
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
  PENDING: "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-950/40 dark:text-amber-300",
  CONFIRMED: "bg-[#def4fa] text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]",
  COMPLETED: "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300",
  NO_SHOW: "bg-[#fdecea] text-[#b42318] dark:bg-rose-950/40 dark:text-rose-300",
  CANCELLED: "bg-[#eef3f6] text-[#3d5468] dark:bg-white/10 dark:text-slate-300",
};
const TAB_CLASS =
  "inline-flex h-11 shrink-0 items-center gap-2 border-b-2 border-transparent px-2.5 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#00b4d8] data-[state=active]:border-[#00b4d8] data-[state=active]:font-bold data-[state=active]:text-[#00729e] sm:px-3.5 dark:data-[state=active]:text-[#90e0ef]";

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
        <SelectTrigger size="sm" aria-label={`Assigned person for ${apt.name}`} className="h-9! w-full max-w-52 min-w-32 rounded-xl! bg-card text-[13px]"><SelectValue>{personName(apt.assignedUserId)}</SelectValue></SelectTrigger>
        <SelectContent align="start">
          <SelectItem value={UNASSIGNED}>Whole team</SelectItem>
          {team.map((p) => <SelectItem key={p.userId} value={p.userId}>{p.name || "Team member"}</SelectItem>)}
        </SelectContent>
      </Select>
    ) : (
      <span className="text-sm text-muted-foreground">{apt.source === "BOTPRESS" ? "—" : personName(apt.assignedUserId)}</span>
    );

  const statusControl = (apt: SalesAgentAppointment) =>
    apt.source !== "BOTPRESS" ? (
      <Select value={apt.status} onValueChange={(status) => setStatus(apt.id, status)}>
        <SelectTrigger size="sm" aria-label={`Appointment status for ${apt.name}`} className={`h-8! w-auto min-w-28 rounded-full! border-transparent pl-3 text-xs font-semibold dark:hover:opacity-90 ${STATUS_STYLES[apt.status] || ""}`}><SelectValue /></SelectTrigger>
        <SelectContent align="start">{CAMPAIGN_STATUSES.map((status) => <SelectItem key={status} value={status}>{titleCase(status)}</SelectItem>)}</SelectContent>
      </Select>
    ) : (
      <StatusPill tone="green">{titleCase(apt.status)}</StatusPill>
    );

  const sourceLabel = (apt: SalesAgentAppointment) =>
    apt.source === "BOTPRESS" ? "Botpress" : apt.source === "WEBSITE_SALES" ? "Website Sales" : apt.source === "BOOKING_PAGE" ? `${personName(apt.assignedUserId)}'s booking page` : apt.campaignName || "Campaign";
  const selected = appointments.find((a) => a.id === selectedId) || null;
  // Super Staff start on their own meetings; the Super Admin on everyone's.
  const defaultPerson = !user?.isSuperAdmin && team.some((p) => p.userId === user?.id) ? (user?.id as string) : EVERYONE;

  const now = new Date();
  const upcoming = appointments.filter((a) => a.status === "CONFIRMED" && a.startTime && new Date(a.startTime) >= now);
  const unassigned = upcoming.filter((a) => a.source !== "BOTPRESS" && !a.assignedUserId).length;
  // Counts for the cards only, in the viewer's own timezone (weeks start on Monday).
  const held = appointments.filter((a) => a.startTime && (a.status === "CONFIRMED" || a.status === "COMPLETED"));
  const between = (from: Date, to: Date) => (a: SalesAgentAppointment) => new Date(a.startTime as string) >= from && new Date(a.startTime as string) < to;
  const dayAt = (offset: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  const monday = -((now.getDay() + 6) % 7);
  const count = (value: number) => (loading ? "–" : value.toLocaleString());
  const whenLabel = (apt: SalesAgentAppointment) =>
    apt.startTime ? new Date(apt.startTime).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : apt.preferredTime;
  const bookedOn = (apt: SalesAgentAppointment) =>
    new Date(apt.createdAt).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  const whenCell = (apt: SalesAgentAppointment) => (
    <>
      <p className="font-semibold wrap-anywhere">{apt.startTime ? whenLabel(apt) : `Asked for: ${whenLabel(apt)}`}</p>
      {!apt.startTime && apt.status === "PENDING" && <p className="mt-0.5 text-[12.5px] text-muted-foreground">No time reserved yet</p>}
      {apt.notifications && (
        <p className="mt-0.5 text-[12.5px] text-muted-foreground" title={apt.notifications.lastError || undefined}>
          Email: {apt.notifications.adminSentAt && apt.notifications.visitorSentAt ? "sent to both" : "pending"} · SMS: {apt.notifications.adminSmsSentAt && apt.notifications.visitorSmsSentAt ? "sent to both" : "pending"}
          {apt.notifications.lastError ? " (retry queued)" : ""}
        </p>
      )}
    </>
  );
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
    <div className="space-y-[22px]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[26px] leading-tight font-bold tracking-tight sm:text-[32px]">Appointments</h1>
          <p className="mt-1 text-[15px] text-muted-foreground">Consultations booked by builders, and when your team is free.</p>
        </div>
        {myLink && (
          <Button variant="outline" className={plainButton} onClick={copyMyLink} title={myLink}>
            <Link2 className="h-4 w-4" /> Copy booking link
          </Button>
        )}
      </div>

      <Tabs.Root value={tab} onValueChange={setTab}>
        <Tabs.List aria-label="Appointments sections" className="no-scrollbar mb-[22px] flex gap-1 overflow-x-auto border-b border-border">
          <Tabs.Trigger value="meetings" className={TAB_CLASS}><Calendar className="h-[18px] w-[18px] max-[419px]:hidden" aria-hidden="true" /> Meetings</Tabs.Trigger>
          <Tabs.Trigger value="availability" className={TAB_CLASS}><Clock className="h-[18px] w-[18px] max-[419px]:hidden" aria-hidden="true" /> My availability</Tabs.Trigger>
          {user?.isSuperAdmin && <Tabs.Trigger value="team" className={TAB_CLASS}><Users className="h-[18px] w-[18px] max-[419px]:hidden" aria-hidden="true" /> Team hours</Tabs.Trigger>}
        </Tabs.List>

        <Tabs.Content value="availability" className="grid items-start gap-[22px] outline-none xl:grid-cols-2">
          {availability && user && (
            <MyAvailabilityCard
              key={availability.me?.slug ?? "new"}
              data={availability}
              myName={user.name || user.email || "Super Admin"}
              onSaved={loadAvailability}
            />
          )}
          <CalendarCard calendars={calendars} reload={loadCalendars} />
        </Tabs.Content>

        {user?.isSuperAdmin && (
          <Tabs.Content value="team" className="grid items-start gap-[22px] outline-none xl:grid-cols-2">
            <AvailabilityCard />
            {availability && <MembersAvailabilityList data={availability} myUserId={user.id} onSaved={loadAvailability} calendars={calendars?.team} />}
          </Tabs.Content>
        )}

        <Tabs.Content value="meetings" className="space-y-[22px] outline-none">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi icon={CalendarDays} label="Today" value={count(held.filter(between(dayAt(0), dayAt(1))).length)} hint={loading ? undefined : `${upcoming.length} upcoming in all`} />
            <Kpi icon={CalendarRange} label="This week" value={count(held.filter(between(dayAt(monday), dayAt(monday + 7))).length)} hint={loading ? undefined : `${unassigned} upcoming not assigned`} />
            <Kpi icon={Hourglass} tone="amber" label="To confirm" value={count(appointments.filter((a) => a.status === "PENDING").length)} hint="waiting for a time" />
            <Kpi
              icon={CircleCheck}
              tone="green"
              label={`Completed in ${now.toLocaleDateString("en-US", { month: "long" })}`}
              value={count(held.filter((a) => a.status === "COMPLETED").filter(between(new Date(now.getFullYear(), now.getMonth(), 1), new Date(now.getFullYear(), now.getMonth() + 1, 1))).length)}
            />
          </div>
          <Panel
            icon={CalendarCheck}
            title="Requests and appointments"
            hint="Each booking shows where it came from: a booking page, Website Sales, Botpress, or the campaign's name."
            aside={
              <div className="flex gap-0.5 rounded-xl bg-[#e3eff5] p-1 dark:bg-white/5">
                {(["list", "calendar"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={mode === m}
                    onClick={() => changeMode(m)}
                    className={`flex items-center gap-[7px] rounded-[9px] px-[13px] py-[7px] text-[13px] font-semibold capitalize transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00b4d8] ${
                      mode === m ? "bg-card text-[#00729e] shadow-[0_1px_3px_rgba(14,36,56,.15)] dark:bg-white/10 dark:text-[#90e0ef]" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {m === "list" ? <List className="h-[15px] w-[15px]" aria-hidden="true" /> : <Calendar className="h-[15px] w-[15px]" aria-hidden="true" />} {m}
                  </button>
                ))}
              </div>
            }
          >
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
              <div className="flex justify-center py-12">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : loadError && appointments.length === 0 ? (
              <ErrorState error={loadError} title="Appointments couldn't be loaded" onRetry={load} />
            ) : appointments.length === 0 ? (
              <EmptyState
                icon={Calendar}
                title="No appointments booked yet"
                description="Meetings that leads book through the sales agent or a campaign booking link show up here."
              />
            ) : (
              <>
                <table className="hidden w-full text-left text-sm xl:table">
                  <thead className={tableHead}>
                    <tr>
                      {["Name", "When", "Booked via", "Assigned to", "Status"].map((h) => (
                        <th key={h} scope="col" className="px-3 pb-2.5 font-semibold first:pl-0 last:pr-0">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {appointments.map((apt) => (
                      <tr key={apt.id} className="border-t">
                        <td className="py-[13px] pr-3">
                          <p className="font-semibold wrap-anywhere">{apt.name}</p>
                          <p className="mt-0.5 text-[12.5px] wrap-anywhere text-muted-foreground">{apt.email}</p>
                          <p className="text-[12.5px] text-muted-foreground">{apt.phone}</p>
                        </td>
                        <td className="px-3 py-[13px]">{whenCell(apt)}</td>
                        <td className="px-3 py-[13px]">
                          <p className="wrap-anywhere">{sourceLabel(apt)}</p>
                          <p className="mt-0.5 text-[12.5px] text-muted-foreground">Booked {bookedOn(apt)}</p>
                        </td>
                        <td className="px-3 py-[13px]">{assigneeControl(apt)}</td>
                        <td className="py-[13px] pl-3">{statusControl(apt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <ul className="divide-y divide-border xl:hidden">
                  {appointments.map((apt) => (
                    <li key={apt.id} className="space-y-3 py-4 text-sm first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
                        <div className="min-w-0 flex-1 basis-40">
                          <p className="font-semibold wrap-anywhere">{apt.name}</p>
                          <p className="mt-0.5 text-[12.5px] wrap-anywhere text-muted-foreground">
                            {apt.email}
                            {apt.phone ? ` · ${apt.phone}` : ""}
                          </p>
                        </div>
                        {statusControl(apt)}
                      </div>
                      <div>{whenCell(apt)}</div>
                      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                        <div className="min-w-0">
                          <p className="wrap-anywhere">{sourceLabel(apt)}</p>
                          <p className="mt-0.5 text-[12.5px] text-muted-foreground">Booked {bookedOn(apt)}</p>
                        </div>
                        {apt.source !== "BOTPRESS" && <div className="w-full sm:w-52">{assigneeControl(apt)}</div>}
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Panel>
        </Tabs.Content>
      </Tabs.Root>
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
              <p className="wrap-anywhere text-muted-foreground">
                {selected.email}
                {selected.phone ? ` · ${selected.phone}` : ""}
              </p>
              <p>Booked via <span className="font-medium">{sourceLabel(selected)}</span></p>
              <div className="flex items-center gap-3">
                <span className="w-20 shrink-0 text-xs font-semibold text-muted-foreground">Assigned to</span> {assigneeControl(selected)}
              </div>
              <div className="flex items-center gap-3">
                <span className="w-20 shrink-0 text-xs font-semibold text-muted-foreground">Status</span> {statusControl(selected)}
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
          <Label htmlFor="consultation-time" className="text-xs leading-normal font-semibold">Agreed time ({Intl.DateTimeFormat().resolvedOptions().timeZone})</Label>
          <Input id="consultation-time" className="h-10 rounded-xl" type="datetime-local" value={meetingTime} onChange={(event) => setMeetingTime(event.target.value)} disabled={savingMeeting} />
          <DialogFooter>
            <Button variant="outline" className={plainButton} disabled={savingMeeting} onClick={() => setConfirming(null)}>Cancel</Button>
            <Button className={primaryButton} disabled={!meetingTime || savingMeeting} onClick={() => void confirmMeeting()}>Confirm and reserve time</Button>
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
    <Panel
      icon={Settings2}
      title="Meeting settings for everyone"
      hint="Apply to every member's meetings. Only you can change these."
      aside={
        <Button className={primaryButton} disabled={saving} onClick={save}>
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="availability-length" className="text-xs font-semibold">Meeting length (min)</Label>
          <Input id="availability-length" type="number" min={10} max={240} value={form.slotDuration} onChange={(e) => setForm({ ...form, slotDuration: Number(e.target.value) })} className="h-10 rounded-xl" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="availability-gap" className="text-xs font-semibold">Gap between (min)</Label>
          <Input id="availability-gap" type="number" min={0} max={120} value={form.bufferMinutes} onChange={(e) => setForm({ ...form, bufferMinutes: Number(e.target.value) })} className="h-10 rounded-xl" />
        </div>
      </div>
      <div className="mt-4 space-y-1.5">
        <Label htmlFor="availability-meeting-link" className="text-xs leading-normal font-semibold">Meeting link (optional, goes in invites and reminders)</Label>
        <Input id="availability-meeting-link" type="url" value={form.meetingLink || ""} onChange={(e) => setForm({ ...form, meetingLink: e.target.value })} placeholder="https://" className="h-10 rounded-xl" />
      </div>
    </Panel>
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
    <Panel
      icon={CalendarSync}
      title="Your calendar"
      hint="Connect your Google or Outlook calendar. Busy times there are kept out of the open times, and each new meeting goes to a free team member and into their calendar."
      aside={me && (me.error ? <StatusPill tone="amber">Needs reconnecting</StatusPill> : <StatusPill tone="green">Connected</StatusPill>)}
    >
      {me ? (
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1 basis-44">
            <p className="text-sm font-semibold">{PROVIDER_NAMES[me.provider]}</p>
            {me.email && <p className="mt-0.5 text-[12.5px] wrap-anywhere text-muted-foreground">{me.email}</p>}
            {me.error && <p className="mt-1 text-[12.5px] wrap-anywhere text-[#a15c07] dark:text-amber-300">{me.error} Until then you aren&apos;t offered for new meetings.</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {me.error && (
              <Button variant="outline" className={pillButton} disabled={busy} onClick={() => connect(me.provider)}>
                Reconnect
              </Button>
            )}
            <Button variant="outline" className={`${pillButton} ${dangerText}`} disabled={busy} onClick={disconnect}>
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Disconnect
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {(["GOOGLE", "OUTLOOK"] as const).map((provider) => (
            <Button key={provider} variant="outline" className={plainButton} disabled={busy || !providers[provider]} onClick={() => connect(provider)}>
              Connect {PROVIDER_NAMES[provider]}
            </Button>
          ))}
          {!providers.GOOGLE && !providers.OUTLOOK && (
            <p className="w-full text-[12.5px] text-muted-foreground">Calendar sign-in isn&apos;t set up on this portal yet (Google and Microsoft app keys).</p>
          )}
        </div>
      )}
      <p className="mt-4 border-t pt-3.5 text-[12.5px] wrap-anywhere text-muted-foreground">
        {team.length === 0
          ? "No one has connected a calendar yet. Open times come from each member's own hours and the meetings already booked."
          : others.length
            ? `Also connected: ${others.map((p) => `${p.name || p.email || "Team member"} (${PROVIDER_NAMES[p.provider]}${p.error ? ", needs reconnecting" : ""})`).join(", ")}.`
            : "You're the only one connected, so new meetings go to you."}
      </p>
    </Panel>
  );
}
