"use client";

import { useState, useEffect, useCallback } from "react";
import { useConfirm } from "@/components/ui/confirm-dialog";
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Clock,
  Save,
  RefreshCw,
  Video,
  Phone,
  CalendarCheck,
  CalendarDays,
  CalendarClock,
  CircleCheck,
  CircleX,
  SlidersHorizontal,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { useUnsavedChanges } from "@/lib/use-unsaved-changes";

const TIMEZONES = [
  { value: "America/New_York", label: "Eastern Time (ET)" },
  { value: "America/Chicago", label: "Central Time (CT)" },
  { value: "America/Denver", label: "Mountain Time (MT)" },
  { value: "America/Phoenix", label: "Arizona (MST)" },
  { value: "America/Los_Angeles", label: "Pacific Time (PT)" },
];

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const APPOINTMENT_MODES = [
  { value: "AI", label: "AI conversational agent" },
  { value: "SIMPLE", label: "Send booking link only" },
  { value: "OFF", label: "Off (no auto-scheduling)" },
];

// Design (Sales Hub 08). Display only.
const designCard =
  "rounded-[20px] border bg-card shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]";
const iconTile =
  "flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]";
const pillBase = "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-[3px] text-[11.5px] font-semibold whitespace-nowrap";
const TONE = {
  info: "bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]",
  ok: "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300",
  warn: "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-950/40 dark:text-amber-300",
  bad: "bg-[#fdecea] text-[#b42318] dark:bg-red-950/40 dark:text-red-300",
  mute: "bg-[#eef3f6] text-[#3d5468] dark:bg-muted dark:text-muted-foreground",
};
const statusTone = (status: string) =>
  status === "CONFIRMED" ? TONE.ok : status === "CANCELLED" ? TONE.bad : status === "COMPLETED" ? TONE.mute : TONE.info;
const th = "px-3 pt-4 pb-2.5 text-[10.5px] font-semibold tracking-[0.1em] whitespace-nowrap text-[#7890a3] uppercase";
const fieldLabel = "text-xs font-semibold text-[#7890a3]";
const fieldInput = "h-11 rounded-xl";
const tabBtn = (on: boolean) =>
  `inline-flex items-center gap-1.5 rounded-[10px] px-3.5 py-2 text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#00b4d8] ${
    on ? "bg-card text-foreground shadow-[0_1px_3px_rgba(14,36,56,.12)]" : "text-[#3d5468] hover:text-foreground dark:text-muted-foreground"
  }`;

type Slot = { iso: string; label: string };
type Appointment = {
  id: string;
  leadId: string;
  title: string;
  time: string;
  status: string;
  locationType?: string;
  agentId?: string;
  lead?: { firstName?: string; lastName?: string; email?: string };
  agent?: { name?: string; email?: string };
};

function formatSlotTime(iso: string, tz: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleTimeString();
  }
}

function formatSlotDay(iso: string, tz: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      weekday: "short",
      month: "short",
      day: "numeric",
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toDateString();
  }
}

function groupSlotsByDay(
  slots: Slot[],
  tz = "America/New_York",
): [string, Slot[]][] {
  const map = new Map<string, Slot[]>();
  for (const slot of slots) {
    const day = formatSlotDay(slot.iso, tz);
    if (!map.has(day)) map.set(day, []);
    map.get(day)!.push(slot);
  }
  return [...map.entries()];
}

