"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api, errorMessage } from "@/lib/api";
import { shrinkImage } from "@/lib/shrink-image";
import { useAuth } from "@/contexts/AuthContext";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { Bot, BookOpen, CalendarClock, Camera, ChevronRight, ClipboardList, FileText, Home, Loader2, Phone, Plus, Sparkles } from "lucide-react";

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

const card = "rounded-2xl border bg-card p-5 md:p-6";
const iconTile = "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/12 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]";
const pillLink = "inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold text-[#00729e] transition-colors hover:border-[#00b4d8] hover:bg-[#00b4d8]/10 dark:text-[#90e0ef]";

function SectionTitle({ id, icon: Icon, title, hint }: { id?: string; icon: typeof Home; title: string; hint: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className={iconTile}><Icon className="h-4.5 w-4.5" aria-hidden="true" /></span>
      <div className="min-w-0">
        <h2 id={id} className="text-lg font-bold leading-tight text-foreground sm:text-xl">{title}</h2>
        <p className="text-sm text-muted-foreground">{hint}</p>
      </div>
    </div>
  );
}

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

  // The homeowner can add or change their own house photo (same upload the builder's team uses).
  const photoInput = useRef<HTMLInputElement>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState("");

  const uploadPhoto = async (file: File) => {
    if (!user) return;
    setPhotoError("");
    setPhotoBusy(true);
    try {
      const photo = await shrinkImage(file);
      // Same types the server accepts. An iPhone HEIC photo the browser cannot convert stops here.
      if (!["image/jpeg", "image/png", "image/gif", "image/webp"].includes(photo.type)) {
        return setPhotoError("This photo type can't be used. Choose a JPG or PNG photo.");
      }
      // Hosting rejects requests over about 4.5 MB.
      if (photo.size > 4 * 1024 * 1024) return setPhotoError("That photo is over 4 MB. Choose a smaller one.");
      const body = new FormData();
      body.append("file", photo);
      const updated = await api.post<{ photoUrl: string | null }>(`/api/homeowners/${user.id}/house-photo`, body);
      setSummary((prev) => (prev?.home ? { ...prev, home: { ...prev.home, photoUrl: updated.photoUrl } } : prev));
    } catch (e) {
      setPhotoError(errorMessage(e));
    } finally {
      setPhotoBusy(false);
    }
  };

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
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl md:text-4xl">
          Welcome{firstName ? `, ${firstName}` : ""}
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground sm:text-[15px]">
          See your home, your warranty requests, and upcoming maintenance in one place.
        </p>
      </div>

      <div className="grid gap-6 xl:grid-cols-5">
        {/* Your home */}
        <section aria-label="Your home" className={cn(card, "flex flex-col overflow-hidden p-0 md:p-0 xl:col-span-3")}>
          {loading ? (
            <div className="p-5 md:p-6"><Skeleton className="h-44 w-full" /></div>
          ) : home ? (
            <>
              {/* Photo banner with the address on top */}
              <div className="relative h-48 w-full overflow-hidden bg-gradient-to-br from-[#0e3a57] via-[#0b4a68] to-[#00729e] sm:h-52">
                {home.photoUrl ? (
                  <img src={home.photoUrl} alt={`Your home at ${home.address}`} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center pb-10 text-white/35">
                    <Home className="h-12 w-12" strokeWidth={1.4} aria-hidden="true" />
                  </div>
                )}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent via-[#050f1b]/20 to-[#050f1b]/85" />
                <input
                  ref={photoInput}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void uploadPhoto(file);
                  }}
                />
                <button
                  type="button"
                  onClick={() => photoInput.current?.click()}
                  disabled={photoBusy}
                  className="absolute top-3 right-3 inline-flex h-9 items-center gap-2 rounded-full border border-white/25 bg-[#050f1b]/45 px-3.5 text-xs font-semibold text-white backdrop-blur-md transition-colors hover:bg-[#050f1b]/65 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-80"
                >
                  {photoBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Camera className="h-4 w-4" aria-hidden="true" />}
                  {photoBusy ? "Uploading…" : home.photoUrl ? "Change photo" : "Add a photo"}
                </button>
                {photoError && (
                  <p role="alert" className="absolute top-14 right-3 left-3 rounded-xl bg-red-600/90 px-3 py-2 text-xs font-medium text-white sm:left-auto sm:max-w-xs">
                    {photoError}
                  </p>
                )}
                <div className="absolute inset-x-5 bottom-4 text-white">
                  <h2 className="text-xl font-bold leading-tight sm:text-2xl md:text-[1.7rem]">{home.address}</h2>
                  <p className="text-sm text-white/85">
                    {[home.city, [home.state, home.zipCode].filter(Boolean).join(" ")].filter(Boolean).join(", ")}
                  </p>
                </div>
              </div>
              <div className={cn("px-5 pt-5 md:px-6", !summary?.builderPhone && "pb-5 md:pb-6")}>
                <dl className="grid grid-cols-1 gap-2.5 text-sm min-[420px]:grid-cols-2 2xl:grid-cols-4">
                  {[
                    ["Builder", home.builder],
                    ["Community", home.community],
                    ["Closed", formatDate(home.coeDate)],
                    ["Warranty until", formatDate(home.coverageEnd)],
                  ]
                    .filter(([, value]) => value)
                    .map(([label, value]) => (
                      <div
                        key={label}
                        className={cn(
                          "rounded-xl border px-3 py-2.5",
                          label === "Warranty until"
                            ? "border-[#00b4d8]/40 bg-[#00b4d8]/10"
                            : "bg-muted/40",
                        )}
                      >
                        <dt className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</dt>
                        <dd className={cn("mt-0.5 font-semibold text-foreground", label === "Warranty until" && "text-[#00729e] dark:text-[#90e0ef]")}>{value}</dd>
                      </div>
                    ))}
                </dl>
              </div>
            </>
          ) : (
            <p className="p-5 text-sm text-muted-foreground md:p-6">
              {failed ? "Could not load your home. Refresh the page to try again." : "Your builder hasn't added your home yet."}
            </p>
          )}

          {summary?.builderPhone && (
            <div className="mt-auto px-5 pb-5 pt-4 md:px-6 md:pb-6">
            <a
              href={`tel:${summary.builderPhone.replace(/[^\d+]/g, "")}`}
              className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl border border-[#00b4d8]/30 bg-gradient-to-r from-[#00b4d8]/12 to-transparent px-4 py-3 text-sm font-medium text-foreground transition-colors hover:border-[#00b4d8]/60 hover:from-[#00b4d8]/20"
            >
              <span className="flex items-center gap-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#00729e] text-white dark:bg-[#00b4d8] dark:text-[#050f1b]">
                  <Phone className="h-4 w-4" aria-hidden="true" />
                </span>
                Call your builder
              </span>
              <span className="font-semibold tabular-nums text-[#00729e] dark:text-[#90e0ef]">{summary.builderPhone}</span>
            </a>
            </div>
          )}
        </section>

        {/* Quick actions */}
        <section aria-labelledby="quick-actions" className={cn(card, "xl:col-span-2")}>
          <SectionTitle id="quick-actions" icon={Sparkles} title="Quick actions" hint="What would you like to do?" />
          <div className="mt-4 grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
            {actions.map(({ label, hint, href, icon: Icon, primary }) => (
              <Link
                key={label}
                href={href}
                className={cn(
                  "group flex flex-col gap-2 rounded-xl border p-4 text-sm transition-all hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                  primary
                    ? "border-transparent bg-gradient-to-br from-[#00729e] to-[#00b4d8] text-white shadow-[0_10px_24px_-14px_rgba(0,114,158,0.9)]"
                    : "bg-muted/30 text-foreground hover:border-[#00b4d8]/60 hover:bg-[#00b4d8]/5",
                )}
              >
                <span className={cn("mb-1 flex h-9 w-9 items-center justify-center rounded-xl", primary ? "bg-white/20 text-white" : iconTile)}>
                  <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                </span>
                <span className="font-semibold leading-tight">{label}</span>
                <span className={cn("text-xs", primary ? "text-white/80" : "text-muted-foreground")}>{hint}</span>
              </Link>
            ))}
          </div>
        </section>
      </div>

      <div className="grid gap-6 xl:grid-cols-5">
        {/* Open warranty requests */}
        <section aria-labelledby="open-requests" className={cn(card, "xl:col-span-3")}>
          <SectionTitle id="open-requests" icon={ClipboardList} title="Open Warranty Requests" hint="Where each request stands right now" />
          {loading ? (
            <Skeleton className="mt-4 h-28 w-full" />
          ) : summary?.openTickets.length ? (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-120 text-sm">
                <thead>
                  <tr className="border-b text-left text-[10.5px] uppercase tracking-wider text-muted-foreground">
                    <th className="py-2 pr-3 font-semibold">Home</th>
                    <th className="py-2 pr-3 font-semibold">Issue</th>
                    <th className="py-2 pr-3 font-semibold">Priority</th>
                    <th className="py-2 pr-3 font-semibold">Status</th>
                    <th className="py-2"><span className="sr-only">Open</span></th>
                  </tr>
                </thead>
                <tbody>
                  {summary.openTickets.map((ticket) => (
                    <tr key={ticket.id} className="border-b transition-colors last:border-0 hover:bg-muted/40">
                      <td className="max-w-48 truncate py-3 pr-3 font-medium text-foreground">{ticket.property?.address ?? "—"}</td>
                      <td className="py-3 pr-3 text-foreground">{ticket.issueType || "Warranty request"}</td>
                      <td className="py-3 pr-3">
                        <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium ring-1", PRIORITY_STYLE[ticket.priority])}>
                          {titleCase(ticket.priority)}
                        </span>
                      </td>
                      <td className="py-3 pr-3">
                        <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium ring-1", STATUS_STYLE[ticket.status])}>
                          {titleCase(ticket.status)}
                        </span>
                      </td>
                      <td className="py-3 text-right">
                        <Link href={`/warranty/tickets/${ticket.id}`} className={pillLink}>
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
          <Link href="/warranty/tickets" className="mt-5 inline-flex items-center gap-1 text-sm font-semibold text-[#00729e] hover:underline dark:text-[#90e0ef]">
            See all warranty claims
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </section>

        {/* Coming up */}
        <section aria-labelledby="coming-up" className={cn(card, "xl:col-span-2")}>
          <SectionTitle
            id="coming-up"
            icon={CalendarClock}
            title="Coming up"
            hint={`${dueThisMonth} maintenance ${dueThisMonth === 1 ? "task" : "tasks"} due in ${monthName}`}
          />
          <ul className="mt-4 divide-y">
            {maintenance.map((item) => (
              <li key={`${item.name}-${item.due.toISOString()}`} className="flex items-center gap-3 py-3">
                <span className="flex w-12 shrink-0 flex-col items-center gap-0.5 rounded-xl bg-[#00b4d8]/12 py-1.5 leading-none dark:bg-[#00b4d8]/15">
                  <span className="text-lg font-bold tabular-nums text-[#00729e] dark:text-[#90e0ef]">{item.due.getDate()}</span>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {item.due.toLocaleDateString("en-US", { month: "short" })}
                  </span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">{item.name}</span>
                  <span className="block text-xs text-muted-foreground">Home care checklist</span>
                </span>
                <Link href={`/warranty/manual#${item.anchor}`} className={pillLink}>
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
