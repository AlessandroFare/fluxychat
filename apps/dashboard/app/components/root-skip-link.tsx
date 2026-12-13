"use client";

import { usePathname } from "next/navigation";
import { isConsoleRoute } from "./console-nav";

/**
 * Single skip-link for the whole app, rendered first in the root layout so it
 * is the first tab stop on every route (before beta banner and headers).
 * Target is route-aware: console pages skip past the sidebar to
 * #console-main, the landing home to its #main, other public pages to the
 * root layout main (#main-content).
 */
export function RootSkipLink() {
  const pathname = usePathname();
  const href =
    pathname === "/" || pathname === "/landing"
      ? "#main"
      : isConsoleRoute(pathname)
        ? "#console-main"
        : "#main-content";

  return (
    <a
      href={href}
      className="root-skip-link sr-only z-[100] inline-flex min-h-6 items-center rounded-sm bg-foreground px-3 py-2 text-sm font-medium text-background focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
    >
      Skip to content
    </a>
  );
}
