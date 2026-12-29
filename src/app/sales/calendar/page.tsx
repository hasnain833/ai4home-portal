"use client";

import { useState, useEffect, useCallback } from "react";
import PortalLayout from "@/components/layout/PortalLayout";
import { useAuth } from "@/contexts/AuthContext";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  CalendarDays,
  CalendarRange,
  List,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Mail,
  MessageSquare,
  Megaphone,
  CheckCircle2,
  Lightbulb,
  CalendarPlus,
} from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";

type CalendarEvent = {
  id: string;
  title?: string;
  topic?: string;
  channel?: string;
  scheduledAt?: string;
  date?: string;
  status?: string;
  content?: string;
  outline?: string;
  reason?: string;
  isCompleted?: boolean;
  type?: string;
};

type ViewMode = "month" | "week" | "list";

const NON_EDITABLE = new Set(["Sent", "Published", "Dismissed"]);
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// Design (Sales Hub 07). Display only.
const designCard =
  "rounded-[20px] border bg-card shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]";
const iconTile =
  "flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]";
const pillBase = "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-[3px] text-[11.5px] font-semibold whitespace-nowrap";
const TONE = {
  info: "bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]",
  vio: "bg-[#efecfc] text-[#6d5bd0] dark:bg-violet-950/40 dark:text-violet-300",
  ok: "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300",
  warn: "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-950/40 dark:text-amber-300",
  mute: "bg-[#eef3f6] text-[#3d5468] dark:bg-muted dark:text-muted-foreground",
};
const eventTone = (evt: CalendarEvent, isDone: boolean) => {
  if (isDone) return TONE.mute;
  if (evt.type === "announcement") return TONE.warn;
  if (evt.channel?.includes("Email")) return TONE.info;
  if (evt.channel?.includes("Blog")) return TONE.ok;
  return TONE.vio;
};
const navBtn = "h-9 rounded-xl text-[13px] font-semibold";

const isDraggable = (evt: CalendarEvent) =>
  !evt.type && !!evt.id && !NON_EDITABLE.has(evt.status || "");

const describeSource = (evt: CalendarEvent) => {
  if (evt.type === "announcement") return "Announcement sent to a lead audience";
  if (evt.type === "campaign_aggregation") return "Campaign sends scheduled for this day";
  if (evt.status === "Suggested") return "Suggestion — not on your plan until you add it";
  return "Content calendar item";
};

const whereManaged = (evt: CalendarEvent) => {
  if (evt.type === "announcement") return "Announcements";
  if (evt.type === "campaign_aggregation") return "Campaigns";
  return "This calendar";
};

const startOfWeek = (d: Date) => {
  const date = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = date.getDay();
  const offset = day === 0 ? 6 : day - 1;
  date.setDate(date.getDate() - offset);
  return date;
};

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

