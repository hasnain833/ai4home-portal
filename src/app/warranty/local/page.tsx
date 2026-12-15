"use client";

// Homeowner local information. Demo page: the places are sample data (client: static pages are fine
// for the demo; this section is optional). Later the builder fills it in per community.
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { Building2, Flame, GraduationCap, HeartPulse, Recycle, Zap } from "lucide-react";
import type { LucideIcon } from "lucide-react";

interface Place {
  name: string;
  detail: string;
  phone?: string;
}

const GROUPS: { title: string; icon: LucideIcon; places: Place[] }[] = [
  {
    title: "Utilities",
    icon: Zap,
    places: [
      { name: "City Power & Light", detail: "Electric service. Start or move service online.", phone: "(800) 555-0177" },
      { name: "Metro Gas", detail: "Natural gas service and leak line", phone: "(800) 555-0142" },
      { name: "City Water Department", detail: "Water and sewer billing", phone: "(800) 555-0123" },
      { name: "FiberNet", detail: "Internet and TV providers serving the community", phone: "(800) 555-0166" },
    ],
  },
  {
    title: "Schools",
    icon: GraduationCap,
    places: [
      { name: "Maple Ridge Elementary", detail: "Grades K–5 · 1.2 miles", phone: "(555) 555-0110" },
      { name: "Cedar Valley Middle School", detail: "Grades 6–8 · 2.8 miles", phone: "(555) 555-0111" },
      { name: "Lakeview High School", detail: "Grades 9–12 · 4.1 miles", phone: "(555) 555-0112" },
    ],
  },
  {
    title: "Hospitals and urgent care",
    icon: HeartPulse,
    places: [
      { name: "St. Mary's Regional Hospital", detail: "24-hour emergency room · 6.3 miles", phone: "(555) 555-0150" },
      { name: "QuickCare Urgent Care", detail: "Open daily 8 am – 8 pm · 1.9 miles", phone: "(555) 555-0151" },
    ],
  },
  {
    title: "Police and fire",
    icon: Flame,
    places: [
      { name: "Emergency", detail: "Police, fire, medical", phone: "911" },
      { name: "County Sheriff, non-emergency", detail: "Noise, parking, reports", phone: "(555) 555-0130" },
      { name: "Fire Station 12", detail: "Closest station · 1.5 miles", phone: "(555) 555-0131" },
    ],
  },
  {
    title: "Trash and recycling",
    icon: Recycle,
    places: [
      { name: "Trash pickup", detail: "Mondays. Carts at the curb by 7 am." },
      { name: "Recycling pickup", detail: "Every other Thursday. No plastic bags in the blue cart." },
      { name: "County Recycling Center", detail: "Paint, batteries, electronics · Sat 9 am – 3 pm", phone: "(555) 555-0140" },
    ],
  },
  {
    title: "City and county",
    icon: Building2,
    places: [
      { name: "City Hall", detail: "Permits, property tax, voter registration", phone: "(555) 555-0100" },
      { name: "DMV", detail: "Update your address within 30 days of moving", phone: "(555) 555-0101" },
    ],
  },
];

export default function LocalInfoPage() {
  return (
    <ProtectedRoute allowedRoles={["admin", "staff", "homeowner"]}>
      <PortalLayout>
        <div className="space-y-6">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground md:text-3xl">Local Information</h1>
            <p className="mt-1 text-sm text-muted-foreground">Utilities, schools and services near your new home.</p>
          </div>

          <div className="grid gap-6 md:grid-cols-2 2xl:grid-cols-3">
            {GROUPS.map((g) => (
              <section key={g.title} className="self-start rounded-xl border bg-card shadow-xs">
                <div className="flex items-center gap-2 border-b px-5 py-4">
                  <g.icon className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                  <h2 className="text-lg font-bold text-foreground">{g.title}</h2>
                </div>
                <ul>
                  {g.places.map((p) => (
                    <li key={p.name} className="flex items-start justify-between gap-4 border-b px-5 py-3 last:border-0">
                      <div className="min-w-0">
                        <p className="font-medium text-foreground">{p.name}</p>
                        <p className="text-sm text-muted-foreground">{p.detail}</p>
                      </div>
                      {p.phone && (
                        <a
                          href={`tel:${p.phone.replace(/[^\d]/g, "")}`}
                          className="shrink-0 text-sm font-medium whitespace-nowrap text-primary tabular-nums hover:underline dark:text-foreground"
                        >
                          {p.phone}
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      </PortalLayout>
    </ProtectedRoute>
  );
}
