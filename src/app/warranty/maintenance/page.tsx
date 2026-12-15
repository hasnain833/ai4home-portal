"use client";

// Homeowner maintenance schedule. Demo page: the schedule is sample data, and "Complete" is kept in
// the browser only (client: static pages without real functionality are fine for the demo).
import { useMemo, useState } from "react";
import Link from "next/link";
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CheckCircle2, ChevronLeft, ChevronRight } from "lucide-react";

type Kind = "required" | "suggested";
interface Task {
  id: string;
  item: string;
  model: string;
  notice: string;
  kind: Kind;
  day: number | "last";
  manual: string;
}

// What is due each month: product care on the 5th, the manual's checklists at month end.
function tasksFor(month: number): Task[] {
  const tasks: Task[] = [
    { id: "tub", item: "Bath Tub", model: "Bath Tub", notice: "Monthly bathtub maintenance", kind: "required", day: 5, manual: "monthly" },
    { id: "tub-wax", item: "Bath Tub", model: "Bath Tub", notice: "Wax unit", kind: "suggested", day: 5, manual: "monthly" },
    { id: "hood", item: "Range Hood", model: "Hood filter", notice: "Clean the hood and filter screen", kind: "required", day: 5, manual: "monthly" },
    { id: "manual-monthly", item: "Maintenance Manual", model: "", notice: "Monthly maintenance", kind: "required", day: "last", manual: "monthly" },
  ];
  if (month % 3 === 2) {
    tasks.push(
      { id: "hvac", item: "HVAC", model: "Air filter", notice: "Replace the return-air filter", kind: "required", day: 15, manual: "quarterly" },
      { id: "manual-quarterly", item: "Maintenance Manual", model: "", notice: "Quarterly maintenance", kind: "required", day: "last", manual: "quarterly" },
    );
  }
  if (month === 5 || month === 11) {
    tasks.push(
      { id: "smoke", item: "Smoke Detectors", model: "", notice: "Test alarms and replace batteries", kind: "suggested", day: 15, manual: "semiannual" },
      { id: "manual-semiannual", item: "Maintenance Manual", model: "", notice: "Semiannual maintenance", kind: "required", day: "last", manual: "semiannual" },
    );
  }
  return tasks;
}

const KIND_STYLE: Record<Kind, { label: string; badge: string }> = {
  required: { label: "Required", badge: "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/30 dark:text-rose-300 dark:ring-rose-900" },
  suggested: { label: "Suggested", badge: "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/30 dark:text-amber-300 dark:ring-amber-900" },
};

export default function MaintenancePage() {
  const today = new Date();
  const [cursor, setCursor] = useState({ year: today.getFullYear(), month: today.getMonth() });
  const [done, setDone] = useState<Set<string>>(new Set());
  const [onlyOpen, setOnlyOpen] = useState(false);

  const lastDay = new Date(cursor.year, cursor.month + 1, 0).getDate();
  const monthLabel = new Date(cursor.year, cursor.month, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const key = (t: Task) => `${cursor.year}-${cursor.month}-${t.id}`;

  const rows = useMemo(() => {
    return tasksFor(cursor.month)
      .map((t) => ({ ...t, date: new Date(cursor.year, cursor.month, t.day === "last" ? lastDay : t.day) }))
      .sort((a, b) => a.date.getTime() - b.date.getTime());
  }, [cursor, lastDay]);
  const visible = onlyOpen ? rows.filter((t) => !done.has(key(t))) : rows;
  const openCount = rows.filter((t) => !done.has(key(t))).length;

  const move = (step: number) =>
    setCursor(({ year, month }) => {
      const d = new Date(year, month + step, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  const toggle = (id: string) =>
    setDone((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <ProtectedRoute allowedRoles={["admin", "staff", "homeowner"]}>
      <PortalLayout>
        <div className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground md:text-3xl">Maintenance Schedule</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Care for your home&apos;s products and the tasks from your home manual, month by month.
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-lg border bg-card p-1">
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => move(-1)} aria-label="Previous month">
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="min-w-36 text-center text-sm font-semibold tabular-nums">{monthLabel}</span>
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => move(1)} aria-label="Next month">
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <section className="rounded-xl border bg-card shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
              <div>
                <h2 className="text-lg font-bold text-foreground">Items</h2>
                <p className="text-sm text-muted-foreground">
                  {openCount === 0 ? "Everything this month is done." : `${openCount} of ${rows.length} still to do`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                {(Object.keys(KIND_STYLE) as Kind[]).map((k) => (
                  <span key={k} className={cn("rounded-full px-2 py-0.5 font-medium ring-1", KIND_STYLE[k].badge)}>
                    {KIND_STYLE[k].label}
                  </span>
                ))}
                <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-primary"
                    checked={onlyOpen}
                    onChange={(e) => setOnlyOpen(e.target.checked)}
                  />
                  Only not completed
                </label>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-160 text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="px-5 py-2.5 font-medium">Item</th>
                    <th className="py-2.5 pr-4 font-medium">Model</th>
                    <th className="py-2.5 pr-4 font-medium">Task</th>
                    <th className="py-2.5 pr-4 font-medium">Type</th>
                    <th className="py-2.5 pr-4 font-medium">Due</th>
                    <th className="py-2.5 pr-5"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((t) => {
                    const isDone = done.has(key(t));
                    return (
                      <tr key={t.id} className={cn("border-b last:border-0", isDone && "text-muted-foreground")}>
                        <td className={cn("px-5 py-3 font-medium", isDone ? "line-through" : "text-foreground")}>{t.item}</td>
                        <td className="py-3 pr-4">{t.model || "—"}</td>
                        <td className={cn("py-3 pr-4", isDone && "line-through")}>{t.notice}</td>
                        <td className="py-3 pr-4">
                          <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium ring-1", KIND_STYLE[t.kind].badge)}>
                            {KIND_STYLE[t.kind].label}
                          </span>
                        </td>
                        <td className="py-3 pr-4 tabular-nums">
                          {t.date.toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                        </td>
                        <td className="py-3 pr-5">
                          <div className="flex items-center justify-end gap-3">
                            <Link href={`/warranty/manual#${t.manual}`} className="font-medium text-primary hover:underline dark:text-foreground">
                              View
                            </Link>
                            <Button
                              size="sm"
                              variant={isDone ? "ghost" : "outline"}
                              className="h-8 gap-1.5"
                              onClick={() => toggle(key(t))}
                              aria-pressed={isDone}
                            >
                              {isDone && <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />}
                              {isDone ? "Done" : "Complete"}
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {visible.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-5 py-8 text-center text-muted-foreground">
                        All done for {monthLabel}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {openCount > 0 && (
              <div className="flex justify-end border-t px-5 py-3">
                <Button size="sm" onClick={() => setDone((prev) => new Set([...prev, ...rows.map(key)]))}>
                  Complete all
                </Button>
              </div>
            )}
          </section>
        </div>
      </PortalLayout>
    </ProtectedRoute>
  );
}
