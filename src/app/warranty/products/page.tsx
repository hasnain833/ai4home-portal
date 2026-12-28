"use client";

// Homeowner products list. Demo page: the products are sample data (client: static pages are fine
// for the demo). Later the list comes from the builder's Knowledge Base for this home's plan.
import { useMemo, useState } from "react";
import Link from "next/link";
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Bath, BookOpen, ChefHat, Fan, Home, Info, Search, SearchX, Sofa, type LucideIcon } from "lucide-react";

type Room = "Kitchen" | "Bathrooms" | "Systems" | "Interior" | "Exterior";
interface Product {
  item: string;
  room: Room;
  brand: string;
  model: string;
  warranty: string;
  manual: string;
}

// Icon for each room (design only).
const ROOM_ICON: Record<Room, LucideIcon> = { Kitchen: ChefHat, Bathrooms: Bath, Systems: Fan, Interior: Sofa, Exterior: Home };

const ROOMS: ("All" | Room)[] = ["All", "Kitchen", "Bathrooms", "Systems", "Interior", "Exterior"];

const PRODUCTS: Product[] = [
  { item: "Range", room: "Kitchen", brand: "Whirlpool", model: "WFG505M0BS", warranty: "1 year manufacturer", manual: "monthly" },
  { item: "Range hood", room: "Kitchen", brand: "Broan", model: "BCSD130SS", warranty: "1 year manufacturer", manual: "monthly" },
  { item: "Dishwasher", room: "Kitchen", brand: "Whirlpool", model: "WDT730HAMZ", warranty: "1 year manufacturer", manual: "plumbing" },
  { item: "Kitchen faucet", room: "Kitchen", brand: "Moen", model: "Adler 87233", warranty: "Limited lifetime", manual: "plumbing" },
  { item: "Garbage disposal", room: "Kitchen", brand: "InSinkErator", model: "Badger 5", warranty: "2 years manufacturer", manual: "quarterly" },
  { item: "Bath tub", room: "Bathrooms", brand: "Sterling", model: "Ensemble 71171110", warranty: "Limited lifetime", manual: "monthly" },
  { item: "Toilets", room: "Bathrooms", brand: "American Standard", model: "Cadet 3", warranty: "5 years manufacturer", manual: "plumbing" },
  { item: "Bath faucets", room: "Bathrooms", brand: "Moen", model: "Banbury 84943", warranty: "Limited lifetime", manual: "plumbing" },
  { item: "Furnace", room: "Systems", brand: "Carrier", model: "59SC5", warranty: "10 years parts (registered)", manual: "hvac" },
  { item: "Air conditioner", room: "Systems", brand: "Carrier", model: "24ACC6", warranty: "10 years parts (registered)", manual: "hvac" },
  { item: "Water heater", room: "Systems", brand: "Rheem", model: "Performance 50 gal", warranty: "6 years tank and parts", manual: "semiannual" },
  { item: "Smoke detectors", room: "Systems", brand: "Kidde", model: "i12060", warranty: "5 years manufacturer", manual: "semiannual" },
  { item: "Interior paint", room: "Interior", brand: "Sherwin-Williams", model: "SW 7015 Repose Gray", warranty: "Touch-up only", manual: "drywall" },
  { item: "Vinyl plank flooring", room: "Interior", brand: "Shaw", model: "Pantheon HD Plus", warranty: "Limited lifetime residential", manual: "flooring" },
  { item: "Carpet", room: "Interior", brand: "Mohawk", model: "SmartStrand", warranty: "10 years wear", manual: "flooring" },
  { item: "Roof shingles", room: "Exterior", brand: "Owens Corning", model: "Duration", warranty: "Limited lifetime", manual: "roof" },
  { item: "Windows", room: "Exterior", brand: "Pella", model: "250 Series", warranty: "Limited lifetime", manual: "roof" },
  { item: "Garage door", room: "Exterior", brand: "Clopay", model: "Classic Steel", warranty: "Limited lifetime (door)", manual: "grading" },
];

export default function ProductsPage() {
  const [room, setRoom] = useState<(typeof ROOMS)[number]>("All");
  const [query, setQuery] = useState("");

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return PRODUCTS.filter(
      (p) =>
        (room === "All" || p.room === room) &&
        (!q || [p.item, p.brand, p.model].some((t) => t.toLowerCase().includes(q))),
    );
  }, [room, query]);

  return (
    <ProtectedRoute allowedRoles={["admin", "staff", "homeowner"]}>
      <PortalLayout>
        <div className="space-y-6">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl md:text-4xl">Products</h1>
            <p className="mt-1.5 text-sm text-muted-foreground sm:text-[15px]">
              The products installed in your home, their manufacturer warranty, and how to care for them.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-full sm:w-80">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search products, brands, models"
                aria-label="Search products"
                className="h-11 rounded-xl bg-card pl-10 focus-visible:border-[#00b4d8] focus-visible:ring-[#00b4d8]/20"
              />
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by room">
              {ROOMS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRoom(r)}
                  aria-pressed={room === r}
                  className={cn(
                    "rounded-full border px-4 py-1.5 text-sm font-medium transition-colors",
                    room === r
                      ? "border-[#0e2438] bg-[#0e2438] text-white dark:border-[#00b4d8] dark:bg-[#00b4d8] dark:text-[#050f1b]"
                      : "bg-card text-muted-foreground hover:border-[#00b4d8]/60 hover:text-foreground",
                  )}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          {visible.length > 0 ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {visible.map((p) => {
                const RoomIcon = ROOM_ICON[p.room];
                return (
                  <article
                    key={p.item}
                    className="group flex flex-col rounded-2xl border bg-card p-5 transition-all hover:-translate-y-0.5 hover:border-[#00b4d8]/60 hover:shadow-[0_14px_30px_-20px_rgba(0,114,158,0.6)]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#00b4d8]/12 text-[#00729e] dark:bg-[#00b4d8]/15 dark:text-[#90e0ef]">
                        <RoomIcon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <span className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">{p.room}</span>
                    </div>
                    <h2 className="mt-4 text-lg font-bold leading-tight text-foreground">{p.item}</h2>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      {p.brand} <span aria-hidden="true">·</span> <span className="tabular-nums">{p.model}</span>
                    </p>
                    <div className="mt-4 rounded-xl border border-[#00b4d8]/35 bg-[#00b4d8]/8 px-3 py-2">
                      <p className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">Manufacturer warranty</p>
                      <p className="mt-0.5 text-sm font-semibold text-[#00729e] dark:text-[#90e0ef]">{p.warranty}</p>
                    </div>
                    <Link
                      href={`/warranty/manual#${p.manual}`}
                      className="mt-4 inline-flex items-center justify-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold text-[#00729e] transition-colors hover:border-[#00b4d8] hover:bg-[#00b4d8]/10 sm:self-start dark:text-[#90e0ef]"
                    >
                      <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      Care guide
                    </Link>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3 rounded-2xl border bg-card p-10 text-center text-sm text-muted-foreground">
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-muted"><SearchX className="h-5 w-5" aria-hidden="true" /></span>
              No products match your search.
            </div>
          )}

          <p className="flex items-start gap-3 rounded-2xl border bg-muted/30 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#00729e] dark:text-[#90e0ef]" aria-hidden="true" />
            <span>
            Your builder warranty covers installation for one year from closing. After that, contact the manufacturer.
            Register appliances and HVAC equipment with the manufacturer to get the full parts warranty.
            </span>
          </p>
        </div>
      </PortalLayout>
    </ProtectedRoute>
  );
}
