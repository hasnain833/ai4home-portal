"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { plainButton } from "@/components/admin/companies/company-info";

export type CalendarAppointment = {
  id: string;
  name: string;
  status: string;
  startTime: string | null;
  assignedUserId: string | null;
};

export type CalendarPerson = { userId: string; name: string | null };

/** Filter values besides a userId. */
export const EVERYONE = "__all";
export const WHOLE_TEAM = "__team";

const HOUR_PX = 48;
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
/** Monday of the week holding `d`, in the viewer's own timezone. */
const startOfWeek = (d: Date) => addDays(startOfDay(d), -((d.getDay() + 6) % 7));
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const timeLabel = (d: Date) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

const VIEW_KEY = "ai4hb.appointments.calendarView";
const readView = (): "week" | "month" => {
  try {
    return localStorage.getItem(VIEW_KEY) === "month" ? "month" : "week";
  } catch {
    return "week";
  }
};

/**
 * Week and month view of booked meetings, in the viewer's own timezone. Cancelled meetings and
 * requests without a time are left out (they stay in the list view).
 */
export function AppointmentsCalendar({
  appointments,
  people,
  defaultPerson,
  meetingMinutes,
  statusStyles,
  onSelect,
}: {
  appointments: CalendarAppointment[];
  people: CalendarPerson[];
  defaultPerson: string;
  meetingMinutes: number;
  statusStyles: Record<string, string>;
  onSelect: (id: string) => void;
}) {
  const [view, setView] = useState<"week" | "month">(readView);
  const [anchor, setAnchor] = useState(() => new Date());
  const [person, setPerson] = useState(defaultPerson);

  const changeView = (next: "week" | "month") => {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      /* per-viewer convenience only */
    }
  };

  const events = useMemo(
    () =>
      appointments
        .filter((a) => a.startTime && a.status !== "CANCELLED")
        .filter((a) => person === EVERYONE || (person === WHOLE_TEAM ? !a.assignedUserId : a.assignedUserId === person))
        .map((a) => ({ ...a, start: new Date(a.startTime as string) }))
        .sort((a, b) => a.start.getTime() - b.start.getTime()),
    [appointments, person],
  );

  const weekStart = startOfWeek(anchor);
  const monthStart = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const step = (dir: number) =>
    setAnchor(view === "week" ? addDays(anchor, dir * 7) : new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1));
  const title =
    view === "week"
      ? `${weekStart.toLocaleDateString("en-US", { month: "short", day: "numeric" })} – ${addDays(weekStart, 6).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`
      : monthStart.toLocaleDateString("en-US", { month: "long", year: "numeric" });

  const chip = (e: (typeof events)[number]) => (
    <button
      key={e.id}
      type="button"
      onClick={() => onSelect(e.id)}
      title={`${timeLabel(e.start)} · ${e.name}`}
      className={`block w-full truncate rounded-md px-1.5 py-0.5 text-left text-[11px] font-medium hover:opacity-80 ${statusStyles[e.status] || "bg-muted"}`}
    >
      {timeLabel(e.start)} {e.name}
    </button>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button variant="outline" className="h-9 w-9 rounded-[10px] bg-card p-0" onClick={() => step(-1)} aria-label="Previous">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button variant="outline" className={`${plainButton} h-9! px-3.5`} onClick={() => setAnchor(new Date())}>Today</Button>
          <Button variant="outline" className="h-9 w-9 rounded-[10px] bg-card p-0" onClick={() => step(1)} aria-label="Next">
            <ChevronRight className="h-4 w-4" />
          </Button>
          <span className="ml-2 text-[15px] font-bold">{title}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={person} onValueChange={setPerson}>
            <SelectTrigger size="sm" aria-label="Show meetings for" className="h-9! w-auto min-w-36 rounded-xl! bg-card text-[13px]"><SelectValue /></SelectTrigger>
            <SelectContent align="end">
              <SelectItem value={EVERYONE}>Everyone</SelectItem>
              <SelectItem value={WHOLE_TEAM}>Not assigned yet</SelectItem>
              {people.map((p) => <SelectItem key={p.userId} value={p.userId}>{p.name || "Team member"}</SelectItem>)}
            </SelectContent>
          </Select>
          <div className="flex gap-0.5 rounded-xl bg-[#e3eff5] p-1 dark:bg-white/5">
            {(["week", "month"] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => changeView(v)}
                className={`rounded-[9px] px-[13px] py-[5px] text-[13px] font-semibold capitalize focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00b4d8] ${view === v ? "bg-card text-[#00729e] shadow-[0_1px_3px_rgba(14,36,56,.15)] dark:bg-white/10 dark:text-[#90e0ef]" : "text-muted-foreground hover:text-foreground"}`}
              >
                {v}
              </button>
            ))}
          </div>
        </div>
      </div>

      {view === "week" ? (
        <WeekGrid weekStart={weekStart} events={events} meetingMinutes={meetingMinutes} statusStyles={statusStyles} onSelect={onSelect} />
      ) : (
        <div className="overflow-x-auto rounded-[14px] dark:[color-scheme:dark]">
          <div className="grid min-w-160 grid-cols-7 overflow-hidden rounded-[14px] border-l border-t border-border text-xs">
            {WEEKDAYS.map((d) => (
              <div key={d} className="border-b border-r border-border bg-[#f7fbfd] dark:bg-white/5 px-2 py-1.5 font-medium text-muted-foreground">{d}</div>
            ))}
            {Array.from({ length: 42 }, (_, i) => addDays(startOfWeek(monthStart), i)).map((day) => {
              const dayEvents = events.filter((e) => sameDay(e.start, day));
              const outside = day.getMonth() !== monthStart.getMonth();
              return (
                <div key={day.getTime()} className={`min-h-24 space-y-1 border-b border-r border-border p-1 ${outside ? "bg-muted/30 text-muted-foreground" : ""}`}>
                  <div className={`px-1 text-right ${sameDay(day, new Date()) ? "font-bold text-[#00729e] dark:text-[#90e0ef]" : ""}`}>{day.getDate()}</div>
                  {dayEvents.slice(0, 3).map((e) => chip(e))}
                  {dayEvents.length > 3 && (
                    <button type="button" className="px-1 text-[11px] text-muted-foreground hover:underline" onClick={() => { setAnchor(day); changeView("week"); }}>
                      +{dayEvents.length - 3} more
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      <p className="text-xs text-muted-foreground">Times in {Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, " ")}. Cancelled meetings and requests without a time are in the list view.</p>
    </div>
  );
}

function WeekGrid({
  weekStart,
  events,
  meetingMinutes,
  statusStyles,
  onSelect,
}: {
  weekStart: Date;
  events: Array<CalendarAppointment & { start: Date }>;
  meetingMinutes: number;
  statusStyles: Record<string, string>;
  onSelect: (id: string) => void;
}) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const weekEnd = addDays(weekStart, 7);
  const inWeek = events.filter((e) => e.start >= weekStart && e.start < weekEnd);
  // 8am–6pm by default, stretched to cover any meeting this week.
  const firstHour = Math.min(8, ...inWeek.map((e) => e.start.getHours()));
  const lastHour = Math.min(24, Math.max(18, ...inWeek.map((e) => Math.ceil(e.start.getHours() + (e.start.getMinutes() + meetingMinutes) / 60))));
  const hours = Array.from({ length: lastHour - firstHour }, (_, i) => firstHour + i);
  const height = hours.length * HOUR_PX;

  return (
    <div className="overflow-x-auto rounded-[14px] dark:[color-scheme:dark]">
      <div className="grid min-w-180 overflow-hidden rounded-[14px] grid-cols-[3.5rem_repeat(7,minmax(0,1fr))] border-l border-t border-border text-xs">
        <div className="border-b border-r border-border bg-[#f7fbfd] dark:bg-white/5" />
        {days.map((d) => (
          <div key={d.getTime()} className={`border-b border-r border-border bg-[#f7fbfd] dark:bg-white/5 px-2 py-1.5 font-medium ${sameDay(d, new Date()) ? "text-[#00729e] dark:text-[#90e0ef]" : "text-muted-foreground"}`}>
            {d.toLocaleDateString("en-US", { weekday: "short", day: "numeric" })}
          </div>
        ))}
        <div className="relative border-b border-r border-border" style={{ height }}>
          {hours.map((h, i) => (
            <div key={h} className="absolute right-1 text-[10px] text-muted-foreground" style={{ top: i * HOUR_PX + 2 }}>
              {new Date(2000, 0, 1, h).toLocaleTimeString("en-US", { hour: "numeric" })}
            </div>
          ))}
        </div>
        {days.map((d) => (
          <div key={d.getTime()} className="relative border-b border-r border-border" style={{ height }}>
            {hours.slice(1).map((h, i) => <div key={h} className="absolute inset-x-0 border-t border-border/50" style={{ top: (i + 1) * HOUR_PX }} />)}
            {inWeek
              .filter((e) => sameDay(e.start, d))
              .map((e) => {
                const top = ((e.start.getHours() - firstHour) * 60 + e.start.getMinutes()) * (HOUR_PX / 60);
                return (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => onSelect(e.id)}
                    title={`${timeLabel(e.start)} · ${e.name}`}
                    className={`absolute inset-x-0.5 overflow-hidden rounded-md px-1.5 py-0.5 text-left text-[11px] leading-tight hover:opacity-80 ${statusStyles[e.status] || "bg-muted"}`}
                    style={{ top, height: Math.max(20, meetingMinutes * (HOUR_PX / 60) - 2) }}
                  >
                    <span className="font-semibold">{timeLabel(e.start)}</span> {e.name}
                  </button>
                );
              })}
          </div>
        ))}
      </div>
    </div>
  );
}
