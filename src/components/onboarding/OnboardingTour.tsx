"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { api } from "@/lib/api";
import { TourVideo } from "@/components/onboarding/TourVideo";
import {
  SETUP_ITEMS, TOUR_DONE, TOUR_EVENT, doLater, focusId, laterIds, markSeen, useSetupStatus, type Workspace,
} from "@/lib/onboarding";

const visible = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
};
const findOne = (selector: string) => Array.from(document.querySelectorAll(selector)).find(visible) ?? null;
// "A || B": point at A when it is on screen, else at B (a tab that shows A).
const find = (selector: string) => selector.split(" || ").map(findOne).find(Boolean) ?? null;
// The tooltip is a dialog too; any other open dialog means the user is mid-task inside it.
const dialogOpen = () => !!find('[role="dialog"]:not([data-tour-tooltip]):not([data-tour-video]), [role="alertdialog"]');

const GAP = 12;
const PAD = 6;
const LOST_TICKS = 15; // ~3 s without a target

type View = { rect: DOMRect | null; viaMenu: boolean; menuLabel: string; hidden: boolean; inside: boolean; missing: number; box: { w: number; h: number } };

/** Spotlight tour of the main features: shows the first one not done yet, checked against real data. */
export default function OnboardingTour({ home }: { home: string }) {
  const { user, refreshUser } = useAuth();
  const pathname = usePathname();
  const workspace: Workspace = pathname.startsWith("/sales/") ? "sales" : "warranty";
  const { done, reload } = useSetupStatus(true);
  const [marks, setMarks] = useState(0);
  const [view, setView] = useState<View>({ rect: null, viaMenu: false, menuLabel: "", hidden: false, inside: false, missing: 0, box: { w: 420, h: 320 } });
  const tipRef = useRef<HTMLDivElement>(null);
  const scrolledFor = useRef<string | null>(null);

  // Do it later and Show me change browser marks; re-read them.
  useEffect(() => {
    const f = () => setMarks((n) => n + 1);
    window.addEventListener(TOUR_EVENT, f);
    return () => window.removeEventListener(TOUR_EVENT, f);
  }, []);

  const steps = useMemo(
    () => SETUP_ITEMS.filter((i) => i.essential && i.workspace === workspace && user?.features?.[i.feature ?? ""] !== false),
    [workspace, user],
  );
  const step = useMemo(() => {
    if (!done || marks < 0) return undefined;
    const later = laterIds();
    const focus = focusId();
    // Show me on the checklist can also open an extra that has something to point at.
    const extra = SETUP_ITEMS.find((s) => s.id === focus && s.target && s.workspace === workspace && !done[s.id] && user?.features?.[s.feature ?? ""] !== false);
    return extra ?? steps.find((s) => !done[s.id] && !later.includes(s.id));
  }, [steps, done, marks, workspace, user]);
  const onPage = !!step && pathname === step.path;
  const target = step ? (onPage ? step.target ?? "" : `[data-menu-path="${step.path}"]`) : "";
  const active = !!step && pathname.startsWith(`/${workspace}/`) && (pathname === home || onPage || steps.indexOf(step) > 0 || !!focusId());

  // While the user works on the step's page, check the real data every few seconds.
  useEffect(() => {
    if (!active || !onPage || step?.info) return;
    const t = setInterval(reload, 4000);
    return () => clearInterval(t);
  }, [active, onPage, step, reload]);

  // Follow the target: it may load late, move, or appear in the mobile drawer.
  useEffect(() => {
    if (!active || !target || !step) return;
    const tick = () => {
      // Inside the step's own dialog, point at its control instead of hiding.
      const inner = onPage && step.inside && dialogOpen() ? find(step.inside.target) : null;
      let el = inner ?? find(target);
      let viaMenu = false;
      const item = onPage ? null : document.querySelector(`[data-menu-path="${step.path}"]`);
      const menuLabel = item?.getAttribute("aria-label")?.split(":")[0] || item?.textContent?.trim() || "";
      if (!el && !onPage) { el = find('[aria-label="Open navigation menu"]'); viaMenu = !!el; }
      const key = `${step.id}:${onPage}:${!!inner}`;
      if (el && scrolledFor.current !== key) {
        scrolledFor.current = key;
        el.scrollIntoView({ block: "center", behavior: "smooth" });
      }
      const r = el?.getBoundingClientRect() ?? null;
      const tip = tipRef.current;
      setView((old) => {
        const same = (a: DOMRect | null, b: DOMRect | null) => a === b || (!!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height);
        const next: View = {
          rect: same(old.rect, r) ? old.rect : r,
          viaMenu,
          menuLabel,
          hidden: !inner && dialogOpen(),
          inside: !!inner,
          missing: el ? 0 : old.missing + 1,
          box: tip && (tip.offsetWidth !== old.box.w || tip.offsetHeight !== old.box.h) ? { w: tip.offsetWidth, h: tip.offsetHeight } : old.box,
        };
        return Object.keys(next).every((k) => next[k as keyof View] === old[k as keyof View]) ? old : next;
      });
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
  }, [active, target, onPage, step]);

  // A step opened from the checklist stops being the focus once it is done.
  useEffect(() => {
    const focus = focusId();
    if (focus && done?.[focus]) sessionStorage.removeItem("tour:focus");
  }, [done]);

  const later = () => {
    if (!step) return;
    if (focusId() === step.id) sessionStorage.removeItem("tour:focus");
    doLater(step.id);
  };
  const skip = () => {
    sessionStorage.removeItem("tour:focus");
    api.put("/api/company", { setupStep: TOUR_DONE }).then(() => refreshUser()).catch((e) => console.warn("[Tour] Skip not saved:", e));
  };

  if (!active || !step || view.hidden || typeof document === "undefined") return null;
  const { rect, box } = view;
  // A target that never appears (no tickets yet, switched off): offer Do it later rather than a dead end.
  const lost = !rect && view.missing > LOST_TICKS;
  if (!rect && !lost) return null;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = Math.min(420, vw - 2 * GAP);
  let top = vh / 2 - box.h / 2;
  let left = vw / 2 - w / 2;
  let arrow: { side: "top" | "bottom" | "left"; at: number } | null = null;
  if (rect && !onPage) {
    // Pointing at the menu: dock bottom-right so the dashboard checklist stays clickable.
    top = vh - box.h - GAP;
    left = vw - w - GAP;
  } else if (rect) {
    // Beside a narrow control (menu items) when there is room, else above or below it.
    if (rect.width < 300 && rect.right + PAD + GAP + w < vw - GAP) {
      left = rect.right + PAD + GAP;
      top = Math.max(GAP, Math.min(rect.top + rect.height / 2 - box.h / 2, vh - box.h - GAP));
      arrow = { side: "left", at: Math.max(16, Math.min(rect.top + rect.height / 2 - top, box.h - 16)) };
    } else {
      const above = vh - rect.bottom - PAD < box.h + GAP && rect.top - PAD > vh - rect.bottom - PAD;
      top = above ? rect.top - PAD - GAP - box.h : rect.bottom + PAD + GAP;
      top = Math.max(GAP, Math.min(top, vh - box.h - GAP));
      left = Math.max(GAP, Math.min(rect.left + rect.width / 2 - w / 2, vw - w - GAP));
      arrow = { side: above ? "bottom" : "top", at: Math.max(16, Math.min(rect.left + rect.width / 2 - left, w - 16)) };
    }
  }

  const index = steps.indexOf(step);
  const text = !onPage
    ? (view.viaMenu ? `Tap the menu button, then tap ${view.menuLabel || "the page"}.` : `${matchMedia("(pointer: coarse)").matches ? "Tap" : "Click"} ${view.menuLabel || "the highlighted menu item"} to start.`)
    : lost ? "This isn't on the page yet. Watch the video, then do it later when you're ready."
      : view.inside && step.inside ? step.inside.text : step.text;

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
        {arrow && (
          <span
            aria-hidden
            className="absolute h-3 w-3 rotate-45 border bg-popover"
            style={arrow.side === "left"
              ? { left: -7, top: arrow.at - 6, borderTop: "none", borderRight: "none" }
              : arrow.side === "bottom"
                ? { bottom: -7, left: arrow.at - 6, borderTop: "none", borderLeft: "none" }
                : { top: -7, left: arrow.at - 6, borderBottom: "none", borderRight: "none" }}
          />
        )}
        <p className="text-xs text-muted-foreground">{index < 0 ? "Extra" : `Step ${index + 1} of ${steps.length}`} · {workspace === "sales" ? "Sales" : "Warranty"} setup</p>
        <h2 id="tour-title" className="mt-1 font-serif text-xl font-semibold">{step.title}</h2>
        {!view.inside && <div className="mt-2"><TourVideo key={step.id} id={step.id} title={step.title} /></div>}
        <p id="tour-text" aria-live="polite" className="mt-2 text-sm">{text}</p>
        <div className={`mt-3 flex gap-1 ${index < 0 ? "hidden" : ""}`} aria-hidden>
          {steps.map((s) => <i key={s.id} className={`h-1 flex-1 rounded ${done?.[s.id] || s === step ? "bg-primary" : "bg-muted"}`} />)}
        </div>
        {/* The open dialog takes the clicks, so the buttons wait until it closes. */}
        <div className={`mt-4 flex items-center gap-2 ${view.inside ? "hidden" : ""}`}>
          <button type="button" className="text-sm text-muted-foreground underline underline-offset-2" onClick={skip}>
            Skip tour
          </button>
          <span className="flex-1" />
          {step.info && onPage
            ? <Button size="sm" onClick={() => markSeen(step.id)}>Got it</Button>
            : <Button size="sm" variant="outline" onClick={later}>Do it later</Button>}
        </div>
      </div>
    </>,
    document.body,
  );
}
