"use client";

import { LogOut } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

/* Design-only pieces shared by every portal sidebar. No data or logic here. */

const SECTIONS: Record<string, string> = {
  "/warranty/dashboard": "Overview",
  "/warranty/chat": "Overview",
  "/warranty/properties": "Manage",
  "/warranty/communities": "Manage",
  "/warranty/tickets": "Manage",
  "/warranty/maintenance": "My home",
  "/warranty/manual": "My home",
  "/warranty/products": "My home",
  "/warranty/documents": "My home",
  "/warranty/announcements": "My home",
  "/warranty/local": "My home",
  "/warranty/team": "People",
  "/warranty/trades": "People",
  "/warranty/homeowners": "People",
  "/warranty/integrations": "Tools",
  "/warranty/knowledge-base": "Tools",
  "/warranty/company": "Business",
  "/warranty/billing": "Business",
  "/warranty/reports": "Business",
  "/warranty/profile": "Account",
  "/sales/dashboard": "Overview",
  "/sales/chat": "Overview",
  "/sales/leads": "Sales",
  "/sales/homes": "Sales",
  "/sales/communities": "Sales",
  "/sales/campaigns": "Engage",
  "/sales/calendar": "Engage",
  "/sales/scheduling": "Engage",
  "/sales/announcements": "Content",
  "/sales/news": "Content",
  "/sales/blog": "Content",
  "/sales/knowledge-base": "Content",
  "/sales/automations": "Tools",
  "/sales/coach": "Tools",
  "/sales/billing": "Account",
  "/sales/settings": "Account",
  "/trade": "Overview",
  "/trade/jobs": "Work",
  "/trade/settings": "Account",
  "/admin": "Overview",
  "/admin/companies": "Growth",
  "/admin/leads": "Growth",
  "/admin/nurture": "Growth",
  "/admin/salesforce": "Growth",
  "/admin/content": "Growth",
  "/admin/handoffs": "Operations",
  "/admin/support": "Operations",
  "/admin/sales-agent-appointments": "Operations",
  "/admin/costs": "System",
  "/admin/prompt-lab": "System",
  "/admin/staff": "System",
  "/admin/history": "System",
};

/** The heading to show above a menu item, or null when it continues the previous group. */
export function sidebarSectionFor(href: string, prevHref: string | undefined, role?: string) {
  const sectionOf = (h: string) =>
    role === "homeowner" && h === "/warranty/tickets" ? "Support" : SECTIONS[h] ?? "";
  const current = sectionOf(href);
  if (!current) return null;
  return prevHref !== undefined && sectionOf(prevHref) === current ? null : current;
}

export function SidebarSectionLabel({ label, expanded = true, first = false }: { label: string; expanded?: boolean; first?: boolean }) {
  if (!expanded) return first ? null : <div className="mx-auto my-2 h-px w-6 bg-white/10" aria-hidden />;
  return (
    <p className={`px-3 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-white/40 ${first ? "pt-1" : "pt-4"}`}>
      {label}
    </p>
  );
}

export function SidebarBrand({
  logoSrc,
  name,
  subtitle,
  expanded = true,
}: {
  logoSrc?: string | null;
  name: string;
  subtitle: string;
  expanded?: boolean;
}) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-1.5 shadow-[0_6px_16px_-8px_rgba(0,0,0,0.6)]">
        <img src={logoSrc || "/logo.svg"} alt={logoSrc ? "Logo" : "AI4HB"} className="h-full w-full object-contain" />
      </span>
      {expanded && (
        <span className="flex min-w-0 flex-col gap-0.5 text-left leading-tight">
          <span className="truncate font-serif text-[0.95rem] font-bold tracking-[-0.03em] text-white">{name}</span>
          <span className="whitespace-nowrap text-[var(--sb-accent)] text-[9.5px] font-semibold uppercase tracking-[0.1em]">{subtitle}</span>
        </span>
      )}
    </span>
  );
}

export function SidebarAccount({
  avatar,
  initials,
  name,
  online,
  expanded = true,
  onSignOut,
}: {
  avatar?: string | null;
  initials: string;
  name: string;
  online?: boolean;
  expanded?: boolean;
  onSignOut: () => void;
}) {
  const face = (
    <span className="relative shrink-0">
      <Avatar className="h-9 w-9">
        <AvatarImage src={avatar ?? undefined} />
        <AvatarFallback className="bg-[var(--sb-accent)] text-[11px] font-bold text-[#050f1b]">{initials}</AvatarFallback>
      </Avatar>
      <span
        className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-[#0a2238] ${online ? "bg-emerald-400" : "bg-slate-400"}`}
        aria-hidden
      />
    </span>
  );

  if (!expanded) {
    return (
      <div className="flex flex-col items-center gap-2">
        {face}
        <button
          type="button"
          onClick={onSignOut}
          title="Sign out"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-white/80 transition hover:bg-white/10 hover:text-white"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="sidebar-account rounded-2xl border border-white/10 bg-white/5 p-3">
      <div className="flex min-w-0 items-center gap-3">
        {face}
        <div className="min-w-0 flex-1">
          <p className="text-[11px] text-white/50">Signed in as</p>
          <p className="truncate text-sm font-semibold text-white">{name}</p>
        </div>
      </div>
      <button
        type="button"
        onClick={onSignOut}
        className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 py-2 text-sm font-medium text-white/85 transition hover:bg-white/10 hover:text-white"
      >
        <LogOut className="h-4 w-4" />
        Sign out
      </button>
    </div>
  );
}
