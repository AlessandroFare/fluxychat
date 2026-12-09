"use client";

// Playground layout: missions/sandbox (left on desktop), the live room (center),
// and one contextual inspector at a time (doc / events / code) on the right.
// Wire events come from the mission engine's onAnyEvent feed — this workbench
// no longer opens a second readonly socket.

import { useEffect, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { YjsProvider } from "@/components/collab/yjs-provider";
import CollabDocument from "@/components/collab/collab-document";
import { getPublicWorkerUrl } from "@/lib/worker-url-client";
import { DemoMissionProvider, useDemoMissions } from "./mission-engine";
import { MissionPanel } from "./mission-panel";
import { DemoEventInspector } from "./demo-event-inspector";
import type { MissionId } from "./missions";

const NPX = "npx @fluxy-chat/create-fluxy-chat@latest my-bot";
const REPO = "https://github.com/AlessandroFare/fluxychat";
const DEPLOY =
  "https://deploy.workers.cloudflare.com/?url=https://github.com/AlessandroFare/fluxychat/tree/main/apps/worker";

type SideTab = "doc" | "events" | "code";

interface DemoWorkbenchProps {
  roomId: string;
  userId: string;
  token: string;
  workerUrl?: string;
  expiresInSec?: number;
  readOnly?: boolean;
  initialMissionId?: MissionId | null;
  children: ReactNode;
}

export function DemoWorkbench(props: DemoWorkbenchProps) {
  return (
    <DemoMissionProvider
      roomId={props.roomId}
      readOnly={props.readOnly ?? false}
      initialMissionId={props.initialMissionId ?? null}
    >
      <DemoWorkbenchInner {...props} />
    </DemoMissionProvider>
  );
}

function DemoWorkbenchInner({
  roomId,
  userId,
  token,
  workerUrl,
  expiresInSec,
  readOnly = false,
  initialMissionId = null,
  children,
}: DemoWorkbenchProps) {
  const missions = useDemoMissions();
  const [tab, setTab] = useState<SideTab>(initialMissionId === "code" ? "code" : "doc");
  const [copied, setCopied] = useState(false);
  const [copiedNpx, setCopiedNpx] = useState(false);
  const snippet = `import { FluxyRealtimeProvider, useChat } from "@fluxy-chat/react";

<FluxyRealtimeProvider workerUrl="${workerUrl ?? getPublicWorkerUrl()}" publishableKey="pk_...">
  <Chat />
</FluxyRealtimeProvider>

function Chat() {
  const { messages, sendMessage } = useChat({ roomId: "${roomId}" });
}`;

  // In guided mode a relevant wire event (tool call, approval, presence,
  // replay) opens the inspector on its own; in free explore it never does.
  const relevantWireCount = missions?.relevantWireCount ?? 0;
  const guided = missions?.mode !== "free";
  useEffect(() => {
    if (guided && relevantWireCount > 0) setTab("events");
  }, [guided, relevantWireCount]);

  function copySnippet() {
    void navigator.clipboard.writeText(snippet);
    missions?.dispatch({ type: "snippet_copied" });
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function copyNpx() {
    void navigator.clipboard.writeText(NPX);
    setCopiedNpx(true);
    setTimeout(() => setCopiedNpx(false), 2000);
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        Guest playground. Rate-limited. Session expires after{" "}
        {Math.max(1, Math.round((expiresInSec ?? 3600) / 60))} minutes. Simulated elements are
        labeled SCENE; everything else on this page talks to the live room.
      </p>

      <div className="grid gap-4 lg:grid-cols-[15rem_minmax(0,1fr)_19rem]">
        <div className="order-2 min-w-0 lg:order-1">
          <MissionPanel roomId={roomId} />
        </div>
        <div className="order-1 min-w-0 lg:order-2">{children}</div>
        <aside className="order-3 self-start space-y-3 rounded-xl border border-border p-3">
          <div className="flex gap-1 text-xs" role="tablist" aria-label="Playground panels">
            {(
              [
                ["doc", "Yjs doc"],
                ["events", "Events"],
                ["code", "useChat"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                className={`rounded-md px-2 py-1 ${tab === id ? "bg-muted font-medium" : "text-muted-foreground"}`}
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "doc" ? (
            readOnly ? (
              <p className="rounded-md border border-dashed border-border p-3 text-[11px] text-muted-foreground">
                <span className="font-medium text-foreground">SCENA.</span> The shared doc is
                part of the live room, so it stays off in read-only sessions. The presence/doc
                mission can still be completed with the simulated companions or a second device.
              </p>
            ) : (
              <div
                className="h-64 overflow-hidden rounded-md border border-border"
                onInput={() => missions?.dispatch({ type: "doc_edited" })}
              >
                <YjsProvider roomId={roomId} userId={userId} token={token} userName="You">
                  <CollabDocument />
                </YjsProvider>
                <p className="p-2 text-[10px] text-muted-foreground">
                  FluxyBot (demo) shares this Yjs doc. A live agent cursor only appears if the
                  agent is actually writing.
                </p>
              </div>
            )
          ) : null}

          {tab === "events" ? <DemoEventInspector /> : null}

          {tab === "code" ? (
            <div className="space-y-2">
              <pre className="max-h-48 overflow-auto rounded-md bg-[#0d1117] p-2 font-mono text-[10px] text-[#e6edf3]">
                {snippet}
              </pre>
              <button
                type="button"
                className="inline-flex items-center gap-1 text-xs"
                onClick={copySnippet}
              >
                {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                Copy
              </button>
              <p className="font-mono text-[11px] text-muted-foreground">{NPX}</p>
            </div>
          ) : null}
        </aside>
      </div>

      <div className="flex flex-wrap gap-2 text-sm">
        <button
          type="button"
          className="rounded-lg border border-border px-3 py-2"
          onClick={copyNpx}
        >
          {copiedNpx ? "Copied" : "Copy npx"}
        </button>
        <a
          href={DEPLOY}
          className="rounded-lg border border-border px-3 py-2"
          target="_blank"
          rel="noreferrer"
        >
          Deploy to Cloudflare
        </a>
        <a href={REPO} className="rounded-lg border border-border px-3 py-2" target="_blank" rel="noreferrer">
          Fork on GitHub
        </a>
      </div>
    </div>
  );
}
