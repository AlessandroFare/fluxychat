"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ClipboardCheck, Square } from "lucide-react";
import { ConsoleShell } from "../../components/console-shell";
import { ConsolePageHeader } from "../../components/console-page-header";
import { Banner, Button, EmptyState, Input, Section, SkeletonCard } from "../../components/ui";
import { useDashboardSession } from "../../components/dashboard-session";
import { OpsApprovalsSection } from "../../components/ops-approvals-section";
import { OpsInputsSection } from "../../components/ops-inputs-section";
import { OpsOversightSection } from "../../components/ops-oversight-section";
import { OpsToolActivity } from "../../components/ops-tool-activity";
import { messageFromUnknown } from "@/lib/error-message";
import { opsCompleteTask, opsInbox, opsInviteGuest, opsKillRun, opsListRuns, type OpsRunRow } from "@/lib/ops-client";
import { formatDateTime } from "@/lib/format-datetime";

export default function OpsRunsPage() {
  const { memberJwt, adminJwt, activeProject, hasHydrated } = useDashboardSession();
  const token = memberJwt.trim() || adminJwt.trim();
  const [runs, setRuns] = useState<OpsRunRow[]>([]);
  const [tasks, setTasks] = useState<Array<{ id: string; runId: string; stepId: string; role?: string }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [guestEmail, setGuestEmail] = useState("");
  const [loadKey, setLoadKey] = useState(0);

  useEffect(() => {
    const auth = token.trim();
    if (!auth) return;
    let cancelled = false;
    (async () => {
      try {
        const [r, i] = await Promise.all([opsListRuns(auth), opsInbox(auth)]);
        if (cancelled) return;
        setRuns((r.runs || []) as OpsRunRow[]);
        setTasks(i.items || []);
        setError(null);
      } catch (err) {
        if (!cancelled) setError(messageFromUnknown(err, "Could not load runs"));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, loadKey]);

  return (
    <ConsoleShell>
      <ConsolePageHeader
        icon={ClipboardCheck}
        title="Process runs"
        description="Each run is a room. Complete tasks assigned to you. High-risk writes stay blocked until you approve the exact payload."
        actions={
          <Link
            href="/ops"
            className="inline-flex h-7 items-center rounded-md border border-border bg-background px-2.5 text-xs font-semibold hover:bg-muted/60 [@media(pointer:coarse)]:min-h-11"
          >
            New process
          </Link>
        }
      />
      {error ? <Banner variant="error">{error}</Banner> : null}
      {notice ? <Banner variant="info">{notice}</Banner> : null}
      {!hasHydrated || (token && loading) ? (
        <div aria-busy="true">
          <SkeletonCard />
        </div>
      ) : null}

      {hasHydrated ? (
        <>
      <Section title="Assigned to you" description="Human steps and approvals across every process.">
        {error && tasks.length === 0 && runs.length === 0 ? (
          <div className="rounded-sm border border-dashed border-border bg-muted/30 p-3">
            <p className="text-sm font-medium text-foreground">Could not load runs</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Check the error above, then try again.</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="mt-2 [@media(pointer:coarse)]:min-h-11"
              onClick={() => setLoadKey((key) => key + 1)}
            >
              Retry
            </Button>
          </div>
        ) : tasks.length === 0 ? (
          <EmptyState title="No open tasks" description="When a process needs you, it shows up here and in Inbox." />
        ) : (
          <ul className="space-y-2">
            {tasks.map((task) => (
              <li key={task.id} className="flex items-center justify-between gap-3 rounded-sm border border-border px-3 py-2 text-sm">
                <span>
                  {task.stepId} in run {task.runId.slice(0, 8)}
                  {task.role ? ` · ${task.role}` : ""}
                </span>
                <Button
                  type="button"
                  size="sm"
                  className="[@media(pointer:coarse)]:min-h-11"
                  disabled={busy === task.id}
                  onClick={async () => {
                    setBusy(task.id);
                    try {
                      await opsCompleteTask(token, task.id);
                      setLoadKey((key) => key + 1);
                    } catch (err) {
                      setError(messageFromUnknown(err, "Could not complete task"));
                    } finally {
                      setBusy(null);
                    }
                  }}
                >
                  Done
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <OpsApprovalsSection token={token} />
      <OpsInputsSection token={token} />
      <OpsOversightSection token={token} />

      <OpsToolActivity token={token} />

      <Section title="All runs">
        {runs.length === 0 ? (
          <EmptyState title="No runs yet" description="Publish a draft from Processes, then start a run." />
        ) : (
          <ul className="space-y-2">
            {runs.map((run) => (
              <li key={run.id} className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border px-3 py-2 text-sm">
                <div>
                  <p className="font-medium">{run.id}</p>
                  <p className="text-muted-foreground">
                    {run.status}
                    {run.updatedAt ? (
                      <>
                        {" · "}
                        <time dateTime={run.updatedAt}>{formatDateTime(run.updatedAt)}</time>
                      </>
                    ) : (
                      ""
                    )}
                    <span className="tabular-nums">
                      {` · ${run.cost?.toolCalls ?? 0}${run.cost?.maxToolCalls ? `/${run.cost.maxToolCalls}` : ""} tool calls`}
                    </span>
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="[@media(pointer:coarse)]:min-h-11"
                  aria-label={`Stop run ${run.id}`}
                  disabled={busy === run.id || run.status === "cancelled"}
                  onClick={async () => {
                    setBusy(run.id);
                    try {
                      await opsKillRun(token, run.id);
                      setLoadKey((key) => key + 1);
                    } catch (err) {
                      setError(messageFromUnknown(err, "Kill switch failed"));
                    } finally {
                      setBusy(null);
                    }
                  }}
                >
                  <Square className="mr-1 h-3 w-3" /> Stop
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Invite an external reviewer" description="They get upload or comment rights only, with no process admin rights and no write approval.">
        <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-end">
          <div className="w-full flex-1">
            <label htmlFor="ops-guest-email" className="mb-1 block text-xs font-medium text-muted-foreground">
              Reviewer email
            </label>
            <Input
              id="ops-guest-email"
              placeholder="guest@partner.example"
              value={guestEmail}
              onChange={(e) => setGuestEmail(e.target.value)}
            />
          </div>
          <Button
            type="button"
            size="sm"
            className="[@media(pointer:coarse)]:min-h-11"
            aria-describedby={!token || !guestEmail.trim() || !runs[0] ? "ops-guest-hint" : undefined}
            disabled={!token || !guestEmail.trim() || !runs[0] || busy === "guest"}
            onClick={async () => {
              const runId = runs[0]?.id;
              if (!runId) return;
              setBusy("guest");
              setNotice(null);
              try {
                const issued = await opsInviteGuest(token, { runId, email: guestEmail.trim(), can: ["comment", "upload_file"] });
                const projectId = activeProject?.id || "";
                const url = issued.token
                  ? `${window.location.origin}/ops/guest?projectId=${encodeURIComponent(projectId)}&token=${encodeURIComponent(issued.token)}`
                  : "";
                setNotice(url || "Invite created. Copy the token from the Worker response.");
                if (url && navigator.clipboard?.writeText) await navigator.clipboard.writeText(url);
              } catch (err) {
                setError(messageFromUnknown(err, "Could not invite guest"));
              } finally {
                setBusy(null);
              }
            }}
          >
            Send scoped link
          </Button>
        </div>
        {!token || !guestEmail.trim() || !runs[0] ? (
          <p id="ops-guest-hint" className="mt-2 text-xs text-muted-foreground">
            {!runs[0]
              ? "Start a run first, then invite a reviewer."
              : "Enter a reviewer email to send a scoped link."}
          </p>
        ) : null}
      </Section>
        </>
      ) : null}
    </ConsoleShell>
  );
}
