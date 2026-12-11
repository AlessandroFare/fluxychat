"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { Inbox, Bell, Clock, Pin, RefreshCw } from "lucide-react";
import { FluxyChatClient } from "@fluxy-chat/sdk";
import { useInbox, type FluxyInboxItem } from "@fluxy-chat/react";
import { useDashboardSession } from "../components/dashboard-session";
import { ConsoleShell } from "../components/console-shell";
import { ConsolePageHeader } from "../components/console-page-header";
import { ConsoleFeedback } from "../components/console-feedback";
import { ApprovalsInboxPanel } from "../components/approvals-inbox-panel";
import { OpsInboxPanel } from "../components/ops-inbox-panel";
import { Button, EmptyState, Panel, SkeletonCard } from "../components/ui";
import { formatDateTime } from "@/lib/format-datetime";
import { getPublicWorkerUrl } from "@/lib/worker-url-client";
import { cn } from "@/lib/utils";

type InboxTab = "all" | "mentions" | "unread" | "snoozed" | "followups";

export default function InboxPage() {
  const router = useRouter();
  const { memberJwt, adminJwt, hasHydrated } = useDashboardSession();
  const token = memberJwt.trim() || adminJwt.trim();
  const [tab, setTab] = useState<InboxTab>("all");
  const [followNote, setFollowNote] = useState("");
  const [followRoomId, setFollowRoomId] = useState("");
  const [liveItems, setLiveItems] = useState<FluxyInboxItem[]>([]);

  const onInboxItem = useCallback((item: FluxyInboxItem) => {
    setLiveItems((prev) => {
      if (prev.some((row) => row.id === item.id)) return prev;
      return [item, ...prev].slice(0, 8);
    });
  }, []);

  const client = useMemo(() => {
    if (!token) return null;
    return new FluxyChatClient({
      baseUrl: getPublicWorkerUrl(),
      userId: "console",
      token,
    });
  }, [token]);

  const {
    summary: data,
    items,
    unseen,
    isLoading: loading,
    error: inboxError,
    reload,
    counter: unreadCounter,
    markInboxNotificationAsRead,
    markAllInboxNotificationsAsRead,
  } = useInbox({
    client,
    pollIntervalMs: 30_000,
    enabled: Boolean(client),
    onItem: onInboxItem,
  });

  const error = inboxError?.message ?? null;
  // The SDK store clears isLoading right after setting it (setError(null) in
  // reload), so during the first fetch the reliable signal is: session
  // present, no summary yet, no error yet.
  const awaitingFirstSummary = Boolean(token) && !data && !error;

  async function handleMarkRead(roomId: string, messageId: number) {
    if (!client) return;
    await client.markReadRest(roomId, messageId);
    await reload();
  }

  function resolveMarkReadMessageId(room: {
    firstUnreadMessageId: number | null;
    lastReadMessageId: number;
    lastMessage?: { messageId: number } | null;
  }): number | null {
    if (room.firstUnreadMessageId != null) return room.firstUnreadMessageId;
    if (room.lastMessage?.messageId != null) return room.lastMessage.messageId;
    if (room.lastReadMessageId > 0) return room.lastReadMessageId;
    return null;
  }

  const kindLabel: Record<FluxyInboxItem["kind"], string> = {
    mention: "Mention",
    unread: "Unread",
    follow_up: "Follow-up",
    snooze: "Snoozed",
    thread: "Thread",
    comment: "Comment",
    custom: "Custom",
  };

  async function handleSnooze(roomId: string, hours: number) {
    if (!client) return;
    await client.snoozeRoom(roomId, { hours });
    await reload();
  }

  async function handleUnsnooze(roomId: string) {
    if (!client) return;
    await client.unsnoozeRoom(roomId);
    await reload();
  }

  async function handleAddFollowUp() {
    if (!client || !followRoomId.trim()) return;
    await client.createInboxFollowUp({
      roomId: followRoomId.trim(),
      note: followNote.trim() || null,
    });
    setFollowNote("");
    setFollowRoomId("");
    await reload();
  }

  async function handleCompleteFollowUp(id: string) {
    if (!client) return;
    await client.completeInboxFollowUp(id);
    await reload();
  }

  const tabs: { id: InboxTab; label: string; count: number }[] = [
    { id: "all", label: "All", count: items.length },
    { id: "mentions", label: "Mentions", count: data?.counts.mentions ?? 0 },
    { id: "unread", label: "Unread", count: data?.counts.unreadRooms ?? 0 },
    { id: "snoozed", label: "Snoozed", count: data?.counts.snoozedRooms ?? 0 },
    { id: "followups", label: "Follow-ups", count: data?.counts.followUps ?? 0 },
  ];

  const inboxSkeleton = (
    <div className="space-y-2" aria-busy="true" aria-label="Loading inbox">
      <SkeletonCard />
      <SkeletonCard />
    </div>
  );

  return (
    <ConsoleShell className="max-w-5xl">
      <ConsolePageHeader
        title="Inbox"
        description={`Mentions, unread rooms, snoozed channels, and follow-ups.${unreadCounter > 0 ? ` ${unreadCounter} unread room${unreadCounter === 1 ? "" : "s"}.` : ""}${unseen > 0 ? ` ${unseen} in view.` : ""}`}
        actions={
          items.length > 0 ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="[@media(pointer:coarse)]:min-h-11"
              data-testid="inbox-mark-all-read"
              onClick={() => void markAllInboxNotificationsAsRead()}
            >
              Mark all read
            </Button>
          ) : null
        }
      />

      <ConsoleFeedback error={error} className="space-y-3" />

      {!hasHydrated ? (
        inboxSkeleton
      ) : !token ? (
        <EmptyState
          icon={Inbox}
          title="Connect a session"
          description="Mint a member JWT in Quickstart to load your unified inbox."
          action={{ label: "Open quickstart", onClick: () => router.push("/onboarding") }}
        />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="[@media(pointer:coarse)]:min-h-11"
              onClick={() => void reload()}
              disabled={loading || !client}
            >
              <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", loading && "animate-spin")} aria-hidden />
              Refresh
            </Button>
            <div role="tablist" aria-label="Inbox sections" className="flex flex-wrap gap-1 rounded-sm border border-border p-1">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.id}
                  onClick={() => setTab(t.id)}
                  className={cn(
                    "rounded-sm px-3 py-1.5 text-xs font-medium transition-colors duration-100 [@media(pointer:coarse)]:min-h-11",
                    tab === t.id
                      ? "bg-muted font-semibold text-foreground"
                      : "text-muted-foreground hover:bg-muted/50",
                  )}
                >
                  {t.label}
                  {t.count > 0 ? <span className="tabular-nums"> ({t.count})</span> : null}
                </button>
              ))}
            </div>
          </div>

          {tab === "all" && items.length > 0 ? (
            <section className="mb-6" data-testid="inbox-items-feed">
              <h2 className="mb-2 text-sm font-semibold">Items feed</h2>
              <ul className="space-y-2">
                {items.slice(0, 12).map((item) => (
                  <li key={item.id}>
                    <Panel className="flex flex-wrap items-start justify-between gap-3 p-4 transition-colors duration-100 hover:bg-muted/40">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-primary">{kindLabel[item.kind]}</p>
                        <Link
                          href={`/rooms?room=${encodeURIComponent(item.roomId)}`}
                          className="font-medium text-foreground hover:underline"
                        >
                          {item.roomName ?? item.roomId}
                        </Link>
                        {item.receivedAt ? (
                          <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                            <time dateTime={item.receivedAt}>{formatDateTime(item.receivedAt)}</time>
                            {item.unreadCount != null ? ` · ${item.unreadCount} unread` : ""}
                          </p>
                        ) : item.unreadCount != null ? (
                          <p className="mt-1 text-xs tabular-nums text-muted-foreground">{item.unreadCount} unread</p>
                        ) : null}
                      </div>
                      {item.kind === "unread" || item.kind === "mention" || item.kind === "thread" || item.kind === "comment" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="[@media(pointer:coarse)]:min-h-11"
                          data-testid={`inbox-mark-read-${item.roomId}`}
                          onClick={() => void markInboxNotificationAsRead(item.id)}
                        >
                          Mark read
                        </Button>
                      ) : null}
                    </Panel>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {liveItems.length > 0 ? (
            <div className="mb-4 space-y-2" data-testid="inbox-live-items">
              {liveItems.map((item) => (
                <Panel key={item.id} className="border-primary/30 bg-primary/[0.04] p-3" data-testid="inbox-live-item">
                  <p className="text-xs font-medium text-primary">Live · {item.kind}</p>
                  <p className="text-sm tabular-nums text-foreground">
                    {item.roomName ?? item.roomId}
                    {item.unreadCount != null ? ` · ${item.unreadCount} unread` : ""}
                  </p>
                </Panel>
              ))}
            </div>
          ) : null}

          {data ? (
            <p className="mb-2 text-xs tabular-nums text-muted-foreground" data-testid="inbox-items-count">
              {items.length} item{items.length === 1 ? "" : "s"} in feed
            </p>
          ) : null}

          {awaitingFirstSummary ? (
            inboxSkeleton
          ) : !data ? (
            <div className="rounded-sm border border-border bg-surface-muted px-4 py-5 text-center">
              <p className="text-sm font-medium text-foreground">Could not load your inbox.</p>
              <p className="mt-1 text-xs text-muted-foreground">Check the error above, then try again.</p>
              <Button
                type="button"
                size="sm"
                className="mt-3 [@media(pointer:coarse)]:min-h-11"
                onClick={() => void reload()}
                disabled={loading || !client}
              >
                Retry
              </Button>
            </div>
          ) : (
            <div className="space-y-6" aria-busy={loading || undefined}>
              {(tab === "all" || tab === "mentions") && (
                <section>
                  <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                    <Bell className="h-4 w-4" aria-hidden />
                    Mentions of you
                  </h2>
                  {data.mentions.length === 0 ? (
                    <EmptyState
                      compact
                      title="No recent mentions"
                      description="When someone @mentions you, it lands here."
                    />
                  ) : (
                    <ul className="space-y-2">
                      {data.mentions.map((m) => (
                        <li key={`${m.roomId}-${m.messageId}`}>
                          <Panel className={cn("p-4 transition-colors duration-100 hover:bg-muted/40", m.isUnread && "border-primary/25 bg-primary/[0.03]")}>
                            <p className="text-sm break-words text-foreground">{m.preview}</p>
                            <p className="mt-2 text-xs tabular-nums text-muted-foreground">
                              <span className="font-mono">{m.authorId}</span> in{" "}
                              <Link href={`/rooms?room=${encodeURIComponent(m.roomId)}`} className="text-brand underline underline-offset-2">
                                {m.roomName}
                              </Link>{" "}
                              · <time dateTime={m.createdAt}>{formatDateTime(m.createdAt)}</time>
                              {m.isUnread ? " · unread" : ""}
                            </p>
                          </Panel>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}

              {(tab === "all" || tab === "unread") && (
                <section>
                  <h2 className="mb-2 text-sm font-semibold">Unread rooms</h2>
                  {data.unreadRooms.length === 0 ? (
                    <EmptyState
                      compact
                      title="You are caught up"
                      description="Rooms with unread messages will appear here."
                    />
                  ) : (
                    <ul className="space-y-2">
                      {data.unreadRooms.map((r) => (
                        <li key={r.roomId}>
                          <Panel className="flex flex-wrap items-start justify-between gap-3 p-4 transition-colors duration-100 hover:bg-muted/40">
                            <div className="min-w-0">
                              <Link href={`/rooms?room=${encodeURIComponent(r.roomId)}`} className="font-medium text-foreground hover:underline">
                                {r.roomName}
                              </Link>
                              <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                                {r.unreadCount} unread
                                {r.lastMessage?.preview ? <span className="break-words"> · {r.lastMessage.preview}</span> : null}
                                {r.lastMessage ? (
                                  <>
                                    {" "}· <time dateTime={r.lastMessage.createdAt}>{formatDateTime(r.lastMessage.createdAt)}</time>
                                  </>
                                ) : null}
                              </p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="[@media(pointer:coarse)]:min-h-11"
                                onClick={() => {
                                  const messageId = resolveMarkReadMessageId(r);
                                  if (messageId != null) void handleMarkRead(r.roomId, messageId);
                                }}
                              >
                                Mark read
                              </Button>
                              <Button type="button" size="sm" variant="outline" className="[@media(pointer:coarse)]:min-h-11" onClick={() => void handleSnooze(r.roomId, 24)}>
                                Snooze 24h
                              </Button>
                            </div>
                          </Panel>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}

              {(tab === "all" || tab === "snoozed") && (
                <section>
                  <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                    <Clock className="h-4 w-4" aria-hidden />
                    Snoozed
                  </h2>
                  {data.snoozedRooms.length === 0 ? (
                    <EmptyState
                      compact
                      title="Nothing snoozed"
                      description="Snooze a room to quiet it until later."
                    />
                  ) : (
                    <ul className="space-y-2">
                      {data.snoozedRooms.map((r) => (
                        <li key={r.roomId}>
                          <Panel className="flex flex-wrap items-center justify-between gap-3 p-4 transition-colors duration-100 hover:bg-muted/40">
                            <div>
                              <span className="font-medium">{r.roomName}</span>
                              <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                                {r.snoozedUntil ? (
                                  <>
                                    Until <time dateTime={r.snoozedUntil}>{formatDateTime(r.snoozedUntil)}</time>
                                  </>
                                ) : (
                                  "Snooze expiry not recorded"
                                )}
                              </p>
                            </div>
                            <Button type="button" size="sm" variant="outline" className="[@media(pointer:coarse)]:min-h-11" onClick={() => void handleUnsnooze(r.roomId)}>
                              Unsnooze
                            </Button>
                          </Panel>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}

              {(tab === "all" || tab === "followups") && (
                <section>
                  <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                    <Pin className="h-4 w-4" aria-hidden />
                    Follow-ups
                  </h2>
                  <Panel className="mb-3 flex flex-col gap-2 p-4 sm:flex-row sm:items-end">
                    <div className="min-w-0 flex-1">
                      <label htmlFor="inbox-follow-room" className="mb-1 block text-xs font-medium text-muted-foreground">
                        Room id
                      </label>
                      <input
                        id="inbox-follow-room"
                        className="w-full min-w-0 rounded-sm border border-border bg-background px-3 py-2 text-sm [@media(pointer:coarse)]:min-h-11"
                        placeholder="Room id"
                        value={followRoomId}
                        onChange={(e) => setFollowRoomId(e.target.value)}
                      />
                    </div>
                    <div className="min-w-0 flex-[2]">
                      <label htmlFor="inbox-follow-note" className="mb-1 block text-xs font-medium text-muted-foreground">
                        Note (optional)
                      </label>
                      <input
                        id="inbox-follow-note"
                        className="w-full min-w-0 rounded-sm border border-border bg-background px-3 py-2 text-sm [@media(pointer:coarse)]:min-h-11"
                        placeholder="Note (optional)"
                        value={followNote}
                        onChange={(e) => setFollowNote(e.target.value)}
                      />
                    </div>
                    <Button type="button" size="sm" className="[@media(pointer:coarse)]:min-h-11" onClick={() => void handleAddFollowUp()} disabled={!followRoomId.trim()}>
                      Add
                    </Button>
                  </Panel>
                  {data.followUps.length === 0 ? (
                    <EmptyState
                      compact
                      title="No open follow-ups"
                      description="Add a room above to keep it on your list."
                    />
                  ) : (
                    <ul className="space-y-2">
                      {data.followUps.map((f) => (
                        <li key={f.id}>
                          <Panel className="flex flex-wrap items-center justify-between gap-3 p-4 transition-colors duration-100 hover:bg-muted/40">
                            <div className="min-w-0">
                              <Link href={`/rooms?room=${encodeURIComponent(f.roomId)}`} className="font-medium hover:underline">
                                {f.roomName}
                              </Link>
                              {f.note ? <p className="mt-1 text-sm break-words text-muted-foreground">{f.note}</p> : null}
                              {f.dueAt ? (
                                <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                                  Due <time dateTime={f.dueAt}>{formatDateTime(f.dueAt)}</time>
                                </p>
                              ) : null}
                            </div>
                            <Button type="button" size="sm" variant="outline" className="[@media(pointer:coarse)]:min-h-11" onClick={() => void handleCompleteFollowUp(f.id)}>
                              Done
                            </Button>
                          </Panel>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}
            </div>
          )}

          <div className="mt-8 space-y-6">
            <ApprovalsInboxPanel memberJwt={token} adminJwt={adminJwt} />
            <OpsInboxPanel memberJwt={token} />
          </div>
        </>
      )}
    </ConsoleShell>
  );
}
