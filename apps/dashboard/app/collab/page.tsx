"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Pen, Plus, ExternalLink, MessageSquare } from "lucide-react";
import { ConsoleShell } from "../components/console-shell";
import { ConsolePageHeader } from "../components/console-page-header";
import { FluxyChatClient } from "@fluxy-chat/sdk";
import { useDashboardSession } from "../components/dashboard-session";
import { SkeletonCard } from "../components/ui";
import { getPublicWorkerUrl } from "@/lib/worker-url-client";
import { cn } from "@/lib/utils";

const WORKER_URL = getPublicWorkerUrl();

interface Room {
  id: string; name: string; createdAt: string; type: string;
}

export default function CollabPage() {
  const { adminJwt, memberJwt, hasHydrated } = useDashboardSession();
  const token = adminJwt.trim() || memberJwt.trim();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const client = React.useMemo(() => {
    if (!token) return null;
    return new FluxyChatClient({ baseUrl: WORKER_URL, userId: "console", token });
  }, [token]);

  const loadRooms = useCallback(async () => {
    if (!client) {
      setLoading(false);
      return;
    }
    setLoadError(null);
    try {
      const rooms = await client.listRooms();
      setRooms(
        rooms.map((r) => ({
          id: r.id,
          name: r.name ?? r.id,
          createdAt: r.created_at ?? new Date().toISOString(),
          type: r.type ?? "group",
        })),
      );
    } catch {
      setRooms([]);
      setLoadError("Failed to load rooms. Check your connection and try again.");
    }
    setLoading(false);
  }, [client]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- state initialised or synced from an external source after mount
  useEffect(() => { loadRooms(); }, [loadRooms]);

  return (
    <ConsoleShell>
      <ConsolePageHeader
        title="FluxyCollab"
        description="Collaborative workspace with whiteboard, notes, kanban, docs & comments on CRDT sync"
      />

      <div className="flex flex-1 flex-col gap-4 p-4 pt-2">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rooms.map((room) => (
            <Link
              key={room.id}
              href={`/collab/${room.id}`}
              className="group rounded-sm border border-border bg-card p-4 transition-colors hover:bg-muted/40"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-sm bg-muted text-foreground">
                  <Pen className="h-5 w-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="font-semibold text-sm truncate">{room.name || `Room #${room.id.slice(0, 8)}`}</h3>
                  <p className="text-xs text-muted-foreground">
                    <MessageSquare className="mr-0.5 inline h-3 w-3" />
                    {room.type || "group"}
                    <time dateTime={room.createdAt} className="ml-2 tabular-nums">{new Date(room.createdAt).toLocaleDateString()}</time>
                  </p>
                </div>
                <ExternalLink className="h-4 w-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
              </div>
            </Link>
          ))}
        </div>

        {!hasHydrated || loading ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </div>
        ) : null}

        {loadError && token && rooms.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 text-center" role="alert">
            <p className="max-w-sm text-sm text-destructive">{loadError}</p>
            <button
              type="button"
              onClick={() => void loadRooms()}
              className="rounded-sm bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 [@media(pointer:coarse)]:min-h-11"
            >
              Retry
            </button>
          </div>
        ) : null}

        {hasHydrated && !token ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
            <Pen className="h-12 w-12 text-muted-foreground" />
            <h2 className="text-lg font-semibold">Sign in to list workspaces</h2>
            <p className="max-w-sm text-sm text-muted-foreground">
              FluxyCollab attaches a whiteboard, notes, kanban, and comments to each room. Sign in with your project JWT, then pick a room below.
            </p>
            <Link href="/enter" className="inline-flex items-center rounded-sm bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 [@media(pointer:coarse)]:min-h-11">
              Connect session
            </Link>
          </div>
        ) : null}

        {hasHydrated && !loading && token && rooms.length === 0 && !loadError && (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
            <Pen className="h-12 w-12 text-muted-foreground" />
            <h2 className="text-lg font-semibold">No rooms in this project yet</h2>
            <p className="max-w-sm text-sm text-muted-foreground">
              Create or join a room first. Each room gets its own collab workspace (whiteboard, notes, kanban, comments) at{" "}
              <code className="text-xs">/collab/[roomId]</code>.
            </p>
            <Link href="/rooms" className="inline-flex items-center rounded-sm bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 [@media(pointer:coarse)]:min-h-11">
              Browse rooms
            </Link>
          </div>
        )}
      </div>
    </ConsoleShell>
  );
}
