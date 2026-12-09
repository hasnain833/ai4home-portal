"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useAuth, type User } from "@/contexts/AuthContext";
import { api } from "@/lib/api";
import { TOUR_DONE, TOUR_EVENT, type TourAction } from "@/lib/onboarding";

type Advance = { route: string } | { event: TourAction } | { active: true } | { next: true };
type Step = {
  id: string;
  title: string;
  text: string;
  /** CSS selector of the real control; the first visible match is spotlighted. */
  target: string;
  /** Page the target lives on. Elsewhere, the step before it (its menu item) is shown instead. */
  path?: string;
  /** Sidebar label: on mobile the menu button is spotlighted until the drawer shows the item. */
  menu?: string;
  /** While the target is hidden (a closed tab), show the step before it. */
  needsPrevious?: boolean;
  advance: Advance;
};

const menu = (href: string, label: string, title: string, text: string): Step => ({
  id: `menu:${href}`, title, text, menu: label, target: `[data-menu-path="${href}"]`, advance: { route: href },
});

/** Setup actions a new company admin needs, using the portal's own labels. */
function stepsFor(user: User): { workspace: "warranty" | "sales"; steps: Step[] } {
  const on = (key: string) => user.features?.[key] !== false;
  if (user.hasWarrantyAccess || !user.hasSalesAccess) {
    const company = "/warranty/company";
    const steps: Step[] = [
      menu(company, "Company", "Set up your company", "Click Company to add your logo and contact details."),
      { id: "logo", path: company, target: '[data-tour="company-logo"]', title: "Add your logo", text: "Click the logo circle and choose your company logo.", advance: { event: "company-logo" } },
      { id: "phone", path: company, target: '[data-tour="company-phone"]', title: "Add your phone number", text: "Type your company phone number in Phone, then click Next.", advance: { next: true } },
      { id: "save", path: company, target: '[data-tour="company-save"]', title: "Save your details", text: "Click Save Changes.", advance: { event: "company-info" } },
    ];
    if (on("warranty.knowledgeBase")) steps.push(
      menu("/warranty/knowledge-base", "Knowledge Base", "Add your warranty document", "Click Knowledge Base."),
      { id: "kb", path: "/warranty/knowledge-base", target: '[data-tour="kb-upload"]', title: "Upload your warranty document", text: "Drop your warranty document here, or click to choose the file. The AI agent answers homeowners from it.", advance: { event: "kb-upload" } },
    );
    if (on("warranty.aiAgent")) steps.push(
      menu("/warranty/chat", "AI Assistant", "Put the chat on your website", "Click AI Assistant."),
      { id: "embed", path: "/warranty/chat", target: '[data-tour="widget-embed"]', title: "Copy your chat code", text: "Click Embed Widget, then click Copy Script and paste the code into your website.", advance: { event: "widget-copied" } },
    );
    steps.push({ id: "billing", target: '[data-menu-path="/warranty/billing"]', menu: "Billing", title: "Your plan and credits", text: "Billing shows your plan, credit balance and usage. You can change your plan there at any time.", advance: { next: true } });
    return { workspace: "warranty", steps };
  }
  const settings = "/sales/settings";
  const steps: Step[] = [];
  if (on("sales.homes")) steps.push(
    menu("/sales/homes", "Homes", "Add your homes", "Click Homes to add your inventory."),
    { id: "import", path: "/sales/homes", target: '[data-tour="homes-import"]', title: "Import your homes", text: "Click Import CSV and upload a file with Address and Community columns.", advance: { event: "homes-imported" } },
  );
  steps.push(
    menu(settings, "Integrations", "Choose where bookings go", "Click Integrations."),
    { id: "outreach-tab", path: settings, target: '[data-tour="outreach-tab"]', title: "Open your outreach settings", text: "Click Outreach & Compliance.", advance: { active: true } },
    { id: "booking-email", path: settings, needsPrevious: true, target: '[data-tour="booking-email"]', title: "Booking notifications", text: "Enter the email address that should get new bookings, then click Next.", advance: { next: true } },
    { id: "outreach-save", path: settings, needsPrevious: true, target: '[data-tour="outreach-save"]', title: "Save your settings", text: "Click Save Safeguards.", advance: { event: "outreach-saved" } },
    { id: "billing", target: '[data-menu-path="/sales/billing"]', menu: "Billing", title: "Your plan and credits", text: "Billing shows your plan, credit balance and usage. You can change your plan there at any time.", advance: { next: true } },
  );
  return { workspace: "sales", steps };
}

