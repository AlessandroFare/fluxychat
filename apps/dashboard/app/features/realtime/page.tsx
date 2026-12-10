"use client";

import React from "react";
import Link from "next/link";
import { ConsoleShell } from "../../components/console-shell";
import { ConsolePageHeader } from "../../components/console-page-header";
import styles from "../../landing/landing-c.module.css";
import { cn } from "@/lib/utils";
import { useShowcaseSession } from "@/components/showcase/use-showcase-session";
import { InAppChatShowcase } from "@/components/showcase/in-app-chat-showcase";
import { LiveStreamingShowcase } from "@/components/showcase/live-streaming-showcase";
import { PushNotificationsShowcase } from "@/components/showcase/push-notifications-showcase";
import { RealTimeLocationShowcase } from "@/components/showcase/real-time-location-showcase";
import { AiTransportShowcase, VoiceInterfaceShowcase } from "@/components/showcase/ai-voice-showcase";
import { VerticalRealtimeShowcase } from "@/components/showcase/vertical-realtime-showcases";
import {
  REALTIME_FEATURES,
  type RealtimeFeatureId,
} from "@/components/showcase/realtime-feature-content";

const TABS = REALTIME_FEATURES.map(({ id, label }) => ({ id, label }));

/**
 * Realtime feature showcase — every selected preview runs real SDK calls
 * against the authenticated Worker demo room. Inactive tabs stay unmounted
 * so the page only opens connections for the feature being exercised.
 */
export default function RealtimeFeaturesPage() {
  const [tab, setTab] = React.useState<RealtimeFeatureId>("chat");
  const session = useShowcaseSession();

  return (
    <ConsoleShell>
      <div className={styles.featuresRealtimePage}>
      <ConsolePageHeader
        title="Realtime features"
        description="Live SDK demos for chat, streaming, location, collab, game, IoT, fleet, spatial, and omnichannel against your Worker demo room or guest session."
      />

      <dl className={styles.featuresEvidence}>
        <div className={styles.featuresEvidenceRow}>
          <dt>Presence</dt>
          <dd>
            Presence counts update on the same room WebSocket, with no separate pub/sub service.
            Rooms, presence, threads, and reactions ride one Durable Object.
          </dd>
        </div>
        <div className={styles.featuresEvidenceRow}>
          <dt>Seq resume</dt>
          <dd>
            On reconnect the client sends lastSeq and the server replays room_message_events with
            seq greater than lastSeq.
          </dd>
        </div>
        <div className={styles.featuresEvidenceRow}>
          <dt>Offset replay</dt>
          <dd>
            Durable AI sessions use offset-based event replay. Sessions survive disconnect and
            device switch; the offset is the contract, not ephemeral UI state.
          </dd>
        </div>
      </dl>
      <p className={styles.featuresEvidenceNote}>
        Reconnect and history: the room socket reconnects and REST history merges.
        Refresh-during-stream is not a published E2E guarantee.
      </p>

      <p className="mt-5 text-sm text-muted-foreground">
        Same SDK as production. No sign-up needed for the guest demo room; the seeded stream UI is
        in Labs.
      </p>
      <div className={styles.featuresDemoRow}>
        <Link href="/demo" className={`${styles.btn} ${styles.btnPrimary}`}>
          Open the playground
        </Link>
        <Link href="/stream/demo" className={styles.textLink}>
          Stream studio
        </Link>
      </div>

      <div
        role="tablist"
        aria-label="Realtime feature demos"
        className="mt-6 flex gap-1 overflow-x-auto border-b border-border"
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          const current = TABS.findIndex((item) => item.id === tab);
          const direction = event.key === "ArrowRight" ? 1 : -1;
          const next = TABS[(current + direction + TABS.length) % TABS.length];
          setTab(next.id);
          requestAnimationFrame(() => document.getElementById(`realtime-tab-${next.id}`)?.focus());
        }}
      >
        {TABS.map((item) => (
          <button
            id={`realtime-tab-${item.id}`}
            key={item.id}
            role="tab"
            type="button"
            aria-controls="realtime-feature-panel"
            aria-selected={tab === item.id}
            tabIndex={tab === item.id ? 0 : -1}
            onClick={() => setTab(item.id)}
            className={cn(
              "-mb-px min-h-11 whitespace-nowrap border-b-2 px-4 py-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-text)] focus-visible:ring-offset-2",
              tab === item.id
                ? "border-[var(--fluxy-cta-color)] text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div
        id="realtime-feature-panel"
        className="mt-8 min-w-0 overflow-x-hidden"
        role="tabpanel"
        aria-labelledby={`realtime-tab-${tab}`}
      >
        {tab === "chat" ? <InAppChatShowcase session={session} /> : null}
        {tab === "streaming" ? <LiveStreamingShowcase session={session} /> : null}
        {tab === "location" ? <RealTimeLocationShowcase session={session} /> : null}
        {tab === "push" ? <PushNotificationsShowcase session={session} /> : null}
        {tab === "ai-transport" ? <AiTransportShowcase session={session} /> : null}
        {tab === "voice" ? <VoiceInterfaceShowcase session={session} /> : null}
        {tab === "collab" ? <VerticalRealtimeShowcase featureId="collab" session={session} /> : null}
        {tab === "fluxy-stream" ? <VerticalRealtimeShowcase featureId="fluxy-stream" session={session} /> : null}
        {tab === "game" ? <VerticalRealtimeShowcase featureId="game" session={session} /> : null}
        {tab === "iot" ? <VerticalRealtimeShowcase featureId="iot" session={session} /> : null}
        {tab === "fleet" ? <VerticalRealtimeShowcase featureId="fleet" session={session} /> : null}
        {tab === "spatial" ? <VerticalRealtimeShowcase featureId="spatial" session={session} /> : null}
        {tab === "edu-live" ? <VerticalRealtimeShowcase featureId="edu-live" session={session} /> : null}
        {tab === "omnichannel" ? <VerticalRealtimeShowcase featureId="omnichannel" session={session} /> : null}
      </div>
      </div>
    </ConsoleShell>
  );
}
