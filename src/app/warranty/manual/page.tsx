"use client";

// Homeowner home manual. Demo page: the sections are sample content (client: static pages are fine
// for the demo). Later the content comes from the builder's Knowledge Base. The maintenance schedule,
// the dashboard and the Warranty Assistant link to sections by their id (/warranty/manual#hvac).
import { useEffect, useMemo, useState } from "react";
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Bookmark, ChevronRight, Download, Search, SearchX } from "lucide-react";

type Category = "Maintenance" | "Systems" | "Interior" | "Exterior" | "Warranty";
interface Section {
  id: string;
  title: string;
  category: Category;
  intro: string;
  points: string[];
}

// Coverage tiles shown on the warranty section (design 04).
const WARRANTY_TERMS = [
  { label: "Workmanship", value: "1 year" },
  { label: "Systems", value: "2 years" },
  { label: "Structural", value: "10 years", highlight: true },
];

const card = "rounded-[20px] border bg-card shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]";

// Colour of each topic's label (design only).
const CATEGORY_STYLE: Record<Category, string> = {
  Maintenance: "bg-[#e6f6ef] text-[#0f8a5f] dark:bg-emerald-950/40 dark:text-emerald-300",
  Systems: "bg-[#00729e]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]",
  Interior: "bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300",
  Exterior: "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
  Warranty: "bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/20 dark:text-[#90e0ef]",
};

const CATEGORIES: ("All" | Category)[] = ["All", "Warranty", "Maintenance", "Interior", "Exterior", "Systems"];

const SECTIONS: Section[] = [
  {
    id: "warranty",
    title: "Your builder warranty",
    category: "Warranty",
    intro:
      "Your home is covered by the builder warranty for one year from your closing date. Workmanship and materials on the items listed below are repaired or replaced at no cost to you. Send requests through the Warranty Assistant so the team can schedule a visit.",
    points: [
      "Report issues through the Warranty Assistant or the Tickets page.",
      "Normal wear, homeowner damage and items listed as homeowner maintenance in this manual are not covered.",
      "Appliances and some systems carry their own manufacturer warranty. See Products.",
      "In an emergency (no heat in winter, major water leak, gas smell), call the emergency number on your dashboard.",
    ],
  },
  {
    id: "monthly",
    title: "Monthly checklist",
    category: "Maintenance",
    intro: "Small jobs that keep things working and catch problems early.",
    points: [
      "Clean the range hood filter screen and wipe the hood.",
      "Clean bathtubs and showers with a non-abrasive cleaner. Wax acrylic units if you like.",
      "Run water in unused sinks and tubs to keep drain traps full.",
      "Check under sinks for drips or damp cabinet floors.",
    ],
  },
  {
    id: "quarterly",
    title: "Quarterly checklist",
    category: "Maintenance",
    intro: "Every three months, or more often with pets or building work nearby.",
    points: [
      "Replace the HVAC return-air filter. Write the date on the frame.",
      "Clean the garbage disposal with ice and citrus peel.",
      "Test GFCI outlets with the TEST and RESET buttons.",
      "Check door and window weatherstripping for gaps.",
    ],
  },
  {
    id: "semiannual",
    title: "Twice-yearly checklist",
    category: "Maintenance",
    intro: "In spring and fall, when the clocks change.",
    points: [
      "Test smoke and carbon monoxide alarms and replace the batteries.",
      "Clean gutters and make sure downspouts drain away from the house.",
      "Check exterior caulking around windows, doors and trim.",
      "Flush a few gallons from the water heater to remove sediment.",
    ],
  },
  {
    id: "drywall",
    title: "Drywall and paint",
    category: "Interior",
    intro: "New homes settle as the lumber dries, so small cracks and nail pops are normal.",
    points: [
      "Hairline cracks at corners and over doors are cosmetic.",
      "Touch up with the paint left at closing. Colors are listed in your closing packet.",
      "Clean flat paint gently with a damp sponge. Do not scrub.",
    ],
  },
  {
    id: "electrical",
    title: "Electrical",
    category: "Systems",
    intro: "Breakers trip to protect the circuit. Find the cause before you reset one.",
    points: [
      "Unplug the last item added if a breaker trips, then reset it once.",
      "GFCI outlets in kitchens, baths and outside can protect other outlets on the same circuit.",
      "Call an electrician for warm outlets, burning smells or breakers that keep tripping.",
    ],
  },
  {
    id: "flooring",
    title: "Flooring",
    category: "Interior",
    intro: "Each floor type needs different care. Check the product sheet in Products.",
    points: [
      "Use felt pads under furniture on wood and vinyl floors.",
      "Wipe spills right away. Standing water damages wood and laminate.",
      "Vacuum carpet weekly and spot-clean stains from the outside in.",
    ],
  },
  {
    id: "grading",
    title: "Grading and drainage",
    category: "Exterior",
    intro: "The ground around your home slopes so water runs away from the foundation.",
    points: [
      "Do not build up soil or mulch against the siding.",
      "Keep splash blocks under downspouts.",
      "Water can stand in the yard for up to 24 hours after heavy rain.",
    ],
  },
  {
    id: "hvac",
    title: "Heating and cooling (HVAC)",
    category: "Systems",
    intro: "Your system was balanced at closing. Rooms can still vary by a few degrees.",
    points: [
      "Keep supply and return vents clear of furniture and rugs.",
      "A dirty filter is the most common cause of poor airflow and frozen coils.",
      "Keep plants and debris 2 feet away from the outdoor unit.",
      "Book a professional service each spring and fall.",
    ],
  },
  {
    id: "plumbing",
    title: "Plumbing",
    category: "Systems",
    intro: "Know where your main water shut-off valve is before you need it.",
    points: [
      "Clean faucet aerators if the flow drops.",
      "Do not put grease, wipes or fibrous food in drains or the disposal.",
      "A running toilet is usually the flapper. Replace it before calling for service.",
      "Disconnect garden hoses before the first freeze.",
    ],
  },
  {
    id: "roof",
    title: "Roof and gutters",
    category: "Exterior",
    intro: "Walking on the roof can damage shingles and void the manufacturer's warranty.",
    points: [
      "Look for missing or lifted shingles after storms, from the ground.",
      "Keep gutters clear so water does not back up under the roof edge.",
      "Trim tree branches that touch the roof.",
    ],
  },
];

