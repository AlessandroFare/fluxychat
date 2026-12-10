"use client";

import { Suspense } from "react";
import { usePathname } from "next/navigation";
import { ConsoleSidebar } from "./console-sidebar";
import { ConsoleMobileNav } from "./console-mobile-nav";
import { QuickstartGate } from "./quickstart-gate";
import { SystemStatusBanner } from "./system-status-banner";
import { ConsoleCommandPaletteProvider } from "./console-command-palette";
import { ConsoleAuthGate } from "./console-auth-gate";
import { ConsoleProjectChip } from "./console-project-chip";
import { ConsoleSurfaceBanner } from "./console-surface-banner";
import { isConsoleRoute } from "./console-nav";

export function ConsoleChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  if (!isConsoleRoute(pathname)) {
    return <>{children}</>;
  }

  if (pathname.startsWith("/onboarding")) {
    return (
      <div className="fc-console min-h-dvh bg-background text-foreground">
        <a
          href="#console-main"
          className="sr-only z-50 rounded-sm bg-foreground px-3 py-2 text-sm font-medium text-background focus:not-sr-only focus:absolute focus:left-4 focus:top-4"
        >
          Skip to content
        </a>
        <Suspense fallback={null}>
          <QuickstartGate>
            <ConsoleAuthGate>
              <div id="console-main" tabIndex={-1}>
                {children}
              </div>
            </ConsoleAuthGate>
          </QuickstartGate>
        </Suspense>
      </div>
    );
  }

  return (
    <div className="fc-console min-h-dvh bg-background text-foreground">
      <a
        href="#console-main"
        className="sr-only z-50 rounded-sm bg-foreground px-3 py-2 text-sm font-medium text-background focus:not-sr-only focus:absolute focus:left-4 focus:top-4"
      >
        Skip to content
      </a>
      <Suspense fallback={null}>
        <ConsoleCommandPaletteProvider>
          <QuickstartGate>
            <SystemStatusBanner />
            <div className="flex min-h-[calc(100dvh-4rem)]">
              <ConsoleSidebar />
              <div className="flex min-w-0 flex-1 flex-col">
                <ConsoleMobileNav />
                <div className="hidden items-center justify-end gap-2 border-b border-border bg-[var(--surface-card)]/60 px-4 py-1.5 lg:flex lg:px-6">
                  <ConsoleProjectChip />
                </div>
                <ConsoleSurfaceBanner pathname={pathname} />
                {/* div, not <main>: the root layout <main> is the single main landmark (axe landmark-no-duplicate-main) */}
                <div
                  id="console-main"
                  tabIndex={-1}
                  className={
                    pathname.startsWith("/collab/")
                      ? "flex min-h-0 flex-1 flex-col overflow-hidden"
                      : "flex-1"
                  }
                >
                  <ConsoleAuthGate>{children}</ConsoleAuthGate>
                </div>
              </div>
            </div>
          </QuickstartGate>
        </ConsoleCommandPaletteProvider>
      </Suspense>
    </div>
  );
}
