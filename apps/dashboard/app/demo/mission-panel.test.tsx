import "@testing-library/jest-dom/vitest";
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDemoScene } from "@/components/chat/demo-scene-context";
import { DemoMissionProvider } from "./mission-engine";
import { MissionPanel } from "./mission-panel";
import { ScenarioRail } from "./scenario-rail";
import { SessionCountdown } from "./session-countdown";
import { DEMO_METRICS_STORAGE_KEY } from "./demo-metrics";
import type { ScenarioId } from "./missions";

function renderPanel(
  readOnly = false,
  opts: { workerUrl?: string; scenarioId?: ScenarioId | null } = {},
) {
  return render(
    <DemoMissionProvider roomId="test-room" readOnly={readOnly} workerUrl={opts.workerUrl}>
      <MissionPanel roomId="test-room" scenarioId={opts.scenarioId ?? null} />
    </DemoMissionProvider>,
  );
}

/** Exercises the same bridges FluxyChat uses: ToolApprovalPanel pending
 * signal + live decision. */
function BridgeProbe() {
  const scene = useDemoScene();
  return (
    <div>
      <button type="button" onClick={() => scene?.setLiveApprovalPending?.(true)}>
        probe pending on
      </button>
      <button type="button" onClick={() => scene?.setLiveApprovalPending?.(false)}>
        probe pending off
      </button>
      <button type="button" onClick={() => scene?.setDecision?.("approved")}>
        probe live decide
      </button>
      <button
        type="button"
        onClick={() => scene?.recordSend?.(true)}
      >
        probe agent sent
      </button>
    </div>
  );
}

