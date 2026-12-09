"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, ExternalLink, Lock } from "lucide-react";
import { useState } from "react";
import { FluxychatLogotype } from "@/components/FluxychatLogo";
import { cn } from "@/lib/utils";
import { HOSTED_PATHS } from "@/lib/hosted-product";
import { useQuickstartNavLock } from "@/lib/use-quickstart-nav-lock";
import {
  CONSOLE_NAV_GROUPS,
  consoleNavIconClass,
  consoleNavLinkClass,
  isConsoleNavItemActive,
  type ConsoleNavItem,
  type ConsoleNavSubgroup,
} from "./console-nav";
import { QuickstartNavLink } from "./quickstart-nav-link";
import { InboxNavLink } from "./inbox-nav-link";
import { CommandPaletteTrigger } from "./console-command-palette";

function NavLink({
  href,
  label,
  icon: Icon,
  locked,
  newTab,
}: ConsoleNavItem & { locked?: boolean }) {
  const pathname = usePathname();
  const isActive = isConsoleNavItemActive(href, pathname);

  if (locked) {
    return (
      <span
        className="flex cursor-not-allowed items-center gap-2.5 rounded-sm border-l-[3px] border-l-transparent px-2.5 py-2 text-sm font-normal text-muted-foreground opacity-50"
        title="Complete onboarding first"
        aria-disabled="true"
      >
        <Icon className="h-4 w-4 shrink-0 opacity-40" aria-hidden />
        {label}
        <Lock className="ml-auto h-3 w-3 opacity-60" aria-hidden />
      </span>
    );
  }

  return (
    <Link
      href={href}
      target={newTab ? "_blank" : undefined}
      rel={newTab ? "noreferrer" : undefined}
      className={consoleNavLinkClass(isActive)}
    >
      <Icon className={consoleNavIconClass(isActive)} aria-hidden />
      {label}
      {newTab ? (
        <>
          <ExternalLink className="ml-auto h-3 w-3 shrink-0 opacity-60" aria-hidden />
          <span className="sr-only">(opens in a new tab)</span>
        </>
      ) : null}
    </Link>
  );
}

function NavItemRow({ item, locked }: { item: ConsoleNavItem; locked?: boolean }) {
  if (item.href === "/onboarding") {
    return <QuickstartNavLink label={item.label} icon={item.icon} />;
  }
  if (item.href === "/inbox") {
    return locked ? <NavLink {...item} locked /> : <InboxNavLink />;
  }
  return <NavLink {...item} locked={locked} />;
}

function NavSubgroup({ subgroup, navLocked }: { subgroup: ConsoleNavSubgroup; navLocked?: boolean }) {
  const pathname = usePathname();
  const hasActiveChild = subgroup.items.some((item) => isConsoleNavItemActive(item.href, pathname));
  // The sidebar lives in the root layout and does not remount on navigation, so
  // open-ness is derived from the URL: auto-open when the current page is in
  // this subgroup, unless the user manually toggled it on this very page.
  const [manual, setManual] = useState<{ forPath: string | null; open: boolean } | null>(null);
  const open = manual?.forPath === pathname ? manual.open : hasActiveChild;

  if (subgroup.items.length === 0) return null;

  return (
    <div className="mb-2">
      <button
        type="button"
        onClick={() => setManual({ forPath: pathname, open: !open })}
        className="mb-1 flex w-full items-center justify-between rounded-sm px-2 py-1 text-left font-mono text-[11px] font-medium uppercase tracking-[0.09em] text-[color:var(--text-muted)] hover:bg-muted"
        aria-expanded={open}
      >
        {subgroup.label}
        <ChevronDown className={cn("size-3 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open ? (
        <ul className="ml-1 flex flex-col gap-0.5 border-l border-border pl-2">
          {subgroup.items.map((item) => (
            <li key={item.href}>
              <NavItemRow item={item} locked={navLocked && item.href !== "/onboarding"} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function CollapsibleNavGroup({
  label,
  items,
  subgroups,
  defaultOpen = false,
  navLocked,
}: {
  label: string;
  items?: ConsoleNavItem[];
  subgroups?: ConsoleNavSubgroup[];
  defaultOpen?: boolean;
  navLocked?: boolean;
}) {
  const pathname = usePathname();
  const flatItems = [
    ...(items ?? []),
    ...(subgroups ?? []).flatMap((sg) => sg.items),
  ];
  const hasActiveChild = flatItems.some((item) => isConsoleNavItemActive(item.href, pathname));
  // Same derived-from-URL open state as NavSubgroup above.
  const [manual, setManual] = useState<{ forPath: string | null; open: boolean } | null>(null);
  const open = manual?.forPath === pathname ? manual.open : defaultOpen || hasActiveChild;

  if (flatItems.length === 0) return null;

  return (
    <div>
      <button
        type="button"
        onClick={() => setManual({ forPath: pathname, open: !open })}
        className="mb-2 flex w-full items-center justify-between rounded-sm px-2.5 py-1 text-left font-mono text-[11px] font-medium uppercase tracking-[0.09em] text-[color:var(--text-muted)] hover:bg-muted"
        aria-expanded={open}
      >
        {label}
        <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open ? (
        <div className="flex flex-col gap-0.5">
          {subgroups?.map((sg) => (
            <NavSubgroup key={sg.label} subgroup={sg} navLocked={navLocked} />
          ))}
          {items?.length ? (
            <ul className="flex flex-col gap-0.5">
              {items.map((item) => (
                <li key={item.href}>
                  <NavItemRow item={item} locked={navLocked && item.href !== "/onboarding"} />
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function ConsoleSidebar() {
  const { locked: navLocked } = useQuickstartNavLock();

  return (
    <aside className="hidden w-60 shrink-0 border-r border-border bg-[var(--surface-card)] lg:flex lg:flex-col">
      <div className="flex h-14 items-center border-b border-border px-5">
        <Link href={HOSTED_PATHS.console} className="text-foreground" aria-label="Fluxychat console home">
          <FluxychatLogotype size={24} />
        </Link>
      </div>
      {navLocked ? (
        <div className="mx-3 mt-3 rounded-lg border border-amber-200/80 bg-amber-50/90 px-2.5 py-2 text-[11px] leading-snug text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-100">
          Finish <strong>Quickstart</strong> to unlock the rest of the console.
        </div>
      ) : null}
      <nav className="flex flex-1 flex-col gap-4 overflow-y-auto px-3 py-4" aria-label="Console">
        {CONSOLE_NAV_GROUPS.map((group) => (
          <CollapsibleNavGroup
            key={group.label}
            label={group.label}
            items={group.items}
            subgroups={group.subgroups}
            defaultOpen={group.defaultOpen}
            navLocked={navLocked}
          />
        ))}
      </nav>
      <div className="space-y-2 border-t border-border p-3">
        <CommandPaletteTrigger />
        <Link
          href={HOSTED_PATHS.landing}
          className="block rounded-sm px-2.5 py-2 font-mono text-[11px] font-normal uppercase tracking-[0.07em] text-[color:var(--text-muted)] transition-colors hover:bg-muted hover:text-foreground"
        >
          ← Product &amp; pricing
        </Link>
      </div>
    </aside>
  );
}
