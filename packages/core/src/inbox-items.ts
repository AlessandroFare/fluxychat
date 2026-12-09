import type { FluxyInboxSummary } from "./client";

export type FluxyInboxItemKind =
  | "mention"
  | "unread"
  | "follow_up"
  | "snooze"
  | "thread"
  | "comment"
  | "custom";

/** Normalized inbox row for views and realtime `onItem` (Portal-style items feed). */
export interface FluxyInboxItem {
  id: string;
  kind: FluxyInboxItemKind;
  roomId: string;
  roomName?: string;
  unreadCount?: number;
  receivedAt: string;
  threadId?: number;
  parentThreadId?: number | null;
  rootThreadId?: number;
  payload?: unknown;
}

function itemId(kind: FluxyInboxItemKind, roomId: string, suffix?: string): string {
  return suffix ? `${kind}:${roomId}:${suffix}` : `${kind}:${roomId}`;
}

/** Build a flat items list from a REST inbox snapshot. */
export function inboxSummaryToItems(summary: FluxyInboxSummary): FluxyInboxItem[] {
  const items: FluxyInboxItem[] = [];
  const now = new Date().toISOString();

  for (const m of summary.mentions ?? []) {
    items.push({
      id: itemId("mention", m.roomId, String(m.messageId ?? m.createdAt ?? "")),
      kind: "mention",
      roomId: m.roomId,
      roomName: m.roomName,
      receivedAt: m.createdAt ?? now,
      payload: m,
    });
  }

  for (const r of summary.unreadRooms ?? []) {
    items.push({
      id: itemId("unread", r.roomId),
      kind: "unread",
      roomId: r.roomId,
      roomName: r.roomName,
      unreadCount: r.unreadCount,
      receivedAt: now,
      payload: r,
    });
  }

  for (const s of summary.snoozedRooms ?? []) {
    items.push({
      id: itemId("snooze", s.roomId),
      kind: "snooze",
      roomId: s.roomId,
      roomName: s.roomName,
      receivedAt: s.snoozedUntil ?? now,
      payload: s,
    });
  }

  for (const f of summary.followUps ?? []) {
    items.push({
      id: itemId("follow_up", f.roomId, f.id),
      kind: "follow_up",
      roomId: f.roomId,
      roomName: f.roomName,
      receivedAt: f.createdAt ?? now,
      payload: f,
    });
  }

  for (const t of summary.threads ?? []) {
    items.push({
      id: itemId("thread", t.roomId, String(t.threadId)),
      kind: "thread",
      roomId: t.roomId,
      unreadCount: t.unreadCount,
      receivedAt: t.lastReplyAt ?? now,
      threadId: t.threadId,
      parentThreadId: t.parentThreadId ?? null,
      rootThreadId: t.rootThreadId ?? t.threadId,
      payload: t,
    });
  }

  return items;
}

/** Merge a realtime item; dedupe by `id`, newest `receivedAt` wins. */
export function mergeInboxItem(
  items: readonly FluxyInboxItem[],
  incoming: FluxyInboxItem,
): FluxyInboxItem[] {
  const idx = items.findIndex((row) => row.id === incoming.id);
  if (idx < 0) return [...items, incoming];
  const next = [...items];
  next[idx] = incoming;
  return next;
}

export function inboxItemReadMessageId(item: FluxyInboxItem): number | null {
  const payload = item.payload;
  if (!payload || typeof payload !== "object") return null;
  const rec = payload as Record<string, unknown>;
  if (typeof rec.messageId === "number") return rec.messageId;
  const last = rec.lastMessage;
  if (last && typeof last === "object" && typeof (last as { messageId?: unknown }).messageId === "number") {
    return (last as { messageId: number }).messageId;
  }
  if (typeof rec.firstUnreadMessageId === "number") return rec.firstUnreadMessageId;
  if (typeof rec.lastReadMessageId === "number" && rec.lastReadMessageId > 0) return rec.lastReadMessageId;
  return null;
}

export function countUnseenItems(items: readonly FluxyInboxItem[]): number {
  return items.filter(
    (row) =>
      row.kind === "unread" ||
      row.kind === "mention" ||
      row.kind === "thread" ||
      row.kind === "comment",
  ).length;
}

/** Map a comment-thread fan-out into an inbox row (LB-NOTIF). */
export function commentEventToInboxItem(input: {
  roomId: string;
  roomName?: string;
  kind: "thread" | "comment";
  id: string;
  receivedAt?: string;
  payload?: unknown;
}): FluxyInboxItem {
  return {
    id: itemId(input.kind, input.roomId, input.id),
    kind: input.kind,
    roomId: input.roomId,
    roomName: input.roomName,
    receivedAt: input.receivedAt ?? new Date().toISOString(),
    payload: input.payload,
  };
}
