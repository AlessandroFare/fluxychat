"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Banner, Button, Section } from "./ui";
import { messageFromUnknown } from "@/lib/error-message";
import { opsOversight, type OpsOversight } from "@/lib/ops-client";

/**
 * Oversight health: are human approvals real reviews or rubber stamps?
 * Decision latency, fast-approval share, quorum participation and tool
 * denials for the last 30 days. The same numbers ride along in the project
 * evidence export for auditors.
 */
export function OpsOversightSection({ token, days = 30 }: { token: string; days?: number }) {
  const [data, setData] = useState<OpsOversight | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadKey, setLoadKey] = useState(0);

  useEffect(() => {
    const auth = token.trim();
    if (!auth) return;
    let cancelled = false;
    (async () => {
      try {
        const next = await opsOversight(auth, days);
        if (cancelled) return;
        setData(next);
        setError(null);
      } catch (err) {
        if (!cancelled) setError(messageFromUnknown(err, "Could not load oversight metrics"));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, days, loadKey]);

  const fastSeconds = data?.fastSeconds ?? 10;
  const fast = data?.fastShare == null ? "Not recorded" : `${Math.round(data.fastShare * 100)}% (${data.fastDecisions})`;
  return (
    <Section
      title="Oversight health"
      description={`Approvals over the last ${days} days. A decision under ${fastSeconds}s counts as fast; the evidence export carries the same numbers.`}
    >
      {error ? <Banner variant="error">{error}</Banner> : null}
      {error && !data ? (
        <div className="rounded-sm border border-dashed border-border bg-muted/30 p-3">
          <p className="text-sm font-medium text-foreground">Could not load oversight metrics</p>
          <p className="mt-0.5 text-xs text-muted-foreground">Check the error above, then try again.</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="mt-2 [@media(pointer:coarse)]:min-h-11"
            onClick={() => setLoadKey((key) => key + 1)}
          >
            Retry
          </Button>
        </div>
      ) : null}
      {!data && !error && token.trim() ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading
        </p>
      ) : null}
      {data ? (
        <>
          {data.rubberStamp ? (
            <Banner variant="error">
              Most decisions land under {data.fastSeconds}s. Review quality, not speed, is what this control needs.
            </Banner>
          ) : null}
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <Metric label="Decisions" value={`${data.decided} decided · ${data.pending} pending`} />
            <Metric
              label="Median decision"
              value={data.medianDecisionSeconds == null ? "Not recorded" : `${Math.round(data.medianDecisionSeconds)}s`}
            />
            <Metric label={`Under ${data.fastSeconds}s`} value={fast} />
            <Metric label="Quorum met" value={data.quorumRequested ? `${data.quorumMet}/${data.quorumRequested}` : "Not recorded"} />
            <Metric label="Denied" value={`${data.denied}/${data.decided}`} />
            <Metric label="Tool denials" value={String(data.toolDenials)} />
          </dl>
          <p className="text-xs text-muted-foreground tabular-nums">
            {data.distinctApprovers} approver(s) decided in the window. Requested: {data.requested}.
          </p>
        </>
      ) : null}
    </Section>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-sm border border-border px-3 py-2">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  );
}
