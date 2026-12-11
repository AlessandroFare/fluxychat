"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Activity, Bot, RefreshCw } from "lucide-react";
import { FluxyChatClient } from "@fluxy-chat/sdk";
import { Badge } from "@/components/ui/badge";
import { useDashboardSession } from "../../components/dashboard-session";
import { RoomPicker } from "../../components/room-picker";
import { ConsoleShell } from "../../components/console-shell";
import { ConsolePageHeader } from "../../components/console-page-header";
import { ConsoleFeedback } from "../../components/console-feedback";
import { Button, EmptyState, Input, Panel, SkeletonCard } from "../../components/ui";
import { formatDateTime } from "@/lib/format-datetime";
import { getPublicWorkerUrl } from "@/lib/worker-url-client";
import { messageFromUnknown } from "@/lib/error-message";
import { createLangfuseOtelConfig, flushOtelQueue } from "@/lib/otel-export-client";

const WORKER_URL = getPublicWorkerUrl();

interface AgentRunRow {
  id: string;
  status: string;
  roomId?: string;
  createdAt: string;
  detail?: string;
  latencyMs?: number;
  agentId?: string;
  inputTokens?: number;
  outputTokens?: number;
  estimatedCost?: number;
  toolCalls?: Array<{ name?: string; id?: string }>;
}

