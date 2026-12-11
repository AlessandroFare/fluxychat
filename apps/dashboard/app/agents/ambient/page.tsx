"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Loader2, Play, Plus, Radio, Trash2, Zap } from "lucide-react";
import { ConsoleShell } from "../../components/console-shell";
import { ConsolePageHeader } from "../../components/console-page-header";
import { ConsoleFeedback } from "../../components/console-feedback";
import { Button, EmptyState, Input, Panel, Section, SkeletonCard } from "../../components/ui";
import { Badge } from "~/components/ui/badge";
import { useDashboardSession } from "../../components/dashboard-session";
import { formatDateTime } from "@/lib/format-datetime";
import { messageFromUnknown } from "@/lib/error-message";
import {
  createAmbientPolicy,
  deleteAmbientPolicy,
  dispatchAmbientEvent,
  listAmbientPolicies,
  listAmbientPolicyRuns,
  triggerAmbientPolicy,
  type AmbientAutonomy,
  type AmbientPolicy,
  type AmbientPolicyRun,
  type AmbientTriggerType,
} from "@/lib/ambient-agents-client";

export default function AmbientAgentsPage() {
  const { adminJwt } = useDashboardSession();
  const token = adminJwt.trim();

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [policies, setPolicies] = useState<AmbientPolicy[]>([]);
  const [runs, setRuns] = useState<AmbientPolicyRun[]>([]);

  const [name, setName] = useState("Keyword help responder");
  const [triggerType, setTriggerType] = useState<AmbientTriggerType>("message_keyword");
  const [triggerPattern, setTriggerPattern] = useState("help");
  const [agentId, setAgentId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [maxAutonomy, setMaxAutonomy] = useState<AmbientAutonomy>("notify");
  const [promptTemplate, setPromptTemplate] = useState(
    "A user message matched keyword policy. Room {{roomId}}. Content: {{content}}. Reply with one helpful sentence.",
  );

  const load = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    setError(null);
    try {
      const [p, r] = await Promise.all([listAmbientPolicies(token), listAmbientPolicyRuns(token)]);
      setPolicies(p.policies ?? []);
      setRuns(r.runs ?? []);
    } catch (err) {
      setError(messageFromUnknown(err, "Failed to load ambient policies"));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loader sets loading/error synchronously; data itself arrives from async callbacks
    void load();
  }, [load]);

  async function handleCreate() {
    if (!token || !name.trim() || !triggerPattern.trim() || !agentId.trim()) return;
    setBusy("create");
    try {
      await createAmbientPolicy(token, {
        name: name.trim(),
        triggerType,
        triggerPattern: triggerPattern.trim(),
        agentId: agentId.trim(),
        roomId: roomId.trim() || undefined,
        maxAutonomy,
        promptTemplate: promptTemplate.trim() || undefined,
        cooldownSeconds: 60,
      });
      setNotice("Ambient policy created.");
      await load();
    } catch (err) {
      setError(messageFromUnknown(err, "Create failed"));
    } finally {
      setBusy(null);
    }
  }

  async function handleDelete(id: string) {
    if (!token) return;
    setBusy(`del-${id}`);
    try {
      await deleteAmbientPolicy(token, id);
      await load();
    } catch (err) {
      setError(messageFromUnknown(err, "Delete failed"));
    } finally {
      setBusy(null);
    }
  }

  async function handleTestPolicy(policy: AmbientPolicy) {
    if (!token) return;
    setBusy(`test-${policy.id}`);
    try {
      const result = await triggerAmbientPolicy(token, policy.id, {
        roomId: roomId.trim() || policy.roomId || undefined,
        triggerKey: policy.triggerPattern,
        payload: { content: "Test ambient trigger from console", source: "dashboard" },
      });
      setNotice(`Policy run: ${result.status ?? (result.ok ? "ok" : "failed")}`);
      await load();
    } catch (err) {
      setError(messageFromUnknown(err, "Test trigger failed"));
    } finally {
      setBusy(null);
    }
  }

  async function handleDispatchWebhook() {
    if (!token || !triggerPattern.trim()) return;
    setBusy("dispatch");
    try {
      const result = await dispatchAmbientEvent(token, {
        triggerType: "webhook",
        triggerKey: triggerPattern.trim(),
        roomId: roomId.trim() || undefined,
        payload: { event: triggerPattern.trim(), source: "manual-dispatch" },
      });
      setNotice(`Webhook dispatch matched ${result.matched ?? 0} policy/policies.`);
      await load();
    } catch (err) {
      setError(messageFromUnknown(err, "Dispatch failed"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <ConsoleShell className="max-w-4xl">
      <ConsolePageHeader
        title="Ambient agents"
        description="Event-driven agent policies: react to keywords, webhooks, and room events without @mention."
      />

      <p className="mb-4 text-sm text-muted-foreground">
        Autonomy: <Badge variant="outline">observe</Badge> audit only ·{" "}
        <Badge variant="secondary">notify</Badge> AI post · <Badge variant="default">act</Badge> full agent run.{" "}
        <Link href="/agents" className="underline underline-offset-2">
          Agents
        </Link>
      </p>

      <ConsoleFeedback error={error} notice={notice} />

      {!token ? (
        <Panel className="p-6 text-sm text-muted-foreground">Admin JWT required.</Panel>
      ) : loading ? (
        <div aria-busy="true" className="space-y-2">
          <p className="sr-only">Loading ambient policies…</p>
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : (
        <div className="space-y-8">
          <Section title="Create policy">
            <div className="grid gap-3 md:grid-cols-2">
              <label className="block text-sm">
                <span className="mb-1 block font-medium">Policy name</span>
                <Input id="ambient-policy-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Policy name" />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium">Agent id (bot id)</span>
                <Input id="ambient-agent-id" value={agentId} onChange={(e) => setAgentId(e.target.value)} placeholder="Agent id (bot id)" />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium">Room id (optional)</span>
                <Input id="ambient-room-id" value={roomId} onChange={(e) => setRoomId(e.target.value)} placeholder="Room id (optional)" />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium">Trigger type</span>
                <select
                  id="ambient-trigger-type"
                  className="w-full rounded-sm border border-border bg-background px-3 py-2 text-sm"
                  value={triggerType}
                  onChange={(e) => setTriggerType(e.target.value as AmbientTriggerType)}
                >
                  <option value="message_keyword">message_keyword</option>
                  <option value="webhook">webhook</option>
                  <option value="room_event">room_event</option>
                </select>
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium">Trigger pattern (keyword or event name)</span>
                <Input
                  id="ambient-trigger-pattern"
                  value={triggerPattern}
                  onChange={(e) => setTriggerPattern(e.target.value)}
                  placeholder="Trigger pattern (keyword or event name)"
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium">Max autonomy</span>
                <select
                  id="ambient-max-autonomy"
                  className="w-full rounded-sm border border-border bg-background px-3 py-2 text-sm"
                  value={maxAutonomy}
                  onChange={(e) => setMaxAutonomy(e.target.value as AmbientAutonomy)}
                >
                  <option value="observe">observe</option>
                  <option value="notify">notify</option>
                  <option value="act">act</option>
                </select>
              </label>
            </div>
            <label className="mt-3 block text-sm">
              <span className="mb-1 block font-medium">Prompt template</span>
              <textarea
                id="ambient-prompt-template"
                className="min-h-[72px] w-full rounded-sm border border-border bg-background px-3 py-2 text-xs font-mono"
                value={promptTemplate}
                onChange={(e) => setPromptTemplate(e.target.value)}
                placeholder="Prompt template with {{content}}, {{roomId}}, {{triggerKey}}"
              />
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button className="[@media(pointer:coarse)]:min-h-11" disabled={busy === "create"} onClick={() => void handleCreate()}>
                <Plus className="mr-2 h-4 w-4" /> Create policy
              </Button>
              <Button variant="outline" className="[@media(pointer:coarse)]:min-h-11" disabled={busy === "dispatch"} onClick={() => void handleDispatchWebhook()}>
                <Zap className="mr-2 h-4 w-4" /> Test webhook dispatch
              </Button>
            </div>
          </Section>

          <Section title={`Policies (${policies.length})`}>
            {policies.length === 0 ? (
              <EmptyState compact title="No policies yet" description="Policies you create will show up here." />
            ) : (
              <ul className="divide-y divide-border rounded-sm border border-border">
                {policies.map((policy) => (
                  <li key={policy.id} className="px-3 py-2 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <Radio className="h-4 w-4 text-brand" />
                      <span className="font-medium">{policy.name}</span>
                      <Badge variant="outline">{policy.triggerType}</Badge>
                      <Badge variant="secondary">{policy.maxAutonomy}</Badge>
                      {!policy.enabled ? <Badge variant="destructive">disabled</Badge> : null}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      pattern <code>{policy.triggerPattern}</code> · agent {policy.agentId}
                      {policy.roomId ? ` · room ${policy.roomId}` : ""}
                    </p>
                    <div className="mt-2 flex gap-2">
                      <Button size="sm" variant="outline" className="[@media(pointer:coarse)]:min-h-11" disabled={!!busy} onClick={() => void handleTestPolicy(policy)}>
                        <Play className="mr-1 h-3 w-3" /> Test
                      </Button>
                      <Button size="sm" variant="ghost" className="[@media(pointer:coarse)]:min-h-11" aria-label={`Delete policy ${policy.name}`} disabled={!!busy} onClick={() => void handleDelete(policy.id)}>
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          {runs.length > 0 ? (
            <Section title="Recent runs">
              <ul className="divide-y divide-border rounded-sm border border-border text-xs">
                {runs.slice(0, 10).map((run) => (
                  <li key={run.id} className="px-3 py-2">
                    <div className="flex flex-wrap gap-2">
                      <Badge variant="outline">{run.status}</Badge>
                      <time dateTime={run.createdAt} className="tabular-nums text-muted-foreground">{formatDateTime(run.createdAt)}</time>
                      <span className="font-mono">{run.policyId.slice(0, 12)}…</span>
                    </div>
                    {run.error ? <p className="text-destructive">{run.error}</p> : null}
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}
        </div>
      )}
    </ConsoleShell>
  );
}
