"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { Button, Section, SkeletonCard } from "./ui";
import { ConsoleFeedback } from "./console-feedback";
import { messageFromUnknown } from "@/lib/error-message";
import {
  opsCompleteTask,
  opsDecideApproval,
  opsInbox,
  opsListApprovals,
  opsPublish,
} from "@/lib/ops-client";

interface OpsInboxPanelProps {
  memberJwt: string;
}

export function OpsInboxPanel({ memberJwt }: OpsInboxPanelProps) {
  const [tasks, setTasks] = useState<Array<{ id: string; runId: string; stepId: string; role?: string }>>([]);
  const [approvals, setApprovals] = useState<
    Array<{ id: string; stepId?: string; runId?: string; payloadHash?: string; payload?: { versionId?: string } }>
  >([]);
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!memberJwt.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const [inbox, pending] = await Promise.all([opsInbox(memberJwt), opsListApprovals(memberJwt)]);
      setTasks(inbox.items || []);
      setApprovals(pending.items || []);
    } catch (err) {
      setError(messageFromUnknown(err, "Could not load process tasks"));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [memberJwt]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loader sets loading/error synchronously; data itself arrives from async callbacks
    void load();
    const t = setInterval(() => void load(), 20_000);
    return () => clearInterval(t);
  }, [load]);

  if (!memberJwt.trim()) return null;

  return (
    <Section
      title="Process tasks"
      description="Human steps and publish approvals. Writes stay blocked until the hashed payload is approved."
      actions={
        <Button type="button" size="sm" variant="outline" className="[@media(pointer:coarse)]:min-h-11" onClick={() => void load()}>
          Refresh
        </Button>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="[@media(pointer:coarse)]:min-h-11"
          aria-expanded={open}
          aria-controls="ops-inbox-body"
          onClick={() => setOpen((v) => !v)}
        >
          <ChevronDown className={`mr-1.5 h-3.5 w-3.5 transition-transform duration-100 ${open ? "rotate-180" : ""}`} aria-hidden />
          {open ? "Hide process tasks" : "Show process tasks"}
        </Button>
        <span className="text-xs tabular-nums text-muted-foreground">
          {!hasLoaded ? "Loading process tasks" : `${approvals.length + tasks.length} waiting`}
        </span>
      </div>
      {error ? (
        <div className="mb-3">
          <ConsoleFeedback error={error} />
          <Button type="button" size="sm" variant="outline" className="[@media(pointer:coarse)]:min-h-11" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      ) : null}
      {!hasLoaded && loading ? (
        <div className="space-y-2" aria-busy="true" aria-label="Loading process tasks">
          <SkeletonCard />
        </div>
      ) : null}
      <div id="ops-inbox-body" hidden={!open}>
      {approvals.length === 0 && tasks.length === 0 && !loading ? (
        <p className="text-sm text-muted-foreground">
          No process work waiting.{" "}
          <Link href="/ops" className="underline">
            Describe a process
          </Link>
        </p>
      ) : null}
      <ul className="space-y-2">
        {approvals.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border px-3 py-2 text-sm transition-colors duration-100 hover:bg-muted/40">
            <span>{row.stepId === "publish" ? "Publish process" : `Approve ${row.stepId || "step"}`}</span>
            <Button
              type="button"
              size="sm"
              className="[@media(pointer:coarse)]:min-h-11"
              disabled={busy === row.id}
              onClick={async () => {
                setBusy(row.id);
                try {
                  await opsDecideApproval(memberJwt, row.id, "approve", row.payloadHash);
                  if (row.stepId === "publish") await opsPublish(memberJwt, row.id);
                  await load();
                } catch (err) {
                  setError(messageFromUnknown(err, "Approval failed"));
                } finally {
                  setBusy(null);
                }
              }}
            >
              Approve
            </Button>
          </li>
        ))}
        {tasks.map((task) => (
          <li key={task.id} className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border px-3 py-2 text-sm transition-colors duration-100 hover:bg-muted/40">
            <span className="tabular-nums">
              {task.stepId} · {task.runId.slice(0, 8)}
              {task.role ? ` · ${task.role}` : ""}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="[@media(pointer:coarse)]:min-h-11"
              disabled={busy === task.id}
              onClick={async () => {
                setBusy(task.id);
                try {
                  await opsCompleteTask(memberJwt, task.id);
                  await load();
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
      </div>
    </Section>
  );
}