export default function AgentObservabilityPage() {
  const { adminJwt, memberJwt } = useDashboardSession();
  const token = adminJwt.trim() || memberJwt.trim();
  const [roomId, setRoomId] = useState("");
  const [rows, setRows] = useState<AgentRunRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [langfuseHost, setLangfuseHost] = useState("https://cloud.langfuse.com");
  const [langfusePublicKey, setLangfusePublicKey] = useState("");
  const [langfuseSecretKey, setLangfuseSecretKey] = useState("");
  const [langfuseBusy, setLangfuseBusy] = useState(false);
  const [langfuseNotice, setLangfuseNotice] = useState<string | null>(null);

  const client = useMemo(() => {
    if (!token) return null;
    return new FluxyChatClient({
      baseUrl: WORKER_URL,
      userId: "console",
      token,
    });
  }, [token]);

  const load = useCallback(async () => {
    if (!client) {
      setError("Connect a project session first.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const trimmed = roomId.trim();
      if (trimmed && token) {
        const res = await fetch(
          `${WORKER_URL}/rooms/${encodeURIComponent(trimmed)}/agent-runs?limit=40`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        const body = (await res.json().catch(() => ({}))) as {
          runs?: Array<{
            id: string;
            agentId: string;
            status: string;
            latencyMs?: number;
            inputTokens?: number;
            outputTokens?: number;
            estimatedCost?: number;
            toolCalls?: Array<{ name?: string; id?: string }>;
            createdAt: string;
          }>;
        };
        if (!res.ok) throw new Error("inspector_load_failed");
        setRows(
          (body.runs ?? []).map((r) => ({
            id: r.id,
            status: r.status,
            roomId: trimmed,
            createdAt: r.createdAt,
            latencyMs: r.latencyMs,
            agentId: r.agentId,
            inputTokens: r.inputTokens,
            outputTokens: r.outputTokens,
            estimatedCost: r.estimatedCost,
            toolCalls: r.toolCalls,
          })),
        );
        return;
      }
      const activities = await client.listActivities({
        limit: 120,
        roomId: roomId.trim() || undefined,
      });
      const runs = activities
        .filter((a) => a.kind === "agent_run")
        .map((a) => ({
          id: a.id,
          status: a.status,
          roomId: a.roomId,
          createdAt: a.createdAt,
          detail: a.detail,
          latencyMs: parseLatency(a.detail),
        }));
      setRows(runs);
    } catch (err) {
      setError(messageFromUnknown(err, "Failed to load agent runs"));
    } finally {
      setLoading(false);
    }
  }, [client, roomId, token]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loader sets loading/error synchronously; data itself arrives from async callbacks
    void load();
  }, [load]);

  const stats = useMemo(() => {
    const total = rows.length;
    const failed = rows.filter((r) => r.status === "failed" || r.status === "error").length;
    const latencies = rows.map((r) => r.latencyMs).filter((n): n is number => n != null && n > 0);
    const avgLatency =
      latencies.length > 0 ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : null;
    return { total, failed, avgLatency };
  }, [rows]);

  async function handleCreateLangfuseConfig() {
    if (!adminJwt.trim()) {
      setError("Admin JWT required for OTel config.");
      return;
    }
    setLangfuseBusy(true);
    setLangfuseNotice(null);
    setError(null);
    try {
      const created = await createLangfuseOtelConfig(adminJwt.trim(), {
        host: langfuseHost.trim() || undefined,
        publicKey: langfusePublicKey.trim(),
        secretKey: langfuseSecretKey.trim(),
        name: "Langfuse agent traces",
      });
      await flushOtelQueue(adminJwt.trim(), created.id);
      setLangfuseSecretKey("");
      setLangfuseNotice(`Langfuse OTLP config ${created.id} created and flush queued.`);
    } catch (err) {
      setError(messageFromUnknown(err, "Failed to create Langfuse OTel config"));
    } finally {
      setLangfuseBusy(false);
    }
  }

  return (
    <ConsoleShell>
      <ConsolePageHeader
        title="Agent observability"
        description="Pick a room for the inspector (tools, tokens, cost). Without a room, this falls back to the activity feed."
      />

      <p className="mb-4 text-sm text-muted-foreground">
        <Link href="/agents" className="font-medium underline-offset-4 hover:underline">
          ← Agents
        </Link>
        {" · "}
        <Link href="/activities" className="font-medium underline-offset-4 hover:underline">
          Full activity feed
        </Link>
        {" · "}
        <Link href="/middleware" className="font-medium underline-offset-4 hover:underline">
          OTel middleware
        </Link>
        {" · "}
        <Link href="/agents/eval" className="font-medium underline-offset-4 hover:underline">
          Eval datasets
        </Link>
      </p>

      <ConsoleFeedback error={error} notice={langfuseNotice} />

      <Panel className="mb-6 space-y-3 p-4">
        <h2 className="text-sm font-semibold">Langfuse OTLP (OSS or Cloud)</h2>
        <p className="text-xs text-muted-foreground">
          One-click OTel export to Langfuse. Self-host: use your VPS URL (e.g. https://langfuse.example.com).{" "}
          <a
            href="https://github.com/AlessandroFare/fluxychat/blob/main/docs/LANGFUSE_VPS_RUNBOOK.md"
            className="font-medium underline-offset-2 hover:underline"
          >
            Langfuse VPS runbook
          </a>
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Langfuse host</span>
            <Input id="langfuse-host" placeholder="Langfuse host" value={langfuseHost} onChange={(e) => setLangfuseHost(e.target.value)} />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Public key</span>
            <Input id="langfuse-public-key" placeholder="Public key (pk-lf-…)" value={langfusePublicKey} onChange={(e) => setLangfusePublicKey(e.target.value)} />
          </label>
          <label className="block text-sm sm:col-span-2">
            <span className="mb-1 block font-medium">Secret key</span>
            <Input
              id="langfuse-secret-key"
              type="password"
              placeholder="Secret key (sk-lf-…)"
              value={langfuseSecretKey}
              onChange={(e) => setLangfuseSecretKey(e.target.value)}
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            size="sm"
            className="[@media(pointer:coarse)]:min-h-11"
            disabled={langfuseBusy || !langfusePublicKey.trim() || !langfuseSecretKey.trim()}
            aria-describedby={langfusePublicKey.trim() && langfuseSecretKey.trim() ? undefined : "langfuse-keys-hint"}
            onClick={() => void handleCreateLangfuseConfig()}
          >
            {langfuseBusy ? "Creating…" : "Create Langfuse OTel export"}
          </Button>
          {!langfuseBusy && (!langfusePublicKey.trim() || !langfuseSecretKey.trim()) ? (
            <span id="langfuse-keys-hint" className="text-xs text-muted-foreground">
              Enter the public and secret keys to enable export creation.
            </span>
          ) : null}
        </div>
      </Panel>

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <RoomPicker token={token} allowEmpty emptyLabel="All rooms" value={roomId} onChange={setRoomId} />
        <Button size="sm" variant="outline" className="[@media(pointer:coarse)]:min-h-11" disabled={loading} onClick={() => void load()}>
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Panel className="p-4">
          <p className="text-xs text-muted-foreground">Runs (sample)</p>
          <p className="text-2xl font-semibold tabular-nums">{stats.total}</p>
        </Panel>
        <Panel className="p-4">
          <p className="text-xs text-muted-foreground">Failed</p>
          <p className="text-2xl font-semibold tabular-nums text-destructive">{stats.failed}</p>
        </Panel>
        <Panel className="p-4">
          <p className="text-xs text-muted-foreground">Avg latency</p>
          <p className="text-2xl font-semibold tabular-nums">{stats.avgLatency != null ? `${stats.avgLatency} ms` : "Not available"}</p>
        </Panel>
      </div>

      {loading && rows.length === 0 ? (
        <div aria-busy="true" className="space-y-2">
          <p className="sr-only">Loading agent runs…</p>
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : rows.length === 0 && error ? (
        <div className="rounded-sm border border-border bg-card p-4">
          <p className="text-sm text-muted-foreground">Agent runs could not be loaded. Use Retry to try again.</p>
          <Button size="sm" variant="outline" className="mt-3 [@media(pointer:coarse)]:min-h-11" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={Bot}
          title="No agent runs"
          description="Trigger an in-room agent or adjust the room filter."
        />
      ) : (
        <ul className="divide-y divide-border rounded-sm border border-border bg-card">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-col gap-1 px-4 py-3 text-sm" data-testid="agent-run-inspector-row">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-muted-foreground" />
                  <span className="font-mono text-xs">{r.id.slice(0, 8)}…</span>
                  {r.agentId ? <span className="text-xs text-muted-foreground">{r.agentId}</span> : null}
                  <Badge variant={r.status === "failed" ? "destructive" : "secondary"}>{r.status}</Badge>
                </div>
                <div className="text-xs tabular-nums text-muted-foreground">
                  {r.roomId ?? "Not recorded"} ·{" "}
                  <time dateTime={r.createdAt}>{formatDateTime(r.createdAt)}</time>
                  {r.latencyMs ? ` · ${r.latencyMs} ms` : ""}
                </div>
              </div>
              {r.toolCalls?.length || r.inputTokens != null || r.estimatedCost != null ? (
                <p className="text-xs text-muted-foreground">
                  {(r.toolCalls ?? []).map((t) => t.name || t.id).filter(Boolean).join(" → ") || "no tools"}
                  {r.inputTokens != null ? ` · in ${r.inputTokens}` : ""}
                  {r.outputTokens != null ? ` / out ${r.outputTokens}` : ""}
                  {r.estimatedCost != null ? ` · ~$${Number(r.estimatedCost).toFixed(4)}` : ""}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </ConsoleShell>
  );
}

function parseLatency(detail?: string): number | undefined {
  if (!detail) return undefined;
  const m = /(\d+)\s*ms/i.exec(detail);
  if (!m) return undefined;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : undefined;
}
