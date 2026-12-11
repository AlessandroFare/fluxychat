"use client";

import Link from "next/link";
import { Fragment, useMemo } from "react";
import { useClerkUser } from "@/lib/clerk-user";
import { ArrowRight, CheckCircle2, Circle, ExternalLink, KeyRound, MinusCircle, UserPlus } from "lucide-react";
import { Button } from "~/components/ui/button";
import { ConsoleShell } from "../components/console-shell";
import { ConsolePageHeader } from "../components/console-page-header";
import { NotificationsOverviewCard } from "../components/notifications-overview-card";
import { InboxOverviewCard } from "../components/inbox-overview-card";
import { useConsoleSetupPhase, useDashboardSession } from "../components/dashboard-session";
import { CONSOLE_NAV_BUILD, CONSOLE_NAV_OPERATE } from "../components/console-nav";
import { filterDashboardNavItems } from "@/lib/dashboard-feature-flags";
import { SkeletonCard } from "../components/ui";
import { WorkerHealthCard } from "../components/worker-health-card";
import { SloOverviewCard } from "../components/slo-overview-card";
import { HOSTED_PATHS, isClerkClientConfigured } from "@/lib/hosted-product";
import { useQuickstartHref } from "@/lib/use-quickstart-href";
import {
  isQuickstartComplete,
  loadQuickstartProgress,
  type QuickstartProgress,
} from "@/lib/quickstart-progress";
import { cn } from "@/lib/utils";

const CHECKLIST = [
  { key: "project", label: "Create your first project" },
  { key: "member", label: "Mint a member token" },
  { key: "room", label: "Create or open a room" },
  { key: "message", label: "Send your first message" },
  { key: "install", label: "Install the SDK in your app" },
  { key: "invite", label: "Invite a teammate" },
] as const;