function renderPanelWithProbe() {
  return render(
    <DemoMissionProvider roomId="test-room">
      <MissionPanel roomId="test-room" />
      <BridgeProbe />
    </DemoMissionProvider>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("MissionPanel", () => {
  it("renders the six-mission stepper with a 0/6 counter", () => {
    renderPanel();
    expect(screen.getByText("Missions 0/6")).toBeInTheDocument();
    expect(screen.getByText(/Say hello to the room/)).toBeInTheDocument();
    expect(screen.getByText(/Approve or reject/)).toBeInTheDocument();
    expect(screen.getByText(/Fall over and get back up/)).toBeInTheDocument();
    expect(screen.getByText(/Look under the hood/)).toBeInTheDocument();
  });

  it("guided mode shows the current hint; free explore hides it", () => {
    renderPanel();
    expect(screen.getByText(/Send any message in the composer/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Free explore" }));
    expect(screen.queryByText(/Send any message in the composer/)).toBeNull();
    // Missions stay listed in free mode.
    expect(screen.getByText(/Say hello to the room/)).toBeInTheDocument();
  });

  it("simulated companions are local SCENE chips that complete presence-doc", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /Simulated companions: off/ }));
    expect(screen.getByText(/Maya · ops · SCENA/)).toBeInTheDocument();
    expect(screen.getByText(/Jules · docs · SCENA/)).toBeInTheDocument();
    expect(screen.getByText("Missions 1/6")).toBeInTheDocument();
    expect(screen.getByText(/Typical|Simulated companions shown/)).toBeInTheDocument();
    expect(screen.getByText(/local scene chips only/i)).toBeInTheDocument();
  });

  it("read-only scene disables backend actions but keeps missions", () => {
    renderPanel(true);
    expect(screen.getByText(/SCENA: read-only session/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Disconnect, then replay/ })).toBeDisabled();
    expect(screen.getByText(/Say hello to the room/)).toBeInTheDocument();
  });

  it("shows the SCENE fallback card after the timeout when no live pending arrives", () => {
    vi.useFakeTimers();
    renderPanel();
    expect(screen.queryByTestId("scene-approval-card")).toBeNull();
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.getByTestId("scene-approval-card")).toBeInTheDocument();
  });

  it("a real pending approval suppresses the SCENE card even after the timeout", () => {
    vi.useFakeTimers();
    renderPanelWithProbe();
    fireEvent.click(screen.getByRole("button", { name: "probe pending on" }));
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.queryByTestId("scene-approval-card")).toBeNull();
    // Clearing the pending signal (no decision) restores the fallback.
    fireEvent.click(screen.getByRole("button", { name: "probe pending off" }));
    expect(screen.getByTestId("scene-approval-card")).toBeInTheDocument();
  });

  it("a live decision suppresses the SCENE card and completes approve with live evidence", () => {
    vi.useFakeTimers();
    renderPanelWithProbe();
    fireEvent.click(screen.getByRole("button", { name: "probe live decide" }));
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.queryByTestId("scene-approval-card")).toBeNull();
    expect(screen.getByText("Missions 1/6")).toBeInTheDocument();
    expect(screen.getByText(/Live approval decision/)).toBeInTheDocument();
  });

  it("persists progress and restores it on remount", () => {
    const first = renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /Simulated companions: off/ }));
    first.unmount();
    renderPanel();
    expect(screen.getByText("Missions 1/6")).toBeInTheDocument();
  });

  it("session refresh (remount with a fresh provider) keeps completed missions", () => {
    const first = renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /Simulated companions: off/ }));
    expect(screen.getByText("Missions 1/6")).toBeInTheDocument();
    // Extend session swaps the token; the provider remounts against the
    // same persisted room progress.
    first.unmount();
    renderPanel();
    expect(screen.getByText("Missions 1/6")).toBeInTheDocument();
    expect(screen.getByText(/Simulated companions shown/)).toBeInTheDocument();
  });

  it("shows the support spotlight once approve is the current mission", () => {
    const view = render(
      <DemoMissionProvider roomId="test-room">
        <MissionPanel roomId="test-room" scenarioId="support" />
        <BridgeProbe />
      </DemoMissionProvider>,
    );
    void view;
    fireEvent.click(screen.getByRole("button", { name: "probe agent sent" }));
    expect(screen.getByTestId("scenario-spotlight")).toBeInTheDocument();
    expect(screen.getByTestId("scenario-spotlight")).toHaveTextContent(/Refund order #1042/);
  });

  it("beacons mission_complete fire-and-forget and records the local counter", async () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchFn);
    try {
      renderPanel(false, { workerUrl: "https://worker.example" });
      fireEvent.click(screen.getByRole("button", { name: /Simulated companions: off/ }));
      expect(fetchFn).toHaveBeenCalledTimes(1);
      const [url, init] = (fetchFn.mock.calls as unknown as [string, RequestInit][])[0];
      expect(url).toBe("https://worker.example/demo/events");
      expect(JSON.parse(String(init.body))).toEqual({
        event: "mission_complete",
        missionId: "presence-doc",
      });
      await Promise.resolve();
      expect(window.localStorage.getItem(DEMO_METRICS_STORAGE_KEY)).toContain(
        "mission_complete:missionId:presence-doc",
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("beacons a bucketed first_decision_ms on the first approval only", () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchFn);
    try {
      const view = render(
        <DemoMissionProvider roomId="test-room" workerUrl="https://worker.example">
          <MissionPanel roomId="test-room" />
          <BridgeProbe />
        </DemoMissionProvider>,
      );
      void view;
      fireEvent.click(screen.getByRole("button", { name: "probe live decide" }));
      const bodies = (fetchFn.mock.calls as unknown as [string, RequestInit][]).map(([, init]) =>
        JSON.parse(String(init.body)),
      );
      expect(bodies).toContainEqual({ event: "mission_complete", missionId: "approve" });
      expect(bodies).toContainEqual({ event: "first_decision_ms", bucket: "<30s" });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps working when the metrics endpoint rejects (fire-and-forget)", async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error("endpoint absent");
    });
    vi.stubGlobal("fetch", fetchFn);
    try {
      renderPanel(false, { workerUrl: "https://worker.example" });
      expect(() =>
        fireEvent.click(screen.getByRole("button", { name: /Simulated companions: off/ })),
      ).not.toThrow();
      expect(screen.getByText("Missions 1/6")).toBeInTheDocument();
      await Promise.resolve();
      await Promise.resolve();
      expect(window.localStorage.getItem(DEMO_METRICS_STORAGE_KEY)).toContain(
        "mission_complete:missionId:presence-doc",
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("ScenarioRail", () => {
  it("renders all five scenarios and reports selection", () => {
    const onSelect = vi.fn();
    render(<ScenarioRail scenarioId="support" onSelect={onSelect} />);
    for (const label of ["Support", "Operations", "Community / doc", "Live / games", "Fleet"]) {
      expect(screen.getByRole("button", { name: new RegExp(label) })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole("button", { name: /Fleet/ }));
    expect(onSelect).toHaveBeenCalledWith("fleet");
  });

  it("marks the selected scenario and labels simulated framings SCENE", () => {
    render(<ScenarioRail scenarioId="fleet" onSelect={() => {}} />);
    expect(screen.getByRole("button", { name: /Fleet/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /Support/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.getByTestId("scenario-watch-line")).toHaveTextContent(/SCENA/);
    expect(screen.getByTestId("scenario-watch-line")).toHaveTextContent(/no live fleet telemetry/);
  });

  it("shows an honest watch line without a SCENE label for support", () => {
    render(<ScenarioRail scenarioId="support" onSelect={() => {}} />);
    const line = screen.getByTestId("scenario-watch-line");
    expect(line).toHaveTextContent(/Support:/);
    expect(line).toHaveTextContent(/real panel/);
    expect(line.textContent).not.toContain("SCENA framing");
  });
});

describe("SessionCountdown", () => {
  it("shows remaining time and Extend, and warns under two minutes", () => {
    vi.useFakeTimers();
    const onExtend = vi.fn();
    const expiresAtMs = Date.now() + 90_000;
    render(<SessionCountdown expiresAtMs={expiresAtMs} onExtend={onExtend} />);
    expect(screen.getByTestId("session-countdown-value")).toHaveTextContent("1:30");
    expect(screen.getByText(/Session expiring in/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Extend session" }));
    expect(onExtend).toHaveBeenCalledTimes(1);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByTestId("session-countdown-value")).toHaveTextContent("1:29");
  });

  it("shows plain remaining time above two minutes", () => {
    const expiresAtMs = Date.now() + 600_000;
    render(<SessionCountdown expiresAtMs={expiresAtMs} onExtend={() => {}} />);
    expect(screen.getByTestId("session-countdown-value")).toHaveTextContent("10:00");
    expect(screen.queryByText(/Session expiring in/)).toBeNull();
  });

  it("renders nothing without an expiry", () => {
    const { container } = render(<SessionCountdown expiresAtMs={null} onExtend={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });
});
