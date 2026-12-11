"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useDashboardSession } from "../components/dashboard-session";
import { ConsoleShell } from "../components/console-shell";
import { ConsolePageHeader } from "../components/console-page-header";
import { RoomPicker } from "../components/room-picker";
import { ConfirmDialog } from "../components/confirm-dialog";
import {
  Banner,
  Button,
  Input,
  Section,
  Textarea,
} from "../components/ui";
import { formatDateTime } from "@/lib/format-datetime";
import { messageFromUnknown } from "@/lib/error-message";
import { readJwtSub } from "@/lib/jwt-claims";
import { getPublicWorkerUrl } from "@/lib/worker-url-client";
import { fetchWorkerJson } from "@/lib/worker-fetch";
import { WebhookPlaygroundCard } from "../components/webhook-playground-card";
import { SentDeliveriesCard } from "../components/sent-deliveries-card";
import { SentContactsCard } from "../components/sent-contacts-card";
import { RealtimeEventInspector } from "../components/realtime-event-inspector";
import { UserWatchlistCard } from "../components/user-watchlist-card";

const WORKER_URL = getPublicWorkerUrl();

type AdminAction = "mute" | "unmute" | "ban" | "unban";

interface Report {
  id: number;
  project_id: string;
  room_id: string;
  user_id: string;
  action: string;
  reason?: string;
  target_message_id?: number;
  created_at: string;
}

interface DsaNotice {
  id: string;
  explanation: string;
  content_url: string;
  contact: string;
  share_token?: string | null;
  status: string;
  created_at: string;
}

interface AuditEvent {
  id: string;
  action: string;
  actor_user_id: string;
  target_type?: string | null;
  target_id?: string | null;
  created_at: string;
}

interface WebhookRow {
  id: string;
  project_id: string;
  url: string;
  event_types: string;
  created_at: string;
}

function formatDurationWords(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return `${totalSeconds} seconds`;
  if (totalSeconds < 60) return `${totalSeconds} seconds`;
  if (totalSeconds % 86400 === 0) return `${totalSeconds / 86400} day${totalSeconds === 86400 ? "" : "s"}`;
  if (totalSeconds % 3600 === 0) return `${totalSeconds / 3600} hour${totalSeconds === 3600 ? "" : "s"}`;
  if (totalSeconds % 60 === 0) return `${totalSeconds / 60} minutes`;
  return `${totalSeconds} seconds`;
}

const MUTE_DURATION_PRESETS = [
  { seconds: 300, label: "5 minutes" },
  { seconds: 3600, label: "1 hour" },
  { seconds: 86400, label: "24 hours" },
  { seconds: 604800, label: "7 days" },
  { seconds: 2592000, label: "30 days" },
] as const;

async function callAdminEndpoint(
  action: AdminAction,
  body: Record<string, unknown>,
  jwt: string
) {
  return fetchWorkerJson<Record<string, unknown>>(`${WORKER_URL}/admin/${action}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${jwt}`,
    },
    body: JSON.stringify(body),
  });
}