export default function ContentCalendarPage() {
  // SRS 4.12: a homeowner views their own calendar items. AI suggestion
  // generation and approval are builder actions.
  const { user } = useAuth();
  const isHomeowner = user?.role === "homeowner";
  const [suggestions, setSuggestions] = useState<CalendarEvent[]>([]);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [, setShowSuggestions] = useState(false);
  // Ideas published by the AI4Home team (Super Admin → Content) that this builder hasn't added or dismissed.
  const [libraryIdeas, setLibraryIdeas] = useState<CalendarEvent[]>([]);
  const [view, setView] = useState<ViewMode>("month");
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [detailEvent, setDetailEvent] = useState<CalendarEvent | null>(null);

  const fetchEvents = useCallback(async () => {
    try {
      const data = await api.get<CalendarEvent[]>("/api/sales/calendar");
      setEvents(data);
      setSuggestions(data.filter((e) => e.status === "Suggested"));
      if (!isHomeowner) setLibraryIdeas(await api.get<CalendarEvent[]>("/api/sales/calendar/library"));
    } catch (err) {
      console.error("Failed to fetch calendar events", err);
    }
  }, [isHomeowner]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      fetchEvents();
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [fetchEvents]);

  const isLibrary = (id: string) => libraryIdeas.some((i) => i.id === id);

  const handleApproveSuggestion = async (id: string) => {
    try {
      const suggestion = [...libraryIdeas, ...suggestions].find((s) => s.id === id);
      const updated = isLibrary(id)
        ? await api.post<{ scheduledAt?: string } | null>(`/api/sales/calendar/library/${id}/use`)
        : await api.patch<{ scheduledAt?: string } | null>(`/api/sales/calendar/${id}/status`, { status: "Draft" });
      const approvedDate = updated?.scheduledAt || suggestion?.scheduledAt;
      if (approvedDate && !isNaN(new Date(approvedDate).getTime())) {
        setCurrentDate(new Date(approvedDate));
      }
      setView("list");
      setShowSuggestions(false);
      toast.success("Added to your calendar as a draft.");
      await fetchEvents();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const handleDismissSuggestion = async (id: string) => {
    try {
      if (isLibrary(id)) await api.post(`/api/sales/calendar/library/${id}/dismiss`);
      else await api.patch(`/api/sales/calendar/${id}/status`, { status: "Dismissed" });
      fetchEvents();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const handleDropOnDay = async (targetDay: Date) => {
    const id = draggedId;
    setDraggedId(null);
    if (!id) return;

    const evt = events.find((e) => e.id === id);
    if (!evt || !evt.scheduledAt) return;

    const old = new Date(evt.scheduledAt);
    if (sameDay(old, targetDay)) return;

    const target = new Date(targetDay);
    target.setHours(old.getHours(), old.getMinutes(), 0, 0);

    // Optimistic move.
    const iso = target.toISOString();
    setEvents((prev) => prev.map((e) => (e.id === id ? { ...e, scheduledAt: iso } : e)));

    try {
      await api.patch(`/api/sales/calendar/${id}`, { scheduledAt: iso });
      toast.success(`Rescheduled to ${target.toLocaleDateString()}`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      fetchEvents();
    }
  };

  const shift = (dir: 1 | -1) => {
    if (view === "week") {
      setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth(), currentDate.getDate() + dir * 7));
    } else {
      setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + dir, 1));
    }
  };

  const eventsForDay = (day: Date) =>
    events.filter((e) => e.scheduledAt && sameDay(new Date(e.scheduledAt), day));

  const rangeTitle = () => {
    if (view === "week") {
      const ws = startOfWeek(currentDate);
      const we = new Date(ws);
      we.setDate(we.getDate() + 6);
      return `${ws.toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${we.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;
    }
    return `${currentDate.toLocaleString("default", { month: "long" })} ${currentDate.getFullYear()}`;
  };

  const EventPill = ({ evt }: { evt: CalendarEvent }) => {
    const isDone = evt.isCompleted || evt.status === "Sent" || evt.status === "Published";
    const draggable = isDraggable(evt);
    const isAnnouncement = evt.type === "announcement";
    return (
      <div
        draggable={draggable}
        onDragStart={(e) => {
          setDraggedId(evt.id);
          e.dataTransfer.effectAllowed = "move";
        }}
        onDragEnd={() => setDraggedId(null)}
        onClick={() => setDetailEvent(evt)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setDetailEvent(evt);
          }
        }}
        title={draggable ? "Click to open · drag to another day to reschedule" : "Click to open"}
        className={`flex items-center gap-1 truncate rounded-lg px-[7px] py-1 text-[11.5px] leading-[1.3] font-semibold focus-visible:outline-2 focus-visible:outline-[#00b4d8] ${draggable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"} ${eventTone(evt, isDone)}`}
      >
        {isDone ? (
          <CheckCircle2 className="h-3 w-3 shrink-0 text-[#0f8a5f]" />
        ) : isAnnouncement ? (
          <Megaphone className="h-3 w-3 shrink-0" />
        ) : evt.channel?.includes("Email") ? (
          <Mail className="h-3 w-3 shrink-0" />
        ) : (
          <MessageSquare className="h-3 w-3 shrink-0" />
        )}
        <span className={`truncate ${isDone ? "line-through opacity-80" : ""}`}>{evt.title}</span>
      </div>
    );
  };

  const DayCell = ({ day, tall }: { day: Date; tall?: boolean }) => {
    const today = new Date();
    const isToday = sameDay(day, today);
    const dayEvents = eventsForDay(day);
    return (
      <div
        onDragOver={(e) => {
          if (draggedId) e.preventDefault();
        }}
        onDrop={() => handleDropOnDay(day)}
        className={`flex min-w-0 flex-col rounded-xl border p-2 text-left transition-colors ${tall ? "min-h-[280px]" : "min-h-[92px]"} ${isToday ? "bg-[#00b4d8]/10" : "bg-card"} ${draggedId ? "hover:border-[#00b4d8] hover:bg-[#00b4d8]/5" : ""}`}
      >
        <span className={`text-xs ${isToday ? "font-bold text-[#00729e] dark:text-[#90e0ef]" : "font-medium text-[#3d5468] dark:text-muted-foreground"}`}>{day.getDate()}</span>
        <div className="mt-1.5 flex-1 space-y-1">
          {dayEvents.map((evt, idx) => (
            <EventPill key={evt.id || idx} evt={evt} />
          ))}
        </div>
      </div>
    );
  };

  // ── Month grid ────────────────────────────────────────────────────────────
  const renderMonth = () => {
    const daysInMonth = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0).getDate();
    const firstDay = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1).getDay();
    const startOffset = firstDay === 0 ? 6 : firstDay - 1;
    return (
      <>
        <div className="grid grid-cols-7 gap-1.5 text-center text-[11.5px] font-semibold tracking-[0.1em] text-[#7890a3] uppercase">
          {WEEKDAYS.map((d) => <span key={d}>{d}</span>)}
        </div>
        <div className="mt-1.5 grid grid-cols-7 gap-1.5">
          {Array.from({ length: startOffset }).map((_, i) => (
            <div key={`empty-${i}`} />
          ))}
          {Array.from({ length: daysInMonth }).map((_, i) => (
            <DayCell key={i} day={new Date(currentDate.getFullYear(), currentDate.getMonth(), i + 1)} />
          ))}
        </div>
      </>
    );
  };

  // ── Week grid ─────────────────────────────────────────────────────────────
  const renderWeek = () => {
    const ws = startOfWeek(currentDate);
    const days = Array.from({ length: 7 }).map((_, i) => {
      const d = new Date(ws);
      d.setDate(d.getDate() + i);
      return d;
    });
    return (
      <>
        <div className="grid grid-cols-7 gap-1.5 text-center text-[11.5px] font-semibold tracking-[0.1em] text-[#7890a3] uppercase">
          {days.map((d, i) => (
            <span key={i}>{WEEKDAYS[i]} <span className="text-[#3d5468] dark:text-muted-foreground">{d.getDate()}</span></span>
          ))}
        </div>
        <div className="mt-1.5 grid grid-cols-7 gap-1.5">
          {days.map((d, i) => <DayCell key={i} day={d} tall />)}
        </div>
      </>
    );
  };

  // ── List view ─────────────────────────────────────────────────────────────
  const renderList = () => {
    const monthEvents = events
      .filter((e) => {
        if (!e.scheduledAt) return false;
        const d = new Date(e.scheduledAt);
        return d.getFullYear() === currentDate.getFullYear() && d.getMonth() === currentDate.getMonth();
      })
      .sort((a, b) => new Date(a.scheduledAt!).getTime() - new Date(b.scheduledAt!).getTime());

    if (monthEvents.length === 0) {
      return <div className="rounded-[14px] border border-dashed py-16 text-center text-sm text-[#7890a3]">No scheduled items this month.</div>;
    }

    return (
      <div className="divide-y">
        {monthEvents.map((evt) => {
          const d = new Date(evt.scheduledAt!);
          const isDone = evt.isCompleted || evt.status === "Sent" || evt.status === "Published";
          const isAnnouncement = evt.type === "announcement";
          const isCampaign = evt.type === "campaign_aggregation";
          return (
            <div
              key={evt.id}
              role="button"
              tabIndex={0}
              onClick={() => setDetailEvent(evt)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setDetailEvent(evt);
                }
              }}
              className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-2 py-3 text-left hover:bg-[#f7fbfd] focus-visible:outline-2 focus-visible:outline-[#00b4d8] sm:gap-4 dark:hover:bg-muted/30"
            >
              <div className="w-12 shrink-0 text-center">
                <div className="text-[10.5px] font-semibold tracking-[0.1em] text-[#7890a3] uppercase">{d.toLocaleString("default", { month: "short" })}</div>
                <div className="text-lg font-bold text-foreground tabular-nums">{d.getDate()}</div>
              </div>
              <span className={`flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl ${eventTone(evt, isDone)}`}>
                {isAnnouncement ? <Megaphone className="h-[18px] w-[18px]" /> : evt.channel?.includes("Email") ? <Mail className="h-[18px] w-[18px]" /> : <MessageSquare className="h-[18px] w-[18px]" />}
              </span>
              <div className="min-w-0 flex-1">
                <div className={`truncate font-semibold ${isDone ? "text-[#7890a3] line-through" : "text-foreground"}`}>{evt.title}</div>
                <div className="text-xs text-[#7890a3]">{d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} · {evt.channel}</div>
              </div>
              <span className={`${pillBase} hidden sm:inline-flex ${TONE.mute}`}>
                {isCampaign ? "Campaign" : isAnnouncement ? "Announcement" : evt.status || "Content"}
              </span>
            </div>
          );
        })}
      </div>
    );
  };

  const viewButton = (mode: ViewMode, label: string, Icon: typeof CalendarDays) => (
    <button
      type="button"
      onClick={() => setView(mode)}
      aria-pressed={view === mode}
      className={`inline-flex items-center gap-1.5 rounded-[10px] px-3.5 py-2 text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-[#00b4d8] ${
        view === mode ? "bg-card text-foreground shadow-[0_1px_3px_rgba(14,36,56,.12)]" : "text-[#3d5468] hover:text-foreground dark:text-muted-foreground"
      }`}
    >
      <Icon className="h-[15px] w-[15px]" /> {label}
    </button>
  );

  return (
    <ProtectedRoute allowedRoles={["admin", "staff", "homeowner"]}>
      <PortalLayout workspace="sales">
        <div className="mx-auto max-w-7xl space-y-[22px]">
          {/* Header */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-[28px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">
                Content &amp; Send Calendar
              </h1>
              <p className="mt-1.5 max-w-160 text-[15px] text-[#3d5468] dark:text-muted-foreground">
                Every email, text, blog post and announcement you have planned, by day.
              </p>
            </div>
            {/* View switcher */}
            <div className="inline-flex flex-wrap gap-1 rounded-[14px] bg-[#e4eef3] p-1 dark:bg-muted">
              {viewButton("month", "Month", CalendarDays)}
              {viewButton("week", "Week", CalendarRange)}
              {viewButton("list", "List", List)}
            </div>
          </div>

          <div className={`grid grid-cols-1 items-start gap-[22px] ${isHomeowner ? "" : "xl:grid-cols-[minmax(0,1fr)_340px]"}`}>
            <section className={`${designCard} min-w-0 p-5 md:p-[22px]`}>
              <div className="mb-4 flex flex-wrap items-center gap-3">
                <span className={iconTile}><CalendarDays className="h-[18px] w-[18px]" aria-hidden="true" /></span>
                <h2 className="min-w-0 flex-1 text-lg leading-tight font-bold tracking-tight text-foreground">{rangeTitle()}</h2>
                <div className="flex gap-1.5">
                  <Button variant="outline" size="icon" aria-label="Previous" className={`${navBtn} w-9`} onClick={() => shift(-1)}><ChevronLeft className="h-4 w-4" /></Button>
                  <Button variant="outline" className={`${navBtn} px-3.5`} onClick={() => setCurrentDate(new Date())}>Today</Button>
                  <Button variant="outline" size="icon" aria-label="Next" className={`${navBtn} w-9`} onClick={() => shift(1)}><ChevronRight className="h-4 w-4" /></Button>
                </div>
              </div>
              {view === "list" ? (
                renderList()
              ) : (
                <div className="overflow-x-auto">
                  <div className="min-w-160">
                    {view === "month" && renderMonth()}
                    {view === "week" && renderWeek()}
                  </div>
                </div>
              )}
              {view !== "list" && (
                <p className="mt-3 text-[11.5px] text-[#7890a3]">Drag an item to another day to reschedule it.</p>
              )}
            </section>

            {!isHomeowner && (
              <section className={`${designCard} p-5 md:p-[22px]`}>
                <div className="mb-2 flex items-start gap-3">
                  <span className={iconTile}><Lightbulb className="h-[18px] w-[18px]" aria-hidden="true" /></span>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-lg leading-tight font-bold tracking-tight text-foreground">Ideas from AI4Home</h2>
                    <p className="mt-0.5 text-[13px] text-[#7890a3]">Approved by the AI for Homebuilders team.</p>
                  </div>
                </div>
                {suggestions.length + libraryIdeas.length > 0 ? (
                  <div className="max-h-160 divide-y overflow-y-auto">
                    {[...libraryIdeas, ...suggestions].map((s) => (
                      <div key={s.id} className="py-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <b className="min-w-0 font-bold break-words text-foreground">{s.title || s.topic}</b>
                          {s.channel && <span className={`${pillBase} ${TONE.info}`}>{s.channel}</span>}
                        </div>
                        {(s.scheduledAt || s.date) && (
                          <p className="mt-0.5 text-[11.5px] font-semibold text-[#7890a3]">
                            {s.scheduledAt ? new Date(s.scheduledAt).toLocaleDateString() : s.date}
                          </p>
                        )}
                        {(s.content || s.outline) && (
                          <p className="mt-1 line-clamp-3 text-xs text-[#3d5468] dark:text-muted-foreground">{s.content || s.outline}</p>
                        )}
                        {s.reason && <p className="mt-1 text-xs text-[#7890a3]">{s.reason}</p>}
                        <div className="mt-2.5 flex flex-wrap gap-2">
                          <Button
                            onClick={() => handleApproveSuggestion(s.id)}
                            className="h-8 gap-1.5 rounded-xl border-0 bg-gradient-to-br from-[#00729e] to-[#00b4d8] px-3 text-[12.5px] font-semibold text-white shadow-[0_10px_22px_-14px_rgba(0,114,158,0.9)] hover:opacity-95"
                          >
                            <CalendarPlus className="h-3.5 w-3.5" /> Add to calendar
                          </Button>
                          <Button
                            onClick={() => handleDismissSuggestion(s.id)}
                            variant="ghost"
                            className="h-8 rounded-xl px-2.5 text-[12.5px] font-semibold text-[#00729e] hover:bg-[#00b4d8]/10 dark:text-[#90e0ef]"
                          >
                            Dismiss
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="mt-2 rounded-[14px] border border-dashed px-4 py-8 text-center text-sm text-[#7890a3]">
                    <Sparkles className="mx-auto mb-2 h-5 w-5 text-[#00b4d8]" aria-hidden="true" />
                    No new ideas. They appear here when the AI for Homebuilders team publishes them.
                  </div>
                )}
              </section>
            )}
          </div>
        </div>

        <Dialog open={!!detailEvent} onOpenChange={(open) => !open && setDetailEvent(null)}>
          <DialogContent className="sm:max-w-lg">
            {detailEvent && (
              <>
                <DialogHeader>
                  <DialogTitle className="text-base pr-6">{detailEvent.title || detailEvent.topic || "Untitled item"}</DialogTitle>
                  <DialogDescription className="text-xs">{describeSource(detailEvent)}</DialogDescription>
                </DialogHeader>

                <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2 text-xs">
                  <dt className="font-semibold text-muted-foreground">Scheduled</dt>
                  <dd>
                    {detailEvent.scheduledAt
                      ? new Date(detailEvent.scheduledAt).toLocaleString(undefined, {
                        weekday: "long",
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      })
                      : "Not scheduled"}
                  </dd>

                  <dt className="font-semibold text-muted-foreground">Channel</dt>
                  <dd>{detailEvent.channel || "—"}</dd>

                  <dt className="font-semibold text-muted-foreground">Status</dt>
                  <dd>
                    <span className={`${pillBase} ${eventTone(detailEvent, !!detailEvent.isCompleted)}`}>
                      {detailEvent.isCompleted ? "Completed" : detailEvent.status || "Scheduled"}
                    </span>
                  </dd>

                  <dt className="font-semibold text-muted-foreground">Managed in</dt>
                  <dd>{whereManaged(detailEvent)}</dd>
                </dl>

                {detailEvent.reason && (
                  <div className="rounded-[14px] border bg-[#f7fbfd] p-3 dark:bg-muted/40">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">
                      Why this was suggested
                    </p>
                    <p className="text-xs text-muted-foreground">{detailEvent.reason}</p>
                  </div>
                )}

                {(detailEvent.content || detailEvent.outline) && (
                  <div className="rounded-[14px] border bg-[#f7fbfd] p-3 dark:bg-muted/40 max-h-64 overflow-y-auto">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mb-1">
                      {detailEvent.content ? "Content" : "Outline"}
                    </p>
                    <p className="text-xs whitespace-pre-wrap text-slate-700 dark:text-slate-300">
                      {detailEvent.content || detailEvent.outline}
                    </p>
                  </div>
                )}

                {!detailEvent.content && !detailEvent.outline && !detailEvent.reason && (
                  <p className="text-xs text-muted-foreground">
                    No content is stored on this item — it is a scheduling entry only.
                  </p>
                )}

                {isDraggable(detailEvent) && (
                  <p className="text-[11px] text-muted-foreground border-t border-border/40 pt-2.5">
                    Drag this item to another day in month or week view to reschedule it.
                  </p>
                )}
              </>
            )}
          </DialogContent>
        </Dialog>
      </PortalLayout>
    </ProtectedRoute>
  );
}