const visible = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
};
const find = (selector: string) => Array.from(document.querySelectorAll(selector)).find(visible) ?? null;
// The tooltip is a dialog too; any other open dialog means the user is mid-task inside it.
const dialogOpen = () => !!find('[role="dialog"]:not([data-tour-tooltip]), [role="alertdialog"]');

// Survives page changes (PortalLayout remounts per page); the server copy covers reloads and logins.
let saved: number | null = null;

const GAP = 12;
const PAD = 6;
const LOST_TICKS = 15; // ~3 s without a target

type View = { rect: DOMRect | null; viaMenu: boolean; hidden: boolean; ownFound: boolean; missing: number; box: { w: number; h: number } };

/** Spotlight tour over the real portal. Progress is stored on the company (Company.setupStep). */
export default function OnboardingTour({ home }: { home: string }) {
  const { user } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [index, setIndex] = useState(() => saved ?? Math.max(0, (user?.setupStep ?? 1) - 1));
  const [view, setView] = useState<View>({ rect: null, viaMenu: false, hidden: false, ownFound: true, missing: 0, box: { w: 320, h: 180 } });
  const tipRef = useRef<HTMLDivElement>(null);
  const scrolledFor = useRef<string | null>(null);

  const { workspace, steps } = useMemo(() => (user ? stepsFor(user) : { workspace: "warranty" as const, steps: [] as Step[] }), [user]);
  const step = steps[index];
  const shownIndex = !step ? index
    : step.path && pathname !== step.path ? index - 1
      : step.needsPrevious && !view.ownFound ? index - 1 : index;
  const shown = steps[shownIndex];
  const routeReached = !!shown && "route" in shown.advance && pathname === shown.advance.route;
  // The tour starts on the dashboard (or the page step 1 opens); later steps resume wherever they apply.
  const active = !!shown && index < steps.length && pathname.startsWith(`/${workspace}/`) &&
    (index > 0 || pathname === home || routeReached);
  // After Back onto a menu step whose page is open, wait for the dashboard before routes count again.
  const backFrom = useRef<string | null>(null);

  const go = useCallback((next: number) => {
    const value = next >= steps.length ? TOUR_DONE - 1 : Math.max(0, next);
    saved = value;
    setIndex(value);
    api.put("/api/company", { setupStep: value + 1 }).catch((e) => console.warn("[Tour] Progress not saved:", e));
  }, [steps.length]);

  // Follow the target: it may load late, move, or appear in the mobile drawer.
  useEffect(() => {
    if (!active) return;
    const tick = () => {
      let el = find(shown.target);
      let viaMenu = false;
      if (!el && shown.menu) { el = find('[aria-label="Open navigation menu"]'); viaMenu = !!el; }
      if (el && scrolledFor.current !== shown.id) {
        scrolledFor.current = shown.id;
        el.scrollIntoView({ block: "center", behavior: "smooth" });
      }
      const r = el?.getBoundingClientRect() ?? null;
      const tip = tipRef.current;
      setView((old) => {
        const same = (a: DOMRect | null, b: DOMRect | null) => a === b || (!!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height);
        const next: View = {
          rect: same(old.rect, r) ? old.rect : r,
          viaMenu,
          hidden: dialogOpen(),
          ownFound: !step?.needsPrevious || !!find(step.target),
          missing: el ? 0 : old.missing + 1,
          box: tip && (tip.offsetWidth !== old.box.w || tip.offsetHeight !== old.box.h) ? { w: tip.offsetWidth, h: tip.offsetHeight } : old.box,
        };
        return Object.keys(next).every((k) => next[k as keyof View] === old[k as keyof View]) ? old : next;
      });
      if ("active" in shown.advance && shownIndex === index && el?.getAttribute("data-state") === "active") go(index + 1);
    };
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 200);
    window.addEventListener("scroll", tick, true);
    window.addEventListener("resize", tick);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      window.removeEventListener("scroll", tick, true);
      window.removeEventListener("resize", tick);
    };
  }, [active, shown, shownIndex, index, step, go]);

  // Menu steps finish when their page opens.
  useEffect(() => {
    if (backFrom.current && backFrom.current !== pathname) backFrom.current = null;
    if (!active || shownIndex !== index || !routeReached || backFrom.current === pathname) return;
    const t = setTimeout(() => go(index + 1), 0);
    return () => clearTimeout(t);
  }, [active, shownIndex, index, pathname, routeReached, go]);

  const back = () => {
    const target = shownIndex - 1;
    const prev = steps[target];
    if (prev && "route" in prev.advance && prev.advance.route === pathname) {
      // Its menu item is what the user should click again, so return to the dashboard.
      backFrom.current = pathname;
      router.push(home);
    }
    go(target);
  };

  // Task steps finish only when the page reports a successful save.
  useEffect(() => {
    if (!active || shownIndex !== index || !("event" in shown.advance)) return;
    const wanted = shown.advance.event;
    const onDone = (e: Event) => { if ((e as CustomEvent).detail === wanted) go(index + 1); };
    window.addEventListener(TOUR_EVENT, onDone);
    return () => window.removeEventListener(TOUR_EVENT, onDone);
  }, [active, shown, shownIndex, index, go]);

  if (!active || view.hidden || typeof document === "undefined") return null;
  const { rect, box } = view;
  // A target that never appears (switched off, moved): offer Next rather than a dead end.
  const lost = !rect && view.missing > LOST_TICKS;
  if (!rect && !lost) return null;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = Math.min(320, vw - 2 * GAP);
  let top = vh / 2 - box.h / 2;
  let left = vw / 2 - w / 2;
  let arrowLeft = 0;
  let above = false;
  if (rect) {
    // Put the tooltip on the side with room so it never covers the control.
    const spaceBelow = vh - rect.bottom - PAD;
    const spaceAbove = rect.top - PAD;
    above = spaceBelow < box.h + GAP && spaceAbove > spaceBelow;
    top = above ? rect.top - PAD - GAP - box.h : rect.bottom + PAD + GAP;
    top = Math.max(GAP, Math.min(top, vh - box.h - GAP));
    left = Math.max(GAP, Math.min(rect.left + rect.width / 2 - w / 2, vw - w - GAP));
    arrowLeft = Math.max(16, Math.min(rect.left + rect.width / 2 - left, w - 16));
  }

  const isNext = "next" in shown.advance || lost;
  const last = shownIndex === steps.length - 1;
  const text = view.viaMenu && shown.menu ? `Tap the menu button, then tap ${shown.menu}.`
    : lost ? "This control isn't on the page right now. Click Next to continue." : shown.text;

  return createPortal(
    <>
      {rect ? (
        <div
          aria-hidden
          className="pointer-events-none fixed z-70 rounded-lg ring-2 ring-white transition-all duration-200 motion-reduce:transition-none"
          style={{
            top: rect.top - PAD, left: rect.left - PAD, width: rect.width + 2 * PAD, height: rect.height + 2 * PAD,
            boxShadow: "0 0 0 9999px rgba(15, 23, 42, 0.55)",
          }}
        />
      ) : <div aria-hidden className="pointer-events-none fixed inset-0 z-70 bg-slate-900/55" />}
      <div
        ref={tipRef}
        data-tour-tooltip
        role="dialog"
        aria-labelledby="tour-title"
        aria-describedby="tour-text"
        className="fixed z-71 rounded-xl border bg-popover p-4 text-popover-foreground shadow-xl"
        style={{ top, left, width: w }}
      >
        {rect && (
          <span
            aria-hidden
            className="absolute h-3 w-3 rotate-45 border bg-popover"
            style={above
              ? { bottom: -7, left: arrowLeft - 6, borderTop: "none", borderLeft: "none" }
              : { top: -7, left: arrowLeft - 6, borderBottom: "none", borderRight: "none" }}
          />
        )}
        <p className="text-xs text-muted-foreground">Step {shownIndex + 1} of {steps.length}</p>
        <h2 id="tour-title" className="mt-1 text-base font-semibold">{shown.title}</h2>
        <p id="tour-text" aria-live="polite" className="mt-1 text-sm">{text}</p>
        <div className="mt-4 flex items-center gap-2">
          <button type="button" className="text-sm text-muted-foreground underline underline-offset-2" onClick={() => go(TOUR_DONE)}>
            Skip tour
          </button>
          <span className="flex-1" />
          {shownIndex > 0 && <Button size="sm" variant="outline" onClick={back}>Back</Button>}
          {isNext && <Button size="sm" onClick={() => go(shownIndex + 1)}>{last ? "Finish" : "Next"}</Button>}
        </div>
      </div>
    </>,
    document.body,
  );
}
