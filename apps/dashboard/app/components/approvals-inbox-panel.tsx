"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, ChevronDown, Download, Inbox, Loader2, X } from "lucide-react";
import Link from "next/link";
import { Button, Section, SkeletonCard } from "./ui";
import { ConsoleFeedback } from "./console-feedback";
import { Badge } from "~/components/ui/badge";
import {
  fetchHitlDecisionsExport,
  fetchPendingApprovalsForMe,
  fetchHitlEvidence,
  fetchHitlMetrics,
  postApprovalDecision,
  postAgentInboxAction,
  type HitlApprovalRequest,
} from "@/lib/hitl-approval-client";
import { routeHitlRisk } from "@/lib/hitl-risk-route";
import { downloadBlob } from "@/lib/download-blob";
import { messageFromUnknown } from "@/lib/error-message";

interface ApprovalsInboxPanelProps {
  memberJwt: string;
  /** Owner or admin token for the decisions export; falls back to memberJwt. */
  adminJwt?: string;
}

export function ApprovalsInboxPanel({ memberJwt, adminJwt }: ApprovalsInboxPanelProps) {
  const [pending, setPending] = useState<HitlApprovalRequest[]>([]);
  const [metrics, setMetrics] = useState<{
    pending: number;
    decidedLast24h: number;
    uniqueCurrentApprovers: number;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [exportStatus, setExportStatus] = useState("");
  const [exportFormat, setExportFormat] = useState<"json" | "csv">("json");
  const [exportStart, setExportStart] = useState("");
  const [exportEnd, setExportEnd] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!memberJwt.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const [list, counts] = await Promise.all([
        fetchPendingApprovalsForMe(memberJwt),
        fetchHitlMetrics(memberJwt).catch(() => null),
      ]);
      setPending(list);
      if (counts) setMetrics(counts);
    } catch (err) {
      setError(messageFromUnknown(err, "Failed to load approvals inbox"));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [memberJwt]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loader sets loading/error synchronously; data itself arrives from async callbacks
    void load();
    const t = setInterval(() => void load(), 15_000);
    return () => clearInterval(t);
  }, [load]);

  async function decide(id: string, decision: "approve" | "reject") {
    if (!memberJwt.trim()) return;
    if (pending.length >= 2 && confirmId !== id) {
      setConfirmId(id);
      return;
    }
    setBusy(id);
    setError(null);
    try {
      await postApprovalDecision(memberJwt, id, decision);
      setConfirmId(null);
      await load();
    } catch (err) {
      setError(messageFromUnknown(err, "Decision failed"));
    } finally {
      setBusy(null);
    }
  }

  async function downloadEvidence(id: string) {
    if (!memberJwt.trim()) return;
    setError(null);
    try {
      const evidence = await fetchHitlEvidence(memberJwt, id);
      const blob = new Blob([JSON.stringify(evidence, null, 2)], { type: "application/json" });
      const href = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = href;
      anchor.download = `hitl-${id}.json`;
      anchor.click();
      URL.revokeObjectURL(href);
    } catch (err) {
      setError(messageFromUnknown(err, "Evidence download failed"));
    }
  }

  async function exportDecisions() {
    const token = (adminJwt?.trim() || memberJwt).trim();
    if (!token) return;
    setExporting(true);
    setError(null);
    setExportNotice(null);
    try {
      const blob = await fetchHitlDecisionsExport(token, {
        format: exportFormat,
        status: exportStatus || undefined,
        startTime: exportStart ? `${exportStart}T00:00:00.000Z` : undefined,
        endTime: exportEnd ? `${exportEnd}T23:59:59.999Z` : undefined,
      });
      downloadBlob(blob, `hitl-decisions-${new Date().toISOString().slice(0, 10)}.${exportFormat}`);
      setExportNotice("Decisions export downloaded.");
    } catch (err) {
      setError(
        messageFromUnknown(
          err,
          "Decisions export failed (owner or admin token required).",
        ),
      );
    } finally {
      setExporting(false);
    }
  }

  const exportControlClass =
    "rounded-sm border border-border bg-background px-2 py-1 text-xs text-foreground [@media(pointer:coarse)]:min-h-11";

  return (
    <Section
      title="Approvals inbox"
      description="HITL and askHuman pauses assigned to you. Accept and ignore go through Agent Inbox decide."
    >
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="[@media(pointer:coarse)]:min-h-11"
          aria-expanded={open}
          aria-controls="approvals-inbox-body"
          onClick={() => setOpen((v) => !v)}
        >
          <ChevronDown className={`mr-1.5 h-3.5 w-3.5 transition-transform duration-100 ${open ? "rotate-180" : ""}`} aria-hidden />
          {open ? "Hide approvals" : "Show approvals"}
        </Button>
        <Button type="button" size="sm" variant="outline" className="[@media(pointer:coarse)]:min-h-11" disabled={loading} onClick={() => void load()}>
          {loading ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Inbox className="mr-1.5 h-3.5 w-3.5" />}
          Refresh
        </Button>
        <span className="text-xs tabular-nums text-muted-foreground">
          {!hasLoaded ? "Loading approvals" : `${pending.length} pending`}
        </span>
        {metrics ? (
          <span className="text-xs tabular-nums text-muted-foreground">
            {metrics.decidedLast24h} decided in 24h · {metrics.uniqueCurrentApprovers} current
            approvers
          </span>
        ) : null}
      </div>

      {error ? (
        <div className="mt-3">
          <ConsoleFeedback error={error} />
          <Button type="button" size="sm" variant="outline" className="[@media(pointer:coarse)]:min-h-11" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      ) : null}

      {!hasLoaded && loading ? (
        <div className="mt-3 space-y-2" aria-busy="true" aria-label="Loading approvals">
          <SkeletonCard />
        </div>
      ) : null}

      <div id="approvals-inbox-body" hidden={!open}>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select
          aria-label="Decision status"
          className={exportControlClass}
          value={exportStatus}
          onChange={(e) => setExportStatus(e.target.value)}
        >
          <option value="">Any status</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
          <option value="expired">Expired</option>
          <option value="pending">Pending</option>
          <option value="cancelled">Cancelled</option>
        </select>
        <input
          aria-label="Export from date"
          type="date"
          className={exportControlClass}
          value={exportStart}
          onChange={(e) => setExportStart(e.target.value)}
        />
        <input
          aria-label="Export to date"
          type="date"
          className={exportControlClass}
          value={exportEnd}
          onChange={(e) => setExportEnd(e.target.value)}
        />
        <select
          aria-label="Export format"
          className={exportControlClass}
          value={exportFormat}
          onChange={(e) => setExportFormat(e.target.value === "csv" ? "csv" : "json")}
        >
          <option value="json">JSON</option>
          <option value="csv">CSV</option>
        </select>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="[@media(pointer:coarse)]:min-h-11"
          disabled={exporting || !(adminJwt?.trim() || memberJwt.trim())}
          onClick={() => void exportDecisions()}
        >
          {exporting ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <Download className="mr-1.5 h-3.5 w-3.5" />
          )}
          Export decisions
        </Button>
        <span className="text-xs text-muted-foreground">
          Owner or admin token required.
        </span>
      </div>
      {exportNotice ? (
        <p className="mt-2 text-xs text-muted-foreground">{exportNotice}</p>
      ) : null}

      {pending.length === 0 && hasLoaded && !loading ? (
        <p className="mt-3 text-sm text-muted-foreground">No pending approvals for your user id.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {pending.map((item) => (
            <li key={item.id} className="rounded-sm border bg-background p-3 text-sm transition-colors duration-100 hover:bg-muted/40">
              <div className="flex flex-wrap items-center gap-2">
                <code className="text-xs font-semibold">{item.toolName}</code>
                <Badge variant="outline">{routeHitlRisk(item.toolName).tier}</Badge>
                <Link href={`/rooms?room=${encodeURIComponent(item.roomId)}`} className="text-xs text-brand underline">
                  room {item.roomId}
                </Link>
                {item.startedAt ? (
                  <time dateTime={item.startedAt} className="text-xs tabular-nums text-muted-foreground">
                    {new Date(item.startedAt).toLocaleString()}
                  </time>
                ) : null}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">Request id: {item.id}</p>

              {confirmId === item.id && pending.length >= 2 ? (
                <div className="mt-2 rounded-md border border-amber-300/60 bg-amber-50/80 p-2 text-xs text-amber-950 dark:bg-amber-950/30 dark:text-amber-100">
                  You are about to <strong>{busy === item.id ? "…" : "approve or reject"}</strong>{" "}
                  <strong>{item.toolName}</strong> in room <strong>{item.roomId}</strong>.
                  {pending.length > 1 ? (
                    <> You have {pending.length - 1} other pending approval(s). Confirm this specific request.</>
                  ) : null}
                </div>
              ) : null}

              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  className="[@media(pointer:coarse)]:min-h-11"
                  disabled={busy === item.id}
                  onClick={() => void decide(item.id, "approve")}
                >
                  {busy === item.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
                  Approve
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="[@media(pointer:coarse)]:min-h-11"
                  disabled={busy === item.id}
                  onClick={() => void decide(item.id, "reject")}
                >
                  <X className="h-3 w-3" /> Reject
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="[@media(pointer:coarse)]:min-h-11"
                  onClick={() => void downloadEvidence(item.id)}
                >
                  Evidence JSON
                </Button>
                <input
                  aria-label={`Reply to askHuman for ${item.toolName}`}
                  className="min-w-40 flex-1 rounded-sm border border-border bg-background px-2 py-1 text-xs [@media(pointer:coarse)]:min-h-11"
                  placeholder="Reply to askHuman"
                  value={replyDraft[item.id] || ""}
                  onChange={(e) =>
                    setReplyDraft((prev) => ({ ...prev, [item.id]: e.target.value }))
                  }
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="[@media(pointer:coarse)]:min-h-11"
                  disabled={busy === item.id || !(replyDraft[item.id] || "").trim()}
                  onClick={() => {
                    const reply = (replyDraft[item.id] || "").trim();
                    if (!reply) return;
                    setBusy(item.id);
                    setError(null);
                    void postAgentInboxAction(memberJwt, item.id, "reply", { reply })
                      .then(() => {
                        setReplyDraft((prev) => ({ ...prev, [item.id]: "" }));
                        return load();
                      })
                      .catch((err) => setError(messageFromUnknown(err, "Reply failed")))
                      .finally(() => setBusy(null));
                  }}
                >
                  Reply
                </Button>
                {confirmId === item.id ? (
                  <Button type="button" size="sm" variant="ghost" className="[@media(pointer:coarse)]:min-h-11" onClick={() => setConfirmId(null)}>
                    Cancel
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      </div>
    </Section>
  );
}
