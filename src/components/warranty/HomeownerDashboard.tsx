"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { Bot, BookOpen, FileText, Home, Phone, Plus } from "lucide-react";

type TicketStatus = "OPEN" | "DISPATCHED" | "RESOLVED";
type TicketPriority = "NORMAL" | "MEDIUM" | "HIGH" | "URGENT";

interface OpenTicket {
  id: string;
  issueType: string | null;
  priority: TicketPriority;
  status: TicketStatus;
  property?: { address: string } | null;
}

interface HomeSummary {
  address: string;
  city: string | null;
  state: string | null;
  zipCode: string | null;
  community: string | null;
  coeDate: string | null;
  coverageEnd: string | null;
  photoUrl: string | null;
  builder: string | null;
}

interface Summary {
  openTickets: OpenTicket[];
  home: HomeSummary | null;
  builderPhone: string | null;
}

const PRIORITY_STYLE: Record<TicketPriority, string> = {
  URGENT: "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/30 dark:text-rose-300 dark:ring-rose-900",
  HIGH: "bg-orange-50 text-orange-700 ring-orange-200 dark:bg-orange-950/30 dark:text-orange-300 dark:ring-orange-900",
  MEDIUM: "bg-indigo-50 text-indigo-700 ring-indigo-200 dark:bg-indigo-950/30 dark:text-indigo-300 dark:ring-indigo-900",
  NORMAL: "bg-slate-50 text-slate-600 ring-slate-200 dark:bg-slate-900/40 dark:text-slate-300 dark:ring-slate-800",
};
const STATUS_STYLE: Record<TicketStatus, string> = {
  OPEN: "bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950/30 dark:text-sky-300 dark:ring-sky-900",
  DISPATCHED: "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/30 dark:text-amber-300 dark:ring-amber-900",
  RESOLVED: "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:ring-emerald-900",
};

const titleCase = (value: string) => value.charAt(0) + value.slice(1).toLowerCase();
const formatDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : null;

// Regular home care, due at the end of each month, quarter and half-year. Each links to its section
// of the home manual.
function upcomingMaintenance(today: Date) {
  const endOfMonth = (year: number, month: number) => new Date(year, month + 1, 0);
  const y = today.getFullYear();
  const m = today.getMonth();
  const items = [
    { name: "Monthly maintenance", due: endOfMonth(y, m), anchor: "monthly" },
    { name: "Quarterly maintenance", due: endOfMonth(y, Math.floor(m / 3) * 3 + 2), anchor: "quarterly" },
    { name: "Semiannual maintenance", due: endOfMonth(y, m < 6 ? 5 : 11), anchor: "semiannual" },
    { name: "Monthly maintenance", due: endOfMonth(y, m + 1), anchor: "monthly" },
  ];
  return items.sort((a, b) => a.due.getTime() - b.due.getTime());
}

const card = "rounded-xl border bg-card p-5 shadow-xs";

