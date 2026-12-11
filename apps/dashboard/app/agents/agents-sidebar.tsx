"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bot, Plus, Sparkles } from "lucide-react";
import { Button, EmptyState, SkeletonCard } from "@/app/components/ui";
import { formatModelRef } from "@/lib/agent-catalog";
import { cn } from "@/lib/utils";
import { useAgentsConsole } from "./agents-console-context";

const FIRST_RUN_KEY = "fluxychat.agents.firstRunDismissed.v1";

export function AgentsSidebar() {
  const pathname = usePathname();
  const { visibleAgents, loadingAgents, activeProject, error } = useAgentsConsole();
  const isNew = pathname === "/agents/new";

  // Area 5.2: first-run hint. If the user has agents but hasn't dismissed
  // the hint, show a small banner. Dismissed state is per-browser.
  const dismissed =
    typeof window !== "undefined" &&
    window.localStorage.getItem(FIRST_RUN_KEY) === "1";
  const showFirstRun =
    !dismissed && visibleAgents.length > 0 && !isNew;

  function dismissFirstRun() {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(FIRST_RUN_KEY, "1");
    }
  }

  return (
    // <div> not <aside>: the root layout already provides <main>, and
    // nested <aside> inside <main> is a "landmark nested inside another
    // landmark" violation (axe `landmark-unique` / `region`).
    <div className="flex flex-col gap-3" aria-label="Agents sidebar">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Agents</h2>
      <Link
        href="/agents/new"
        aria-current={isNew ? "page" : undefined}
        className={cn(
          "inline-flex w-full cursor-pointer items-center justify-center rounded-sm border font-medium whitespace-nowrap transition-colors",
          "h-8 px-3 text-sm gap-1.5 [@media(pointer:coarse)]:min-h-11",
          isNew
            ? "border-transparent bg-foreground text-background hover:opacity-90"
            : "border-border bg-background text-foreground hover:bg-muted/60",
        )}
      >
        <Plus className="mr-2 h-4 w-4" />
        New agent
      </Link>

      {showFirstRun ? (
        <div className="relative rounded-sm border border-amber-300/70 bg-amber-500/10 p-3 text-xs text-amber-900 dark:border-amber-800 dark:text-amber-200">
          <Sparkles className="absolute right-2 top-2 h-3.5 w-3.5 text-amber-600 dark:text-amber-300" aria-hidden />
          <p className="pr-4 font-medium">Your agent is ready.</p>
          <p className="mt-0.5 pr-4">
            Mention <code className="rounded-sm bg-background/60 px-1">@{visibleAgents[0]?.handle || "agent"}</code> in any room to activate it.
          </p>
          <button
            type="button"
            onClick={dismissFirstRun}
            className="mt-2 inline-flex items-center text-xs font-medium underline-offset-2 hover:underline [@media(pointer:coarse)]:min-h-11"
          >
            Got it
          </button>
        </div>
      ) : null}

      {loadingAgents && visibleAgents.length === 0 ? (
        <div className="flex flex-col gap-2">
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : null}

      {visibleAgents.length === 0 && !loadingAgents && error ? (
        <p className="rounded-sm border border-border bg-surface-muted px-3 py-3 text-xs text-muted-foreground">
          Could not load agents. Use Reload above to try again.
        </p>
      ) : visibleAgents.length === 0 && !loadingAgents ? (
        <EmptyState
          icon={Bot}
          title="No agents"
          description={
            activeProject?.id ? "Use New agent to add one." : "Choose a project on Overview first."
          }
        />
      ) : null}

      <ul className="divide-y divide-border overflow-hidden rounded-sm border border-border bg-card">
        {visibleAgents.map((agent) => {
          const isSelected =
            pathname === `/agents/${agent.id}` || pathname.startsWith(`/agents/${agent.id}/`);
          return (
            <li key={agent.id}>
              <Link
                href={`/agents/${agent.id}`}
                aria-current={isSelected ? "page" : undefined}
                className={cn(
                  "block w-full border-l-[3px] border-l-transparent px-3 py-2.5 text-left transition-colors hover:bg-muted/30 [@media(pointer:coarse)]:min-h-11",
                  isSelected && "border-l-[var(--brand-text)] bg-muted/60",
                )}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className={cn("text-foreground", isSelected ? "font-semibold" : "font-medium")}>
                    {agent.name}
                  </span>
                  {isSelected ? (
                    <span className="shrink-0 text-xs font-semibold text-foreground">Selected</span>
                  ) : null}
                </div>
                {agent.handle ? (
                  <p className="mt-0.5 text-xs text-muted-foreground">@{agent.handle}</p>
                ) : null}
                <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">
                  {agent.provider && agent.model
                    ? formatModelRef(agent.provider, agent.model)
                    : "no model"}
                </p>
                {agent.createdAt && /^\d{4}-\d{2}-\d{2}/.test(agent.createdAt) ? (
                  <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">
                    Created <time dateTime={agent.createdAt}>{agent.createdAt.slice(0, 10)}</time>
                  </p>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
