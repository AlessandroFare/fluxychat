"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { SETTINGS_CATALOG } from "@/lib/settings-catalog";
import { cn } from "@/lib/utils";

/**
 * Cross-navigation for the 22 /settings/* sub-pages, which are not in the
 * console sidebar and previously had no way back except guessing the hub URL.
 * Rendered by app/settings/layout.tsx on every sub-page.
 */
export function SettingsNav() {
  const pathname = usePathname();

  // The hub itself lists the catalog; the strip would only duplicate it.
  if (!pathname || pathname === "/settings") return null;

  const seen = new Set<string>();
  const items = SETTINGS_CATALOG.flatMap((group) => group.items).filter((item) => {
    if (seen.has(item.href)) return false;
    seen.add(item.href);
    return true;
  });

  return (
    <nav aria-label="Settings sections" className="border-b border-border bg-[var(--surface-card)]/60">
      <div className="mx-auto flex w-full max-w-[1320px] items-center gap-1 overflow-x-auto px-4 py-2 sm:px-6 lg:px-8">
        <Link
          href="/settings"
          className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-sm px-2 text-sm font-medium text-foreground hover:bg-muted"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden />
          All settings
        </Link>
        {items.map((item) => {
          const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-sm px-2.5 text-sm hover:bg-muted",
                isActive
                  ? "bg-muted font-semibold text-foreground underline decoration-[var(--brand-text)] decoration-2 underline-offset-4"
                  : "text-muted-foreground",
              )}
            >
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
