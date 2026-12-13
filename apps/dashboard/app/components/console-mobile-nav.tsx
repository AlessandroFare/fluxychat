"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Home, Lock, Menu, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { HOSTED_PATHS } from "@/lib/hosted-product";
import { useQuickstartHref } from "@/lib/use-quickstart-href";
import { useQuickstartNavLock } from "@/lib/use-quickstart-nav-lock";
import {
  CONSOLE_NAV_GROUPS,
  isConsoleNavItemActive,
} from "./console-nav";
import { useCommandPalette } from "./console-command-palette";
import { ConsoleProjectChip } from "./console-project-chip";

export function ConsoleMobileNav() {
  const pathname = usePathname();
  const quickstartHref = useQuickstartHref();
  const { locked: navLocked } = useQuickstartNavLock();
  const { open: openCommandPalette } = useCommandPalette();
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const summaryRef = useRef<HTMLElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const pendingFocusRef = useRef(false);
  const prevPathnameRef = useRef(pathname);

  useEffect(() => {
    if (prevPathnameRef.current !== pathname) {
      prevPathnameRef.current = pathname;
      if (detailsRef.current?.open) detailsRef.current.open = false;
      setMenuOpen(false);
    }
  }, [pathname]);

  const panelFocusables = (): HTMLElement[] => {
    const nav = detailsRef.current?.querySelector("nav");
    if (!nav) return [];
    return [...nav.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), summary, [tabindex="0"]')].filter(
      (el) => el.offsetParent !== null || el === document.activeElement,
    );
  };

  return (
    <div
      className="border-b border-border bg-[var(--surface-card)] px-3 py-2 lg:hidden"
      onKeyDown={(event) => {
        // Same Escape-close pattern as the landing mobile menu: close the
        // native details panel and return focus to its summary trigger.
        if (event.key === "Escape" && detailsRef.current?.open) {
          detailsRef.current.open = false;
          summaryRef.current?.focus();
          return;
        }
        // Minimal Tab cycle while open: summary <-> panel items. Without it
        // Tab leaves the panel into page content behind the menu.
        if (event.key === "Tab" && detailsRef.current?.open) {
          const summary = summaryRef.current;
          const items = panelFocusables();
          if (!summary || items.length === 0) return;
          const last = items[items.length - 1];
          if (event.shiftKey && document.activeElement === summary) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            summary.focus();
          }
        }
      }}
    >
      <div className="mb-2 flex items-center gap-2">
        <Link
          href={HOSTED_PATHS.landing}
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-sm border border-border bg-background px-2.5 py-2 text-xs font-medium text-foreground hover:bg-muted"
        >
          <Home className="h-3.5 w-3.5" aria-hidden />
          Home
        </Link>
        <button
          type="button"
          onClick={openCommandPalette}
          className="inline-flex min-h-11 flex-1 items-center gap-2 rounded-sm border border-border bg-muted/80 px-2.5 py-2 text-xs text-muted-foreground"
          data-testid="command-palette-trigger-mobile"
        >
          <Search className="h-3.5 w-3.5" aria-hidden />
          Search console…
        </button>
      </div>
      {/* Active project is tenant-critical context; the desktop chip bar is hidden below lg. */}
      <div className="mb-2 flex items-center gap-2">
        <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">Project</span>
        <ConsoleProjectChip />
      </div>
      <details
        className="group"
        ref={detailsRef}
        onToggle={(event) => {
          const isOpen = event.currentTarget.open;
          setMenuOpen(isOpen);
          if (isOpen && pendingFocusRef.current) {
            pendingFocusRef.current = false;
            panelFocusables()[0]?.focus();
          }
        }}
      >
        <summary
          ref={summaryRef}
          aria-expanded={menuOpen}
          aria-controls="console-mobile-nav-panel"
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") pendingFocusRef.current = true;
          }}
          className="flex min-h-11 cursor-pointer list-none items-center justify-between rounded-sm px-2 py-2 text-sm font-medium text-muted-foreground marker:hidden [&::-webkit-details-marker]:hidden"
        >
          <span className="inline-flex items-center gap-2">
            <Menu className="h-4 w-4" aria-hidden />
            Sections
          </span>
          <span className="font-mono text-[11px] uppercase tracking-[0.07em] text-muted-foreground group-open:hidden">
            Menu
          </span>
          <span className="hidden font-mono text-[11px] uppercase tracking-[0.07em] text-muted-foreground group-open:inline">
            Close
          </span>
        </summary>
        {navLocked ? (
          <p className="mt-2 rounded-lg border border-amber-200/80 bg-amber-50/90 px-2.5 py-2 text-[11px] leading-snug text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-100">
            Finish <strong>Quickstart</strong> to unlock the rest of the console.
          </p>
        ) : null}
        <nav id="console-mobile-nav-panel" className="mt-2 space-y-1 pb-1" aria-label="Console mobile">
          {CONSOLE_NAV_GROUPS.map((group) => {
            const items = [
              ...(group.items ?? []),
              ...(group.subgroups ?? []).flatMap((subgroup) => subgroup.items),
            ];
            if (items.length === 0) return null;
            const hasActive = items.some((item) =>
              isConsoleNavItemActive(item.href, pathname),
            );

            return (
              <details
                key={group.label}
                open={group.defaultOpen || hasActive}
                className="rounded-sm border border-border/70"
              >
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-2.5 py-2 text-xs font-semibold text-foreground marker:hidden [&::-webkit-details-marker]:hidden">
                  <span>{group.label}</span>
                  <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
                    {items.length}
                  </span>
                </summary>
                <div className="grid grid-cols-2 gap-1 border-t border-border/70 p-1.5 sm:grid-cols-3">
                  {items.map((item) => {
                    const isActive = isConsoleNavItemActive(item.href, pathname);
                    const isLocked = navLocked && item.href !== "/onboarding";
                    const href = item.href === "/onboarding" ? quickstartHref : item.href;

                    if (isLocked) {
                      return (
                        <span
                          key={item.href}
                          tabIndex={0}
                          className="chrome-focus group relative inline-flex min-h-11 cursor-not-allowed items-center justify-center gap-1 rounded-sm px-2 py-2 text-center text-xs font-medium text-muted-foreground opacity-50"
                          aria-disabled="true"
                        >
                          {item.label}
                          <Lock className="size-3 shrink-0 opacity-60" aria-hidden />
                          <span className="sr-only">Locked. Complete Quickstart first.</span>
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute left-1/2 top-full z-30 mt-1 hidden -translate-x-1/2 whitespace-nowrap rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900 opacity-0 group-focus-visible:block group-focus-visible:opacity-100 dark:border-amber-900/60 dark:bg-amber-950 dark:text-amber-100"
                          >
                            Complete Quickstart first
                          </span>
                        </span>
                      );
                    }

                    return (
                      <Link
                        key={item.href}
                        href={href}
                        target={item.newTab ? "_blank" : undefined}
                        rel={item.newTab ? "noreferrer" : undefined}
                        aria-current={isActive ? "page" : undefined}
                        className={cn(
                          "inline-flex min-h-11 items-center justify-center rounded-sm border-l-2 px-2 py-2 text-center text-xs font-medium",
                          isActive
                            ? "border-[var(--ring)] bg-muted font-semibold text-foreground"
                            : "border-transparent text-muted-foreground hover:bg-muted",
                        )}
                      >
                        {item.label}
                        {item.newTab ? <span className="sr-only"> (opens in a new tab)</span> : null}
                      </Link>
                    );
                  })}
                </div>
              </details>
            );
          })}
        </nav>
      </details>
    </div>
  );
}
