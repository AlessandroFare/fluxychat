"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Eye, AlertCircle } from "lucide-react";
import { ConsoleShell } from "@/app/components/console-shell";
import { useDashboardSession } from "@/app/components/dashboard-session";
import { getPublicWorkerUrl } from "@/lib/worker-url-client";
import { cn } from "@/lib/utils";
import { StreamPlayer } from "@/components/stream/stream-player";
import { SyncedReplayPlayer, type SyncedAngleReplay } from "@/components/stream/synced-replay-player";
import { FluxyChat } from "@/components/chat";
import { SkeletonCard } from "@/app/components/ui";
import dynamic from "next/dynamic";

const WORKER_URL = getPublicWorkerUrl();

interface LiveEvent {
  id: string; projectId: string; roomId: string; title: string;
  description: string | null; status: string; streamUrl: string | null;
  thumbnailUrl: string | null; category: string | null;
  startedAt: string | null; endedAt: string | null;
  peakViewers: number; totalViewers: number; totalMessages: number;
}

export default function StreamViewerPage() {
  const params = useParams();
  const eventId = params.eventId as string;
  const { adminJwt, memberJwt, hasHydrated } = useDashboardSession();
  const token = adminJwt.trim() || memberJwt.trim();

  const [event, setEvent] = useState<LiveEvent | null>(null);
  const [viewerCount, setViewerCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [watching, setWatching] = useState(false);
  const [showChat, setShowChat] = useState(true);
  const [replayHls, setReplayHls] = useState<string | null>(null);
  const [angleReplays, setAngleReplays] = useState<SyncedAngleReplay[]>([]);
  const [replayTimeline, setReplayTimeline] = useState<Array<{ id: string; username?: string; content: string; createdAt: string }>>([]);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (!token || !eventId) return;
    let cancelled = false;

    const load = async () => {
      try {
        const res = await fetch(`${WORKER_URL}/api/live/events/${eventId}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error("not_found");
        const data = await res.json();
        if (!cancelled) setEvent(data);
        if (!cancelled && (data.status === "ended" || data.status === "post_live")) {
          const replayRes = await fetch(`${WORKER_URL}/api/live/events/${eventId}/replay`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (replayRes.ok) {
            const bundle = await replayRes.json() as {
              replay?: { playbackHls?: string; thumbnailUrl?: string } | null;
              angleReplays?: Array<{
                angleId: string;
                label: string;
                sortOrder: number;
                offsetMs: number;
                replay?: { playbackHls?: string; thumbnailUrl?: string };
              }>;
              chatTimeline?: Array<{ id: string; username?: string; content: string; createdAt: string }>;
            };
            if (!cancelled) {
              const mappedAngles: SyncedAngleReplay[] = (bundle.angleReplays ?? [])
                .filter((a) => a.replay?.playbackHls)
                .map((a) => ({
                  angleId: a.angleId,
                  label: a.label,
                  sortOrder: a.sortOrder,
                  offsetMs: a.offsetMs ?? 0,
                  playbackHls: a.replay!.playbackHls!,
                  thumbnailUrl: a.replay?.thumbnailUrl,
                }));
              setAngleReplays(mappedAngles);
              setReplayHls(
                mappedAngles[0]?.playbackHls ??
                  bundle.replay?.playbackHls ??
                  null,
              );
              setReplayTimeline(bundle.chatTimeline ?? []);
            }
          }
        }
      } catch {
        if (!cancelled) setError("Stream not found");
      }
      if (!cancelled) setLoading(false);
    };

    const pollViewers = async () => {
      try {
        const res = await fetch(`${WORKER_URL}/api/live/events/${eventId}/viewer-count`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          if (!cancelled) setViewerCount(data.count ?? 0);
        }
      } catch { /* noop */ }
    };

    void load();
    void pollViewers();
    const interval = setInterval(pollViewers, 10000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [eventId, token, reloadTick]);

  const toggleWatching = async () => {
    if (!token || !eventId) return;
    setWatching(!watching);
    try {
      const endpoint = watching ? "leave" : "join";
      await fetch(`${WORKER_URL}/api/live/events/${eventId}/${endpoint}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
    } catch { /* noop */ }
  };

  if (!hasHydrated || (loading && token)) {
    return (
      <ConsoleShell>
        <div className="space-y-3 py-6" aria-busy="true">
          <SkeletonCard />
          <SkeletonCard />
        </div>
      </ConsoleShell>
    );
  }

  if (!token) {
    // Reached only after hydration when loading has settled, or via the guard below.
    return (
      <ConsoleShell>
        <div className="flex flex-col items-center gap-3 py-24">
          <p className="text-sm text-muted-foreground">Sign in to watch this stream.</p>
        </div>
      </ConsoleShell>
    );
  }

  if (error || !event) {
    return (
      <ConsoleShell>
        <div className="flex flex-col items-center gap-3 py-24" role="alert">
          <AlertCircle className="size-8 text-destructive" />
          <p className="text-sm text-muted-foreground">{error || "Stream not found"}</p>
          <button
            type="button"
            onClick={() => { setError(null); setLoading(true); setReloadTick((tick) => tick + 1); }}
            className="rounded-sm border border-border bg-card px-3 py-1.5 text-xs font-medium [@media(pointer:coarse)]:min-h-11"
          >
            Retry
          </button>
        </div>
      </ConsoleShell>
    );
  }

  const isLive = event.status === "live";
  const isReplay = !isLive && Boolean(replayHls || event.status === "ended" || event.status === "post_live");

  return (
    <ConsoleShell>
      <div className="flex h-full flex-col">
        {/* Stream header */}
        <div className="flex items-center justify-between border-b border-border px-4 py-2">
          <div className="flex items-center gap-3">
            {isLive && (
              <span className="inline-flex items-center gap-1.5 rounded-sm bg-destructive/10 px-2.5 py-0.5 text-[11px] font-semibold text-destructive">
                <span className="relative flex size-1.5" aria-hidden>
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-destructive/80" />
                  <span className="relative inline-flex size-1.5 rounded-full bg-destructive" />
                </span>
                LIVE
              </span>
            )}
            {isReplay && !isLive && (
              <span className="rounded-sm bg-muted px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
                REPLAY
              </span>
            )}
            <h1 className="text-sm font-medium text-foreground">{event.title || "Untitled stream"}</h1>
            {event.category && (
              <span className="text-[11px] text-muted-foreground">{event.category}</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {isLive && (
              <span className="inline-flex items-center gap-1 rounded-sm border border-border bg-card px-2.5 py-0.5 text-xs font-medium">
                <Eye className="size-3" />
                <span className="tabular-nums">{viewerCount}</span>
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowChat(!showChat)}
              aria-pressed={showChat}
              className="rounded-sm border border-border px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted lg:hidden [@media(pointer:coarse)]:min-h-11"
            >
              {showChat ? "Hide chat" : "Show chat"}
            </button>
          </div>
        </div>

        {/* Stream content */}
        <div className="flex flex-1 overflow-hidden">
          {/* Video player */}
          <div className={cn("flex-1", showChat ? "max-lg:hidden" : "")}>
            {replayHls ? (
              angleReplays.length > 0 ? (
                <SyncedReplayPlayer angles={angleReplays} poster={event.thumbnailUrl ?? undefined} />
              ) : (
                <div className="relative aspect-video bg-black">
                  <video className="h-full w-full" controls playsInline src={replayHls} poster={event.thumbnailUrl ?? undefined} />
                </div>
              )
            ) : (
              <StreamPlayer streamUrl={event.streamUrl} isLive={isLive} title={event.title} />
            )}
            {isReplay && !replayHls ? (
              <p className="mt-2 px-2 text-xs text-muted-foreground">
                Replay processing. Register an HTTPS HLS URL or reconcile Cloudflare recordings.
              </p>
            ) : null}
          </div>

          {/* Chat overlay panel */}
          <div className={cn(
            "w-full border-l border-border lg:w-96",
            !showChat && "max-lg:hidden",
          )}>
            <div className="flex h-full flex-col">
              <div className="flex items-center justify-between border-b border-border px-3 py-2">
                <span className="text-xs font-medium text-foreground">{isReplay ? "Replay chat" : "Stream chat"}</span>
                <span className="text-[10px] tabular-nums text-muted-foreground">
                  {isReplay ? replayTimeline.length : event.totalMessages} messages
                </span>
              </div>
              {isReplay && replayTimeline.length > 0 ? (
                <div className="flex-1 overflow-auto p-3 text-xs">
                  {replayTimeline.map((m) => (
                    <div key={m.id} className="mb-2">
                      <span className="font-medium">{m.username ?? "viewer"}</span>
                      <time dateTime={m.createdAt} className="tabular-nums text-muted-foreground"> · {new Date(m.createdAt).toLocaleTimeString()}</time>
                      <div>{m.content}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex-1 overflow-hidden">
                  <FluxyChat roomId={event.roomId} variant="onboarding" className="h-full" />
                </div>
              )}
              <div className="flex items-center gap-2 border-t border-border p-2">
                <button
                  type="button"
                  onClick={toggleWatching}
                  aria-pressed={watching}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-sm px-2.5 py-1 text-xs font-medium transition-colors [@media(pointer:coarse)]:min-h-11",
                    watching
                      ? "border border-border bg-card font-semibold text-foreground"
                      : "bg-muted text-muted-foreground hover:bg-muted/80",
                  )}
                >
                  <Eye className="size-3" />
                  {watching ? "Watching" : "Watch"}
                </button>
                {isLive && (
                  <a
                    href={`/stream/${event.id}/broadcast`}
                    className="ml-auto text-[10px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
                  >
                    Broadcaster view
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </ConsoleShell>
  );
}
