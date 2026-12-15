"use client";

// Homeowner documents. Demo page: the documents and contacts are sample data (client: static pages
// are fine for the demo). Later builders upload these per community and per home.
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Download, FileText, Phone } from "lucide-react";

interface Doc {
  name: string;
  detail: string;
  size: string;
}

const GROUPS: { title: string; hint: string; docs: Doc[] }[] = [
  {
    title: "Community",
    hint: "Rules and information for your neighborhood.",
    docs: [
      { name: "CC&Rs", detail: "Covenants, conditions and restrictions", size: "PDF, 2.4 MB" },
      { name: "HOA rules and regulations", detail: "Parking, pets, trash, landscaping", size: "PDF, 860 KB" },
      { name: "Architectural guidelines", detail: "What needs HOA approval before you build or paint", size: "PDF, 1.1 MB" },
      { name: "Community map", detail: "Amenities, trails and mailbox locations", size: "PDF, 3.2 MB" },
    ],
  },
  {
    title: "Your homesite",
    hint: "Documents for your home and lot.",
    docs: [
      { name: "Plot plan", detail: "Lot lines, setbacks and easements", size: "PDF, 540 KB" },
      { name: "Floor plan", detail: "Your plan as built", size: "PDF, 1.8 MB" },
      { name: "Warranty certificate", detail: "Coverage starts on your closing date", size: "PDF, 210 KB" },
      { name: "Closing documents", detail: "Settlement statement and deed", size: "PDF, 4.6 MB" },
    ],
  },
];

const CONTACTS: { name: string; when: string; phone: string }[] = [
  { name: "Emergency services", when: "Fire, medical, police", phone: "911" },
  { name: "Gas company", when: "Gas smell or leak. Leave the house first, then call.", phone: "(800) 555-0142" },
  { name: "Electric utility", when: "Power outage or downed lines", phone: "(800) 555-0177" },
  { name: "Water utility", when: "Main break or no water", phone: "(800) 555-0123" },
  { name: "HOA management", when: "Common areas and community questions", phone: "(555) 555-0190" },
];

const card = "rounded-xl border bg-card shadow-xs";

export default function DocumentsPage() {
  const { user } = useAuth();
  const builder = user?.companyName || "your builder";

  return (
    <ProtectedRoute allowedRoles={["admin", "staff", "homeowner"]}>
      <PortalLayout>
        <div className="space-y-6">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground md:text-3xl">Documents</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Community and homesite documents from {builder}, and who to call in an emergency.
            </p>
          </div>

          <div className="grid gap-6 xl:grid-cols-5">
            <div className="space-y-6 xl:col-span-3">
              {GROUPS.map((g) => (
                <section key={g.title} className={card}>
                  <div className="border-b px-5 py-4">
                    <h2 className="text-lg font-bold text-foreground">{g.title}</h2>
                    <p className="text-sm text-muted-foreground">{g.hint}</p>
                  </div>
                  <ul>
                    {g.docs.map((d) => (
                      <li key={d.name} className="flex items-center gap-4 border-b px-5 py-3 last:border-0">
                        <FileText className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-foreground">{d.name}</p>
                          <p className="text-sm text-muted-foreground">
                            {d.detail} · {d.size}
                          </p>
                        </div>
                        {/* Demo: no files yet. Enabled once builders can upload documents. */}
                        <Button variant="outline" size="sm" className="gap-1.5" disabled title="Sample document">
                          <Download className="h-4 w-4" aria-hidden="true" />
                          Download
                        </Button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>

            <section className={`${card} self-start xl:col-span-2`}>
              <div className="border-b px-5 py-4">
                <h2 className="text-lg font-bold text-foreground">Emergency contacts</h2>
                <p className="text-sm text-muted-foreground">For a home emergency, call the number on your dashboard.</p>
              </div>
              <ul>
                {CONTACTS.map((c) => (
                  <li key={c.name} className="flex items-start justify-between gap-4 border-b px-5 py-3 last:border-0">
                    <div className="min-w-0">
                      <p className="font-medium text-foreground">{c.name}</p>
                      <p className="text-sm text-muted-foreground">{c.when}</p>
                    </div>
                    <a
                      href={`tel:${c.phone.replace(/[^\d]/g, "")}`}
                      className="flex shrink-0 items-center gap-1.5 font-medium whitespace-nowrap text-primary tabular-nums hover:underline dark:text-foreground"
                    >
                      <Phone className="h-4 w-4" aria-hidden="true" />
                      {c.phone}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      </PortalLayout>
    </ProtectedRoute>
  );
}
