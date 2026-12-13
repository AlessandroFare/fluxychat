"use client";

// Scenario rail: five local scripts over the same guest room. Selecting one
// only changes suggested prompts (owned by the page), the mission spotlight
// hint, and the watch line below. No room is created per scenario and no
// traffic is faked over the socket. Scenarios without a live feed in this
// room carry a SCENE label.

import { DEMO_SCENARIOS, scenarioById, type ScenarioId } from "./missions";

interface ScenarioRailProps {
  scenarioId: ScenarioId;
  onSelect: (scenarioId: ScenarioId) => void;
}

export function ScenarioRail({ scenarioId, onSelect }: ScenarioRailProps) {
  const scenario = scenarioById(scenarioId);
  return (
    <div className="space-y-2">
      <div
        className="flex gap-1.5 overflow-x-auto pb-1"
        role="group"
        aria-label="Demo scenarios (same guest room)"
      >
        {DEMO_SCENARIOS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={scenarioId === item.id}
            onClick={() => onSelect(item.id)}
            className={`chrome-focus min-h-11 shrink-0 rounded-full border px-3 py-2 text-xs whitespace-nowrap ${
              scenarioId === item.id
                ? "border-[var(--ring)] bg-muted font-medium text-foreground"
                : "border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            {item.label}
            {item.scene ? <span className="ml-1 text-[10px] font-semibold">SCENA</span> : null}
          </button>
        ))}
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground" data-testid="scenario-watch-line">
        <span className="font-medium text-foreground">{scenario.label}:</span>{" "}
        {scenario.scene ? <span className="font-semibold">SCENA. </span> : null}
        {scenario.watchLine}
      </p>
    </div>
  );
}
