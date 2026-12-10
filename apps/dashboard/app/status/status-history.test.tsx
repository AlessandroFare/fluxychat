import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { WorkerStatusPayload } from "@/lib/worker-status";
import { StatusHistorySection } from "./status-history";

function makeSummary(overrides: Partial<WorkerStatusPayload> = {}): WorkerStatusPayload {
  return {
    ok: true,
    status: "up",
    current: { status: "up", ts: "2026-12-10T12:00:00.000Z", ageMs: 0 },
    uptimePercent: 100,
    windowDays: 90,
    windowStart: "2026-09-12T00:00:00.000Z",
    generatedAt: "2026-12-10T12:00:00.000Z",
    intervalMinutes: 5,
    counts: { up: 4, degraded: 0, down: 0, total: 4 },
    coverage: {
      presentSamples: 4,
      expectedSamples: 5,
      expectedWindowSamples: 25920,
      missingSamples: 1,
      coveragePercent: 80,
      dataFrom: "2026-12-10T11:40:00.000Z",
      partialWindow: true,
    },
    latency: { avgMs: null, samplesWithLatency: 0 },
    latestVersion: "0.2.0",
    days: [
      {
        date: "2026-12-09",
        status: "no-data",
        uptimePercent: null,
        samples: 0,
        expectedSamples: 0,
        up: 0,
        degraded: 0,
        down: 0,
      },
      {
        date: "2026-12-10",
        status: "up",
        uptimePercent: 100,
        samples: 4,
        expectedSamples: 5,
        up: 4,
        degraded: 0,
        down: 0,
      },
    ],
    incidents: [],
    dataAvailable: true,
    ...overrides,
  };
}

afterEach(() => cleanup());

describe("StatusHistorySection", () => {
  it("renders the up state with uptime, coverage and day bars", () => {
    render(<StatusHistorySection summary={makeSummary()} />);
    expect(screen.getByTestId("status-uptime")).toHaveTextContent("100% uptime");
    expect(screen.getByTestId("status-coverage")).toHaveTextContent("4 of 5 expected samples");
    expect(screen.getByTestId("status-coverage")).toHaveTextContent("Partial window");
    const days = screen.getAllByTestId("status-day");
    expect(days[days.length - 1]).toHaveAttribute("data-status", "up");
    expect(days[0]).toHaveAttribute("data-status", "no-data");
  });

  it("renders the degraded state and its recorded run", () => {
    render(
      <StatusHistorySection
        summary={makeSummary({
          status: "degraded",
          current: { status: "degraded", ts: "2026-12-10T12:00:00.000Z", ageMs: 0 },
          uptimePercent: 50,
          counts: { up: 2, degraded: 2, down: 0, total: 4 },
          incidents: [
            {
              status: "degraded",
              startedAt: "2026-12-10T11:50:00.000Z",
              endedAt: "2026-12-10T12:00:00.000Z",
              samples: 2,
              ongoing: true,
            },
          ],
        })}
      />,
    );
    expect(screen.getByTestId("status-uptime")).toHaveTextContent("50% uptime");
    expect(screen.getAllByText(/degraded/).length).toBeGreaterThan(0);
    expect(screen.getByText(/ongoing at last sample/)).toBeInTheDocument();
  });

  it("renders the down state", () => {
    render(
      <StatusHistorySection
        summary={makeSummary({
          status: "down",
          uptimePercent: 0,
          counts: { up: 0, degraded: 0, down: 4, total: 4 },
          incidents: [
            {
              status: "down",
              startedAt: "2026-12-10T11:40:00.000Z",
              endedAt: "2026-12-10T12:00:00.000Z",
              samples: 4,
              ongoing: true,
            },
          ],
        })}
      />,
    );
    expect(screen.getByTestId("status-uptime")).toHaveTextContent("0% uptime");
    expect(screen.getAllByText(/down/).length).toBeGreaterThan(0);
    expect(screen.queryByTestId("status-history-empty")).not.toBeInTheDocument();
  });

  it("renders the empty state when no data was fetched", () => {
    render(<StatusHistorySection summary={null} error="Worker status HTTP 429" />);
    expect(screen.getByTestId("status-history-empty")).toHaveTextContent("No snapshots yet");
    expect(screen.getByTestId("status-history-empty")).toHaveTextContent("429");
    expect(screen.queryByTestId("status-uptime")).not.toBeInTheDocument();
  });

  it("renders the empty state when the payload has zero samples", () => {
    render(
      <StatusHistorySection
        summary={makeSummary({
          status: "unknown",
          uptimePercent: null,
          counts: { up: 0, degraded: 0, down: 0, total: 0 },
        })}
      />,
    );
    expect(screen.getByTestId("status-history-empty")).toBeInTheDocument();
  });
});
