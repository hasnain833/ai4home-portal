"use client";

// Homeowner products list. Demo page: the products are sample data (client: static pages are fine
// for the demo). Later the list comes from the builder's Knowledge Base for this home's plan.
import { useMemo, useState } from "react";
import Link from "next/link";
import PortalLayout from "@/components/layout/PortalLayout";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Search } from "lucide-react";

type Room = "Kitchen" | "Bathrooms" | "Systems" | "Interior" | "Exterior";
interface Product {
  item: string;
  room: Room;
  brand: string;
  model: string;
  warranty: string;
  manual: string;
}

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
            <h1 className="text-2xl font-bold tracking-tight text-foreground md:text-3xl">Products</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              The products installed in your home, their manufacturer warranty, and how to care for them.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search products, brands, models"
                aria-label="Search products"
                className="pl-9"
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
                    "rounded-full border px-3 py-1 text-sm font-medium transition-colors",
                    room === r ? "border-primary bg-primary text-primary-foreground" : "bg-card text-foreground hover:bg-muted",
                  )}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          <section className="rounded-xl border bg-card shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full min-w-160 text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="px-5 py-2.5 font-medium">Item</th>
                    <th className="py-2.5 pr-4 font-medium">Room</th>
                    <th className="py-2.5 pr-4 font-medium">Brand</th>
                    <th className="py-2.5 pr-4 font-medium">Model</th>
                    <th className="py-2.5 pr-4 font-medium">Manufacturer warranty</th>
                    <th className="py-2.5 pr-5"><span className="sr-only">Care guide</span></th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((p) => (
                    <tr key={p.item} className="border-b last:border-0">
                      <td className="px-5 py-3 font-medium text-foreground">{p.item}</td>
                      <td className="py-3 pr-4 text-muted-foreground">{p.room}</td>
                      <td className="py-3 pr-4">{p.brand}</td>
                      <td className="py-3 pr-4 tabular-nums">{p.model}</td>
                      <td className="py-3 pr-4">{p.warranty}</td>
                      <td className="py-3 pr-5 text-right">
                        <Link href={`/warranty/manual#${p.manual}`} className="font-medium whitespace-nowrap text-primary hover:underline dark:text-foreground">
                          Care guide
                        </Link>
                      </td>
                    </tr>
                  ))}
                  {visible.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-5 py-8 text-center text-muted-foreground">
                        No products match your search.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <p className="text-xs text-muted-foreground">
            Your builder warranty covers installation for one year from closing. After that, contact the manufacturer.
            Register appliances and HVAC equipment with the manufacturer to get the full parts warranty.
          </p>
        </div>
      </PortalLayout>
    </ProtectedRoute>
  );
}
