"use client";

// Homeowner local information. Demo page: the places are sample data (client: static pages are fine
// for the demo; this section is optional). Later the builder fills it in per community.
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { GraduationCap, Landmark, PlugZap, Recycle, Siren } from "lucide-react";
import type { LucideIcon } from "lucide-react";

// value: a phone number (shown as a call link) or plain text such as a pickup day or distance.
interface Place {
  name: string;
  value: string;
}

const GROUPS: { title: string; icon: LucideIcon; places: Place[] }[] = [
  {
    title: "Emergency",
    icon: Siren,
    places: [
      { name: "Police and fire", value: "911" },
      { name: "Hospitals and urgent care", value: "(562) 555-0110" },
    ],
  },
  {
    title: "Utilities",
    icon: PlugZap,
    places: [
      { name: "Metro Gas", value: "(800) 555-0142" },
      { name: "City Water Department", value: "(562) 555-0190" },
      { name: "Electric utility", value: "(800) 555-0177" },
    ],
  },
  {
    title: "Trash and recycling",
    icon: Recycle,
    places: [
      { name: "Trash pickup", value: "Mondays" },
      { name: "Recycling pickup", value: "Every other Thursday" },
      { name: "County Recycling Center", value: "(562) 555-0133" },
    ],
  },
  {
    title: "Schools",
    icon: GraduationCap,
    places: [
      { name: "Maple Ridge Elementary", value: "1.2 mi" },
      { name: "Cedar Valley Middle School", value: "2.4 mi" },
      { name: "Lakeview High School", value: "3.1 mi" },
    ],
  },
  {
    title: "City and county",
    icon: Landmark,
    places: [
      { name: "City Hall", value: "(562) 555-0100" },
      { name: "Water and sewer billing", value: "(562) 555-0191" },
    ],
  },
];

const isPhone = (v: string) => /^\(?\d[\d\s().-]*$/.test(v);

export default function LocalInfoPage() {
  return (
    <ProtectedRoute allowedRoles={["admin", "staff", "homeowner"]}>
      <PortalLayout>
        <div className="space-y-6">
          <div>
            <h1 className="text-[30px] leading-[1.05] font-bold tracking-tight text-foreground md:text-[32px]">Local Information</h1>
            <p className="mt-1.5 text-[15px] text-[#3d5468] dark:text-muted-foreground">Utilities, schools and services near your new home.</p>
          </div>

          <div className="grid gap-[22px] md:grid-cols-2 xl:grid-cols-3">
            {GROUPS.map((g) => (
              <section
                key={g.title}
                className="self-start rounded-[20px] border bg-card p-5 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)] md:p-[22px]"
              >
                <div className="mb-4 flex items-start gap-3">
                  <span className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/10 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                    <g.icon className="h-[18px] w-[18px]" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-lg leading-tight font-bold tracking-tight text-foreground">{g.title}</h2>
                    <p className="mt-0.5 text-[13px] text-[#7890a3]">{g.places.length} places</p>
                  </div>
                </div>
                <ul className="divide-y">
                  {g.places.map((p) => (
                    <li key={p.name} className="flex items-center justify-between gap-3 py-[11px]">
                      <p className="min-w-0 font-medium text-foreground">{p.name}</p>
                      {isPhone(p.value) ? (
                        <a
                          href={`tel:${p.value.replace(/[^\d]/g, "")}`}
                          className="shrink-0 font-semibold whitespace-nowrap text-[#00729e] tabular-nums hover:underline dark:text-[#90e0ef]"
                        >
                          {p.value}
                        </a>
                      ) : (
                        <span className="shrink-0 text-right font-semibold text-[#00729e] dark:text-[#90e0ef]">{p.value}</span>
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
