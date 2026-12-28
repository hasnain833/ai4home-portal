"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { useTheme } from "next-themes";
import { motion, AnimatePresence } from "framer-motion";
import {
  LayoutGrid,
  Building2,
  Sun,
  Moon,
  Menu,
  X,
  LifeBuoy,
  CalendarRange,
  PanelLeftClose,
  PanelLeftOpen,
  FlaskConical,
  Receipt,
  Target,
  Route,
  ArrowRightLeft,
  UserCog,
  History,
  PenSquare,
  Cloud,
  type LucideIcon,
} from "lucide-react";
import { canAdmin, isPlatformUser, type AdminPermission } from "@/lib/admin-permissions";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { BrandLogo } from "@/components/BrandLogo";
import { SidebarAccount, SidebarBrand, SidebarSectionLabel, sidebarSectionFor } from "@/components/layout/SidebarParts";
import { PermissionDenied } from "@/components/auth/PermissionDenied";
import { PageLoader } from "@/components/ui/page-loader";

// `perm`: the Super Staff areas that open the page (any one is enough);
// null means Super Admin only. The server enforces the same areas.
const adminNavItems: { name: string; href: string; icon: LucideIcon; perm: AdminPermission[] | null }[] = [
  { name: "Overview", href: "/admin", icon: LayoutGrid, perm: ["companies.view"] },
  { name: "Companies", href: "/admin/companies", icon: Building2, perm: ["companies.view"] },
  { name: "Business Leads", href: "/admin/leads", icon: Target, perm: ["b2b"] },
  { name: "Nurture", href: "/admin/nurture", icon: Route, perm: ["b2b"] },
  { name: "Salesforce", href: "/admin/salesforce", icon: Cloud, perm: ["salesforce"] },
  { name: "Content", href: "/admin/content", icon: PenSquare, perm: ["integrations"] },
  { name: "Hand-off Issues", href: "/admin/handoffs", icon: ArrowRightLeft, perm: ["handoffs"] },
  { name: "Support Access", href: "/admin/support", icon: LifeBuoy, perm: ["support"] },
  {
    name: "Appointments",
    href: "/admin/sales-agent-appointments",
    icon: CalendarRange,
    perm: ["appointments"],
  },
  { name: "Finance", href: "/admin/costs", icon: Receipt, perm: null },
  { name: "Prompt Lab", href: "/admin/prompt-lab", icon: FlaskConical, perm: ["prompt-lab"] },
  { name: "Staff", href: "/admin/staff", icon: UserCog, perm: null },
  { name: "History", href: "/admin/history", icon: History, perm: null },
];

const navItemFor = (pathname: string) =>
  adminNavItems.find((i) => (i.href === "/admin" ? pathname === "/admin" : pathname.startsWith(i.href)));

