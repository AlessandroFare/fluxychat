"use client";

// Human-readable view of the room's wire events, fed by the mission engine
// (which receives them from useChat's onAnyEvent inside FluxyChat). Replaces
// the old second readonly socket: one connection, plain words, redacted
// details only when expanded.

import { useDemoScene } from "@/components/chat/demo-scene-context";
import { useDemoMissions } from "./mission-engine";

export function DemoEventInspector() {
  const missions = useDemoMissions();
  const scene = useDemoScene();
  const events = missions?.wireEvents ?? [];
  const pingMs = scene?.pingMs ?? null;

  return (
    <div className="space-y-2" aria-label="Demo event inspector">
      <p className="font-mono text-[11px] text-muted-foreground">
        {events.length > 0 ? `${events.length} events` : "waiting for events"}
        {pingMs != null ? ` · ping ${pingMs}ms` : ""}
      </p>
      {events.length === 0 ? (
        <p className="rounded-md border border-border p-3 text-[11px] text-muted-foreground">
          No wire events yet. Send a message, ask the agent, or disconnect and replay — activity
          shows up here in plain words.
        </p>
      ) : (
        <ul className="h-64 space-y-1.5 overflow-auto rounded-md border border-border bg-muted/40 p-2">
          {events.map((event) => (
            <li key={event.id} className="rounded border border-border/70 bg-background/80 px-2 py-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-[11px] font-medium text-foreground">{event.summary.label}</p>
                <time
                  className="shrink-0 font-mono text-[10px] text-muted-foreground"
                  dateTime={event.at}
                >
                  {new Date(event.at).toLocaleTimeString(undefined, {
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                  })}
                </time>
              </div>
              <p className="font-mono text-[10px] text-muted-foreground">{event.summary.detail}</p>
              <details>
                <summary className="cursor-pointer text-[10px] text-muted-foreground hover:text-foreground">
                  Details (redacted)
                </summary>
                <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-all rounded bg-muted/60 p-1.5 font-mono text-[10px] text-foreground">
                  {JSON.stringify(event.raw, null, 2)}
                </pre>
              </details>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[10px] text-muted-foreground">
        Live events from the socket of this room, summarized. Tokens and headers are never shown.
      </p>
    </div>
  );
}
