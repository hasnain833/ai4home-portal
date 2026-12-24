"use client";

import { useState, useEffect, useCallback } from "react";
import { useConfirm } from "@/components/ui/confirm-dialog";
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
  CalendarCheck,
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
        <div className="space-y-6 max-w-7xl mx-auto">
          <div className="flex justify-between items-center">
            <div>
              <h1 className="text-2xl md:text-3xl font-bold bg-linear-to-r from-primary to-primary/60 bg-clip-text text-transparent dark:from-[#b48c3c] dark:to-[#d4af6c]">
                Appointment Scheduling
              </h1>
              <p className="text-muted-foreground text-sm mt-1">
                Manage virtual and on-site model home visits, and coordinate
                agent hours.
              </p>
            </div>
            <div className="flex bg-slate-100 dark:bg-slate-900 p-1 rounded-xl">
              <Button
                variant={activeTab === "list" ? "default" : "ghost"}
                size="sm"
                onClick={() => setActiveTab("list")}
                className="h-8 text-xs font-semibold rounded-lg">
                Booked Slots
              </Button>
              <Button
                variant={activeTab === "settings" ? "default" : "ghost"}
                size="sm"
                data-tour="availability"
                onClick={() => setActiveTab("settings")}
                className="h-8 text-xs font-semibold rounded-lg">
                Availability Settings
              </Button>
            </div>
          </div>

          {activeTab === "list" ? (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-sm font-bold">
                  Scheduled Visits
                </CardTitle>
                <div className="flex items-center gap-2">
                  <Select value={agentFilter} onValueChange={setAgentChoice}>
                    <SelectTrigger className="h-7 w-44 text-xs" aria-label="Whose appointments">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="me">My appointments</SelectItem>
                      <SelectItem value="all">Everyone&apos;s appointments</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={loadAppointments}
                    className="h-7 text-xs gap-1">
                    <RefreshCw className="h-3.5 w-3.5" /> Refresh
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="p-0 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-900 border-b text-xs font-semibold text-slate-400">
                      <th className="py-3 px-6">Lead Name</th>
                      <th className="py-3 px-4">Visit Type</th>
                      <th className="py-3 px-4">Time Slot</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Assigned Agent</th>
                      <th className="py-3 px-6 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loadingAppts ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="py-10 text-center text-slate-400 text-xs">
                          Loading appointments…
                        </td>
                      </tr>
                    ) : shownAppointments.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="py-10 text-center text-slate-400 text-xs">
                          {agentFilter === "me" && appointments.length > 0
                            ? "No appointments are booked with you."
                            : "No appointments booked yet."}
                        </td>
                      </tr>
                    ) : (
                      shownAppointments.map((appt) => (
                        <tr
                          key={appt.id}
                          className="border-b dark:border-slate-800 hover:bg-slate-50/20 dark:hover:bg-slate-900/10 transition">
                          <td className="py-3.5 px-6 font-semibold">
                            <div>
                              <p>
                                {appt.lead?.firstName} {appt.lead?.lastName}
                              </p>
                              <p className="text-[10px] text-slate-400 font-normal mt-0.5">
                                {appt.lead?.email}
                              </p>
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-xs font-medium">
                            <div className="flex items-center gap-1.5">
                              {appt.locationType === "VIRTUAL" && (
                                <Video className="h-3.5 w-3.5 text-slate-400" />
                              )}
                              {appt.title}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-xs">
                            <span className="flex items-center gap-1">
                              <Clock className="h-3.5 w-3.5 text-slate-400" />{" "}
                              {fmt(appt.time)}
                            </span>
                          </td>
                          <td className="py-3.5 px-4">
                            <Badge
                              className={
                                appt.status === "CONFIRMED"
                                  ? "bg-green-50 text-green-700 border-green-200/50 dark:bg-green-950/20 dark:text-green-400"
                                  : "bg-yellow-50 text-yellow-700 dark:bg-yellow-950 dark:text-yellow-300"
                              }>
                              {appt.status}
                            </Badge>
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-500">
                            {appt.agent?.name || "—"}
                          </td>
                          <td className="py-3.5 px-6 text-right whitespace-nowrap">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openReschedule(appt)}
                              className="text-xs">
                              Reschedule
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => doCancel(appt)}
                              className="text-red-500 hover:bg-red-50 text-xs">
                              Cancel
                            </Button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              {!canEdit ? (
                <Card className="border border-border/80 shadow-xs">
                  <CardHeader className="border-b">
                    <CardTitle className="text-sm font-bold">
                      Booking Window
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Set by your builder&apos;s admin. Your slots below are
                      offered inside this window, minus anything already on your
                      calendar.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-6">
                    <dl className="space-y-3 text-xs">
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
                          className="flex items-center justify-between gap-4 border-b border-border/60 pb-2 last:border-0">
                          <dt className="text-muted-foreground">{label}</dt>
                          <dd className="font-semibold text-right">{value}</dd>
                        </div>
                      ))}
                    </dl>
                  </CardContent>
                </Card>
              ) : (
                <Card className="border border-border/80 shadow-xs">
                  <CardHeader className="border-b">
                    <CardTitle className="text-sm font-bold">
                      Define Work Hours & Time Zones
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Used by the AI conversational agent and the public booking
                      page to offer slots.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-6">
                    <form onSubmit={handleSaveSettings} className="space-y-4">
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <Label htmlFor="startTime" className="font-semibold">
                            Day Starts At
                          </Label>
                          <Input
                            id="startTime"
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
                          <Label htmlFor="endTime" className="font-semibold">
                            Day Ends At
                          </Label>
                          <Input
                            id="endTime"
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

                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <Label htmlFor="buffer" className="font-semibold">
                            Buffer Time (Minutes)
                          </Label>
                          <Input
                            id="buffer"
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
                          <Label htmlFor="duration" className="font-semibold">
                            Slot Length (Minutes)
                          </Label>
                          <Input
                            id="duration"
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
                        <Label className="font-semibold">TimeZone</Label>
                        <Select
                          value={settings.timezone}
                          onValueChange={(val) =>
                            setSettings((s) => ({ ...s, timezone: val }))
                          }>
                          <SelectTrigger>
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
                        <Label className="font-semibold">Working Days</Label>
                        <div className="flex flex-wrap gap-1.5">
                          {DAYS.map((day) => (
                            <button
                              key={day}
                              type="button"
                              onClick={() => toggleDay(day)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                                settings.workingDays.includes(day)
                                  ? "bg-[#0F3B3D] text-white border-[#0F3B3D]"
                                  : "bg-transparent text-slate-500 border-slate-200 dark:border-slate-700"
                              }`}>
                              {day}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <Label className="font-semibold">
                          When a lead replies, the agent should…
                        </Label>
                        <Select
                          value={settings.appointmentMode}
                          onValueChange={(val) =>
                            setSettings((s) => ({ ...s, appointmentMode: val }))
                          }>
                          <SelectTrigger>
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
                        <p className="text-xs text-muted-foreground">
                          The agent keeps the conversation going for as long as it
                          is useful. It hands over to a team member when someone
                          asks to speak to a person, or raises a complaint or
                          anything legal.
                        </p>
                      )}

                      <Button
                        type="submit"
                        disabled={savingSettings}
                        className="w-full bg-[#b48c3c] text-white hover:bg-[#b48c3c]/90 gap-1.5 font-semibold">
                        <Save className="h-4 w-4" />{" "}
                        {savingSettings
                          ? "Saving…"
                          : "Save Availability Settings"}
                      </Button>
                    </form>
                  </CardContent>
                </Card>
              )}

              <Card className="border border-border/80 shadow-xs">
                <CardHeader className="border-b">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <CardTitle className="text-sm font-bold flex items-center gap-1.5">
                        <CalendarCheck className="h-4 w-4 text-[#b48c3c]" />{" "}
                        Available Slots
                      </CardTitle>
                      <CardDescription className="text-xs">
                        Next 14 days, with existing appointments already removed.
                      </CardDescription>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={fetchSlotPreview}
                      disabled={slotPreview.loading}
                      className="h-8 gap-1.5 text-xs shrink-0">
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${slotPreview.loading ? "animate-spin" : ""}`}
                      />
                      Refresh
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="pt-4">
                  {slotPreview.loading ? (
                    <p className="text-sm text-muted-foreground py-10 text-center animate-pulse">
                      Calculating slots…
                    </p>
                  ) : slotPreview.slots.length === 0 ? (
                    <div className="text-center py-10 px-4 border border-dashed rounded-lg">
                      <Clock className="h-8 w-8 mx-auto text-slate-300 dark:text-slate-700" />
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
                      <p className="text-xs text-muted-foreground mb-3">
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
                            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5 sticky top-0 bg-card py-1">
                              {day}
                            </p>
                            <div className="grid grid-cols-3 gap-1.5">
                              {slots.map((slot) => (
                                <span
                                  key={slot.iso}
                                  className="px-2 py-1.5 rounded-md text-[11px] font-medium text-center border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40">
                                  {formatSlotTime(slot.iso, settings.timezone)}
                                </span>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>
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
                    className={`px-3 py-2 rounded-lg text-xs font-medium border text-left transition ${
                      reschedule.selected === slot.iso
                        ? "bg-[#0F3B3D] text-white border-[#0F3B3D]"
                        : "border-slate-200 dark:border-slate-700 hover:border-[#b48c3c]"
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
                className="bg-[#b48c3c] text-white hover:bg-[#b48c3c]/90">
                Confirm reschedule
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </PortalLayout>
    </ProtectedRoute>
  );
}