const subscribeToHydration = () => () => {};

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [sidebarExpanded, setSidebarExpanded] = useState(() => {
    if (typeof window === "undefined") return true;
    return localStorage.getItem("sidebar-expanded") !== "false";
  });
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const mounted = useSyncExternalStore(
    subscribeToHydration,
    () => true,
    () => false,
  );
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout, isLoading } = useAuth();
  const { theme, setTheme } = useTheme();
  const allowed = (item: (typeof adminNavItems)[number]) =>
    item.perm === null ? !!user?.isSuperAdmin : canAdmin(user, ...item.perm);
  const navItems = adminNavItems.filter(allowed);
  const current = navItemFor(pathname);
  const pageAllowed = !current || allowed(current);

  useEffect(() => {
    if (!isLoading && mounted) {
      if (!user) {
        router.push("/login");
      } else if (!isPlatformUser(user)) {
        router.push("/");
      } else if (pathname === "/admin" && !pageAllowed && navItems[0]) {
        // Staff without the Overview land on their first page instead.
        router.replace(navItems[0].href);
      }
    }
  }, [user, isLoading, mounted, router, pathname, pageAllowed, navItems]);

  const toggleSidebar = () => {
    const newVal = !sidebarExpanded;
    setSidebarExpanded(newVal);
    localStorage.setItem("sidebar-expanded", String(newVal));
  };
  const closeMobileSidebar = () => setMobileSidebarOpen(false);

  const sidebarWidth = sidebarExpanded ? 256 : 80;

  if (!mounted || isLoading) {
    return (
      <PageLoader />
    );
  }

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      {/* Desktop Sidebar */}
      <motion.aside
        initial={false}
        animate={{ width: sidebarWidth }}
        transition={{ duration: 0.2, ease: "easeInOut" }}
        className="fixed inset-y-0 left-0 z-50 hidden md:block overflow-hidden bg-sidebar text-white shadow-xl">
        <div className="flex h-full flex-col">
          {/*
            Header. The rail is 80px when collapsed, which fits the logo (a 280x216
            mark, so ~57px tall at h-11) but not the logo beside the wordmark and the
            toggle. So the collapsed state drops the wordmark and stacks the toggle
            underneath, rather than shrinking the logo to buy room.
          */}
          <div
            className={`flex h-16 items-center mt-2 ${
              sidebarExpanded ? "justify-between px-4" : "justify-center px-2"
            }`}>
            <SidebarBrand name="Aiforhomebuilder" subtitle={user?.isSuperAdmin ? "Super Admin" : "Super Staff"} expanded={sidebarExpanded} />
            {sidebarExpanded && (
              <Button
                variant="ghost"
                size="icon"
                onClick={toggleSidebar}
                className="shrink-0 text-white hover:bg-white/10"
                title="Collapse sidebar">
                <PanelLeftClose size={16} />
              </Button>
            )}
          </div>

          {!sidebarExpanded && (
            <div className="flex justify-center pt-1">
              <Button
                variant="ghost"
                size="icon"
                onClick={toggleSidebar}
                className="text-white hover:bg-white/10"
                title="Expand sidebar">
                <PanelLeftOpen size={16} />
              </Button>
            </div>
          )}

          <div className="px-4 py-2">
            <Separator className="bg-white/10" />
          </div>

          {/* Navigation */}
          <nav className="flex-1 space-y-1 p-3 overflow-y-auto no-scrollbar">
            {navItems.map((item, index) => {
              const isActive = pathname === item.href;
              const section = sidebarSectionFor(item.href, navItems[index - 1]?.href);
              return (
                <div key={item.name}>
                {section && <SidebarSectionLabel label={section} expanded={sidebarExpanded} first={index === 0} />}
                <Link href={item.href} className="block">
                  <motion.div
                    whileHover={{ x: 4 }}
                    transition={{ duration: 0.2 }}
                    title={sidebarExpanded ? undefined : item.name}
                    className={`flex items-center rounded-md py-2 text-sm font-medium transition-all ${
                      sidebarExpanded ? "space-x-3 px-3" : "justify-center px-0"
                    } ${
                      isActive
                        ? "bg-white/10 text-white font-semibold"
                        : "text-white/80 hover:bg-white/10 hover:text-white border border-transparent"
                    }`}>
                    <item.icon className="h-5 w-5 shrink-0" />
                    {sidebarExpanded && <span className="truncate">{item.name}</span>}
                  </motion.div>
                </Link>
                </div>
              );
            })}
          </nav>

          {/* Footer */}
          <div className="border-t border-white/10 p-4 space-y-3">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              title={theme === "dark" ? "Light Mode" : "Dark Mode"}
              className={`w-full text-white/80 hover:bg-white/10 hover:text-white ${
                sidebarExpanded ? "justify-start" : "justify-center px-0"
              }`}>
              {theme === "dark" ? (
                <Sun className={`h-4 w-4 ${sidebarExpanded ? "mr-3" : ""}`} />
              ) : (
                <Moon className={`h-4 w-4 ${sidebarExpanded ? "mr-3" : ""}`} />
              )}
              {sidebarExpanded &&
                (theme === "dark" ? "Light Mode" : "Dark Mode")}
            </Button>

            <SidebarAccount
              initials={(user?.name || "SA").split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase()}
              name={user?.name || "System Admin"}
              online
              expanded={sidebarExpanded}
              onSignOut={logout}
            />
          </div>
        </div>
      </motion.aside>

      {/* Main Content Wrapper */}
      <main
        className={`flex-1 flex flex-col transition-all duration-200 ease-in-out h-full overflow-hidden ${sidebarExpanded ? "md:ml-64" : "md:ml-20"}`}>
        {/* Mobile Header */}
        <header className="sticky top-0 z-40 flex h-16 items-center justify-between border-b border-border bg-card/80 backdrop-blur-md px-4 md:hidden">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setMobileSidebarOpen(true)}>
            <Menu className="h-5 w-5" />
          </Button>
          <div className="flex items-center gap-2">
            <BrandLogo
              alt="AI4HB — AI For Home Builders"
              className="h-10 w-auto shrink-0 object-contain"
            />
          </div>
          <div className="w-9" /> {/* Spacer */}
        </header>

        {/* Mobile Sidebar */}
        <AnimatePresence>
          {mobileSidebarOpen && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm md:hidden"
                onClick={closeMobileSidebar}
              />
              <motion.aside
                initial={{ x: "-100%" }}
                animate={{ x: 0 }}
                exit={{ x: "-100%" }}
                transition={{ type: "spring", damping: 25, stiffness: 200 }}
                className="fixed top-0 left-0 z-50 h-full w-72 bg-sidebar text-white shadow-2xl md:hidden">
                <div className="flex h-full flex-col">
                  <div className="flex h-16 items-center justify-between px-4 mt-2">
                    <SidebarBrand name="Aiforhomebuilder" subtitle={user?.isSuperAdmin ? "Super Admin" : "Super Staff"} />
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={closeMobileSidebar}
                      className="text-sidebar-foreground/60 hover:text-sidebar-foreground">
                      <X className="h-5 w-5" />
                    </Button>
                  </div>

                  <div className="px-4 py-2">
                    <Separator className="bg-white/10" />
                  </div>

                  <nav className="flex-1 space-y-1 overflow-y-auto p-3 no-scrollbar">
                    {navItems.map((item, index) => {
                      const isActive = pathname === item.href;
                      const section = sidebarSectionFor(item.href, navItems[index - 1]?.href);
                      return (
                        <div key={item.name}>
                        {section && <SidebarSectionLabel label={section} first={index === 0} />}
                        <Link
                          href={item.href}
                          className="block"
                          onClick={closeMobileSidebar}>
                          <div
                            className={`flex items-center space-x-3 rounded-md px-3 py-2 text-sm font-medium transition-all ${
                              isActive
                                ? "bg-white/10 text-white font-semibold"
                                : "text-white/80 hover:bg-white/10 hover:text-white border border-transparent"
                            }`}>
                            <item.icon className="h-5 w-5 shrink-0" />
                            <span>{item.name}</span>
                          </div>
                        </Link>
                        </div>
                      );
                    })}
                  </nav>

                  <div className="border-t border-white/10 p-4 space-y-3">
                    <Button
                      variant="ghost"
                      onClick={() =>
                        setTheme(theme === "dark" ? "light" : "dark")
                      }
                      className="w-full justify-start text-zinc-400 hover:bg-white/5">
                      {theme === "dark" ? (
                        <Sun className="h-4 w-4 mr-3" />
                      ) : (
                        <Moon className="h-4 w-4 mr-3" />
                      )}
                      {theme === "dark" ? "Light Mode" : "Dark Mode"}
                    </Button>
                    <SidebarAccount
                      initials={(user?.name || "SA").split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase()}
                      name={user?.name || "System Admin"}
                      online
                      onSignOut={logout}
                    />
                  </div>
                </div>
              </motion.aside>
            </>
          )}
        </AnimatePresence>

        {/* Page Content */}
        <div className="flex-1 overflow-auto no-scrollbar p-4 md:p-8">
          {/* min-h-full, not h-full: a long page grows the box, so the scroll
              area keeps its bottom padding. The grid keeps h-full pages (Prompt
              Lab) filling the screen; minmax(0,1fr) stops wide tables widening it. */}
          <div className="mx-auto grid min-h-full max-w-7xl grid-cols-[minmax(0,1fr)]">
            {pageAllowed ? (
              children
            ) : (
              <PermissionDenied
                className="flex h-full items-center justify-center p-4"
                needed={current ? `access to ${current.name}` : "Super Admin access"}
                grantedBy="the Super Admin (Admin → Staff)"
                exitHref={navItems[0]?.href ?? "/"}
                exitLabel={navItems[0] ? `Go to ${navItems[0].name}` : "Go to the home page"}
              />
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
