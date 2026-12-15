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
import { BookOpen, Download, Search } from "lucide-react";

type Category = "Maintenance" | "Systems" | "Interior" | "Exterior" | "Warranty";
interface Section {
  id: string;
  title: string;
  category: Category;
  intro: string;
  points: string[];
}

const CATEGORIES: ("All" | Category)[] = ["All", "Maintenance", "Systems", "Interior", "Exterior", "Warranty"];

const SECTIONS: Section[] = [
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
    id: "warranty",
    title: "Your builder warranty",
    category: "Warranty",
    intro: "Your home is covered for one year from closing for defects in materials and workmanship.",
    points: [
      "Report issues through the Warranty Assistant or the Tickets page.",
      "Normal wear, homeowner damage and items listed as homeowner maintenance in this manual are not covered.",
      "Appliances and some systems carry their own manufacturer warranty. See Products.",
      "In an emergency (no heat in winter, major water leak, gas smell), call the emergency number on your dashboard.",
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
              <h1 className="text-2xl font-bold tracking-tight text-foreground md:text-3xl">Home Manual</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                How to care for your home, and what your warranty covers.
              </p>
            </div>
            {/* Demo: the browser's print dialog saves the manual as a PDF. */}
            <Button onClick={() => window.print()} className="gap-2">
              <Download className="h-4 w-4" aria-hidden="true" />
              Download PDF
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-3 print:hidden">
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search the manual"
                aria-label="Search the manual"
                className="pl-9"
              />
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by topic">
              {CATEGORIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCategory(c)}
                  aria-pressed={category === c}
                  className={cn(
                    "rounded-full border px-3 py-1 text-sm font-medium transition-colors",
                    category === c ? "border-primary bg-primary text-primary-foreground" : "bg-card text-foreground hover:bg-muted",
                  )}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
            <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
              {/* Manual cover. Demo: generated from the builder's name until the builder uploads one. */}
              <div className="flex aspect-[3/4] flex-col justify-between rounded-xl bg-primary p-5 text-primary-foreground shadow-xs">
                <BookOpen className="h-8 w-8 opacity-80" aria-hidden="true" />
                <div>
                  <p className="text-xs tracking-wide opacity-70">{builder}</p>
                  <p className="mt-1 font-serif text-3xl leading-tight font-semibold">Homeowner Manual</p>
                  <p className="mt-2 text-xs opacity-70">Care, maintenance and warranty</p>
                </div>
              </div>
              <nav aria-label="Manual sections" className="hidden rounded-xl border bg-card p-3 lg:block print:hidden">
                <ul className="space-y-0.5 text-sm">
                  {visible.map((s) => (
                    <li key={s.id}>
                      <a href={`#${s.id}`} onClick={() => setTarget(s.id)} className="block rounded-md px-2 py-1.5 text-foreground hover:bg-muted">
                        {s.title}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            </aside>

            <div className="space-y-4">
              {visible.map((s) => (
                <section key={s.id} id={s.id} className={cn("scroll-mt-6 rounded-xl border bg-card p-5 shadow-xs", target === s.id && "ring-2 ring-primary")}>
                  <p className="text-xs font-medium text-muted-foreground">{s.category}</p>
                  <h2 className="mt-0.5 text-lg font-bold text-foreground">{s.title}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{s.intro}</p>
                  <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-foreground">
                    {s.points.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                </section>
              ))}
              {visible.length === 0 && (
                <div className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">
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
