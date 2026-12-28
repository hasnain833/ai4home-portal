"use client";

// Homeowner announcements. Demo page (client: static pages are fine for the demo):
// - Builder announcements are sample data. Later the builder posts one-off announcements.
// - The notification schedule is real dates: fixed steps counted from the home's closing date (COE).
//   Nothing is sent yet; later these go out by email/text per the homeowner's alert settings.
import { useEffect, useState } from "react";
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { api } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { BellRing, Megaphone } from "lucide-react";

interface Summary {
  home: { coeDate: string | null; community: string | null } | null;
}

const ANNOUNCEMENTS = [
  {
    date: "Dec 2, 2026",
    title: "Winter is coming: protect your pipes",
    body: "Disconnect garden hoses and close the outside hose-bib valves before the first freeze. Keep the heat at 55°F or higher if you travel.",
  },
  {
    date: "Nov 14, 2026",
    title: "Community clubhouse opens December 1",
    body: "The pool, gym and event room open to all residents. Pick up your key fob at the HOA office.",
  },
  {
    date: "Oct 3, 2026",
    title: "Change of warranty office hours",
    body: "The warranty team now answers calls Monday to Friday, 8 am to 5 pm. Emergencies are still answered 24/7.",
  },
];

// Steps counted from closing. Warranty is always one year from closing.
const SCHEDULE: { months: number; days?: number; title: string; body: string }[] = [
  { months: 0, days: 1, title: "Welcome to your new home", body: "Your portal, warranty and home manual are ready." },
  { months: 0, days: 30, title: "30-day check-in", body: "List anything you noticed in your first month." },
  { months: 3, title: "First filter change", body: "Time to replace the HVAC return-air filter." },
  { months: 6, title: "6-month seasonal check", body: "Test smoke alarms, check caulking and clean gutters." },
  { months: 11, title: "11-month warranty review", body: "Send any warranty requests before your coverage ends." },
  { months: 12, title: "Warranty coverage ends", body: "Your builder warranty ends today. Manufacturer warranties continue." },
];

function addTime(start: Date, months: number, days = 0) {
  const d = new Date(start);
  d.setMonth(d.getMonth() + months);
  d.setDate(d.getDate() + days);
  return d;
}

const fmt = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const card = "rounded-[20px] border bg-card p-5 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)] md:p-[22px]";
const iconTile = "flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]";

export default function AnnouncementsPage() {
  const { user } = useAuth();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get<Summary>("/api/dashboard/homeowner")
      .then(setSummary)
      .catch((error) => console.error("Error fetching home for announcements:", error))
      .finally(() => setLoading(false));
  }, []);

  const coe = summary?.home?.coeDate ? new Date(summary.home.coeDate) : null;
  const today = new Date();
  const builder = user?.companyName || "Your builder";

  return (
    <ProtectedRoute allowedRoles={["admin", "staff", "homeowner"]}>
      <PortalLayout>
        <div className="space-y-6">
          <div>
            <h1 className="text-[30px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">Announcements</h1>
            <p className="mt-1.5 text-[15px] text-[#3d5468] dark:text-muted-foreground">News from {builder}, and reminders timed to your closing date.</p>
          </div>

          <div className="grid gap-[22px] lg:grid-cols-[3fr_2fr]">
            <section className={cn(card, "self-start")}>
              <div className="mb-4 flex items-start gap-3">
                <span className={iconTile}><Megaphone className="h-[18px] w-[18px]" aria-hidden="true" /></span>
                <div className="min-w-0">
                  <h2 className="text-lg leading-tight font-bold tracking-tight text-foreground">From {builder}</h2>
                  <p className="mt-0.5 text-[13px] text-[#7890a3]">Updates for you and your community.</p>
                </div>
              </div>
              <ul className="grid gap-3">
                {ANNOUNCEMENTS.map((a) => (
                  <li key={a.title} className="rounded-[14px] border border-l-[3px] border-l-[#00b4d8] px-4 py-3.5">
                    <p className="text-xs text-[#7890a3] tabular-nums">{a.date}</p>
                    <p className="mt-0.5 mb-1 text-[15.5px] font-bold text-foreground">{a.title}</p>
                    <p className="text-sm leading-[1.55] text-[#3d5468] dark:text-muted-foreground">{a.body}</p>
                  </li>
                ))}
              </ul>
            </section>

            <section className={cn(card, "self-start")}>
              <div className="mb-4 flex items-start gap-3">
                <span className={iconTile}><BellRing className="h-[18px] w-[18px]" aria-hidden="true" /></span>
                <div className="min-w-0">
                  <h2 className="text-lg leading-tight font-bold tracking-tight text-foreground">Your notification schedule</h2>
                  <p className="mt-0.5 text-[13px] text-[#7890a3]">
                    {coe ? `Counted from your closing on ${fmt(coe)}.` : "Starts from your closing date."}
                  </p>
                </div>
              </div>
              {loading ? (
                <div className="space-y-3">
                  {[0, 1, 2, 3].map((i) => (
                    <Skeleton key={i} className="h-12 w-full" />
                  ))}
                </div>
              ) : !coe ? (
                <p className="rounded-[14px] bg-[#00b4d8]/10 px-4 py-6 text-center text-sm text-[#00729e] dark:text-[#90e0ef]">
                  Your closing date is not set yet. Reminders start once {builder} adds it.
                </p>
              ) : (
                <ol className="relative pl-[22px]">
                  <span aria-hidden="true" className="absolute top-1.5 bottom-1.5 left-1.5 w-0.5 bg-border" />
                  {SCHEDULE.map((s, i) => {
                    const when = addTime(coe, s.months, s.days);
                    const past = when <= today;
                    // Design: the latest reminder that has come round shows as "Due", earlier ones as "Sent".
                    const latest = past && !(SCHEDULE[i + 1] && addTime(coe, SCHEDULE[i + 1].months, SCHEDULE[i + 1].days) <= today);
                    const state = latest ? "Due" : past ? "Sent" : "Upcoming";
                    return (
                      <li key={s.title} className="relative pb-[18px] last:pb-0">
                        <span
                          aria-hidden="true"
                          className={cn(
                            "absolute top-1 -left-[21px] h-3 w-3 rounded-full border-2",
                            state === "Sent" && "border-[#0f8a5f] bg-[#0f8a5f]",
                            state === "Due" && "border-[#f59e0b] bg-[#f59e0b]",
                            state === "Upcoming" && "border-[#00b4d8] bg-card",
                          )}
                        />
                        <div className="flex items-start justify-between gap-3">
                          <p className="font-bold text-foreground">{s.title}</p>
                          <span
                            className={cn(
                              "shrink-0 rounded-full px-2.5 py-[3px] text-[11.5px] font-semibold whitespace-nowrap",
                              state === "Sent" && "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300",
                              state === "Due" && "bg-[#fdf1dc] text-[#a15c07] dark:bg-amber-950/40 dark:text-amber-300",
                              state === "Upcoming" && "bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]",
                            )}
                          >
                            {state}
                          </span>
                        </div>
                        <p className="text-xs text-[#7890a3] tabular-nums">{fmt(when)}</p>
                        <p className="mt-0.5 text-[13px] text-[#3d5468] dark:text-muted-foreground">{s.body}</p>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          </div>
        </div>
      </PortalLayout>
    </ProtectedRoute>
  );
}