export default function AppointmentsPage() {
  const [activeTab, setActiveTab] = useState<"list" | "settings">("list");

  const [settings, setSettings] = useState({
    dayStart: "09:00",
    dayEnd: "17:00",
    bufferMinutes: "15",
    slotDuration: "30",
    workingDays: ["Mon", "Tue", "Wed", "Thu", "Fri"],
    timezone: "America/New_York",
    appointmentMode: "AI",
  });
  const [savedSettings, setSavedSettings] = useState<typeof settings | null>(null);
  const [canEdit, setCanEdit] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [slotPreview, setSlotPreview] = useState<{
    loading: boolean;
    slots: Slot[];
  }>({
    loading: true,
    slots: [],
  });

  const fetchSlotPreview = useCallback(async () => {
    setSlotPreview((s) => ({ ...s, loading: true }));
    try {
      const data = await api.get<{ slots?: Slot[] }>("/api/sales/scheduling/slots?days=14&limit=60");
      setSlotPreview({ loading: false, slots: data?.slots || [] });
    } catch {
      setSlotPreview({ loading: false, slots: [] });
    }
  }, []);

  const [appointments, setAppointments] = useState<Appointment[]>([]);
  // "My appointments": staff start on the ones booked with them; admins start on everyone's.
  const { user } = useAuth();
  const [agentChoice, setAgentChoice] = useState("default");
  const agentFilter = agentChoice === "default" ? (user?.role === "staff" ? "me" : "all") : agentChoice;
  const shownAppointments = agentFilter === "me" ? appointments.filter((a) => a.agentId === user?.id) : appointments;
  const [loadingAppts, setLoadingAppts] = useState(true);

  // Summary cards: counted from the list already loaded above (no extra request).
  const apptStats = (() => {
    const now = new Date();
    const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
    const weekEnd = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 7);
    const active = shownAppointments.filter((a) => a.status !== "CANCELLED");
    return {
      week: active.filter((a) => { const t = new Date(a.time); return t >= weekStart && t < weekEnd; }).length,
      confirmed: shownAppointments.filter((a) => a.status === "CONFIRMED").length,
      upcoming: active.filter((a) => new Date(a.time) >= now).length,
      cancelled: shownAppointments.filter((a) => a.status === "CANCELLED").length,
    };
  })();

  const [reschedule, setReschedule] = useState<{
    open: boolean;
    appt: Appointment | null;
    slots: Slot[];
    selected: string;
    loading: boolean;
  }>({ open: false, appt: null, slots: [], selected: "", loading: false });

  // ─── Loaders ────────────────────────────────────────────────────────────────

  const loadSettings = useCallback(async () => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await api.get<any>("/api/sales/scheduling/settings");
      const s = data.setting || {};
      const loaded = {
        dayStart: s.dayStart || "09:00",
        dayEnd: s.dayEnd || "17:00",
        bufferMinutes: String(s.bufferMinutes ?? 15),
        slotDuration: String(s.slotDuration ?? 30),
        workingDays: (s.workingDays || "Mon,Tue,Wed,Thu,Fri")
          .split(",")
          .map((d: string) => d.trim()),
        timezone: s.timezone || "America/New_York",
        appointmentMode: data.appointmentMode || "AI",
      };
      setSettings(loaded);
      setSavedSettings(loaded);
      setCanEdit(data.canEditAvailability !== false);
    } catch {
      /* ignore */
    }
  }, []);

  const loadAppointments = useCallback(async () => {
    setLoadingAppts(true);
    try {
      setAppointments(await api.get<Appointment[]>("/api/sales/appointments"));
    } catch {
      /* ignore */
    } finally {
      setLoadingAppts(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load data on mount/change
    loadSettings();
    loadAppointments();
    fetchSlotPreview();
    // Allow direct links to open the settings tab.
    const params = new URLSearchParams(window.location.search);
    if (params.get("tab") === "settings") setActiveTab("settings");
  // eslint-disable-next-line react-hooks/exhaustive-deps -- initial load; the URL tab is read once
  }, [loadSettings, loadAppointments]);

  // ─── Actions ──────────────────────────────────────────────────────────────────

  const toggleDay = (day: string) =>
    setSettings((s) => ({
      ...s,
      workingDays: s.workingDays.includes(day)
        ? s.workingDays.filter((d) => d !== day)
        : [...s.workingDays, day],
    }));

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    void persistSettings();
  };

  const persistSettings = async () => {
    setSavingSettings(true);
    try {
      await api.put("/api/sales/scheduling/settings", {
        dayStart: settings.dayStart,
        dayEnd: settings.dayEnd,
        bufferMinutes: Number(settings.bufferMinutes),
        slotDuration: Number(settings.slotDuration),
        workingDays: DAYS.filter((d) =>
          settings.workingDays.includes(d),
        ).join(","),
        timezone: settings.timezone,
        appointmentMode: settings.appointmentMode,
      });
      toast.success("Availability settings saved");
      setSavedSettings(settings);
      // Reflect the new rules in the preview immediately.
      fetchSlotPreview();
      return true;
    } catch (err) {
      toast.error(errorMessage(err));
      return false;
    } finally {
      setSavingSettings(false);
    }
  };

  // Working days can be ticked in any order; compare them as a set.
  const norm = (s: typeof settings) => JSON.stringify({ ...s, workingDays: [...s.workingDays].sort() });
  const { dialog: unsavedDialog } = useUnsavedChanges({
    dirty: canEdit && !!savedSettings && norm(settings) !== norm(savedSettings),
    itemName: "your availability settings",
    onSave: persistSettings,
  });

  const openReschedule = async (appt: Appointment) => {
    setReschedule({ open: true, appt, slots: [], selected: "", loading: true });
    try {
      const data = await api.get<{ slots?: Slot[] }>(`/api/sales/scheduling/slots?leadId=${appt.leadId}&limit=24`);
      setReschedule((r) => ({ ...r, slots: data?.slots || [], loading: false }));
    } catch {
      setReschedule((r) => ({ ...r, loading: false }));
    }
  };

  const doReschedule = async () => {
    if (!reschedule.appt || !reschedule.selected) return;
    try {
      await api.post("/api/sales/scheduling/reschedule", {
        appointmentId: reschedule.appt.id,
        startTime: reschedule.selected,
      });
      toast.success("Appointment rescheduled");
      setReschedule({
        open: false,
        appt: null,
        slots: [],
        selected: "",
        loading: false,
      });
      loadAppointments();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const confirm = useConfirm();

  const doCancel = async (appt: Appointment) => {
    if (
      !(await confirm({
        title: "Cancel appointment?",
        description: `Cancel "${appt.title}" with ${appt.lead?.firstName || "this lead"}?`,
        confirmText: "Cancel appointment",
        cancelText: "Keep it",
      }))
    )
      return;
    try {
      await api.post("/api/sales/scheduling/cancel", { appointmentId: appt.id });
      toast.success("Appointment cancelled");
      loadAppointments();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const fmt = (iso: string) =>
    new Date(iso).toLocaleString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });

  // ─── Render ───────────────────────────────────────────────────────────────────

  return (
    <ProtectedRoute allowedRoles={["admin", "staff"]}>
      <PortalLayout workspace="sales">
        {unsavedDialog}
        <div className="mx-auto max-w-7xl space-y-[22px]">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-[28px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">
                Appointment Scheduling
              </h1>
              <p className="mt-1.5 max-w-160 text-[15px] text-[#3d5468] dark:text-muted-foreground">
                Booked visits, and the hours buyers can book with your team.
              </p>
            </div>
            <div className="inline-flex flex-wrap gap-1 rounded-[14px] bg-[#e4eef3] p-1 dark:bg-muted">
              <button type="button" onClick={() => setActiveTab("list")} aria-pressed={activeTab === "list"} className={tabBtn(activeTab === "list")}>
                <CalendarCheck className="h-[15px] w-[15px]" /> Booked Slots
              </button>
              <button type="button" data-tour="availability" onClick={() => setActiveTab("settings")} aria-pressed={activeTab === "settings"} className={tabBtn(activeTab === "settings")}>
                <SlidersHorizontal className="h-[15px] w-[15px]" /> Availability Settings
              </button>
            </div>
          </div>

          {activeTab === "list" ? (
            <>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-[22px]">
              {([
                ["This week", apptStats.week, CalendarDays, TONE.info],
                ["Confirmed", apptStats.confirmed, CircleCheck, TONE.ok],
                ["Upcoming", apptStats.upcoming, Clock, TONE.warn],
                ["Cancelled", apptStats.cancelled, CircleX, TONE.bad],
              ] as const).map(([label, value, Icon, tone]) => (
                <div key={label} className={`${designCard} flex items-center gap-3 p-4 md:p-5`}>
                  <span className={`flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl ${tone}`}>
                    <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs text-[#7890a3]">{label}</p>
                    <p className="text-2xl leading-tight font-bold text-foreground tabular-nums">{loadingAppts ? "—" : value}</p>
                  </div>
                </div>
              ))}
            </div>
            <section className={`${designCard} overflow-hidden`}>
              <div className="flex flex-wrap items-center gap-3 px-5 pt-[18px] pb-1.5 md:px-[22px]">
                <div className="flex min-w-[60%] flex-1 items-start gap-3">
                  <span className={iconTile}><CalendarClock className="h-[18px] w-[18px]" aria-hidden="true" /></span>
                  <div className="min-w-0">
                    <h2 className="text-lg leading-tight font-bold tracking-tight text-foreground">Scheduled Visits</h2>
                    <p className="mt-0.5 text-[13px] text-[#7890a3]">Upcoming and recent appointments.</p>
                  </div>
                </div>
                <div className="inline-flex gap-1 rounded-[14px] bg-[#e4eef3] p-1 dark:bg-muted" role="group" aria-label="Whose appointments">
                  <button type="button" onClick={() => setAgentChoice("me")} aria-pressed={agentFilter === "me"} className={tabBtn(agentFilter === "me")}>My appointments</button>
                  <button type="button" onClick={() => setAgentChoice("all")} aria-pressed={agentFilter === "all"} className={tabBtn(agentFilter === "all")}>Everyone&apos;s</button>
                </div>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Refresh"
                  onClick={loadAppointments}
                  className="h-10 w-10 rounded-xl">
                  <RefreshCw className="h-4 w-4" />
                </Button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-215 text-left text-sm">
                  <thead>
                    <tr>
                      <th className={`${th} pl-5 md:pl-[22px]`}>Lead Name</th>
                      <th className={th}>Visit Type</th>
                      <th className={th}>Time Slot</th>
                      <th className={th}>Status</th>
                      <th className={th}>Assigned Agent</th>
                      <th className={`${th} pr-5 text-right md:pr-[22px]`}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loadingAppts ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="border-t py-10 text-center text-xs text-[#7890a3]">
                          Loading appointments…
                        </td>
                      </tr>
                    ) : shownAppointments.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="border-t py-10 text-center text-xs text-[#7890a3]">
                          {agentFilter === "me" && appointments.length > 0
                            ? "No appointments are booked with you."
                            : "No appointments booked yet."}
                        </td>
                      </tr>
                    ) : (
                      shownAppointments.map((appt) => (
                        <tr
                          key={appt.id}
                          className="border-t transition-colors hover:bg-[#f7fbfd] dark:hover:bg-muted/30">
                          <td className="py-3 pr-3 pl-5 md:pl-[22px]">
                            <p className="font-bold text-foreground">
                              {appt.lead?.firstName} {appt.lead?.lastName}
                            </p>
                            <p className="mt-0.5 text-[11.5px] text-[#7890a3]">
                              {appt.lead?.email}
                            </p>
                          </td>
                          <td className="px-3 py-3 text-[#3d5468] dark:text-muted-foreground">
                            <div className="flex items-center gap-1.5">
                              {appt.locationType === "VIRTUAL" && (
                                <Video className="h-3.5 w-3.5 text-[#7890a3]" />
                              )}
                              {appt.locationType === "PHONE" && (
                                <Phone className="h-3.5 w-3.5 text-slate-400" />
                              )}
                              {appt.title}
                            </div>
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-[#3d5468] tabular-nums dark:text-muted-foreground">
                            <span className="flex items-center gap-1.5">
                              <Clock className="h-3.5 w-3.5 text-[#7890a3]" />
                              {fmt(appt.time)}
                            </span>
                          </td>
                          <td className="px-3 py-3">
                            <span className={`${pillBase} ${statusTone(appt.status)}`}>
                              {appt.status}
                            </span>
                          </td>
                          <td className="px-3 py-3 text-[#3d5468] dark:text-muted-foreground">
                            {appt.agent?.name || "—"}
                          </td>
                          <td className="py-3 pr-5 pl-3 text-right whitespace-nowrap md:pr-[22px]">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => openReschedule(appt)}
                              className="h-7 rounded-full px-3 text-xs font-semibold text-[#00729e] dark:text-[#90e0ef]">
                              Reschedule
                            </Button>{" "}
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => doCancel(appt)}
                              className="h-7 rounded-full px-3 text-xs font-semibold text-[#b42318] hover:bg-[#fdecea] hover:text-[#b42318]">
                              Cancel
                            </Button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
            </>
          ) : (
            <div className="grid grid-cols-1 items-start gap-[22px] lg:grid-cols-2">
              {!canEdit ? (
                <section className={`${designCard} p-5 md:p-[22px]`}>
                  <div className="mb-4 flex items-start gap-3">
                    <span className={iconTile}><Clock className="h-[18px] w-[18px]" aria-hidden="true" /></span>
                    <div className="min-w-0">
                      <h2 className="text-lg leading-tight font-bold tracking-tight text-foreground">Booking Window</h2>
                      <p className="mt-0.5 text-[13px] text-[#7890a3]">
                        Set by your builder&apos;s admin. Your slots are
                        offered inside this window, minus anything already on your
                        calendar.
                      </p>
                    </div>
                  </div>
                  <div>
                    <dl className="space-y-3 text-[13px]">
                      {[
                        ["Hours", `${settings.dayStart} – ${settings.dayEnd}`],
                        [
                          "Working days",
                          settings.workingDays.join(", ") || "—",
                        ],
                        ["Slot length", `${settings.slotDuration} min`],
                        [
                          "Buffer between slots",
                          `${settings.bufferMinutes} min`,
                        ],
                        ["Time zone", settings.timezone],
                      ].map(([label, value]) => (
                        <div
                          key={label}
                          className="flex items-center justify-between gap-4 border-b pb-2 last:border-0">
                          <dt className="text-[#7890a3]">{label}</dt>
                          <dd className="text-right font-semibold text-foreground">{value}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                </section>
              ) : (
                <section className={`${designCard} p-5 md:p-[22px]`}>
                  <div className="mb-4 flex items-start gap-3">
                    <span className={iconTile}><Clock className="h-[18px] w-[18px]" aria-hidden="true" /></span>
                    <div className="min-w-0">
                      <h2 className="text-lg leading-tight font-bold tracking-tight text-foreground">Booking Window</h2>
                      <p className="mt-0.5 text-[13px] text-[#7890a3]">
                        Work hours and time zone. Used by the AI agent and the public booking page to offer slots.
                      </p>
                    </div>
                  </div>
                  <div>
                    <form onSubmit={handleSaveSettings} className="space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <Label htmlFor="startTime" className={fieldLabel}>
                            Day Starts At
                          </Label>
                          <Input
                            id="startTime" className={fieldInput}
                            type="time"
                            value={settings.dayStart}
                            onChange={(e) =>
                              setSettings((s) => ({
                                ...s,
                                dayStart: e.target.value,
                              }))
                            }
                            required
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="endTime" className={fieldLabel}>
                            Day Ends At
                          </Label>
                          <Input
                            id="endTime" className={fieldInput}
                            type="time"
                            value={settings.dayEnd}
                            onChange={(e) =>
                              setSettings((s) => ({
                                ...s,
                                dayEnd: e.target.value,
                              }))
                            }
                            required
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <Label htmlFor="buffer" className={fieldLabel}>
                            Buffer Time (Minutes)
                          </Label>
                          <Input
                            id="buffer" className={fieldInput}
                            type="number"
                            min={0}
                            value={settings.bufferMinutes}
                            onChange={(e) =>
                              setSettings((s) => ({
                                ...s,
                                bufferMinutes: e.target.value,
                              }))
                            }
                            required
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="duration" className={fieldLabel}>
                            Slot Length (Minutes)
                          </Label>
                          <Input
                            id="duration" className={fieldInput}
                            type="number"
                            min={5}
                            step={5}
                            value={settings.slotDuration}
                            onChange={(e) =>
                              setSettings((s) => ({
                                ...s,
                                slotDuration: e.target.value,
                              }))
                            }
                            required
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <Label className={fieldLabel}>TimeZone</Label>
                        <Select
                          value={settings.timezone}
                          onValueChange={(val) =>
                            setSettings((s) => ({ ...s, timezone: val }))
                          }>
                          <SelectTrigger className="h-11 w-full rounded-xl">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {TIMEZONES.map((tz) => (
                              <SelectItem key={tz.value} value={tz.value}>
                                {tz.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-1.5">
                        <Label className={fieldLabel}>Working Days</Label>
                        <div className="flex flex-wrap gap-2">
                          {DAYS.map((day) => (
                            <button
                              key={day}
                              type="button"
                              onClick={() => toggleDay(day)}
                              aria-pressed={settings.workingDays.includes(day)}
                              className={`rounded-full border px-3.5 py-[7px] text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-[#00b4d8] ${
                                settings.workingDays.includes(day)
                                  ? "border-[#0e2438] bg-[#0e2438] text-white dark:border-[#00b4d8] dark:bg-[#00b4d8]/20 dark:text-[#90e0ef]"
                                  : "bg-card text-[#3d5468] dark:text-muted-foreground"
                              }`}>
                              {day}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <Label className={fieldLabel}>
                          When a lead replies, the agent should…
                        </Label>
                        <Select
                          value={settings.appointmentMode}
                          onValueChange={(val) =>
                            setSettings((s) => ({ ...s, appointmentMode: val }))
                          }>
                          <SelectTrigger className="h-11 w-full rounded-xl">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {APPOINTMENT_MODES.map((m) => (
                              <SelectItem key={m.value} value={m.value}>
                                {m.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      {settings.appointmentMode === "AI" && (
                        <p className="rounded-[14px] bg-[#00b4d8]/10 px-3.5 py-3 text-[13px] text-[#005f84] dark:text-[#90e0ef]">
                          The agent keeps the conversation going for as long as it
                          is useful. It hands over to a team member when someone
                          asks to speak to a person, or raises a complaint or
                          anything legal.
                        </p>
                      )}

                      <div className="flex justify-end pt-1">
                      <Button
                        type="submit"
                        disabled={savingSettings}
                        className="h-10 gap-2 rounded-xl border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] px-4 text-[13.5px] font-semibold text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95">
                        <Save className="h-4 w-4" />{" "}
                        {savingSettings
                          ? "Saving…"
                          : "Save Availability Settings"}
                      </Button>
                      </div>
                    </form>
                  </div>
                </section>
              )}

              <section className={`${designCard} p-5 md:p-[22px]`}>
                <div className="mb-4">
                  <div className="flex items-start gap-3">
                    <span className={iconTile}><CalendarCheck className="h-[18px] w-[18px]" aria-hidden="true" /></span>
                    <div className="min-w-0 flex-1">
                      <h2 className="text-lg leading-tight font-bold tracking-tight text-foreground">Available Slots</h2>
                      <p className="mt-0.5 text-[13px] text-[#7890a3]">
                        Next 14 days, with existing appointments already removed.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={fetchSlotPreview}
                      disabled={slotPreview.loading}
                      className="h-9 shrink-0 gap-1.5 rounded-xl text-xs font-semibold">
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${slotPreview.loading ? "animate-spin" : ""}`}
                      />
                      Refresh
                    </Button>
                  </div>
                </div>
                <div>
                  {slotPreview.loading ? (
                    <p className="text-sm text-muted-foreground py-10 text-center animate-pulse">
                      Calculating slots…
                    </p>
                  ) : slotPreview.slots.length === 0 ? (
                    <div className="rounded-[14px] border border-dashed px-4 py-10 text-center">
                      <Clock className="mx-auto h-8 w-8 text-[#00b4d8]" />
                      <p className="text-sm font-semibold mt-3">
                        No slots available
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">
                        Save your work hours and working days — if they are
                        already set, every slot in the next 14 days is booked
                        out.
                      </p>
                    </div>
                  ) : (
                    <>
                      <p className="mb-3 text-xs text-[#7890a3]">
                        <span className="font-semibold text-foreground">
                          {slotPreview.slots.length}
                        </span>{" "}
                        slot{slotPreview.slots.length === 1 ? "" : "s"} open ·{" "}
                        {settings.slotDuration} min each
                      </p>
                      <div className="max-h-96 overflow-y-auto space-y-4 pr-1">
                        {groupSlotsByDay(
                          slotPreview.slots,
                          settings.timezone,
                        ).map(([day, slots]) => (
                          <div key={day}>
                            <p className="sticky top-0 mb-1.5 bg-card py-1 text-[10.5px] font-semibold tracking-[0.1em] text-[#7890a3] uppercase">
                              {day}
                            </p>
                            <div className="grid grid-cols-3 gap-1.5">
                              {slots.map((slot) => (
                                <span
                                  key={slot.iso}
                                  className="rounded-[10px] bg-[#00b4d8]/10 px-2 py-1.5 text-center text-xs font-semibold text-[#00729e] tabular-nums dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                                  {formatSlotTime(slot.iso, settings.timezone)}
                                </span>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              </section>
            </div>
          )}
        </div>

        {/* Reschedule dialog */}
        <Dialog
          open={reschedule.open}
          onOpenChange={(open) => setReschedule((r) => ({ ...r, open }))}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Reschedule appointment</DialogTitle>
              <DialogDescription>
                Pick a new available slot for {reschedule.appt?.lead?.firstName}{" "}
                {reschedule.appt?.lead?.lastName}.
              </DialogDescription>
            </DialogHeader>
            {reschedule.loading ? (
              <p className="text-sm text-slate-400 py-6 text-center">
                Loading available slots…
              </p>
            ) : reschedule.slots.length === 0 ? (
              <p className="text-sm text-slate-400 py-6 text-center">
                No available slots. Check your availability settings.
              </p>
            ) : (
              <div className="max-h-72 overflow-y-auto grid grid-cols-2 gap-2 py-2">
                {reschedule.slots.map((slot) => (
                  <button
                    key={slot.iso}
                    type="button"
                    onClick={() =>
                      setReschedule((r) => ({ ...r, selected: slot.iso }))
                    }
                    className={`rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors ${
                      reschedule.selected === slot.iso
                        ? "border-[#00729e] bg-[#00729e] text-white"
                        : "hover:border-[#00b4d8] hover:bg-[#00b4d8]/5"
                    }`}>
                    {slot.label}
                  </button>
                ))}
              </div>
            )}
            <DialogFooter>
              <Button
                variant="ghost"
                onClick={() =>
                  setReschedule({
                    open: false,
                    appt: null,
                    slots: [],
                    selected: "",
                    loading: false,
                  })
                }>
                Cancel
              </Button>
              <Button
                onClick={doReschedule}
                disabled={!reschedule.selected}
                className="rounded-xl border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] font-semibold text-white hover:opacity-95">
                Confirm reschedule
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </PortalLayout>
    </ProtectedRoute>
  );
}