export default function ManualPage() {
  const { user } = useAuth();
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("All");
  const [query, setQuery] = useState("");

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return SECTIONS.filter(
      (s) =>
        (category === "All" || s.category === category) &&
        (!q || [s.title, s.intro, ...s.points].some((t) => t.toLowerCase().includes(q))),
    );
  }, [category, query]);

  const builder = user?.companyName || "Your builder";

  // Links like /warranty/manual#quarterly arrive before the sections render (the layout waits for the
  // signed-in user), so the browser's own jump misses. Scroll to and mark the section once it exists.
  const [target, setTarget] = useState("");
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!user || !id) return;
    const frame = requestAnimationFrame(() => {
      setTarget(id);
      document.getElementById(id)?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [user]);

  return (
    <ProtectedRoute allowedRoles={["admin", "staff", "homeowner"]}>
      <PortalLayout>
        <div className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4 print:hidden">
            <div>
              <h1 className="text-[30px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">Home Manual</h1>
              <p className="mt-1.5 text-[15px] text-[#3d5468] dark:text-muted-foreground">Care, maintenance and warranty for your home.</p>
            </div>
            <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
              <div className="relative w-full sm:w-[280px]">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-[18px] w-[18px] -translate-y-1/2 text-[#7890a3]" aria-hidden="true" />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search the manual"
                  aria-label="Search the manual"
                  className="h-11 rounded-[14px] bg-card pl-10 focus-visible:border-[#00b4d8] focus-visible:ring-[#00b4d8]/20"
                />
              </div>
              {/* Demo: the browser's print dialog saves the manual as a PDF. */}
              <Button onClick={() => window.print()} variant="outline" className="h-11 gap-2 rounded-xl px-4 font-semibold text-[#00729e] dark:text-[#90e0ef]">
                <Download className="h-4 w-4" aria-hidden="true" />
                Download PDF
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 print:hidden" role="group" aria-label="Filter by topic">
            {CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                aria-pressed={category === c}
                className={cn(
                  "rounded-full border px-3.5 py-[7px] text-[13px] font-medium transition-colors",
                  category === c
                    ? "border-[#0e2438] bg-[#0e2438] text-white dark:border-[#00b4d8] dark:bg-[#00b4d8] dark:text-[#050f1b]"
                    : "bg-card text-[#3d5468] hover:border-[#00b4d8]/60 hover:text-foreground dark:text-muted-foreground",
                )}
              >
                {c}
              </button>
            ))}
          </div>

          <div className="grid gap-[22px] lg:grid-cols-[260px_1fr]">
            <nav aria-label="Manual sections" className={cn(card, "hidden self-start p-3.5 lg:sticky lg:top-6 lg:block print:hidden")}>
              <p className="px-2 pt-1 pb-2 text-[10.5px] font-semibold tracking-[0.12em] text-[#7890a3] uppercase">Manual sections</p>
              <ul className="text-sm">
                {visible.map((s) => {
                  const on = target === s.id;
                  const Icon = on ? Bookmark : ChevronRight;
                  return (
                    <li key={s.id}>
                      <a
                        href={`#${s.id}`}
                        onClick={() => setTarget(s.id)}
                        className={cn(
                          "flex items-center gap-3 rounded-[10px] px-2.5 py-[9px] transition-colors",
                          on
                            ? "bg-[#00b4d8]/10 font-semibold text-[#00729e] dark:text-[#90e0ef]"
                            : "text-[#3d5468] hover:bg-muted hover:text-foreground dark:text-muted-foreground",
                        )}
                      >
                        <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                        <span className="truncate">{s.title}</span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </nav>

            <div className="min-w-0 space-y-4">
              {visible.map((s) => (
                <section key={s.id} id={s.id} className={cn(card, "scroll-mt-6 p-5 md:p-[22px]", target === s.id && "border-[#00b4d8] ring-4 ring-[#00b4d8]/15")}>
                  <div className="mb-2.5 flex flex-wrap items-center gap-3">
                    <span className={cn("inline-flex rounded-full px-2.5 py-[3px] text-[11.5px] font-semibold", CATEGORY_STYLE[s.category])}>{s.category}</span>
                    {s.category === "Warranty" && <span className="text-[12.5px] text-[#7890a3]">From {builder}</span>}
                  </div>
                  <h2 className={cn("font-bold tracking-tight text-foreground", s.category === "Warranty" ? "text-[22px]" : "text-xl")}>{s.title}</h2>
                  <p className="mt-2 text-sm leading-[1.65] text-[#3d5468] dark:text-muted-foreground">{s.intro}</p>
                  {s.id === "warranty" && (
                    <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
                      {WARRANTY_TERMS.map((t) => (
                        <div
                          key={t.label}
                          className={cn(
                            "rounded-[14px] border px-3 py-2.5",
                            t.highlight ? "border-[#00b4d8]/40 bg-[#00b4d8]/10" : "bg-[#f7fbfd] dark:bg-muted/30",
                          )}
                        >
                          <p className="text-[10.5px] font-semibold tracking-[0.1em] text-[#7890a3] uppercase">{t.label}</p>
                          <p className={cn("text-sm font-semibold", t.highlight ? "text-[#00729e] dark:text-[#90e0ef]" : "text-foreground")}>{t.value}</p>
                        </div>
                      ))}
                    </div>
                  )}
                  <ul className="mt-3 divide-y text-sm text-foreground">
                    {s.points.map((p) => (
                      <li key={p} className="flex items-start gap-3 py-2.5 leading-relaxed">
                        <span className="mt-0.5 h-5 w-5 shrink-0 rounded-md border-[1.5px]" aria-hidden="true" />
                        {p}
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              {visible.length === 0 && (
                <div className={cn(card, "flex flex-col items-center gap-3 p-10 text-center text-sm text-muted-foreground")}>
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-muted"><SearchX className="h-5 w-5" aria-hidden="true" /></span>
                  Nothing in the manual matches your search.
                </div>
              )}
            </div>
          </div>
        </div>
      </PortalLayout>
    </ProtectedRoute>
  );
}
