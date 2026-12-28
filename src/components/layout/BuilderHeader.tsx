"use client";

// The homeowner's builder, shown at the top of every homeowner page. Logo and name come from the
// homeowner's own company, so each builder's homeowners see their builder.
export function BuilderHeader({ name, logo }: { name?: string | null; logo?: string | null }) {
  if (!name) return null;
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div className="mb-6 flex items-center gap-4 rounded-2xl border bg-gradient-to-r from-[#00b4d8]/10 via-card to-card px-4 py-3.5 md:px-5">
      <span className="flex h-12 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-1.5 shadow-sm ring-1 ring-black/5">
        {logo ? (
          <img src={logo} alt={`${name} logo`} className="h-full w-full object-contain" />
        ) : (
          <span aria-hidden="true" className="text-lg font-bold tracking-wide text-primary">{initials}</span>
        )}
      </span>
      <div className="min-w-0">
        <p className="truncate font-serif text-lg font-bold leading-tight text-foreground md:text-xl">{name}</p>
        <p className="truncate text-sm text-muted-foreground">Your home builder and warranty team</p>
      </div>
    </div>
  );
}