export default function AdminPage() {
  const { adminJwt, memberJwt, activeProject } = useDashboardSession();
  const sessionToken = (adminJwt || memberJwt).trim();
  const [roomId, setRoomId] = useState("");
  const [userId, setUserId] = useState("");
  const [duration, setDuration] = useState(300);
  const [pendingAction, setPendingAction] = useState<{ action: AdminAction; roomId: string; userId: string } | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [announcement, setAnnouncement] = useState("");
  const [reports, setReports] = useState<Report[]>([]);
  const [loadingReports, setLoadingReports] = useState(false);
  const [reportsLoaded, setReportsLoaded] = useState(false);
  const [dsaNotices, setDsaNotices] = useState<DsaNotice[]>([]);
  const [loadingDsa, setLoadingDsa] = useState(false);
  const [dsaLoaded, setDsaLoaded] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState("");
  const [webhookEvents, setWebhookEvents] = useState(
    "message.created,report.created,moderation.auto_flag,room.occupied,room.vacated,client_event,cache_miss,user.event,member_joined,member_left,subscription_count"
  );
  const [webhookSecret, setWebhookSecret] = useState("");
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [auditLoaded, setAuditLoaded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [webhookRows, setWebhookRows] = useState<WebhookRow[]>([]);
  const [webhookListLoading, setWebhookListLoading] = useState(false);
  const watchlistUserId = userId.trim() || readJwtSub(adminJwt) || "";

  const loadWebhooks = useCallback(async () => {
    if (!adminJwt.trim()) return;
    setWebhookListLoading(true);
    try {
      const json = await fetchWorkerJson<{ webhooks?: WebhookRow[] }>(
        `${WORKER_URL}/admin/webhooks`,
        {
          headers: { Authorization: `Bearer ${adminJwt.trim()}` },
        }
      );
      setWebhookRows(json.webhooks || []);
    } catch (err: unknown) {
      setLog((logs) => [
        messageFromUnknown(err, "Webhook list failed"),
        ...logs,
      ]);
    } finally {
      setWebhookListLoading(false);
    }
  }, [adminJwt]);

  useEffect(() => {
    if (adminJwt.trim()) void loadWebhooks();
  }, [adminJwt, loadWebhooks]);

  const runAction = async (
    action: AdminAction,
    overrides?: { roomId?: string; userId?: string },
  ) => {
    if (!adminJwt.trim()) {
      setLog((logs) => ["Admin JWT required", ...logs]);
      return;
    }
    const targetRoomId = overrides?.roomId ?? roomId;
    const targetUserId = overrides?.userId ?? userId;
    if (!targetRoomId || !targetUserId) {
      setLog((logs) => ["roomId and userId required", ...logs]);
      return;
    }
    try {
      setNotice(null);
      const payload: Record<string, unknown> = {
        roomId: targetRoomId,
        userId: targetUserId,
      };
      if (action === "mute") payload.durationSeconds = duration;
      await callAdminEndpoint(action, payload, adminJwt.trim());
      setLog((logs) => [`${action.toUpperCase()} succeeded`, ...logs]);
      setNotice(`${action.toUpperCase()} succeeded.`);
    } catch (err: unknown) {
      setLog((logs) => [
        messageFromUnknown(err, "Unknown error"),
        ...logs,
      ]);
    }
  };

  // Mute/ban act on hand-typed IDs: always confirm with a readable summary
  // first. Missing JWT/IDs fall through to runAction, which logs why.
  const requestAction = (action: AdminAction, overrides?: { roomId?: string; userId?: string }) => {
    const targetRoomId = overrides?.roomId ?? roomId;
    const targetUserId = overrides?.userId ?? userId;
    if (!adminJwt.trim() || !targetRoomId || !targetUserId) {
      void runAction(action, overrides);
      return;
    }
    setPendingAction({ action, roomId: targetRoomId, userId: targetUserId });
  };

  const loadReports = async () => {
    if (!adminJwt.trim()) {
      setLog((logs) => ["Admin JWT required", ...logs]);
      return;
    }
    setLoadingReports(true);
    try {
      setNotice(null);
      const json = await fetchWorkerJson<{ reports?: Report[] }>(`${WORKER_URL}/admin/reports`, {
        headers: {
          Authorization: `Bearer ${adminJwt.trim()}`,
        },
      });
      setReports(json.reports || []);
      setNotice(`Loaded ${json.reports?.length || 0} reports.`);
    } catch (err: unknown) {
      setLog((logs) => [
        messageFromUnknown(err, "Failed to load reports"),
        ...logs,
      ]);
    } finally {
      setLoadingReports(false);
      setReportsLoaded(true);
    }
  };

  const loadDsaNotices = async () => {
    if (!adminJwt.trim()) {
      setLog((logs) => ["Admin JWT required", ...logs]);
      return;
    }
    setLoadingDsa(true);
    try {
      const json = await fetchWorkerJson<{ notices?: DsaNotice[] }>(`${WORKER_URL}/admin/dsa-notices`, {
        headers: { Authorization: `Bearer ${adminJwt.trim()}` },
      });
      setDsaNotices(json.notices || []);
      setNotice(`Loaded ${json.notices?.length || 0} DSA notices.`);
    } catch (err: unknown) {
      setLog((logs) => [messageFromUnknown(err, "Failed to load DSA notices"), ...logs]);
    } finally {
      setLoadingDsa(false);
      setDsaLoaded(true);
    }
  };

  const loadAuditEvents = async () => {
    if (!adminJwt.trim()) {
      setLog((logs) => ["Admin JWT required", ...logs]);
      return;
    }
    try {
      setNotice(null);
      const json = await fetchWorkerJson<{ events?: AuditEvent[] }>(
        `${WORKER_URL}/admin/audit/events?limit=20`,
        {
          headers: {
            Authorization: `Bearer ${adminJwt.trim()}`,
          },
        }
      );
      setAuditEvents(json.events || []);
      setNotice(`Loaded ${json.events?.length || 0} audit events.`);
      setAuditLoaded(true);
    } catch (err: unknown) {
      setLog((logs) => [
        messageFromUnknown(err, "Failed to load audit events"),
        ...logs,
      ]);
      setAuditLoaded(true);
    }
  };

  const sendAnnouncement = async () => {
    if (!adminJwt.trim()) {
      setLog((logs) => ["Admin JWT required", ...logs]);
      return;
    }
    if (!roomId || !announcement.trim()) return;
    setNotice(null);
    try {
      await fetchWorkerJson(`${WORKER_URL}/admin/announcement`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminJwt.trim()}`,
        },
        body: JSON.stringify({
          roomId,
          content: announcement.trim(),
          userId: "admin",
        }),
      });
      setLog((logs) => ["Announcement sent", ...logs]);
      setAnnouncement("");
      setNotice("Announcement sent.");
    } catch (err: unknown) {
      setLog((logs) => [messageFromUnknown(err, "Announcement failed"), ...logs]);
    }
  };

  return (
    <ConsoleShell className="max-w-4xl lg:max-w-4xl">
      <ConsolePageHeader
        title="Admin: users and announcements"
        description={
          <>
            Mute, ban, reports, announcements, and webhooks. For the flagged-message review queue
            use <Link href="/moderation" className="underline underline-offset-2">Moderation</Link>. Project:{" "}
            <code>{activeProject?.name || "Not configured"}</code>
          </>
        }
      />
      {notice ? <Banner variant="success">{notice}</Banner> : null}

      <Section title="User actions">
        <div className="mb-3 flex flex-col gap-2">
          <RoomPicker token={sessionToken} value={roomId} onChange={setRoomId} placeholder="Room ID" label="Room" />
          <div>
            <label htmlFor="admin-user-id" className="mb-1 block text-xs font-medium text-muted-foreground">
              User ID
            </label>
            <Input
              id="admin-user-id"
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              placeholder="User ID"
              aria-label="User ID"
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Check the room and user ID in the confirmation before acting.
          </p>
          <label className="text-xs text-muted-foreground">
            Mute duration
            <select
              aria-label="Mute duration"
              value={duration}
              onChange={(e) => setDuration(Number(e.target.value))}
              className="ml-2 h-8 rounded-md border border-input bg-background px-2 text-sm text-foreground [@media(pointer:coarse)]:min-h-11"
            >
              {MUTE_DURATION_PRESETS.map((preset) => (
                <option key={preset.seconds} value={preset.seconds}>
                  {preset.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex flex-col gap-4">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">Mute</p>
            <div className="flex flex-wrap gap-2">
              <Button className="[@media(pointer:coarse)]:min-h-11" onClick={() => requestAction("mute")}>Mute</Button>
              <Button variant="outline" className="[@media(pointer:coarse)]:min-h-11" onClick={() => requestAction("unmute")}>Unmute</Button>
            </div>
          </div>
          <div className="border-t border-border pt-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-destructive">Ban</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="destructive" className="[@media(pointer:coarse)]:min-h-11" onClick={() => requestAction("ban")}>Ban</Button>
              <Button variant="outline" className="[@media(pointer:coarse)]:min-h-11" onClick={() => requestAction("unban")}>Unban</Button>
            </div>
          </div>
        </div>
      </Section>

      <Section
        title="Reports queue"
        actions={
          <Button className="[@media(pointer:coarse)]:min-h-11" onClick={loadReports} disabled={loadingReports}>
            {loadingReports ? "Loading…" : "Refresh"}
          </Button>
        }
      >
        {reports.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {reportsLoaded
              ? "No reports yet. When users report messages via the API, they will appear here."
              : "Reports not loaded yet. Use Refresh to load them."}
          </p>
        ) : (
          <div className="flex flex-col gap-2 text-sm">
            {reports.map((r) => (
              <div key={r.id} className="flex flex-col gap-1 rounded-sm border border-border bg-card p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>
                    Room: <code className="font-mono text-foreground">{r.room_id}</code> · User:{" "}
                    <code className="font-mono text-foreground">{r.user_id}</code>
                    {typeof r.target_message_id === "number" ? (
                      <span className="tabular-nums"> · msg #{r.target_message_id}</span>
                    ) : (
                      ""
                    )}
                  </span>
                  <time dateTime={r.created_at}>{formatDateTime(r.created_at)}</time>
                </div>
                {r.reason && (
                  <div className="text-sm text-foreground break-words">
                    Reason: {r.reason}
                  </div>
                )}
                <div className="mt-1 flex gap-2">
                  <Button
                    className="[@media(pointer:coarse)]:min-h-11"
                    onClick={() => {
                      requestAction("mute", { roomId: r.room_id, userId: r.user_id });
                    }}
                  >
                    Mute user
                  </Button>
                  <Button
                    variant="destructive"
                    className="[@media(pointer:coarse)]:min-h-11"
                    onClick={() => {
                      requestAction("ban", { roomId: r.room_id, userId: r.user_id });
                    }}
                  >
                    Ban user
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section
        title="DSA notices"
        actions={
          <Button className="[@media(pointer:coarse)]:min-h-11" onClick={() => void loadDsaNotices()} disabled={loadingDsa}>
            {loadingDsa ? "Loading..." : "Refresh"}
          </Button>
        }
      >
        <p className="mb-2 text-sm text-muted-foreground">
          Public reports from /report. Platform operators only on hosted. Share tokens are
          already revoked. This is not legal advice.
        </p>
        {dsaNotices.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {dsaLoaded ? "No DSA notices loaded." : "DSA notices not loaded yet. Use Refresh to load them."}
          </p>
        ) : (
          <div className="flex flex-col gap-2 text-sm">
            {dsaNotices.map((n) => (
              <div key={n.id} className="rounded-sm border border-border bg-card p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <code className="font-mono text-foreground">{n.status}</code>
                  <time dateTime={n.created_at}>{formatDateTime(n.created_at)}</time>
                </div>
                <p className="mt-1 break-all text-foreground">{n.content_url}</p>
                <p className="mt-1 text-xs text-muted-foreground break-words">{n.explanation}</p>
                {n.status === "open" ? (
                  <Button
                    className="mt-2 [@media(pointer:coarse)]:min-h-11"
                    onClick={() => {
                      void (async () => {
                        try {
                          const json = await fetchWorkerJson<{ email?: { subject: string; text: string } }>(
                            `${WORKER_URL}/admin/dsa-notices/${encodeURIComponent(n.id)}`,
                            {
                              method: "PATCH",
                              headers: {
                                "Content-Type": "application/json",
                                Authorization: `Bearer ${adminJwt.trim()}`,
                              },
                              body: JSON.stringify({
                                reason: "Share token disabled or notice reviewed. Not a court order.",
                              }),
                            },
                          );
                          setNotice(json.email?.subject || "Notice closed.");
                          await loadDsaNotices();
                        } catch (err: unknown) {
                          setLog((logs) => [messageFromUnknown(err, "Close DSA notice failed"), ...logs]);
                        }
                      })();
                    }}
                  >
                    Close with reasons template
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section
        title="Audit events"
        actions={<Button className="[@media(pointer:coarse)]:min-h-11" onClick={loadAuditEvents}>Refresh</Button>}
      >
        {auditEvents.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {auditLoaded ? "No audit events loaded yet." : "Audit events not loaded yet. Use Refresh to load them."}
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {auditEvents.map((event) => (
              <div key={event.id} className="rounded-sm border border-border bg-card p-3 text-sm">
                <div>
                  <strong className="text-foreground">{event.action}</strong> by{" "}
                  <code className="font-mono text-foreground">{event.actor_user_id}</code>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                  <span>
                    {event.target_type || "target"}:{" "}
                    <code className="font-mono text-foreground">{event.target_id || "Not recorded"}</code>
                  </span>
                  <span aria-hidden="true">·</span>
                  <time dateTime={event.created_at}>{formatDateTime(event.created_at)}</time>
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section
        title="Webhooks (bots & integrations)"
        description={
          <>
            Register per-project webhooks that receive events like <code>message.created</code>{" "}
            or <code>report.created</code>.
          </>
        }
      >
        <p className="mb-2 text-sm text-muted-foreground">
          Register per-project webhooks that receive events like{" "}
          <code>message.created</code> or <code>report.created</code>. Provide a JWT
          (with <code>tid</code> = project id) to associate the webhook with a
          project.
        </p>
        <div className="mb-3 flex flex-col gap-2">
          <div>
            <label htmlFor="admin-webhook-url" className="mb-1 block text-xs font-medium text-muted-foreground">
              Webhook URL
            </label>
            <Input
              id="admin-webhook-url"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="Webhook URL (https://...)"
            />
          </div>
          <div>
            <label htmlFor="admin-webhook-events" className="mb-1 block text-xs font-medium text-muted-foreground">
              Event types (comma-separated)
            </label>
            <Input
              id="admin-webhook-events"
              value={webhookEvents}
              onChange={(e) => setWebhookEvents(e.target.value)}
              placeholder="Event types (comma-separated, e.g. message.created,report.created)"
            />
          </div>
          <div>
            <label htmlFor="admin-webhook-secret" className="mb-1 block text-xs font-medium text-muted-foreground">
              Signing secret (optional)
            </label>
            <Input
              id="admin-webhook-secret"
              value={webhookSecret}
              onChange={(e) => setWebhookSecret(e.target.value)}
              placeholder="Optional signing secret (used for X-Fluxy-Signature)"
            />
          </div>
        </div>
        <Button
          className="[@media(pointer:coarse)]:min-h-11"
          onClick={async () => {
            if (!webhookUrl || !webhookEvents || !adminJwt.trim()) {
              setLog((logs) => [
                "Webhook URL, events, and admin JWT are required",
                ...logs,
              ]);
              return;
            }
            try {
              const json = await fetchWorkerJson<{ webhook?: { id: string } }>(
                `${WORKER_URL}/webhooks/register`,
                {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${adminJwt.trim()}`,
                  },
                  body: JSON.stringify({
                    url: webhookUrl,
                    eventTypes: webhookEvents
                      .split(",")
                      .map((s) => s.trim())
                      .filter(Boolean),
                    secret: webhookSecret || undefined,
                  }),
                }
              );
              setLog((logs) => [
                `Registered webhook ${json.webhook?.id || ""}`,
                ...logs,
              ]);
              setNotice("Webhook registered.");
              await loadWebhooks();
            } catch (err: unknown) {
              setLog((logs) => [
                messageFromUnknown(err, "Failed to register webhook"),
                ...logs,
              ]);
            }
          }}
        >
          Register webhook
        </Button>
        <div className="mt-4">
          <div className="mb-2 flex items-center gap-2">
            <strong className="text-sm">Registered webhooks</strong>
            <Button className="[@media(pointer:coarse)]:min-h-11" onClick={() => void loadWebhooks()} disabled={webhookListLoading}>
              {webhookListLoading ? "Loading…" : "Refresh"}
            </Button>
          </div>
          {webhookListLoading && webhookRows.length === 0 ? (
            <p role="status" className="text-sm text-muted-foreground">Loading webhooks...</p>
          ) : webhookRows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No webhooks yet.</p>
          ) : (
            <div className="flex flex-col gap-3">
              {webhookRows.map((w) => (
                <WebhookRowCard
                  key={w.id}
                  row={w}
                  adminJwt={adminJwt.trim()}
                  onChanged={loadWebhooks}
                />
              ))}
            </div>
          )}
        </div>
      </Section>

      <WebhookPlaygroundCard />
      <SentDeliveriesCard adminJwt={adminJwt.trim()} />
      <SentContactsCard adminJwt={adminJwt.trim()} />

      <RealtimeEventInspector
        adminJwt={adminJwt.trim()}
        defaultRoomId={roomId}
        defaultUserId={userId}
      />

      <UserWatchlistCard jwt={adminJwt.trim()} userId={watchlistUserId} />

      <Section title="Announcements">
        <label htmlFor="admin-announcement" className="mb-1 block text-xs font-medium text-muted-foreground">
          Announcement message
        </label>
        <Textarea
          id="admin-announcement"
          className="mb-2"
          value={announcement}
          onChange={(e) => setAnnouncement(e.target.value)}
          rows={4}
          placeholder="Share release notes or admin updates with the room."
          aria-describedby={!roomId || !announcement.trim() ? "admin-announcement-hint" : undefined}
        />
        <Button className="[@media(pointer:coarse)]:min-h-11" onClick={sendAnnouncement}>Send announcement</Button>
        {!roomId || !announcement.trim() ? (
          <p id="admin-announcement-hint" className="mt-2 text-xs text-muted-foreground">
            Choose a room above and write a message to send an announcement.
          </p>
        ) : null}
      </Section>

      <Section title="AI system bot">
        <p className="mb-2 text-sm text-muted-foreground">
          Trigger an AI-generated summary of the recent conversation in this
          room. Requires AI_BASE_URL (and optional AI_API_KEY/AI_MODEL) to be
          configured on the Worker.
        </p>
        <Button
          className="[@media(pointer:coarse)]:min-h-11"
          onClick={async () => {
            try {
              await fetchWorkerJson(`${WORKER_URL}/automation/trigger`, {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${adminJwt.trim()}`,
                },
                body: JSON.stringify({
                  eventType: "room_summary",
                  roomId,
                  payload: {},
                }),
              });
              setLog((logs) => ["Requested AI room summary", ...logs]);
              setNotice("AI room summary requested.");
            } catch (err: unknown) {
              setLog((logs) => [
                messageFromUnknown(err, "Unknown error"),
                ...logs,
              ]);
            }
          }}
        >
          Generate AI room summary
        </Button>
      </Section>

      <section
        className="rounded-sm border border-border bg-card p-4"
      >
        <h2 className="mb-3 text-lg font-semibold">Activity log</h2>
        <div
          role="log"
          className="flex flex-col gap-1.5 text-sm text-foreground"
        >
          {log.length === 0 && (
            <p className="text-muted-foreground">No actions yet.</p>
          )}
          {log.map((entry, idx) => (
            <div key={idx} className="opacity-90">
              • {entry}
            </div>
          ))}
        </div>
      </section>

      <ConfirmDialog
        open={pendingAction !== null}
        onOpenChange={(open) => { if (!open) setPendingAction(null); }}
        title={
          pendingAction
            ? `${pendingAction.action[0].toUpperCase()}${pendingAction.action.slice(1)} @${pendingAction.userId}?`
            : ""
        }
        description={
          pendingAction?.action === "ban"
            ? `@${pendingAction.userId} will be banned from room ${pendingAction.roomId} and cannot write until unbanned.`
            : pendingAction?.action === "mute"
              ? `@${pendingAction.userId} cannot write in room ${pendingAction.roomId} for ${formatDurationWords(duration)}.`
              : pendingAction?.action === "unban"
                ? `@${pendingAction.userId} will be able to write in room ${pendingAction.roomId} again.`
                : pendingAction?.action === "unmute"
                  ? `@${pendingAction.userId} will be able to write in room ${pendingAction.roomId} again.`
                  : ""
        }
        confirmLabel={pendingAction ? `${pendingAction.action[0].toUpperCase()}${pendingAction.action.slice(1)} user` : "Confirm"}
        variant={pendingAction?.action === "ban" ? "destructive" : "default"}
        onConfirm={() => {
          if (!pendingAction) return;
          void runAction(pendingAction.action, { roomId: pendingAction.roomId, userId: pendingAction.userId });
        }}
      />
    </ConsoleShell>
  );
}

function WebhookRowCard({
  row,
  adminJwt,
  onChanged,
}: {
  row: WebhookRow;
  adminJwt: string;
  onChanged: () => void;
}) {
  const [url, setUrl] = useState(row.url);
  const [events, setEvents] = useState(row.event_types);
  const [secret, setSecret] = useState("");
  const [saving, setSaving] = useState(false);
  const [patchError, setPatchError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state initialised or synced from an external source after mount
    setUrl(row.url);
    setEvents(row.event_types);
    setSecret("");
    setPatchError(null);
  }, [row.id, row.url, row.event_types]);

  const patch = async () => {
    if (!adminJwt) return;
    setSaving(true);
    setPatchError(null);
    try {
      const body: { url?: string; eventTypes?: string[]; secret?: string } = {};
      if (url.trim() && url.trim() !== row.url) body.url = url.trim();
      const ev = events
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (ev.join(",") !== row.event_types) body.eventTypes = ev;
      if (secret.trim()) body.secret = secret.trim();
      if (!Object.keys(body).length) return;
      await fetchWorkerJson(`${WORKER_URL}/webhooks/${encodeURIComponent(row.id)}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminJwt}`,
        },
        body: JSON.stringify(body),
      });
      onChanged();
    } catch (e: unknown) {
      setPatchError(messageFromUnknown(e, "Update failed"));
    } finally {
      setSaving(false);
    }
  };

  const executeDelete = async () => {
    if (!adminJwt) return;
    setPatchError(null);
    try {
      await fetchWorkerJson(`${WORKER_URL}/webhooks/${encodeURIComponent(row.id)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminJwt}` },
      });
      onChanged();
    } catch (e: unknown) {
      setPatchError(messageFromUnknown(e, "Delete failed"));
    }
  };

  return (
    <div className="rounded-sm border border-border bg-card p-3 text-sm">
      <div className="mb-2 flex flex-wrap items-center gap-x-2">
        <code className="font-mono text-foreground">{row.id}</code>
        <time dateTime={row.created_at} className="text-xs text-muted-foreground">
          {formatDateTime(row.created_at)}
        </time>
      </div>
      <Input
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder="URL"
        aria-label={`Webhook URL for ${row.id}`}
      />
      <Input
        value={events}
        onChange={(e) => setEvents(e.target.value)}
        placeholder="event types, comma-separated"
        className="mt-2"
        aria-label={`Event types for webhook ${row.id}`}
      />
      <Input
        value={secret}
        onChange={(e) => setSecret(e.target.value)}
        placeholder="New secret (optional; leave empty to keep)"
        className="mt-2"
        aria-label={`New secret for webhook ${row.id} (leave empty to keep the current secret)`}
      />
      {patchError ? <p role="alert" className="mt-2 text-sm text-destructive">{patchError}</p> : null}
      <div className="mt-2.5 flex gap-2">
        <Button variant="primary" className="[@media(pointer:coarse)]:min-h-11" onClick={() => void patch()} disabled={saving || !adminJwt}>
          {saving ? "Saving…" : "Save changes"}
        </Button>
        <Button className="[@media(pointer:coarse)]:min-h-11" onClick={() => setDeleteOpen(true)} disabled={!adminJwt}>
          Delete
        </Button>
      </div>
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete webhook?"
        description={`Remove webhook ${row.id}. Integrations using this URL will stop receiving events.`}
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={() => void executeDelete()}
      />
    </div>
  );
}

