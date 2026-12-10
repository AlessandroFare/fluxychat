"use client";

// Mission engine: owns demo scene state (the shape FluxyChat already consumes
// via DemoSceneContext) plus mission progress, the wire-event inspector feed,
// and local sandbox toggles. No new socket is opened here — wire events arrive
// through the recordWireEvent bridge that FluxyChat calls from useChat's
// onAnyEvent, and sends go through the existing registerSend registry.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  DemoSceneContext,
  type DemoReplayMarker,
} from "@/components/chat/demo-scene-context";
import type { SceneApprovalDecision } from "@/components/chat/scene-approval-card";
import { sendDemoMetric, type DemoMetricEvent } from "./demo-metrics";
import {
  doneMissionCount,
  isRelevantWireEvent,
  nextMissionId,
  parseMissionProgress,
  redactForInspector,
  firstDecisionBucket,
  missionIdsForEvent,
  reduceMissionProgress,
  serializeMissionProgress,
  shouldShowSceneApprovalCard,
  storageKeyForRoom,
  summarizeWireEvent,
  type DemoMissionEvent,
  type MissionId,
  type MissionProgress,
  type WireSummary,
} from "./missions";

export type DemoMode = "guided" | "free";

export interface InspectorEvent {
  /** Monotonic per-engine id, stable for React keys. */
  id: number;
  at: string;
  summary: WireSummary;
  /** Already redacted payload, safe to render in the inspector's details. */
  raw: unknown;
}

interface DemoMissionValue {
  progress: MissionProgress;
  doneCount: number;
  /** Deep-link mission if given, else the next unfinished one. */
  currentMissionId: MissionId | null;
  highlightedMissionId: MissionId | null;
  mode: DemoMode;
  setMode: (mode: DemoMode) => void;
  dispatch: (event: DemoMissionEvent) => void;
  /** Fire-and-forget CTA metric (local counter + worker beacon, never throws). */
  trackCta: (cta: Extract<DemoMetricEvent, { event: "cta_click" }>["cta"]) => void;
  /** Panel-originated send through the registered chat sender. In read-only
   * sessions nothing is sent; the mission event is recorded as a local scene. */
  sendPrompt: (text: string, opts?: { mentionsAgent?: boolean }) => void;
  companionsOn: boolean;
  setCompanionsOn: (next: boolean) => void;
  sceneApprovalVisible: boolean;
  decideScene: (decision: "approved" | "rejected") => void;
  resetScene: () => void;
  resetProgress: () => void;
  wireEvents: InspectorEvent[];
  relevantWireCount: number;
  readOnly: boolean;
}

const DemoMissionContext = createContext<DemoMissionValue | null>(null);

export function useDemoMissions(): DemoMissionValue | null {
  return useContext(DemoMissionContext);
}

const MODE_KEY = "fluxychat.demo.mode.v1";
const SCENE_FALLBACK_MS = 10_000;

function loadProgress(roomId: string): MissionProgress {
  try {
    return parseMissionProgress(window.localStorage.getItem(storageKeyForRoom(roomId)));
  } catch {
    return {};
  }
}

function loadMode(): DemoMode {
  try {
    return window.localStorage.getItem(MODE_KEY) === "free" ? "free" : "guided";
  } catch {
    return "guided";
  }
}

interface DemoMissionProviderProps {
  roomId: string;
  readOnly?: boolean;
  initialMissionId?: MissionId | null;
  /** Worker base URL for metric beacons. Omit to keep counters local only. */
  workerUrl?: string;
  children: ReactNode;
}

