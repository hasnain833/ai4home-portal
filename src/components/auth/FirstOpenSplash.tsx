"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import LoginSplash from "./LoginSplash";

/**
 * Plays the splash once per full page load, when the portal is opened at
 * "/" or "/login" (first open, or a refresh of the login page). It lives in
 * the root layout, so it stays on screen while "/" sends the visitor on to
 * the login page or their dashboard, instead of the "Loading your portal"
 * spinner. Other pages and in-app navigation keep the normal loader.
 */
export default function FirstOpenSplash() {
  const pathname = usePathname();
  const [startPath] = useState(pathname);
  if (startPath !== "/" && startPath !== "/login") return null;
  return <LoginSplash />;
}
