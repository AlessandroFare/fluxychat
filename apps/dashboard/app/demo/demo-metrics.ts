// Minimal first-party demo metrics. Privacy contract (mirrors the worker
// allowlist in demo-session.js): payloads carry only ids, enums and
// buckets. Never message content, free text, tokens, or a user identifier.
// Sending is fire-and-forget: local counters always record, the POST to
// the worker may fail or be absent and nobody waits on it.

export type DemoMetricEvent =
  | { event: "mission_complete"; missionId: string }
  | { event: "first_decision_ms"; bucket: string }
  | { event: "replay_done"; restored: number; durationSec: number }
  | { event: "snippet_copied" }
  | { event: "cta_click"; cta: "signup" | "npx" | "deploy" | "fork" | "create_room" }
  | { event: "scenario_selected"; scenarioId: string };

export const DEMO_METRICS_STORAGE_KEY = "fluxychat.demo.metrics.v1";

interface DemoMetricsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function safeLocalStorage(): DemoMetricsStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Sanitized copy with exactly the allowlisted fields for the event. */
export function buildDemoMetricPayload(event: DemoMetricEvent): Record<string, unknown> {
  switch (event.event) {
    case "mission_complete":
      return { event: event.event, missionId: event.missionId };
    case "first_decision_ms":
      return { event: event.event, bucket: event.bucket };
    case "replay_done":
      return { event: event.event, restored: event.restored, durationSec: event.durationSec };
    case "snippet_copied":
      return { event: event.event };
    case "cta_click":
      return { event: event.event, cta: event.cta };
    case "scenario_selected":
      return { event: event.event, scenarioId: event.scenarioId };
  }
}

function counterKey(payload: Record<string, unknown>): string {
  const parts = [String(payload.event)];
  for (const field of ["missionId", "bucket", "cta", "scenarioId"] as const) {
    if (typeof payload[field] === "string") parts.push(`${field}:${payload[field]}`);
  }
  return parts.join(":");
}

/** Increment the local (browser-only) counter. Returns the new counts map. */
export function recordLocalDemoMetric(
  event: DemoMetricEvent,
  storage?: DemoMetricsStorage | null,
): Record<string, number> {
  const store = storage === undefined ? safeLocalStorage() : storage;
  let counts: Record<string, number> = {};
  try {
    const raw = store?.getItem(DEMO_METRICS_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      counts = parsed as Record<string, number>;
    }
  } catch {
    counts = {};
  }
  const payload = buildDemoMetricPayload(event);
  const key = counterKey(payload);
  counts[key] = (typeof counts[key] === "number" ? counts[key] : 0) + 1;
  try {
    store?.setItem(DEMO_METRICS_STORAGE_KEY, JSON.stringify(counts));
  } catch {
    // Storage unavailable: the counter is best-effort only.
  }
  return counts;
}

interface SendDemoMetricDeps {
  fetchFn?: typeof fetch;
  storage?: DemoMetricsStorage | null;
}

/**
 * Record locally, then fire-and-forget POST to `${workerUrl}/demo/events`.
 * Never throws and never blocks the UI: when the endpoint is off, absent,
 * or unreachable, the local counter is the record and that is enough.
 */
export function sendDemoMetric(
  workerUrl: string | undefined | null,
  event: DemoMetricEvent,
  deps: SendDemoMetricDeps = {},
): void {
  try {
    recordLocalDemoMetric(event, deps.storage);
  } catch {
    // Local counting must never break the demo either.
  }
  if (!workerUrl) return;
  const fetchFn = deps.fetchFn ?? (typeof fetch === "function" ? fetch : null);
  if (!fetchFn) return;
  try {
    void fetchFn(`${workerUrl.replace(/\/$/, "")}/demo/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildDemoMetricPayload(event)),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Fire-and-forget: synchronous fetch failures degrade silently too.
  }
}
