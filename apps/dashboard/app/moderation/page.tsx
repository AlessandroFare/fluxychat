"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Ban, Flag, Loader2, Shield, VolumeX } from "lucide-react";
import { ConsoleShell } from "../components/console-shell";
import { ConsolePageHeader } from "../components/console-page-header";
import { ConsoleFeedback } from "../components/console-feedback";
import { RoomPicker } from "../components/room-picker";
import { ConfirmDialog } from "../components/confirm-dialog";
import { Button, EmptyState, Input, Section, SkeletonCard, Textarea } from "../components/ui";
import { Badge } from "~/components/ui/badge";
import { useDashboardSession } from "../components/dashboard-session";
import { getPublicWorkerUrl } from "@/lib/worker-url-client";
import { fetchWorkerJson } from "@/lib/worker-fetch";
import { formatDateTime } from "@/lib/format-datetime";
import { messageFromUnknown } from "@/lib/error-message";

const WORKER_URL = getPublicWorkerUrl();

interface QueueEvent {
  id: string;
  roomId: string;
  messageId?: number;
  userId?: string;
  content?: string;
  severity: string;
  categories: string[];
  reason?: string;
  confidence?: number;
  suggestedAction?: string;
  createdAt: string;
}

interface ModerationTrends {
  severityBreakdown?: Array<{ severity: string; count: number }>;
  categoryBreakdown?: Array<{ category: string; count: number }>;
}

interface FeedbackStats {
  total?: number;
  truePositive?: number;
  falsePositive?: number;
  uncertain?: number;
}

interface ReviewHistoryItem extends QueueEvent {
  reviewedBy?: string;
  reviewedAt?: string;
  reviewAction?: string;
  reviewNotes?: string;
}

interface ProjectBlocklist {
  id: string;
  name: string;
  entries: string[];
  entryCount: number;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
  sourceUrl?: string | null;
  lastFetchedAt?: string | null;
  lastFetchError?: string | null;
}

interface BlocklistSourceFetch {
  attempted: boolean;
  ok: boolean;
  error: string | null;
}

function severityVariant(severity: string): "destructive" | "warning" | "muted" | "outline" {
  const s = severity.toLowerCase();
  if (s === "critical" || s === "high") return "destructive";
  if (s === "medium") return "warning";
  if (s === "none") return "muted";
  return "outline";
}

function parseBlocklistEntriesText(text: string): string[] {
  return text.split(/[\s,;]+/).filter(Boolean);
}

function formatDurationWords(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return `${totalSeconds} seconds`;
  if (totalSeconds < 60) return `${totalSeconds} seconds`;
  if (totalSeconds % 86400 === 0) return `${totalSeconds / 86400} day${totalSeconds === 86400 ? "" : "s"}`;
  if (totalSeconds % 3600 === 0) return `${totalSeconds / 3600} hour${totalSeconds === 3600 ? "" : "s"}`;
  if (totalSeconds % 60 === 0) return `${totalSeconds / 60} minutes`;
  return `${totalSeconds} seconds`;
}

