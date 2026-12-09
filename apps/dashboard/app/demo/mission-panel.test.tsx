import "@testing-library/jest-dom/vitest";
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDemoScene } from "@/components/chat/demo-scene-context";
import { DemoMissionProvider } from "./mission-engine";
import { MissionPanel } from "./mission-panel";

function renderPanel(readOnly = false) {
  return render(
    <DemoMissionProvider roomId="test-room" readOnly={readOnly}>
      <MissionPanel roomId="test-room" />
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
    expect(screen.getByText(/SCENA — read-only session/)).toBeInTheDocument();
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
});