export function HomeownerDashboard() {
  const { user } = useAuth();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api
      .get<Summary>("/api/dashboard/homeowner")
      .then(setSummary)
      .catch((error) => {
        console.error("Error fetching homeowner dashboard:", error);
        setFailed(true);
      })
      .finally(() => setLoading(false));
  }, []);

  const home = summary?.home;
  const firstName = (user?.name || "").trim().split(/\s+/)[0];
  const today = new Date();
  const maintenance = upcomingMaintenance(today);
  const dueThisMonth = maintenance.filter((item) => item.due.getMonth() === today.getMonth()).length;
  const monthName = today.toLocaleDateString("en-US", { month: "long" });

  const actions = [
    { label: "New warranty request", hint: "Tell us what needs fixing", href: "/warranty/chat", icon: Plus, primary: true },
    { label: "Ask the Warranty Assistant", hint: "Quick answers, any time", href: "/warranty/chat", icon: Bot },
    { label: "Home manual", hint: "Care guides and warranty terms", href: "/warranty/manual", icon: BookOpen },
    { label: "Documents", hint: "CC&Rs, forms and contacts", href: "/warranty/documents", icon: FileText },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground md:text-3xl">
          Welcome{firstName ? `, ${firstName}` : ""}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          See your home, your warranty requests, and upcoming maintenance in one place.
        </p>
      </div>

      <div className="grid gap-6 xl:grid-cols-5">
        {/* Your home */}
        <section aria-label="Your home" className={cn(card, "flex flex-col gap-5 xl:col-span-3")}>
          {loading ? (
            <Skeleton className="h-36 w-full" />
          ) : home ? (
            <div className="flex flex-col gap-5 sm:flex-row">
              <div className="relative h-40 w-full shrink-0 overflow-hidden rounded-lg bg-muted sm:h-36 sm:w-52">
                {home.photoUrl ? (
                  <img src={home.photoUrl} alt={`Your home at ${home.address}`} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-muted-foreground">
                    <Home className="h-8 w-8" aria-hidden="true" />
                    <span className="text-xs">No photo yet</span>
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <h2 className="text-xl font-bold leading-tight text-foreground">{home.address}</h2>
                <p className="text-sm text-muted-foreground">
                  {[home.city, [home.state, home.zipCode].filter(Boolean).join(" ")].filter(Boolean).join(", ")}
                </p>
                <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                  {[
                    ["Builder", home.builder],
                    ["Community", home.community],
                    ["Closed", formatDate(home.coeDate)],
                    ["Warranty until", formatDate(home.coverageEnd)],
                  ]
                    .filter(([, value]) => value)
                    .map(([label, value]) => (
                      <div key={label} className="contents">
                        <dt className="text-muted-foreground">{label}</dt>
                        <dd className="text-foreground">{value}</dd>
                      </div>
                    ))}
                </dl>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              {failed ? "Could not load your home. Refresh the page to try again." : "Your builder hasn't added your home yet."}
            </p>
          )}

          {summary?.builderPhone && (
            <a
              href={`tel:${summary.builderPhone.replace(/[^\d+]/g, "")}`}
              className="mt-auto flex items-center justify-between rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-800 transition-colors hover:bg-rose-100 dark:bg-rose-950/30 dark:text-rose-200 dark:hover:bg-rose-950/50"
            >
              <span className="flex items-center gap-2">
                <Phone className="h-4 w-4" aria-hidden="true" />
                Call your builder
              </span>
              <span className="font-semibold tabular-nums">{summary.builderPhone}</span>
            </a>
          )}
        </section>

        {/* Quick actions */}
        <section aria-labelledby="quick-actions" className={cn(card, "xl:col-span-2")}>
          <h2 id="quick-actions" className="text-lg font-bold text-foreground">Quick actions</h2>
          <p className="text-sm text-muted-foreground">What would you like to do?</p>
          <div className="mt-4 grid grid-cols-2 gap-3">
            {actions.map(({ label, hint, href, icon: Icon, primary }) => (
              <Link
                key={label}
                href={href}
                className={cn(
                  "flex flex-col gap-2 rounded-lg border p-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                  primary
                    ? "border-primary bg-primary text-primary-foreground hover:bg-primary/90"
                    : "bg-muted/40 text-foreground hover:bg-muted",
                )}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span className="font-semibold leading-tight">{label}</span>
                <span className={cn("text-xs", primary ? "text-primary-foreground/75" : "text-muted-foreground")}>{hint}</span>
              </Link>
            ))}
          </div>
        </section>
      </div>

      <div className="grid gap-6 xl:grid-cols-5">
        {/* Open warranty requests */}
        <section aria-labelledby="open-requests" className={cn(card, "xl:col-span-3")}>
          <h2 id="open-requests" className="text-lg font-bold text-foreground">Open Warranty Requests</h2>
          <p className="text-sm text-muted-foreground">Where each request stands right now</p>
          {loading ? (
            <Skeleton className="mt-4 h-28 w-full" />
          ) : summary?.openTickets.length ? (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-120 text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Home</th>
                    <th className="py-2 pr-3 font-medium">Issue</th>
                    <th className="py-2 pr-3 font-medium">Priority</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2"><span className="sr-only">Open</span></th>
                  </tr>
                </thead>
                <tbody>
                  {summary.openTickets.map((ticket) => (
                    <tr key={ticket.id} className="border-b last:border-0">
                      <td className="max-w-48 truncate py-2.5 pr-3 text-foreground">{ticket.property?.address ?? "—"}</td>
                      <td className="py-2.5 pr-3 text-foreground">{ticket.issueType || "Warranty request"}</td>
                      <td className="py-2.5 pr-3">
                        <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium ring-1", PRIORITY_STYLE[ticket.priority])}>
                          {titleCase(ticket.priority)}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium ring-1", STATUS_STYLE[ticket.status])}>
                          {titleCase(ticket.status)}
                        </span>
                      </td>
                      <td className="py-2.5 text-right">
                        <Link href={`/warranty/tickets/${ticket.id}`} className="font-medium text-primary hover:underline dark:text-foreground">
                          View
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-4 text-sm text-muted-foreground">
              No open requests. Something not right?{" "}
              <Link href="/warranty/chat" className="font-medium text-primary underline dark:text-foreground">Start a warranty request</Link>
            </p>
          )}
          <Link href="/warranty/tickets" className="mt-4 inline-block text-sm font-medium text-primary hover:underline dark:text-foreground">
            See all warranty claims
          </Link>
        </section>

        {/* Coming up */}
        <section aria-labelledby="coming-up" className={cn(card, "xl:col-span-2")}>
          <h2 id="coming-up" className="text-lg font-bold text-foreground">Coming up</h2>
          <p className="text-sm text-muted-foreground">
            {dueThisMonth} maintenance {dueThisMonth === 1 ? "task" : "tasks"} due in {monthName}
          </p>
          <ul className="mt-3 divide-y">
            {maintenance.map((item) => (
              <li key={`${item.name}-${item.due.toISOString()}`} className="flex items-center gap-3 py-2.5">
                <span className="flex w-11 shrink-0 flex-col items-center rounded-md bg-muted py-1 leading-none">
                  <span className="text-base font-bold tabular-nums text-foreground">{item.due.getDate()}</span>
                  <span className="text-[11px] text-muted-foreground">
                    {item.due.toLocaleDateString("en-US", { month: "short" })}
                  </span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">{item.name}</span>
                  <span className="block text-xs text-muted-foreground">Home care checklist</span>
                </span>
                <Link href={`/warranty/manual#${item.anchor}`} className="text-sm font-medium text-primary hover:underline dark:text-foreground">
                  View
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