export function DemoMissionProvider({
  roomId,
  readOnly = false,
  initialMissionId = null,
  workerUrl,
  children,
}: DemoMissionProviderProps) {
  const [progress, setProgress] = useState<MissionProgress>(() =>
    typeof window === "undefined" ? {} : loadProgress(roomId),
  );
  const [mode, setModeState] = useState<DemoMode>(() =>
    typeof window === "undefined" ? "guided" : loadMode(),
  );

  // Scene state (same shape DemoSceneProvider used to own).
  const [decision, setDecisionState] = useState<SceneApprovalDecision>(null);
  const [replayDone, setReplayDone] = useState(false);
  const [replayMarker, setReplayMarker] = useState<DemoReplayMarker | null>(null);
  const [presenceDone, setPresenceDone] = useState(false);
  const [pingMs, setPingMs] = useState<number | null>(null);
  const disconnectRef = useRef<(() => void) | null>(null);
  const sendRef = useRef<((text: string) => void) | null>(null);

  // Sandbox / inspector state.
  const [companionsOn, setCompanionsOnState] = useState(false);
  const [fallbackElapsed, setFallbackElapsed] = useState(false);
  const [liveApprovalPending, setLiveApprovalPendingState] = useState(false);
  const [sceneResetKey, setSceneResetKey] = useState(0);
  const [agentPromptSeq, setAgentPromptSeq] = useState(0);
  const [wireEvents, setWireEvents] = useState<InspectorEvent[]>([]);
  const [relevantWireCount, setRelevantWireCount] = useState(0);
  const wireSeqRef = useRef(0);
  // Synchronous mirror of progress so dispatch can emit a metric only for
  // the event that first completes a mission (idempotent under replays).
  const progressRef = useRef<MissionProgress>(progress);
  const startedAtRef = useRef<number>(Date.now());

  const dispatch = useCallback(
    (event: DemoMissionEvent) => {
      const prev = progressRef.current;
      const next = reduceMissionProgress(prev, event);
      const newlyCompleted = missionIdsForEvent(event).filter((id) => !prev[id] && next[id]);
      progressRef.current = next;
      setProgress(next);
      for (const missionId of newlyCompleted) {
        sendDemoMetric(workerUrl, { event: "mission_complete", missionId });
      }
      if (newlyCompleted.includes("approve")) {
        sendDemoMetric(workerUrl, {
          event: "first_decision_ms",
          bucket: firstDecisionBucket(Date.now() - startedAtRef.current),
        });
      }
      if (event.type === "replay_restored" && newlyCompleted.includes("replay")) {
        sendDemoMetric(workerUrl, {
          event: "replay_done",
          restored: event.replayed,
          durationSec: Math.round(event.durationSec * 10) / 10,
        });
      }
      if (event.type === "snippet_copied") {
        sendDemoMetric(workerUrl, { event: "snippet_copied" });
      }
    },
    [workerUrl],
  );

  const trackCta = useCallback(
    (cta: Extract<DemoMetricEvent, { event: "cta_click" }>["cta"]) => {
      sendDemoMetric(workerUrl, { event: "cta_click", cta });
    },
    [workerUrl],
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKeyForRoom(roomId), serializeMissionProgress(progress));
    } catch {
      // Storage unavailable (private mode etc.) — missions just won't persist.
    }
  }, [progress, roomId]);

  const setMode = useCallback((next: DemoMode) => {
    setModeState(next);
    try {
      window.localStorage.setItem(MODE_KEY, next);
    } catch {
      // Non-fatal.
    }
  }, []);

  // HITL scene fallback: after a grace period the labeled scene card may
  // show, but visibility is derived (shouldShowSceneApprovalCard) so a real
  // pending approval — whenever it arrives — always suppresses it.
  useEffect(() => {
    const timer = window.setTimeout(() => setFallbackElapsed(true), SCENE_FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, [sceneResetKey, agentPromptSeq]);

  const setLiveApprovalPending = useCallback((pending: boolean) => {
    setLiveApprovalPendingState(pending);
  }, []);

  const recordWireEvent = useCallback(
    (event: unknown) => {
      const summary = summarizeWireEvent(event);
      if (summary.kind === "tool" || summary.kind === "approval") {
        setLiveApprovalPendingState(true);
      }
      if (isRelevantWireEvent(event)) {
        setRelevantWireCount((n) => n + 1);
      }
      wireSeqRef.current += 1;
      const entry: InspectorEvent = {
        id: wireSeqRef.current,
        at: new Date().toISOString(),
        summary,
        raw: redactForInspector(event),
      };
      setWireEvents((prev) => [entry, ...prev].slice(0, 60));
    },
    [],
  );

  const recordSend = useCallback(
    (mentionsAgent: boolean) => {
      if (mentionsAgent) {
        dispatch({ type: "agent_prompt_sent" });
        setAgentPromptSeq((n) => n + 1);
      } else {
        dispatch({ type: "message_sent" });
      }
    },
    [dispatch],
  );

  const setDecision = useCallback(
    (next: "approved" | "rejected") => {
      setDecisionState(next);
      setLiveApprovalPendingState(false);
      dispatch({ type: "approval_decided", source: "live" });
    },
    [dispatch],
  );

  const decideScene = useCallback(
    (next: "approved" | "rejected") => {
      setDecisionState(next);
      dispatch({ type: "approval_decided", source: "scene" });
    },
    [dispatch],
  );

  const completeReplay = useCallback(
    (marker: DemoReplayMarker) => {
      setReplayMarker(marker);
      setReplayDone(true);
      dispatch({
        type: "replay_restored",
        replayed: marker.replayed,
        durationSec: marker.durationSec,
      });
    },
    [dispatch],
  );

  const markPresenceDone = useCallback(() => {
    setPresenceDone(true);
    dispatch({ type: "presence_other" });
  }, [dispatch]);

  const sendPrompt = useCallback(
    (text: string, opts?: { mentionsAgent?: boolean }) => {
      const mentionsAgent = opts?.mentionsAgent ?? text.trimStart().startsWith("@");
      if (!readOnly) {
        sendRef.current?.(text);
      }
      if (mentionsAgent) {
        dispatch({ type: "agent_prompt_sent" });
        setAgentPromptSeq((n) => n + 1);
      } else {
        dispatch({ type: "message_sent" });
      }
    },
    [dispatch, readOnly],
  );

  const setCompanionsOn = useCallback(
    (next: boolean) => {
      setCompanionsOnState(next);
      if (next) dispatch({ type: "companions_shown" });
    },
    [dispatch],
  );

  const resetScene = useCallback(() => {
    setDecisionState(null);
    setReplayDone(false);
    setReplayMarker(null);
    setPresenceDone(false);
    setCompanionsOnState(false);
    setFallbackElapsed(false);
    setLiveApprovalPendingState(false);
    setSceneResetKey((n) => n + 1);
  }, []);

  const resetProgress = useCallback(() => {
    progressRef.current = {};
    setProgress({});
    try {
      window.localStorage.removeItem(storageKeyForRoom(roomId));
    } catch {
      // Next persist effect rewrites from the emptied state anyway.
    }
  }, [roomId]);

  const sceneValue = useMemo(
    () => ({
      decision,
      setDecision,
      replayDone,
      replayMarker,
      completeReplay,
      presenceDone,
      markPresenceDone,
      pingMs,
      setPingMs,
      registerDisconnect: (fn: () => void) => {
        disconnectRef.current = fn;
      },
      disconnectAndReplay: () => {
        if (!readOnly) disconnectRef.current?.();
      },
      registerSend: (fn: (text: string) => void) => {
        sendRef.current = fn;
      },
      sendPrompt: (text: string) => sendPrompt(text),
      recordWireEvent,
      recordSend,
      setLiveApprovalPending,
    }),
    [
      completeReplay,
      decision,
      markPresenceDone,
      pingMs,
      presenceDone,
      readOnly,
      recordSend,
      recordWireEvent,
      replayDone,
      replayMarker,
      sendPrompt,
      setDecision,
      setLiveApprovalPending,
    ],
  );

  const missionValue = useMemo<DemoMissionValue>(
    () => ({
      progress,
      doneCount: doneMissionCount(progress),
      currentMissionId: initialMissionId ?? nextMissionId(progress),
      highlightedMissionId: initialMissionId,
      mode,
      setMode,
      dispatch,
      trackCta,
      sendPrompt,
      companionsOn,
      setCompanionsOn,
      sceneApprovalVisible: shouldShowSceneApprovalCard({
        fallbackElapsed,
        liveApprovalPending,
        decided: decision !== null,
      }),
      decideScene,
      resetScene,
      resetProgress,
      wireEvents,
      relevantWireCount,
      readOnly,
    }),
    [
      companionsOn,
      decideScene,
      decision,
      dispatch,
      fallbackElapsed,
      initialMissionId,
      liveApprovalPending,
      mode,
      progress,
      readOnly,
      relevantWireCount,
      resetProgress,
      resetScene,
      sendPrompt,
      setCompanionsOn,
      setMode,
      trackCta,
      wireEvents,
    ],
  );

  return (
    <DemoSceneContext.Provider value={sceneValue}>
      <DemoMissionContext.Provider value={missionValue}>{children}</DemoMissionContext.Provider>
    </DemoSceneContext.Provider>
  );
}
