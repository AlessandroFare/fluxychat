"use client";

import React, { useState } from "react";
import { Search, Trash2, Users } from "lucide-react";
import { createTranscriptsApi } from "@fluxy-chat/sdk";
import type { TranscriptEntry } from "@fluxy-chat/sdk";
import { ConsoleShell } from "../components/console-shell";
import { ConsolePageHeader } from "../components/console-page-header";
import { ConfirmDialog } from "../components/confirm-dialog";
import { Button, EmptyState, Input, Panel, SkeletonCard } from "../components/ui";
import { Badge } from "~/components/ui/badge";
import { useDashboardSession } from "../components/dashboard-session";
import { getPublicWorkerUrl } from "@/lib/worker-url-client";
import { messageFromUnknown } from "@/lib/error-message";

export default function TranscriptsPage() {
  const { adminJwt, hasHydrated } = useDashboardSession();
  const token = adminJwt.trim();

  const [userKey, setUserKey] = useState("");
  const [entries, setEntries] = useState<TranscriptEntry[]>([]);
  const [count, setCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleted, setDeleted] = useState<number | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const api = React.useMemo(
    () =>
      token
        ? createTranscriptsApi({
            maxPerUser: 200,
            worker: { baseUrl: getPublicWorkerUrl(), token },
          })
        : null,
    [token],
  );

  async function handleSearch() {
    if (!api || !userKey.trim()) return;
    setLoading(true);
    setError(null);
    setDeleted(null);
    try {
      const [items, total] = await Promise.all([
        api.list({ userKey: userKey.trim(), limit: 50 }),
        api.count({ userKey: userKey.trim() }),
      ]);
      setEntries(items);
      setCount(total);
    } catch (e) {
      setError(messageFromUnknown(e, "Failed to load transcripts"));
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete() {
    if (!api || !userKey.trim()) return;
    setLoading(true);
    try {
      const result = await api.delete({ userKey: userKey.trim() });
      setDeleted(result.deleted);
      setEntries([]);
      setCount(null);
    } catch (e) {
      setError(messageFromUnknown(e, "Failed to delete"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <ConsoleShell>
      <ConsolePageHeader
        title="Conversation Transcripts"
        description="Per-user transcripts stored by the worker (D1), keyed by your cross-platform user key. Your app appends through the SDK. This console lists, filters, and deletes."
      />

      {!hasHydrated ? (
        <div className="mt-6 space-y-2" aria-busy="true">
          <SkeletonCard />
        </div>
      ) : null}
      {hasHydrated && !api && (
        <Panel className="mt-6 border-border bg-muted/30 p-3 text-sm text-foreground">
          Sign in or paste an admin JWT in Settings to read transcripts from the worker.
        </Panel>
      )}

      <Panel className="mt-6 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1">
            <label htmlFor="transcripts-user-key" className="mb-1 block text-sm font-medium text-foreground">User key (email or ID)</label>
            <Input
              id="transcripts-user-key"
              className="[@media(pointer:coarse)]:min-h-11"
              value={userKey}
              onChange={(e) => setUserKey(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") handleSearch(); }}
              placeholder="user@example.com"
            />
          </div>
          <Button className="[@media(pointer:coarse)]:min-h-11" onClick={handleSearch} disabled={loading || !api || !userKey.trim()} aria-describedby={(!api || !userKey.trim()) ? "transcripts-actions-hint" : undefined}>
            <Search className="mr-1.5 h-4 w-4" />
            Search
          </Button>
          <Button variant="destructive" className="[@media(pointer:coarse)]:min-h-11" onClick={() => setDeleteOpen(true)} disabled={loading || !api || !userKey.trim()}>
            <Trash2 className="mr-1.5 h-4 w-4" />
            Delete
          </Button>
        </div>
        {(!api || !userKey.trim()) ? (
          <p id="transcripts-actions-hint" className="mt-2 text-xs text-muted-foreground">
            Enter a user key and sign in with an admin JWT to search or delete transcripts.
          </p>
        ) : null}
      </Panel>

      {error && (
        <Panel className="mt-4 border-destructive/30 bg-destructive/10 p-3 text-sm text-foreground" role="alert">
          <p>{error}</p>
          {entries.length === 0 && userKey.trim() ? (
            <Button size="sm" variant="outline" className="mt-2 bg-background [@media(pointer:coarse)]:min-h-11" onClick={() => void handleSearch()}>
              Retry
            </Button>
          ) : null}
        </Panel>
      )}

      {deleted !== null && (
        <Panel className="mt-4 border-success/30 bg-success/10 p-3 text-sm text-foreground" role="status">
          Deleted <span className="tabular-nums">{deleted}</span> transcript entries for &quot;{userKey}&quot;.
        </Panel>
      )}

      {count !== null && (
        <Panel className="mt-4 p-3 text-sm text-muted-foreground">
          <Users className="mr-1.5 inline h-4 w-4" />
          Total entries for <strong>{userKey}</strong>: <span className="tabular-nums">{count}</span>
        </Panel>
      )}

      <div className="mt-4 space-y-2">
        {loading && entries.length === 0 && (
          <div aria-busy="true" className="space-y-2">
            <SkeletonCard />
            <SkeletonCard />
          </div>
        )}
        {entries.length === 0 && !loading && userKey && count === 0 && (
          <EmptyState
            compact
            icon={Users}
            title="No transcript entries"
            description={`Nothing is stored for “${userKey}”. Entries appear after your app appends transcripts via the SDK.`}
          />
        )}
        {entries.map((entry) => (
          <Panel key={entry.id} className="p-4">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant={entry.role === "user" ? "secondary" : entry.role === "assistant" ? "success" : "warning"}>{entry.role}</Badge>
                  <span>{entry.platform}</span>
                  <span>{entry.threadId}</span>
                  <time dateTime={new Date(entry.timestamp).toISOString()}>{new Date(entry.timestamp).toLocaleString()}</time>
                </div>
                <p className="mt-1.5 text-sm text-foreground">{entry.text}</p>
              </div>
              {entry.platformMessageId && (
                <span className="shrink-0 text-xs text-muted-foreground">
                  #{entry.platformMessageId}
                </span>
              )}
            </div>
          </Panel>
        ))}
      </div>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`Delete all transcripts for “${userKey.trim()}”?`}
        description={
          count !== null
            ? `${count} entr${count === 1 ? "y" : "ies"} will be permanently deleted. This cannot be undone.`
            : "Every transcript entry for this user key will be permanently deleted. This cannot be undone."
        }
        confirmLabel="Delete all transcripts"
        variant="destructive"
        onConfirm={() => void handleDelete()}
      />
    </ConsoleShell>
  );
}
