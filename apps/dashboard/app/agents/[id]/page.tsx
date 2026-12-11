"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  MessageSquare,
  Pencil,
  Play,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { ModelCapabilityBadges } from "@/app/components/model-capability-badges";
import { LlmCredentialStatus } from "@/app/components/llm-credential-status";
import { ConfirmDialog } from "@/app/components/confirm-dialog";
import { ConsoleStatRow } from "@/app/components/console-stat-row";
import { Button, Panel, SkeletonCard } from "@/app/components/ui";
import { formatModelRef } from "@/lib/agent-catalog";
import {
  findCatalogProvider,
  resolveModelCapabilities,
} from "@/lib/llm-registry-ui";
import { useAgentsConsole } from "../agents-console-context";
import { AgentSafetyPanel } from "./agent-safety-panel";

export default function AgentDetailPage() {
  const params = useParams<{ id: string }>();
  const agentId = params.id;
  const {
    selectedAgent,
    llmCatalog,
    openLlmKeys,
    openAgentChat,
    preparingChat,
    deleteAgent,
    deleting,
    loadingAgents,
    loadAgents,
    sessionToken,
  } = useAgentsConsole();
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  if (!selectedAgent || selectedAgent.id !== agentId) {
    // Distinguish loading from genuine not-found so a slow Worker doesn't
    // show "not found" with no recourse. (Audit P2 fix.)
    if (loadingAgents) {
      return (
        <div className="space-y-2" aria-busy="true" aria-label="Loading agent">
          <SkeletonCard />
          <SkeletonCard />
        </div>
      );
    }
    return (
      <Panel className="rounded-sm border border-dashed border-border/80 p-8 text-center text-sm text-muted-foreground">
        <p className="mb-4">Agent not found. It may have been deleted, or the session needs to refresh.</p>
        <Button
          variant="outline"
          size="sm"
          className="[@media(pointer:coarse)]:min-h-11"
          onClick={() => void loadAgents()}
        >
          <RefreshCw className="mr-1.5 h-4 w-4" />
          Reload agents
        </Button>
      </Panel>
    );
  }

  return (
    <Panel className="rounded-sm p-4 sm:p-5">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="font-heading text-lg leading-6 font-semibold">{selectedAgent.name}</h2>
          {selectedAgent.handle ? (
            <p className="text-sm text-muted-foreground">@{selectedAgent.handle}</p>
          ) : null}
          <p className="mt-1 font-mono text-xs break-all text-muted-foreground">{selectedAgent.id}</p>
          {selectedAgent.createdAt && /^\d{4}-\d{2}-\d{2}/.test(selectedAgent.createdAt) ? (
            <p className="mt-1 text-xs text-muted-foreground">
              Created{" "}
              <time dateTime={selectedAgent.createdAt}>{selectedAgent.createdAt.slice(0, 10)}</time>
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/agents/${agentId}/edit`}
            className="inline-flex h-7 cursor-pointer items-center justify-center gap-1 rounded-sm border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted/60 [@media(pointer:coarse)]:min-h-11"
          >
            <Pencil className="h-4 w-4" />
            Edit profile
          </Link>
          <Button
            variant="neutral"
            size="sm"
            className="[@media(pointer:coarse)]:min-h-11"
            onClick={() => void openAgentChat(agentId)}
            disabled={preparingChat}
          >
            <MessageSquare className="mr-1.5 h-4 w-4" />
            {preparingChat ? "Opening…" : "Chat in room"}
          </Button>
          <Link
            href={`/agents/${agentId}/invoke`}
            className="inline-flex h-7 cursor-pointer items-center justify-center gap-1 rounded-sm border border-transparent bg-foreground px-2.5 text-xs font-medium text-background hover:opacity-90 [@media(pointer:coarse)]:min-h-11"
          >
            <Play className="h-4 w-4" />
            Test invoke
          </Link>
          <Button
            variant="destructive"
            size="sm"
            className="[@media(pointer:coarse)]:min-h-11"
            onClick={() => setDeleteConfirmOpen(true)}
            disabled={deleting === agentId}
          >
            <Trash2 className="mr-1.5 h-4 w-4" />
            {deleting === agentId ? "…" : "Delete"}
          </Button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="agent-model-heading" className="rounded-sm border border-border bg-surface-card p-4">
          <h3 id="agent-model-heading" className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Model
          </h3>
          <ConsoleStatRow
            label="Provider / model"
            value={
              selectedAgent.provider && selectedAgent.model ? (
                <span className="inline-flex flex-wrap items-center gap-2">
                  <code className="text-xs">
                    {formatModelRef(selectedAgent.provider, selectedAgent.model)}
                  </code>
                  {(() => {
                    const caps = resolveModelCapabilities(
                      llmCatalog,
                      selectedAgent.provider || "",
                      selectedAgent.model || "",
                    );
                    return caps ? <ModelCapabilityBadges capabilities={caps} /> : null;
                  })()}
                </span>
              ) : (
                <span className="text-muted-foreground">Not configured</span>
              )
            }
          />
          {selectedAgent.provider ? (
            <ConsoleStatRow
              label="LLM keys"
              value={
                <span className="inline-flex flex-wrap items-center justify-end gap-2">
                  <LlmCredentialStatus
                    status={
                      findCatalogProvider(llmCatalog, selectedAgent.provider || "")
                        ?.credentialStatus
                    }
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs [@media(pointer:coarse)]:min-h-11"
                    onClick={() =>
                      openLlmKeys({
                        providerId: selectedAgent.provider || "",
                        returnTo: `/agents/${agentId}`,
                      })
                    }
                  >
                    Configure keys
                  </Button>
                </span>
              }
            />
          ) : null}
          <ConsoleStatRow
            label="Rate limit"
            value={selectedAgent.rateLimitRpm ? `${selectedAgent.rateLimitRpm}/min` : "default"}
          />
          <ConsoleStatRow
            label="Capabilities"
            value={(selectedAgent.capabilities || ["chat"]).join(", ")}
          />
        </section>

        <section aria-labelledby="agent-integrations-heading" className="rounded-sm border border-border bg-surface-card p-4">
          <h3 id="agent-integrations-heading" className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Integrations
          </h3>
          <ConsoleStatRow
            label="Context fetch"
            value={
              selectedAgent.contextFetchUrl ? (
                <span className="font-mono text-xs break-all">
                  {selectedAgent.contextFetchUrl}
                </span>
              ) : (
                <span className="text-muted-foreground">Not configured</span>
              )
            }
          />
          <ConsoleStatRow
            label="Tool execute"
            value={
              selectedAgent.toolExecuteUrl ? (
                <span className="font-mono text-xs break-all">
                  {selectedAgent.toolExecuteUrl}
                </span>
              ) : (
                <span className="text-muted-foreground">Not configured</span>
              )
            }
          />
          <ConsoleStatRow
            label="Tools schema"
            value={
              selectedAgent.toolsSchema?.length ? (
                `${selectedAgent.toolsSchema.length} tool(s)`
              ) : (
                <span className="text-muted-foreground">Not configured</span>
              )
            }
          />
        </section>
      </div>

      <AgentSafetyPanel agentId={agentId} token={sessionToken} />

      {selectedAgent.systemPrompt ? (
        <div className="mt-6 rounded-sm border border-dashed border-border p-4">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            System prompt
          </h3>
          <p className="whitespace-pre-wrap break-words text-sm text-foreground">{selectedAgent.systemPrompt}</p>
        </div>
      ) : null}

      <ConfirmDialog
        open={deleteConfirmOpen}
        onOpenChange={setDeleteConfirmOpen}
        title="Delete this agent?"
        description="Removes the bot from this project. Past invokes may stay in logs for audit."
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={() => void deleteAgent(agentId)}
      />
    </Panel>
  );
}
