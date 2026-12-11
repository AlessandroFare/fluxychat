"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Activity, ArrowRight, BarChart3, Loader2 } from "lucide-react";
import { useDashboardSession } from "./dashboard-session";
import { getPublicWorkerUrl } from "@/lib/worker-url-client";
import { fetchWorkerJson } from "@/lib/worker-fetch";
import { messageFromUnknown } from "@/lib/error-message";
import { cn } from "@/lib/utils";

const SLO_WINDOW_MINUTES = 10_080; // 7 days

interface SloOverview {
  windowMinutes: number;
  sloStatus: {
    overallHealthy: boolean;
    healthScore: number;
    requestErrorRateMet: boolean;
    webhookSuccessRateMet: boolean;
  };
  sli: {
    requestErrorRate: number;
    webhookSuccessRate: number;
  };
  counters?: {
    requestsTotal: number;
    requestsError: number;
  };
}

function formatPct(rate: number): string {
  return `${(rate * 100).toFixed(2)}%`;
}

export function SloOverviewCard() {
  const { adminJwt, hasHydrated, authHeader } = useDashboardSession();
  const workerUrl = getPublicWorkerUrl();
  const [slo, setSlo] = useState<SloOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const token = adminJwt.trim();
    if (!token) {
      setSlo(null);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const json = await fetchWorkerJson<SloOverview>(
        `${workerUrl}/stats/slo?minutes=${SLO_WINDOW_MINUTES}`,
        { headers: authHeader(token) },
      );
      setSlo(json);
    } catch (err) {
      setSlo(null);
      setError(messageFromUnknown(err, "SLO stats unavailable"));
    } finally {
      setLoading(false);
    }
  }, [adminJwt, authHeader, workerUrl]);

  useEffect(() => {
    if (!hasHydrated) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loader sets loading/error synchronously; data itself arrives from async callbacks
    void load();
  }, [hasHydrated, load]);

  if (!hasHydrated) return null;

  if (!adminJwt.trim()) {
    return (
      <section className="rounded-sm border border-dashed border-border bg-muted/20 p-5">
        <h2 className="font-heading text-base font-semibold text-foreground">SLO (7 days)</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Mint an admin JWT in quickstart to see request error rate and webhook delivery SLO.
        </p>
      </section>
    );
  }

  const healthy = slo?.sloStatus.overallHealthy ?? false;
  const score = slo?.sloStatus.healthScore ?? 0;
  const successPct = slo ? (1 - slo.sli.requestErrorRate) * 100 : 0;
  const webhookPct = slo ? slo.sli.webhookSuccessRate * 100 : 0;

  return (
    <section className="rounded-sm border border-border bg-card p-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          {loading ? (
            <Loader2 className="mt-0.5 h-5 w-5 animate-spin text-muted-foreground" aria-hidden />
          ) : (
            <BarChart3
              className={cn("mt-0.5 h-5 w-5", healthy ? "text-[var(--accent-text)]" : "text-amber-700 dark:text-amber-300")}
              aria-hidden
            />
          )}
          <div>
            <h2 className="font-heading text-base font-semibold text-foreground">SLO · last 7 days</h2>
            {error ? (
              <p className="mt-1 text-sm text-destructive">{error}</p>
            ) : slo ? (
              <p className="mt-1 text-sm tabular-nums text-muted-foreground">
                Health score {score}% · {slo.counters?.requestsTotal ?? 0} requests tracked
              </p>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">No SLO data yet</p>
            )}
          </div>
        </div>
        <Link
          href="/analytics"
          className="inline-flex min-h-9 items-center gap-1 text-sm font-medium text-primary hover:underline [@media(pointer:coarse)]:min-h-11"
        >
          Full analytics
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      </div>

      {slo ? (
        <dl className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-sm border border-border bg-muted/20 px-3 py-2">
            <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">API success</dt>
            <dd className={cn("mt-1 text-lg font-semibold tabular-nums", slo.sloStatus.requestErrorRateMet ? "text-[var(--accent-text)]" : "text-amber-700 dark:text-amber-300")}>
              {successPct.toFixed(2)}%
            </dd>
          </div>
          <div className="rounded-sm border border-border bg-muted/20 px-3 py-2">
            <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">Webhook delivery</dt>
            <dd className={cn("mt-1 text-lg font-semibold tabular-nums", slo.sloStatus.webhookSuccessRateMet ? "text-[var(--accent-text)]" : "text-amber-700 dark:text-amber-300")}>
              {webhookPct.toFixed(2)}%
            </dd>
          </div>
          <div className="rounded-sm border border-border bg-muted/20 px-3 py-2">
            <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">Error rate</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums text-foreground">
              {formatPct(slo.sli.requestErrorRate)}
            </dd>
          </div>
        </dl>
      ) : null}

      {!loading && slo && !healthy ? (
        <p className="mt-3 flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
          <Activity className="h-3.5 w-3.5 shrink-0" aria-hidden />
          One or more SLO targets missed. Review alerts in Analytics.
        </p>
      ) : null}
    </section>
  );
}
