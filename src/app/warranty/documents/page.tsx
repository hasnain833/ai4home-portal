"use client";

// Homeowner documents. Demo page: the documents and contacts are sample data (client: static pages
// are fine for the demo). Later builders upload these per community and per home.
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { Button } from "@/components/ui/button";
import { Download, Droplet, Eye, FileText, Flame, FolderLock, LayoutPanelTop, Map, Phone, ShieldAlert, Siren, Trees, Zap, type LucideIcon } from "lucide-react";

interface Doc {
  name: string;
  type: string;
}

const GROUPS: { title: string; icon: LucideIcon; docs: Doc[] }[] = [
  { title: "Your homesite", icon: Map, docs: [{ name: "Plot plan", type: "PDF" }] },
  { title: "Your plan as built", icon: LayoutPanelTop, docs: [{ name: "Floor plan", type: "PDF" }] },
  {
    title: "Closing documents",
    icon: FolderLock,
    docs: [
      { name: "Settlement statement and deed", type: "PDF" },
      { name: "Warranty certificate", type: "PDF" },
    ],
  },
  {
    title: "Community",
    icon: Trees,
    docs: [
      { name: "Architectural guidelines", type: "PDF" },
      { name: "Community map", type: "PDF" },
      { name: "Common areas and community questions", type: "PDF" },
    ],
  },
];

const CONTACTS: { name: string; when: string; phone: string; icon: LucideIcon }[] = [
  { name: "Gas company", when: "Gas leak or smell", phone: "(800) 555-0142", icon: Flame },
  { name: "Electric utility", when: "Power outage or downed lines", phone: "(800) 555-0177", icon: Zap },
  { name: "Water utility", when: "Main break or no water", phone: "(562) 555-0190", icon: Droplet },
  { name: "Emergency services", when: "Police, fire, ambulance", phone: "911", icon: ShieldAlert },
];

const card = "rounded-[20px] border bg-card shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)]";
const iconTile = "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/12 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]";

export default function DocumentsPage() {
  return (
    <ProtectedRoute allowedRoles={["admin", "staff", "homeowner"]}>
      <PortalLayout>
        <div className="space-y-6">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl md:text-4xl">Documents</h1>
            <p className="mt-1.5 text-sm text-muted-foreground sm:text-[15px]">
              Your home&apos;s plans, closing papers and community guides.
            </p>
          </div>

          <div className="grid gap-6 lg:grid-cols-5">
            <div className="space-y-[18px] lg:col-span-3">
              {GROUPS.map((g) => {
                const GroupIcon = g.icon;
                return (
                  <section key={g.title} className={`${card} p-5 md:p-[22px]`}>
                    <div className="mb-3 flex items-start gap-3">
                      <span className={iconTile}><GroupIcon className="h-5 w-5" aria-hidden="true" /></span>
                      <div className="min-w-0">
                        <h2 className="text-lg font-bold leading-tight text-foreground sm:text-xl">{g.title}</h2>
                        <p className="text-sm text-muted-foreground">{g.docs.length} {g.docs.length === 1 ? "document" : "documents"}</p>
                      </div>
                    </div>
                    <ul className="divide-y">
                      {g.docs.map((d) => (
                        <li key={d.name} className="flex items-center gap-3 py-3 sm:gap-4">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-300">
                            <FileText className="h-[18px] w-[18px]" aria-hidden="true" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold leading-snug text-foreground">{d.name}</p>
                            <p className="text-xs text-muted-foreground">{d.type}</p>
                          </div>
                          {/* Demo: no files yet. Enabled once builders can upload documents. */}
                          <Button variant="outline" size="sm" className="hidden shrink-0 gap-1.5 rounded-full px-3 text-xs font-semibold text-[#00729e] sm:inline-flex dark:text-[#90e0ef]" disabled title="Sample document">
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            View
                          </Button>
                          <Button variant="outline" size="sm" className="h-8 w-8 shrink-0 rounded-full p-0 text-[#00729e] dark:text-[#90e0ef]" disabled title="Sample document" aria-label={`Download ${d.name}`}>
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>

            <section className="self-start rounded-[20px] border border-[#b42318]/25 bg-gradient-to-b from-[#fff7f6] to-card p-5 shadow-[0_1px_2px_rgba(14,36,56,.04),0_6px_18px_-10px_rgba(14,36,56,.12)] md:p-[22px] lg:col-span-2 dark:border-rose-900/50 dark:from-rose-950/25 dark:to-card">
              <div className="mb-3 flex items-start gap-3">
                <span className={iconTile}><Siren className="h-5 w-5" aria-hidden="true" /></span>
                <div className="min-w-0">
                  <h2 className="text-lg font-bold leading-tight text-foreground sm:text-xl">Emergency contacts</h2>
                  <p className="text-sm text-muted-foreground">For a home emergency, call the number on your dashboard.</p>
                </div>
              </div>
              <ul className="divide-y">
                {CONTACTS.map((c) => {
                  const ContactIcon = c.icon ?? Phone;
                  return (
                    <li key={c.name} className="flex items-center gap-3 py-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#00b4d8]/12 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                        <ContactIcon className="h-[18px] w-[18px]" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-foreground">{c.name}</p>
                        <p className="text-xs text-muted-foreground">{c.when}</p>
                      </div>
                      <a
                        href={`tel:${c.phone.replace(/[^\d]/g, "")}`}
                        className="shrink-0 font-bold whitespace-nowrap text-[#00729e] tabular-nums hover:underline dark:text-[#90e0ef]"
                      >
                        {c.phone}
                      </a>
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>
        </div>
      </PortalLayout>
    </ProtectedRoute>
  );
}
