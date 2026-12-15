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
import { CheckCircle2, Circle, Megaphone } from "lucide-react";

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
const card = "rounded-xl border bg-card shadow-xs";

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
            <h1 className="text-2xl font-bold tracking-tight text-foreground md:text-3xl">Announcements</h1>
            <p className="mt-1 text-sm text-muted-foreground">News from {builder}, and reminders timed to your closing date.</p>
          </div>

          <div className="grid gap-6 xl:grid-cols-5">
            <section className={cn(card, "self-start xl:col-span-3")}>
              <div className="border-b px-5 py-4">
                <h2 className="text-lg font-bold text-foreground">From {builder}</h2>
                <p className="text-sm text-muted-foreground">Updates for you and your community.</p>
              </div>
              <ul>
                {ANNOUNCEMENTS.map((a) => (
                  <li key={a.title} className="flex gap-4 border-b px-5 py-4 last:border-0">
                    <Megaphone className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground tabular-nums">{a.date}</p>
                      <p className="mt-0.5 font-semibold text-foreground">{a.title}</p>
                      <p className="mt-1 text-sm text-muted-foreground">{a.body}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            <section className={cn(card, "self-start xl:col-span-2")}>
              <div className="border-b px-5 py-4">
                <h2 className="text-lg font-bold text-foreground">Your notification schedule</h2>
                <p className="text-sm text-muted-foreground">
                  {coe ? `Counted from your closing on ${fmt(coe)}.` : "Starts from your closing date."}
                </p>
              </div>
              {loading ? (
                <div className="space-y-3 p-5">
                  {[0, 1, 2, 3].map((i) => (
                    <Skeleton key={i} className="h-10 w-full" />
                  ))}
                </div>
              ) : !coe ? (
                <p className="px-5 py-8 text-center text-sm text-muted-foreground">
                  Your closing date is not set yet. Reminders start once {builder} adds it.
                </p>
              ) : (
                <ol>
                  {SCHEDULE.map((s) => {
                    const when = addTime(coe, s.months, s.days);
                    const past = when <= today;
                    return (
                      <li key={s.title} className="flex gap-3 border-b px-5 py-3 last:border-0">
                        {past ? (
                          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-label="Sent" />
                        ) : (
                          <Circle className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-label="Upcoming" />
                        )}
                        <div className="min-w-0">
                          <p className={cn("font-medium", past ? "text-muted-foreground" : "text-foreground")}>{s.title}</p>
                          <p className="text-sm text-muted-foreground">{s.body}</p>
                          <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                            {past ? "Sent" : "Due"} {fmt(when)}
                          </p>
                        </div>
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