async function callAdmin(action: "mute" | "ban", body: Record<string, unknown>, jwt: string) {
  return fetchWorkerJson(`${WORKER_URL}/admin/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
    body: JSON.stringify(body),
  });
}

export default function ModerationPage() {
  const { adminJwt, memberJwt, hasHydrated } = useDashboardSession();
  const token = adminJwt.trim() || memberJwt.trim();
  const [roomId, setRoomId] = useState("");
  const [queue, setQueue] = useState<QueueEvent[]>([]);
  const [trends, setTrends] = useState<ModerationTrends | null>(null);
  const [feedback, setFeedback] = useState<FeedbackStats | null>(null);
  const [history, setHistory] = useState<ReviewHistoryItem[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [muteUserId, setMuteUserId] = useState("");
  const [muteDuration, setMuteDuration] = useState(3600);
  const [pendingBulk, setPendingBulk] = useState<{ action: string; overrideAction?: string; label: string } | null>(null);
  const [pendingEscalation, setPendingEscalation] = useState<"mute" | "ban" | null>(null);
  const [reviewNotes, setReviewNotes] = useState("");
  const [blocklists, setBlocklists] = useState<ProjectBlocklist[]>([]);
  const [blName, setBlName] = useState("");
  const [blEntriesText, setBlEntriesText] = useState("");
  const [blImportText, setBlImportText] = useState("");
  const [editingBlId, setEditingBlId] = useState<string | null>(null);
  const [blEditText, setBlEditText] = useState("");
  const [blSourceUrl, setBlSourceUrl] = useState("");
  const [blEditSourceUrl, setBlEditSourceUrl] = useState("");
  const [pendingBlDelete, setPendingBlDelete] = useState<ProjectBlocklist | null>(null);
  const [blBusy, setBlBusy] = useState(false);

  const loadData = useCallback(async () => {
    if (!token) {
      setError("Select a session from Projects or Onboarding.");
      setHasLoaded(true);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const queueUrl = new URL(`${WORKER_URL}/moderation-queue/priority`);
      queueUrl.searchParams.set("pending", "true");
      queueUrl.searchParams.set("limit", "50");
      if (roomId.trim()) queueUrl.searchParams.set("room_id", roomId.trim());

      const trendsUrl = new URL(`${WORKER_URL}/intelligence/analytics/moderation`);
      if (roomId.trim()) trendsUrl.searchParams.set("room_id", roomId.trim());

      const [queueJson, trendsJson, feedbackJson, historyJson] = await Promise.all([
        fetchWorkerJson<{ events?: QueueEvent[] }>(queueUrl.toString(), {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetchWorkerJson<{ trends?: ModerationTrends }>(trendsUrl.toString(), {
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => ({ trends: null })),
        fetchWorkerJson<{ stats?: FeedbackStats }>(`${WORKER_URL}/moderation-queue/feedback/stats?days=30`, {
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => ({ stats: null })),
        fetchWorkerJson<{ history?: ReviewHistoryItem[] }>(`${WORKER_URL}/moderation-queue/review-history?limit=25`, {
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => ({ history: [] })),
      ]);

      setQueue(queueJson.events ?? []);
      setTrends(trendsJson.trends ?? null);
      setFeedback(feedbackJson.stats ?? null);
      setHistory(historyJson.history ?? []);
      setNotice(`Loaded ${queueJson.events?.length ?? 0} pending items.`);
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Failed to load moderation queue"));
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, [token, roomId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loader sets loading/error synchronously; data itself arrives from async callbacks
    if (token) void loadData();
  }, [token, loadData]);

  async function bulkReview(action: string, overrideAction?: string) {
    if (!token || selected.size === 0) return;
    const count = selected.size;
    try {
      setError(null);
      await fetchWorkerJson(`${WORKER_URL}/moderation-queue/bulk-review`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          eventIds: Array.from(selected),
          action,
          overrideAction,
          notes: reviewNotes.trim() || undefined,
        }),
      });
      setSelected(new Set());
      setReviewNotes("");
      setNotice(`Reviewed ${count} item(s) (${action}${overrideAction ? `: ${overrideAction}` : ""}).`);
      await loadData();
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Bulk review failed"));
    }
  }

  async function escalateMuteBan(kind: "mute" | "ban") {
    if (!adminJwt.trim() || !roomId.trim() || !muteUserId.trim()) {
      setError("Admin JWT, room, and user ID required for mute/ban.");
      return;
    }
    try {
      const body: Record<string, unknown> = { roomId: roomId.trim(), userId: muteUserId.trim(), reason: "moderation_dashboard" };
      if (kind === "mute") body.durationSeconds = muteDuration;
      await callAdmin(kind, body, adminJwt.trim());
      setNotice(`${kind === "mute" ? "Muted" : "Banned"} @${muteUserId.trim()}.`);
    } catch (err: unknown) {
      setError(messageFromUnknown(err, `${kind} failed`));
    }
  }

  const loadBlocklists = useCallback(async () => {
    const jwt = adminJwt.trim();
    if (!jwt) return;
    try {
      const json = await fetchWorkerJson<{ blocklists?: ProjectBlocklist[] }>(`${WORKER_URL}/admin/project-blocklists`, {
        headers: { Authorization: `Bearer ${jwt}` },
      });
      setBlocklists(json.blocklists ?? []);
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Failed to load project blocklists"));
    }
  }, [adminJwt]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loader fetches async; state updates arrive from the worker response
    if (adminJwt.trim()) void loadBlocklists();
  }, [adminJwt, loadBlocklists]);

  async function createBlocklist() {
    const jwt = adminJwt.trim();
    if (!jwt || !blName.trim()) return;
    setBlBusy(true);
    const createdName = blName.trim();
    try {
      setError(null);
      const result = await fetchWorkerJson<{ sourceFetch?: BlocklistSourceFetch | null }>(
        `${WORKER_URL}/admin/project-blocklists`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
          body: JSON.stringify({
            name: createdName,
            entries: parseBlocklistEntriesText(blEntriesText),
            sourceUrl: blSourceUrl.trim() || undefined,
          }),
        },
      );
      setBlName("");
      setBlEntriesText("");
      setBlSourceUrl("");
      if (result.sourceFetch?.attempted && !result.sourceFetch.ok) {
        setNotice(
          `Created blocklist "${createdName}", but fetching its source URL failed (${result.sourceFetch.error ?? "unknown error"}). The entries entered above were kept.`,
        );
      } else if (result.sourceFetch?.attempted) {
        setNotice(`Created blocklist "${createdName}" and fetched its source URL.`);
      } else {
        setNotice(`Created blocklist "${createdName}".`);
      }
      await loadBlocklists();
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Failed to create blocklist"));
    } finally {
      setBlBusy(false);
    }
  }

  async function updateBlocklist(
    bl: ProjectBlocklist,
    patch: { entries?: string[]; isActive?: boolean; sourceUrl?: string | null },
  ) {
    const jwt = adminJwt.trim();
    if (!jwt) return;
    setBlBusy(true);
    try {
      setError(null);
      const result = await fetchWorkerJson<{ sourceFetch?: BlocklistSourceFetch | null }>(
        `${WORKER_URL}/admin/project-blocklists/${bl.id}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
          body: JSON.stringify(patch),
        },
      );
      if (result.sourceFetch?.attempted && !result.sourceFetch.ok) {
        setNotice(
          `Updated blocklist "${bl.name}", but fetching its source URL failed (${result.sourceFetch.error ?? "unknown error"}). The previous entries stay active.`,
        );
      } else if (result.sourceFetch?.attempted) {
        setNotice(`Updated blocklist "${bl.name}" and fetched its source URL.`);
      } else {
        setNotice(`Updated blocklist "${bl.name}".`);
      }
      await loadBlocklists();
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Failed to update blocklist"));
    } finally {
      setBlBusy(false);
    }
  }

  async function refreshBlocklist(bl: ProjectBlocklist) {
    const jwt = adminJwt.trim();
    if (!jwt) return;
    setBlBusy(true);
    try {
      setError(null);
      const result = await fetchWorkerJson<{ sourceFetch?: BlocklistSourceFetch | null }>(
        `${WORKER_URL}/admin/project-blocklists/${bl.id}/refresh`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${jwt}` },
        },
      );
      if (result.sourceFetch && !result.sourceFetch.ok) {
        setNotice(
          `Refresh failed for "${bl.name}" (${result.sourceFetch.error ?? "unknown error"}). The previous list stays active.`,
        );
      } else {
        setNotice(`Refreshed "${bl.name}" from its source URL.`);
      }
      await loadBlocklists();
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Failed to refresh blocklist"));
    } finally {
      setBlBusy(false);
    }
  }

  async function deleteBlocklist(bl: ProjectBlocklist) {
    const jwt = adminJwt.trim();
    if (!jwt) return;
    setBlBusy(true);
    try {
      setError(null);
      await fetchWorkerJson(`${WORKER_URL}/admin/project-blocklists/${bl.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${jwt}` },
      });
      setNotice(`Deleted blocklist "${bl.name}".`);
      await loadBlocklists();
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Failed to delete blocklist"));
    } finally {
      setBlBusy(false);
    }
  }

  async function exportBlocklist(bl: ProjectBlocklist) {
    const jwt = adminJwt.trim();
    if (!jwt) return;
    try {
      setError(null);
      const payload = await fetchWorkerJson<unknown>(`${WORKER_URL}/admin/project-blocklists/${bl.id}/export`, {
        headers: { Authorization: `Bearer ${jwt}` },
      });
      const blob = new Blob([`${JSON.stringify(payload, null, 2)}\n`], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${bl.name.replace(/[^\w.-]+/g, "-")}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setNotice(`Exported blocklist "${bl.name}".`);
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Failed to export blocklist"));
    }
  }

  async function importBlocklist() {
    const jwt = adminJwt.trim();
    if (!jwt) return;
    let payload: unknown;
    try {
      payload = JSON.parse(blImportText);
    } catch {
      setError("Import text is not valid JSON. Paste a fluxychat-blocklist/v1 export.");
      return;
    }
    setBlBusy(true);
    try {
      setError(null);
      const result = await fetchWorkerJson<{ created?: boolean }>(`${WORKER_URL}/admin/project-blocklists/import`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
        body: JSON.stringify(payload),
      });
      setBlImportText("");
      setNotice(result.created ? "Imported blocklist as a new list." : "Import updated the existing list with the same name.");
      await loadBlocklists();
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Failed to import blocklist"));
    } finally {
      setBlBusy(false);
    }
  }

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const fpRate =
    feedback && feedback.total && feedback.total > 0
      ? ((feedback.falsePositive ?? 0) / feedback.total) * 100
      : null;

  const flaggedTotal =
    trends?.severityBreakdown?.reduce((sum, row) => sum + Number(row.count || 0), 0) ?? null;
  const topCategory = trends?.categoryBreakdown?.[0]?.category ?? null;

  return (
    <ConsoleShell className="max-w-6xl overflow-x-clip lg:max-w-6xl">
      <ConsolePageHeader
        title="Moderation"
        description={
          <>
            Review flagged messages, profanity auto-flags, and escalation queue. Mute/ban via{" "}
            <Link href="/admin" className="underline underline-offset-2">
              Admin
            </Link>{" "}
            or inline below.
          </>
        }
      />
      <ConsoleFeedback error={error} notice={notice} className="space-y-3" />

      <Section
        title="Queue filters"
        actions={
          <Button className="[@media(pointer:coarse)]:min-h-11" onClick={() => void loadData()} disabled={loading || !token}>
            {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Refresh
          </Button>
        }
      >
        <div className="max-w-md">
          <p className="mb-2 text-sm font-medium text-foreground">Room filter</p>
          <RoomPicker token={token} value={roomId} onChange={setRoomId} placeholder="All rooms (optional filter)" />
        </div>
      </Section>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Pending review" value={queue.length > 0 || hasLoaded ? String(queue.length) : "Loading"} icon={Flag} />
        <StatTile label="Queue total (period)" value={flaggedTotal != null ? String(flaggedTotal) : hasLoaded ? "Unavailable" : "Loading"} icon={AlertTriangle} />
        <StatTile label="Top category" value={topCategory ?? (hasLoaded ? "Unavailable" : "Loading")} icon={Shield} />
        <StatTile
          label="False positive rate"
          value={fpRate != null ? `${fpRate.toFixed(1)}%` : hasLoaded ? "Unavailable" : "Loading"}
          icon={VolumeX}
          hint={feedback ? `${feedback.falsePositive ?? 0} / ${feedback.total ?? 0} reviews` : undefined}
        />
      </div>

      <Section
        title={
          hasLoaded && !(queue.length === 0 && error)
            ? `Escalation queue (HITL) - ${queue.length} pending`
            : "Escalation queue (HITL)"
        }
        className="mt-8"
      >
        {queue.length === 0 && (!hasHydrated || !token || loading || !hasLoaded) ? (
          !hasHydrated || (hasHydrated && token && (loading || !hasLoaded)) ? (
            <div className="space-y-2" aria-busy="true" aria-label="Loading moderation queue">
              <SkeletonCard />
              <SkeletonCard />
              <SkeletonCard />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Select a session from Projects or Onboarding to load the queue.</p>
          )
        ) : queue.length === 0 && error ? (
          <div className="rounded-sm border border-border bg-surface-muted px-4 py-5 text-center">
            <p className="text-sm font-medium text-foreground">Could not load the moderation queue.</p>
            <p className="mt-1 text-xs text-muted-foreground">Check the error above, then try again.</p>
            <Button
              size="sm"
              className="mt-3 [@media(pointer:coarse)]:min-h-11"
              onClick={() => void loadData()}
              disabled={loading || !token}
            >
              Retry
            </Button>
          </div>
        ) : queue.length === 0 ? (
          <EmptyState
            compact
            icon={Shield}
            title="No pending moderation events"
            description="Flagged messages will appear here for review. If you expect items, clear the room filter above."
          />
        ) : (
          <div aria-busy={loading || undefined}>
            {selected.size > 0 ? (
              <div
                className="sticky top-14 z-10 mb-3 rounded-sm border border-border bg-surface-card p-3 shadow-[var(--shadow-dropdown)]"
                role="region"
                aria-label="Bulk actions"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium text-foreground" aria-live="polite">
                    {selected.size} selected
                  </p>
                  <Button size="sm" className="[@media(pointer:coarse)]:min-h-11" onClick={() => setPendingBulk({ action: "confirm", label: "Confirm suggested action" })}>
                    Confirm suggested
                  </Button>
                  <Button size="sm" variant="neutral" className="[@media(pointer:coarse)]:min-h-11" onClick={() => setPendingBulk({ action: "override", overrideAction: "warn", label: "Override: warn" })}>
                    Override: warn
                  </Button>
                  <Button size="sm" variant="neutral" className="[@media(pointer:coarse)]:min-h-11" onClick={() => setPendingBulk({ action: "override", overrideAction: "mute", label: "Override: mute" })}>
                    Override: mute
                  </Button>
                  <Button size="sm" variant="destructive" className="[@media(pointer:coarse)]:min-h-11" onClick={() => setPendingBulk({ action: "override", overrideAction: "delete", label: "Override: delete" })}>
                    Override: delete
                  </Button>
                  <Button size="sm" variant="neutral" className="[@media(pointer:coarse)]:min-h-11" onClick={() => setPendingBulk({ action: "dismiss", label: "Dismiss" })}>
                    Dismiss
                  </Button>
                </div>
                <Textarea
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                  placeholder="Review notes (optional)"
                  aria-label="Review notes (optional)"
                  rows={2}
                  className="mt-2 min-h-[44px]"
                />
              </div>
            ) : null}
            <div className="divide-y divide-border">
              {queue.map((event) => (
                <div
                  key={event.id}
                  className={`flex gap-3 rounded-sm py-3 hover:bg-muted/30 ${selected.has(event.id) ? "bg-muted/40" : ""}`}
                >
                  <label
                    htmlFor={`mod-select-${event.id}`}
                    className="flex shrink-0 cursor-pointer items-start justify-center pt-0.5 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11"
                  >
                    <input
                      id={`mod-select-${event.id}`}
                      type="checkbox"
                      checked={selected.has(event.id)}
                      onChange={() => toggleSelect(event.id)}
                      className="size-4 cursor-pointer"
                    />
                    <span className="sr-only">Select flagged item from room {event.roomId}</span>
                  </label>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={severityVariant(event.severity)}>{event.severity}</Badge>
                      <span className="font-mono text-xs text-muted-foreground">{event.roomId}</span>
                      {event.userId ? (
                        <span className="font-mono text-xs text-muted-foreground">
                          <span className="sr-only">Author </span>
                          {event.userId}
                        </span>
                      ) : null}
                      {event.confidence != null ? (
                        <span className="text-xs text-muted-foreground">
                          {(event.confidence * 100).toFixed(0)}% conf
                        </span>
                      ) : null}
                    </div>
                    {event.content ? (
                      <p className="mt-1 text-sm whitespace-pre-wrap break-words">{event.content}</p>
                    ) : null}
                    <p className="mt-1 text-xs text-muted-foreground">
                      {event.reason || event.suggestedAction || "flagged"} ·{" "}
                      <time dateTime={event.createdAt}>{formatDateTime(event.createdAt)}</time>
                    </p>
                    {event.categories.length > 0 ? (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {event.categories.map((c) => (
                          <Badge key={c} variant="secondary">
                            {c}
                          </Badge>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Section>

      <Section title="Manual mute / ban" className="mt-8">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="mod-mute-user-id" className="mb-1.5 block text-sm font-medium text-foreground">
              User ID
            </label>
            <Input
              id="mod-mute-user-id"
              value={muteUserId}
              onChange={(e) => setMuteUserId(e.target.value)}
              placeholder="User ID"
              className="[@media(pointer:coarse)]:min-h-11"
            />
          </div>
          <div>
            <label htmlFor="mod-mute-duration" className="mb-1.5 block text-sm font-medium text-foreground">
              Mute seconds
            </label>
            <Input
              id="mod-mute-duration"
              type="number"
              value={muteDuration}
              onChange={(e) => setMuteDuration(Number(e.target.value))}
              placeholder="Mute seconds"
              className="[@media(pointer:coarse)]:min-h-11"
            />
          </div>
          <Button
            variant="outline"
            className="self-end [@media(pointer:coarse)]:min-h-11"
            onClick={() => {
              if (!adminJwt.trim() || !roomId.trim() || !muteUserId.trim()) void escalateMuteBan("mute");
              else setPendingEscalation("mute");
            }}
            disabled={!adminJwt.trim()}
          >
            <VolumeX className="mr-2 h-4 w-4" /> Mute
          </Button>
          <Button
            variant="destructive"
            className="self-end [@media(pointer:coarse)]:min-h-11"
            onClick={() => {
              if (!adminJwt.trim() || !roomId.trim() || !muteUserId.trim()) void escalateMuteBan("ban");
              else setPendingEscalation("ban");
            }}
            disabled={!adminJwt.trim()}
          >
            <Ban className="mr-2 h-4 w-4" /> Ban
          </Button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Requires admin JWT and room filter above. Mute duration: {formatDurationWords(muteDuration)}.
        </p>
      </Section>

      <Section
        title="Project blocklists"
        className="mt-8"
        description="Human-curated, shareable lists for this project. While a list is active, listed users cannot join its rooms or send messages. Inactive or empty lists change nothing, existing messages stay untouched, and removal is manual by an admin (no automatic unban)."
      >
        {!adminJwt.trim() ? (
          <p className="text-sm text-muted-foreground">Select an admin session from Projects or Onboarding to manage blocklists.</p>
        ) : blocklists.length === 0 ? (
          <EmptyState
            compact
            icon={Shield}
            title="No project blocklists"
            description="Create a named list of user IDs, or import a fluxychat-blocklist/v1 JSON export below."
          />
        ) : (
          <div className="divide-y divide-border">
            {blocklists.map((bl) => (
              <div key={bl.id} className="py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-sm">{bl.name}</span>
                  <Badge variant={bl.isActive ? "secondary" : "outline"}>{bl.isActive ? "Active" : "Inactive"}</Badge>
                  <span className="text-xs text-muted-foreground">
                    {bl.entryCount} entr{bl.entryCount === 1 ? "y" : "ies"}
                  </span>
                </div>
                {bl.entries.length > 0 ? (
                  <p className="mt-1 break-all font-mono text-xs text-muted-foreground">{bl.entries.join(", ")}</p>
                ) : null}
                {bl.sourceUrl ? (
                  <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                    <p className="break-all">
                      Source: <span className="font-mono">{bl.sourceUrl}</span>
                    </p>
                    <p>Last checked: {bl.lastFetchedAt ? formatDateTime(bl.lastFetchedAt) : "Not yet"}</p>
                    {bl.lastFetchError ? (
                      <p className="text-destructive">Last fetch error: {bl.lastFetchError}</p>
                    ) : null}
                  </div>
                ) : null}
                {editingBlId === bl.id ? (
                  <div className="mt-3 space-y-2">
                    <div>
                      <label htmlFor={`bl-edit-entries-${bl.id}`} className="mb-1.5 block text-sm font-medium text-foreground">
                        Entries for {bl.name}
                      </label>
                      <Textarea
                        id={`bl-edit-entries-${bl.id}`}
                        value={blEditText}
                        onChange={(e) => setBlEditText(e.target.value)}
                        placeholder="One user ID per line (or comma separated)"
                        className="min-h-[80px]"
                      />
                    </div>
                    <div>
                      <label htmlFor={`bl-edit-source-${bl.id}`} className="mb-1.5 block text-sm font-medium text-foreground">
                        Source URL (optional, HTTPS only)
                      </label>
                      <Input
                        id={`bl-edit-source-${bl.id}`}
                        value={blEditSourceUrl}
                        onChange={(e) => setBlEditSourceUrl(e.target.value)}
                        placeholder="Source URL (optional, HTTPS only)"
                        className="[@media(pointer:coarse)]:min-h-11"
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Leave the source URL empty to unsubscribe. Changing the URL fetches it immediately and replaces
                      the entries only if the fetch succeeds.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        className="[@media(pointer:coarse)]:min-h-11"
                        disabled={blBusy}
                        onClick={() =>
                          void updateBlocklist(bl, {
                            entries: parseBlocklistEntriesText(blEditText),
                            sourceUrl: blEditSourceUrl.trim() || null,
                          })
                        }
                      >
                        Save entries
                      </Button>
                      <Button size="sm" variant="neutral" className="[@media(pointer:coarse)]:min-h-11" onClick={() => setEditingBlId(null)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : null}
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" className="[@media(pointer:coarse)]:min-h-11" disabled={blBusy} onClick={() => void updateBlocklist(bl, { isActive: !bl.isActive })}>
                    {bl.isActive ? "Deactivate" : "Activate"}
                  </Button>
                  {bl.sourceUrl ? (
                    <Button size="sm" variant="outline" className="[@media(pointer:coarse)]:min-h-11" disabled={blBusy} onClick={() => void refreshBlocklist(bl)}>
                      Refresh now
                    </Button>
                  ) : null}
                  <Button size="sm" variant="neutral" className="[@media(pointer:coarse)]:min-h-11" onClick={() => void exportBlocklist(bl)}>
                    Export JSON
                  </Button>
                  <Button
                    size="sm"
                    variant="neutral"
                    className="[@media(pointer:coarse)]:min-h-11"
                    onClick={() => {
                      setEditingBlId(editingBlId === bl.id ? null : bl.id);
                      setBlEditText(bl.entries.join("\n"));
                      setBlEditSourceUrl(bl.sourceUrl ?? "");
                    }}
                  >
                    Edit entries
                  </Button>
                  <Button size="sm" variant="destructive" className="[@media(pointer:coarse)]:min-h-11" disabled={blBusy} onClick={() => setPendingBlDelete(bl)}>
                    Delete
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="mt-6 grid gap-3">
          <p className="text-sm font-medium">Create blocklist</p>
          <div>
            <label htmlFor="bl-create-name" className="mb-1.5 block text-sm font-medium text-foreground">
              List name
            </label>
            <Input
              id="bl-create-name"
              value={blName}
              onChange={(e) => setBlName(e.target.value)}
              placeholder="List name"
              className="[@media(pointer:coarse)]:min-h-11"
            />
          </div>
          <div>
            <label htmlFor="bl-create-entries" className="mb-1.5 block text-sm font-medium text-foreground">
              User IDs
            </label>
            <Textarea
              id="bl-create-entries"
              value={blEntriesText}
              onChange={(e) => setBlEntriesText(e.target.value)}
              placeholder="User IDs, one per line (or comma separated)"
              className="min-h-[80px]"
            />
          </div>
          <div>
            <label htmlFor="bl-create-source" className="mb-1.5 block text-sm font-medium text-foreground">
              Source URL (optional, HTTPS only)
            </label>
            <Input
              id="bl-create-source"
              value={blSourceUrl}
              onChange={(e) => setBlSourceUrl(e.target.value)}
              placeholder="Source URL (optional, HTTPS only)"
              className="[@media(pointer:coarse)]:min-h-11"
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Optional URL subscription: accepts fluxychat-blocklist/v1 JSON or one user ID per line. It is fetched on
            save, then about once an hour. If the URL is down, the last good list stays active.
          </p>
          <div>
            <Button className="[@media(pointer:coarse)]:min-h-11" disabled={!adminJwt.trim() || !blName.trim() || blBusy} onClick={() => void createBlocklist()}>
              Create blocklist
            </Button>
          </div>
        </div>

        <div className="mt-6 grid gap-3">
          <label htmlFor="bl-import-text" className="text-sm font-medium">
            Import blocklist
          </label>
          <Textarea
            id="bl-import-text"
            value={blImportText}
            onChange={(e) => setBlImportText(e.target.value)}
            placeholder="Paste a fluxychat-blocklist/v1 JSON export"
            className="min-h-[100px] font-mono text-xs"
          />
          <div>
            <Button variant="outline" className="[@media(pointer:coarse)]:min-h-11" disabled={!adminJwt.trim() || !blImportText.trim() || blBusy} onClick={() => void importBlocklist()}>
              Import blocklist
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Importing a file with a name that already exists updates that list in place. To keep a list updated
            automatically, set a source URL on it instead of importing.
          </p>
        </div>
      </Section>

      <Section title="Review history" className="mt-8" description="Recent moderator actions logged server-side.">
        {history.length === 0 ? (
          <p className="text-sm text-muted-foreground">No reviewed items yet.</p>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {history.map((item) => (
              <li key={item.id} className="py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{item.reviewAction || "reviewed"}</Badge>
                  <Badge variant={severityVariant(item.severity)}>{item.severity}</Badge>
                  <span className="font-mono text-xs text-muted-foreground">{item.roomId}</span>
                  {item.userId ? (
                    <span className="font-mono text-xs text-muted-foreground">
                      <span className="sr-only">Author </span>
                      {item.userId}
                    </span>
                  ) : null}
                </div>
                {item.content ? <p className="mt-1 whitespace-pre-wrap break-words">{item.content}</p> : null}
                <p className="mt-1 text-xs text-muted-foreground">
                  {item.reviewedBy ? `by ${item.reviewedBy}` : "moderator"} ·{" "}
                  {item.reviewedAt ? <time dateTime={item.reviewedAt}>{formatDateTime(item.reviewedAt)}</time> : "Not recorded"}
                  {item.reviewNotes ? ` · ${item.reviewNotes}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <ConfirmDialog
        open={pendingBulk !== null}
        onOpenChange={(open) => { if (!open) setPendingBulk(null); }}
        title={`${pendingBulk?.label ?? "Review"} ${selected.size} item${selected.size === 1 ? "" : "s"}?`}
        description={
          pendingBulk?.overrideAction === "delete"
            ? "The selected messages will be deleted. This cannot be undone."
            : pendingBulk?.overrideAction === "mute"
              ? "The authors of the selected messages will be muted."
              : pendingBulk?.action === "dismiss"
                ? "The selected items leave the queue without action."
                : "The suggested moderation action is applied to the selected items."
        }
        confirmLabel={pendingBulk?.label ?? "Confirm"}
        variant={pendingBulk?.overrideAction === "delete" ? "destructive" : "default"}
        onConfirm={() => {
          if (!pendingBulk) return;
          void bulkReview(pendingBulk.action, pendingBulk.overrideAction);
        }}
      />

      <ConfirmDialog
        open={pendingEscalation !== null}
        onOpenChange={(open) => { if (!open) setPendingEscalation(null); }}
        title={
          pendingEscalation === "ban"
            ? `Ban @${muteUserId.trim()}?`
            : `Mute @${muteUserId.trim()}?`
        }
        description={
          pendingEscalation === "ban"
            ? `@${muteUserId.trim()} will be banned from room ${roomId.trim() || "(no room)"} and cannot write until unbanned.`
            : `@${muteUserId.trim()} cannot write in room ${roomId.trim() || "(no room)"} for ${formatDurationWords(muteDuration)}.`
        }
        confirmLabel={pendingEscalation === "ban" ? "Ban user" : "Mute user"}
        variant={pendingEscalation === "ban" ? "destructive" : "default"}
        onConfirm={() => { if (pendingEscalation) void escalateMuteBan(pendingEscalation); }}
      />

      <ConfirmDialog
        open={pendingBlDelete !== null}
        onOpenChange={(open) => { if (!open) setPendingBlDelete(null); }}
        title={pendingBlDelete ? `Delete blocklist ${pendingBlDelete.name}?` : "Delete blocklist?"}
        description="Users on this list will no longer be blocked by it. This cannot be undone."
        confirmLabel="Delete blocklist"
        variant="destructive"
        onConfirm={() => { if (pendingBlDelete) void deleteBlocklist(pendingBlDelete); }}
      />
    </ConsoleShell>
  );
}

function StatTile({
  label,
  value,
  icon: Icon,
  hint,
}: {
  label: string;
  value: string;
  icon: React.ComponentType<{ className?: string }>;
  hint?: string;
}) {
  return (
    <div className="rounded-sm border border-border bg-card p-4">
      <div className="flex items-center gap-2 text-muted-foreground">
        <Icon className="h-4 w-4" />
        <span className="text-xs font-medium">{label}</span>
      </div>
      <p className="mt-2 text-2xl font-semibold">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