export default function DashboardOverviewPage() {
  const phase = useConsoleSetupPhase();
  const quickstartHref = useQuickstartHref();
  const { user, isSignedIn } = useClerkUser();
  const { hasHydrated, clerkUserId, adminJwt, memberJwt, activeProject, lastRoom } = useDashboardSession();
  const activeClerkId = isSignedIn && user?.id ? user.id : null;
  // Derived from localStorage; hasHydrated keeps the value off the first paint
  // (same timing the previous mount effect had, without setState-in-effect).
  const progress = useMemo<QuickstartProgress>(
    () => (hasHydrated && activeClerkId ? loadQuickstartProgress(activeClerkId) : {}),
    [hasHydrated, activeClerkId],
  );

  const quickstartComplete =
    hasHydrated &&
    Boolean(activeClerkId) &&
    clerkUserId === activeClerkId &&
    isQuickstartComplete(
      activeClerkId,
      {
        adminJwt,
        memberJwt,
        activeProjectId: activeProject?.id ?? null,
        lastRoomId: lastRoom?.id ?? null,
      },
      progress,
    );

  const checklistDone = {
    project: Boolean(activeProject?.id),
    member: memberJwt.trim().length >= 12,
    room: Boolean(lastRoom?.id),
    message:
      Boolean(progress.firstMessageSent || progress.completedAt) &&
      progress.clerkUserId === activeClerkId,
    install: false,
    invite: false,
  };

  // Self-host has no Clerk account to complete the hosted quickstart. A saved
  // admin JWT plus a project is enough to use the console.
  const selfHostConsoleReady =
    hasHydrated &&
    !isClerkClientConfigured() &&
    adminJwt.trim().length >= 12 &&
    Boolean(activeProject?.id);
  const consoleReady = quickstartComplete || selfHostConsoleReady;
  // install/invite have no verifiable signal in the console: they are optional
  // tips, not required steps, so they never block the counter reaching full.
  const checklistDoneCount = CHECKLIST.filter(
    (item) => item.key !== "install" && item.key !== "invite" && checklistDone[item.key],
  ).length;

  const primaryCta = consoleReady
    ? { href: "/rooms", label: "Open rooms" }
    : { href: HOSTED_PATHS.onboarding, label: "Continue quickstart" };
  const operateLinks = filterDashboardNavItems(CONSOLE_NAV_OPERATE);

  return (
    <ConsoleShell>
      <ConsolePageHeader
        description={
          <>
            Run your tenant: projects, rooms, agents, and billing. First time here? Start the{" "}
            <Link href={quickstartHref} className="font-medium text-primary underline-offset-2 hover:underline">
              quickstart
            </Link>
            . Self-hosting notes live in{" "}
            <Link
              href={`${HOSTED_PATHS.getStarted}#self-host`}
              className="font-medium text-primary underline-offset-2 hover:underline"
            >
              get started
            </Link>
            .
          </>
        }
      />

      <section aria-busy={!hasHydrated} className="mb-8 rounded-sm border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-heading text-base font-semibold text-foreground">Session</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {!hasHydrated
                ? "Loading session…"
                : consoleReady && activeProject
                  ? `Connected · ${activeProject.name}`
                  : phase === "ready" && activeProject
                    ? `Signed in · ${activeProject.name}. Finish the quickstart to use the console.`
                    : phase === "jwt_only"
                      ? "JWT saved. Pick a project in the quickstart."
                      : "Run the quickstart to connect and send a first message"}
            </p>
          </div>
          <Button asChild className="shrink-0 gap-1 [@media(pointer:coarse)]:min-h-11">
            <Link href={primaryCta.href}>
              {primaryCta.label}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </Button>
        </div>
        {!hasHydrated ? (
          <div className="mt-5">
            <SkeletonCard />
          </div>
        ) : (
          <>
        <details open className="mt-5 border-t border-border pt-4">
          <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground marker:hidden [&::-webkit-details-marker]:hidden">
            <span>Setup checklist</span>
            <span className="font-mono text-[11px] tabular-nums">
              {checklistDoneCount}/4 required steps
            </span>
          </summary>
          <ul className="mt-3 space-y-2">
          {CHECKLIST.map((item) => {
            const done = checklistDone[item.key];
            const unknown = item.key === "install" || item.key === "invite";
            const firstOpenIndex = CHECKLIST.findIndex(
              (c) => !checklistDone[c.key] && c.key !== "install" && c.key !== "invite",
            );
            const isCurrent =
              !quickstartComplete &&
              !done &&
              !unknown &&
              CHECKLIST.findIndex((c) => c.key === item.key) === firstOpenIndex;
            return (
              <Fragment key={item.key}>
              {item.key === "install" ? (
                <li className="px-2 pt-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                  Optional tips (not counted above)
                </li>
              ) : null}
              <li
                key={item.key}
                className={cn(
                  "flex flex-col gap-2 rounded-sm border border-transparent px-2 py-1.5 sm:flex-row sm:items-center sm:justify-between",
                  unknown && "border-border/60 bg-muted/30",
                )}
              >
                <div className="flex min-w-0 items-center gap-2 text-sm">
                  {done ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--accent-text)]" aria-hidden />
                  ) : unknown ? (
                    <MinusCircle className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  ) : (
                    <Circle
                      className={cn("h-4 w-4 shrink-0", isCurrent ? "text-primary" : "text-muted-foreground")}
                      aria-hidden
                    />
                  )}
                  <span
                    className={cn(
                      done
                        ? "text-muted-foreground"
                        : isCurrent
                          ? "font-medium text-foreground"
                          : "text-muted-foreground",
                    )}
                  >
                    {item.label}
                    {unknown ? <span className="text-xs text-muted-foreground"> (optional)</span> : null}
                  </span>
                </div>
                {item.key === "install" ? (
                  <Button asChild variant="outline" size="sm" className="h-8 shrink-0 gap-1.5 text-xs [@media(pointer:coarse)]:min-h-11">
                    <a
                      href="https://www.npmjs.com/package/@fluxy-chat/sdk"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Install SDK
                      <ExternalLink className="h-3 w-3" aria-hidden />
                    </a>
                  </Button>
                ) : null}
                {item.key === "invite" ? (
                  <Button asChild variant="outline" size="sm" className="h-8 shrink-0 gap-1.5 text-xs [@media(pointer:coarse)]:min-h-11">
                    <Link href="/projects" title="Invite teammates via Clerk organization members">
                      <UserPlus className="h-3 w-3" aria-hidden />
                      Invite teammate
                    </Link>
                  </Button>
                ) : null}
              </li>
              </Fragment>
            );
          })}
          </ul>
        </details>
        {!consoleReady ? (
          <p className="mt-3 text-xs text-muted-foreground">
            <Link href={quickstartHref} className="font-medium text-primary underline-offset-2 hover:underline">
              Open quickstart
            </Link>{" "}
            to finish setup before using the rest of the console.
          </p>
        ) : (
          <p className="mt-3 text-xs text-muted-foreground">
            You can use the console now. Revisit the tutorial anytime via{" "}
            <Link href={quickstartHref} className="font-medium text-primary underline-offset-2 hover:underline">
              quickstart (review)
            </Link>
            .
          </p>
        )}
        <p className="mt-4 flex items-start gap-2 rounded-sm bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
          Requests use Bearer JWTs to your Worker. The optional{" "}
          <code className="rounded-sm border border-border bg-background px-1 py-0.5 font-mono text-[11px]">/enter</code> screen is an ack only; it
          does not replace API keys or JWTs.
        </p>
          </>
        )}
      </section>

      <section className="mb-8">
        <h2 className="mb-3 font-heading text-sm font-semibold text-foreground">Operate</h2>
        <p className="mb-4 text-sm text-muted-foreground">
          Webhooks, moderation, analytics, privacy, and billing: day-two operator tools.
        </p>
        <ul className="divide-y divide-border border-y border-border">
          {operateLinks.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                className="flex min-h-11 flex-wrap items-baseline gap-x-3 px-1 py-2.5 transition-colors hover:bg-muted/40"
              >
                <span className="text-sm font-medium text-foreground">{item.label}</span>
                {item.description ? (
                  <span className="text-xs text-muted-foreground">{item.description}</span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid gap-4 sm:grid-cols-2">
        <WorkerHealthCard />
        <SloOverviewCard />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <NotificationsOverviewCard />
        <InboxOverviewCard />
      </div>

      <section>
        <h2 className="mb-3 font-heading text-sm font-semibold text-foreground">Quick links</h2>
        <p className="mb-4 text-sm text-muted-foreground">
          Use the navigation menu for full console access. Evaluating Fluxychat?
          <Link href={HOSTED_PATHS.landing} className="ml-1 font-medium text-primary underline-offset-4 hover:underline">
            Product and pricing
          </Link>
        </p>
        <ul className="divide-y divide-border border-y border-border">
          {CONSOLE_NAV_BUILD.filter((item) => item.href !== HOSTED_PATHS.console).map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                className="flex min-h-11 flex-wrap items-baseline gap-x-3 px-1 py-2.5 transition-colors hover:bg-muted/40"
              >
                <span className="text-sm font-medium text-foreground">{item.label}</span>
                {item.description ? (
                  <span className="text-xs text-muted-foreground">{item.description}</span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-8">
        <h2 className="mb-3 font-heading text-sm font-semibold text-foreground">Platform</h2>
        <p className="mb-4 text-sm text-muted-foreground">
          Stream, IoT, fleet, industries, and the rest live in one catalog so the main console stays Projects, Rooms, Agents.
        </p>
        <Button asChild variant="outline" size="sm" className="[@media(pointer:coarse)]:min-h-11">
          <Link href="/labs" target="_blank" rel="noreferrer">
            Open platform catalog
          </Link>
        </Button>
      </section>
    </ConsoleShell>
  );
}
