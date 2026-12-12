"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Map, RefreshCw } from "lucide-react";
import { ConsoleShell } from "../components/console-shell";
import { ConsolePageHeader } from "../components/console-page-header";
import { ConsoleFeedback } from "../components/console-feedback";
import { Button, Input, Panel, Section, SkeletonCard } from "../components/ui";
import { Badge } from "~/components/ui/badge";
import { useDashboardSession } from "../components/dashboard-session";
import { formatDateTime } from "@/lib/format-datetime";
import { messageFromUnknown } from "@/lib/error-message";
import {
  fetchRoomCartography,
  rebuildRoomCartography,
  fetchCartographyRouting,
  type RoomCartographyMap,
  type CartographyRoutingSuggestion,
} from "@/lib/cartography-client";
import { RoomCartographyMap as CartographyCanvas } from "@/components/ui/room-cartography-map";

export default function CartographyPage() {
  const { adminJwt, hasHydrated } = useDashboardSession();
  const token = adminJwt.trim();

  const [roomId, setRoomId] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [map, setMap] = useState<RoomCartographyMap | null>(null);
  const [selectedClusterId, setSelectedClusterId] = useState<number | null>(null);
  const [routing, setRouting] = useState<CartographyRoutingSuggestion[]>([]);
  const [routingHot, setRoutingHot] = useState(false);

  const load = useCallback(
    async (rebuild = false) => {
      if (!token || !roomId.trim()) return;
      setLoading(true);
      setError(null);
      try {
        const result = rebuild
          ? await rebuildRoomCartography(token, roomId.trim())
          : await fetchRoomCartography(token, roomId.trim(), rebuild);
        if (!result.ok || !result.map) {
          setMap(null);
          setError(result.error === "insufficient_embeddings"
            ? `Need at least 5 embedded messages (found ${result.count ?? 0}). Enable semantic search + backfill embeddings.`
            : result.error || "Cartography not available for this room");
          return;
        }
        setMap(result.map);
        setSelectedClusterId(null);
        setNotice(rebuild ? "Cartography rebuilt" : null);
        try {
          const routeRes = await fetchCartographyRouting(token, roomId.trim());
          setRoutingHot(Boolean(routeRes.hot));
          setRouting(routeRes.suggestions ?? []);
        } catch {
          setRouting([]);
          setRoutingHot(false);
        }
      } catch (err) {
        setError(messageFromUnknown(err, "Failed to load cartography"));
      } finally {
        setLoading(false);
      }
    },
    [token, roomId],
  );

  useEffect(() => {
    if (!roomId.trim()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- state initialised or synced from an external source after mount
      setMap(null);
      return;
    }
    void load(false);
  }, [roomId, load]);

  const selectedCluster = useMemo(
    () => map?.clusters.find((c) => c.id === selectedClusterId) ?? null,
    [map, selectedClusterId],
  );

  const clusterMessages = useMemo(() => {
    if (!map || selectedClusterId == null) return [];
    return map.points.filter((p) => p.clusterId === selectedClusterId);
  }, [map, selectedClusterId]);

  return (
    <ConsoleShell>
      <ConsolePageHeader
        title="Chat cartography"
        description="Zoom-out thematic clusters from message embeddings. Batch-built map, not live layout per keystroke."
        icon={Map}
      />

      <ConsoleFeedback error={error} notice={notice} />

      <Section title="Room map" description="Requires semantic embeddings on at least 5 messages in the room.">
        <Panel className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <label htmlFor="cartography-room-id" className="min-w-[240px] flex-1 space-y-1 text-sm">
              <span className="text-muted-foreground">Room ID</span>
              <Input id="cartography-room-id" value={roomId} onChange={(e) => setRoomId(e.target.value)} placeholder="room uuid" />
            </label>
            <Button
              variant="outline"
              className="[@media(pointer:coarse)]:min-h-11"
              aria-describedby={!roomId.trim() ? "cartography-room-hint" : undefined}
              onClick={async () => {
                setBusy(true);
                await load(true);
                setBusy(false);
              }}
              disabled={busy || !roomId.trim() || !token}
            >
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
              Rebuild
            </Button>
          </div>
          {hasHydrated && !token ? (
            <p className="text-xs text-muted-foreground">Admin JWT required to build a map.</p>
          ) : null}
          {!roomId.trim() ? (
            <p id="cartography-room-hint" className="text-xs text-muted-foreground">Enter a room id to rebuild.</p>
          ) : null}

          {!hasHydrated || loading ? (
            <div aria-busy="true">
              <SkeletonCard />
            </div>
          ) : map ? (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums text-muted-foreground">
                <Badge variant="secondary">{map.messageCount} messages</Badge>
                <Badge variant="secondary">{map.clusterCount} clusters</Badge>
                <span>Built <time dateTime={map.builtAt}>{formatDateTime(map.builtAt)}</time></span>
              </div>
              <CartographyCanvas
                clusters={map.clusters}
                points={map.points}
                selectedClusterId={selectedClusterId}
                onSelectCluster={setSelectedClusterId}
              />
              <p className="text-xs text-muted-foreground">
                Click a cluster blob to drill down. MVP shows zoom-out blobs only; continuous zoom is V1.
              </p>
            </>
          ) : error ? (
            <div role="alert">
              <Button variant="outline" size="sm" className="[@media(pointer:coarse)]:min-h-11" onClick={() => void load(false)}>
                Retry
              </Button>
            </div>
          ) : null}
        </Panel>
      </Section>

      {routingHot && routing.length > 0 ? (
        <Section
          title="Proactive routing"
          description="Hot thematic clusters suggest handoff agents or digests."
        >
          <Panel className="space-y-3">
            {routing.map((s) => (
              <div
                key={s.clusterId}
                className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-3 last:border-0 last:pb-0"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">{s.label}</Badge>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {s.messageCount} msgs · {Math.round(s.share * 100)}%
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground">{s.reason}</p>
                  {s.sampleSnippet ? (
                    <p className="truncate text-xs text-muted-foreground">{s.sampleSnippet}</p>
                  ) : null}
                </div>
                <div className="text-right text-xs">
                  <Badge variant="outline">
                    {s.suggestedAction === "handoff_agent" ? "Handoff agent" : "Digest"}
                  </Badge>
                  {s.suggestedAgentUserId ? (
                    <p className="mt-1 font-mono text-muted-foreground">{s.suggestedAgentUserId}</p>
                  ) : null}
                  {s.suggestedSkills.length > 0 ? (
                    <p className="mt-1 text-muted-foreground">skills: {s.suggestedSkills.join(", ")}</p>
                  ) : null}
                </div>
              </div>
            ))}
          </Panel>
        </Section>
      ) : null}

      {selectedCluster ? (
        <Section title={`Cluster: ${selectedCluster.label}`} description={selectedCluster.sampleSnippet}>
          <Panel>
            <ul className="divide-y divide-border text-sm">
              {clusterMessages.map((point) => (
                <li key={point.messageId} className="py-2">
                  <div className="text-xs tabular-nums text-muted-foreground">
                    #{point.messageId} · {point.userId} · <time dateTime={point.createdAt}>{formatDateTime(point.createdAt)}</time>
                  </div>
                  <div>{point.preview}</div>
                </li>
              ))}
            </ul>
          </Panel>
        </Section>
      ) : null}
    </ConsoleShell>
  );
}
