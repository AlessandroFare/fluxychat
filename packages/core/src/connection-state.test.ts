import { describe, expect, it } from "vitest";
import {
  buildFluxyConnectionState,
  getConnectionStatusLabel,
  isDegradedConnectionStatus,
  normalizeConnectionStateStatus,
} from "./connection-state";

describe("buildFluxyConnectionState", () => {
  it("sets nextRetryAt when reconnecting with delay", () => {
    const state = buildFluxyConnectionState({
      status: "reconnecting",
      retryAttempt: 2,
      reconnectDelayMs: 3000,
      nowMs: 1_000_000,
    });
    expect(state.nextRetryAt).toBe(new Date(1_003_000).toISOString());
    expect(state.transport).toBe("websocket");
  });

  it("clears nextRetryAt when connected", () => {
    const state = buildFluxyConnectionState({
      status: "connected",
      retryAttempt: 0,
    });
    expect(state.nextRetryAt).toBeNull();
  });

  it("maps sse and polling transports (legacy → degraded-http)", () => {
    expect(buildFluxyConnectionState({ status: "sse" }).status).toBe("degraded-http");
    expect(buildFluxyConnectionState({ status: "sse" }).transport).toBe("sse");
    expect(buildFluxyConnectionState({ status: "polling" }).status).toBe("degraded-http");
    expect(buildFluxyConnectionState({ status: "polling" }).transport).toBe("polling");
  });

  it("degraded-http with explicit transport", () => {
    const state = buildFluxyConnectionState({
      status: "degraded-http",
      transport: "sse",
    });
    expect(state.transport).toBe("sse");
    expect(state.status).toBe("degraded-http");
  });

  it("normalizes legacy statuses and detects degraded", () => {
    expect(normalizeConnectionStateStatus("polling")).toBe("degraded-http");
    expect(isDegradedConnectionStatus("sse")).toBe(true);
    expect(isDegradedConnectionStatus("connected")).toBe(false);
  });

  it("labels statuses for UI copy", () => {
    expect(getConnectionStatusLabel("connected")).toBe("Connected");
    expect(getConnectionStatusLabel("reconnecting", { nextRetryAt: new Date(1_003_000).toISOString(), nowMs: 1_000_000 })).toBe("Reconnecting in 3s…");
    expect(getConnectionStatusLabel("blocked")).toBe("Connection blocked");
    expect(getConnectionStatusLabel("polling", { includeTransport: true })).toBe("Degraded — live via polling");
  });
});
