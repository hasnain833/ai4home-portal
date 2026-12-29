"use client";

import { useEffect, useRef, useState } from "react";
import s from "./LoginSplash.module.css";

/**
 * Opening splash on the login page, the same one aiforhomebuilders.com shows:
 * the logo line draws, the name rises, a loading bar counts to 100, then the
 * two navy halves part to reveal the page once it is ready. Plays on every
 * load or refresh.
 * Display only; skipped when the visitor prefers reduced motion.
 */
export default function LoginSplash() {
  const [gone, setGone] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const countRef = useRef<HTMLSpanElement>(null);
  const barRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- no animation for reduced motion
      setGone(true);
      return;
    }
    let frame = 0;
    let timer = 0;
    const start = performance.now() + 200;
    // The bar runs to 90 while the logo plays, then waits there until the
    // page underneath is ready (no "Loading your portal" spinner left and "/"
    // has moved on), so the visitor never sees that spinner after the splash.
    const INTRO = 1700;
    const LIMIT = 15000;
    let readySince = 0;
    let finishFrom = 0;
    const pageReady = () =>
      window.location.pathname !== "/" && !document.querySelector("[data-page-loader]");
    const show = (value: number) => {
      if (countRef.current) countRef.current.textContent = String(Math.round(value * 100));
      if (barRef.current) barRef.current.style.transform = `scaleX(${value})`;
    };
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / INTRO));
      if (!finishFrom) {
        show(0.9 * (1 - Math.pow(1 - t, 3)));
        if (t >= 1) {
          if (pageReady()) readySince = readySince || now;
          else readySince = 0;
          if ((readySince && now - readySince > 150) || now - start > LIMIT) finishFrom = now;
        }
        frame = requestAnimationFrame(tick);
        return;
      }
      const f = Math.min(1, (now - finishFrom) / 300);
      show(0.9 + 0.1 * f);
      if (f < 1) {
        frame = requestAnimationFrame(tick);
      } else {
        root.classList.add(s.out);
        timer = window.setTimeout(() => setGone(true), 1000);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, []);

  if (gone) return null;

  return (
    <div ref={rootRef} className={s.root} aria-hidden="true">
      <span className={`${s["half"]} ${s["top"]}`} />
      <span className={`${s["half"]} ${s["bottom"]}`} />
      <span className={s["seam"]} />
      <div className={s["body"]}>
        <svg viewBox="14 8 256 96" className={s["mark"]}>
          <path className={s["line"]} pathLength={1} d="M23,96 L63,60 L103,78 L158,40 L198,58 L258,20" fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
          <circle className={s["dot"]} style={{ "--d": "0.55s" } as React.CSSProperties} cx="63" cy="60" r="9" fill="#050F1B" stroke="#00B4D8" strokeWidth="4.5" />
          <circle className={s["dot"]} style={{ "--d": "0.8s" } as React.CSSProperties} cx="158" cy="40" r="9" fill="#050F1B" stroke="#00B4D8" strokeWidth="4.5" />
          <circle className={s["dot"]} style={{ "--d": "1.05s" } as React.CSSProperties} cx="258" cy="20" r="12" fill="#00B4D8" />
        </svg>
        <p className={s["name"]}>AI for <span>Homebuilders</span></p>
        <p className={s["tag"]}>AI agents for warranty and sales</p>
      </div>
      <div className={s["load"]}>
        <span className={s["load-row"]}><span>Loading</span><span ref={countRef}>0</span></span>
        <span className={s["track"]}><span ref={barRef} className={s["bar"]} /></span>
      </div>
    </div>
  );
}
