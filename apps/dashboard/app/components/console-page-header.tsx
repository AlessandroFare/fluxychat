"use client";

import Link from "next/link";
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { resolveConsoleNavContext } from "@/lib/console-command-items";
import { HOSTED_PATHS } from "@/lib/hosted-product";
import { isPublicSitePath } from "@/lib/public-site-paths";

export function ConsolePageHeader({
  title,
  documentTitle,
  description,
  actions,
  icon: Icon,
}: {
  title?: string;
  /** Overrides the document <title> without changing the visible H1 (e.g. layout context headers). */
  documentTitle?: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  icon?: LucideIcon;
}) {
  const pathname = usePathname();
  const navContext = resolveConsoleNavContext(pathname);
  const pageTitle = title ?? navContext?.itemLabel ?? "Console";
  // Public pages (e.g. /features/realtime) must not breadcrumb guests into the
  // console sign-in gate; settings sub-pages sit under the Settings hub, which
  // is not a sidebar group.
  const isPublicPage = isPublicSitePath(pathname);
  const isSettingsSubpage = Boolean(pathname?.startsWith("/settings/")) && !isPublicPage;

  // Console pages are client components and cannot export metadata, so the
  // document title stays the root default ("Fluxychat") without this. Mirrors
  // the root metadata template ("%s · Fluxychat", lib/site-metadata.ts).
  useEffect(() => {
    document.title = `${documentTitle ?? pageTitle} · Fluxychat`;
  }, [documentTitle, pageTitle]);

  return (
    <header className="mb-7 border-b border-border pb-5">
      {/*
        Breadcrumb rendered as a plain <ol> (not a <nav>) so it does not
        become a nested navigation landmark inside the root layout's
        <main>. axe `landmark-no-duplicate` / nested-nav rules.
        Skipped on the console root, where it would read "Console › Console".
      */}
      {pathname === HOSTED_PATHS.console ? null : (
        <ol className="mb-3 flex flex-wrap items-center gap-1 font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
          <li>
            {isPublicPage ? (
              <Link href="/" className="hover:text-foreground">
                FluxyChat
              </Link>
            ) : (
              <Link href={HOSTED_PATHS.console} className="hover:text-foreground">
                Console
              </Link>
            )}
          </li>
          {isPublicPage ? (
            <li className="flex items-center gap-1 font-medium text-foreground">
              <ChevronRight className="h-3 w-3 opacity-50" aria-hidden />
              <span aria-current="page">{pageTitle}</span>
            </li>
          ) : isSettingsSubpage ? (
            <>
              <li className="flex items-center gap-1">
                <ChevronRight className="h-3 w-3 opacity-50" aria-hidden />
                <Link href="/settings" className="hover:text-foreground">
                  Settings
                </Link>
              </li>
              <li className="flex items-center gap-1 font-medium text-foreground">
                <ChevronRight className="h-3 w-3 opacity-50" aria-hidden />
                <span aria-current="page">{pageTitle}</span>
              </li>
            </>
          ) : navContext ? (
            <>
              <li className="flex items-center gap-1">
                <ChevronRight className="h-3 w-3 opacity-50" aria-hidden />
                <span>{navContext.groupLabel}</span>
              </li>
              <li className="flex items-center gap-1 font-medium text-foreground">
                <ChevronRight className="h-3 w-3 opacity-50" aria-hidden />
                <span aria-current="page">{pageTitle}</span>
              </li>
            </>
          ) : pathname !== "/" ? (
            <li className="flex items-center gap-1 font-medium text-foreground">
              <ChevronRight className="h-3 w-3 opacity-50" aria-hidden />
              <span aria-current="page">{pageTitle}</span>
            </li>
          ) : null}
        </ol>
      )}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-heading flex items-center gap-2.5 text-[clamp(2rem,3vw,2.75rem)] font-normal leading-[1.02] tracking-[-0.035em] text-foreground">
            {Icon ? <Icon className="h-6 w-6 shrink-0 text-muted-foreground" aria-hidden /> : null}
            {pageTitle}
          </h1>
          {description ? (
            <div className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
              {description}
            </div>
          ) : null}
        </div>
        {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </header>
  );
}
