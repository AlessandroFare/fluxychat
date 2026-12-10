"use client";

// Session countdown for the guest workbench. Pure math lives in missions.ts;
// this component only ticks the clock and offers Extend. Extending re-mints
// with the same deviceId (owned by the page) and never touches mission
// progress, which is persisted separately. Available in read-only sessions
// too: refreshing a token does not change its read-only claim.

import { useEffect, useState } from "react";
import { formatCountdown, isExpiringSoon, remainingMs } from "./missions";

interface SessionCountdownProps {
  expiresAtMs: number | null;
  /** Omitted hides the Extend button (no refresh path wired). */
  onExtend?: () => void;
}

export function SessionCountdown({ expiresAtMs, onExtend }: SessionCountdownProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  // Busy is scoped to the expiry it started from: a changed expiry means
  // the re-mint landed, so the button re-enables without an effect.
  const [extendingForExpiry, setExtendingForExpiry] = useState<number | null>(null);
  const busy = extendingForExpiry !== null && extendingForExpiry === expiresAtMs;

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  if (expiresAtMs == null) return null;
  const remaining = remainingMs(expiresAtMs, nowMs);
  const soon = isExpiringSoon(remaining);

  function extend() {
    if (expiresAtMs == null) return;
    const forExpiry = expiresAtMs;
    setExtendingForExpiry(forExpiry);
    onExtend?.();
    // If the re-mint fails, the expiry never changes: re-enable after a grace period.
    window.setTimeout(
      () => setExtendingForExpiry((cur) => (cur === forExpiry ? null : cur)),
      5000,
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span
        role={soon ? "status" : undefined}
        aria-live={soon ? "polite" : undefined}
        className={soon ? "font-medium text-amber-700 dark:text-amber-400" : "text-muted-foreground"}
      >
        {soon ? "Session expiring in " : "Session: "}
        <span className="font-mono" data-testid="session-countdown-value">
          {formatCountdown(remaining)}
        </span>
        {soon ? " left" : " left"}
      </span>
      {onExtend ? (
        <button
          type="button"
          disabled={busy}
          onClick={extend}
          className="min-h-11 rounded-md border border-border px-3 py-1 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50 lg:min-h-0 lg:py-1.5"
        >
          {busy ? "Extending..." : "Extend session"}
        </button>
      ) : null}
    </div>
  );
}
