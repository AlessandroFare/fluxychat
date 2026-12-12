import type { WorkerStatusPayload } from "@/lib/worker-status";
import styles from "../landing/landing-c.module.css";

function dayColor(status: WorkerStatusPayload["days"][number]["status"]): string {
  if (status === "down") return "var(--destructive)";
  if (status === "degraded") return "var(--brand-text)";
  if (status === "up") return "var(--accent)";
  return "var(--rule)";
}

function formatPercent(value: number | null): string {
  return value == null ? "No samples yet" : `${value}% uptime`;
}

/**
 * Measured 90-day history from worker GET /status recorder snapshots.
 * Honest gaps: missing expected samples are unknown, never counted as
 * up or down, and coverage is shown next to the uptime number.
 */
export function StatusHistorySection({
  summary,
  error,
}: {
  summary: WorkerStatusPayload | null;
  error?: string | null;
}) {
  const empty = !summary || summary.counts.total === 0;

  return (
    <section className={styles.pageSection}>
      <div className={styles.pageSectionHead}>
        <span className={styles.pageEyebrow}>History / last 90 days</span>
        <h2 className={styles.pageH2}>Measured uptime, with gaps shown.</h2>
      </div>
      <div className={styles.pageBody}>
        {empty ? (
          <div data-testid="status-history-empty">
            <p style={{ color: "var(--ink)" }}>
              No snapshots yet. History starts with the first recorder tick after this deploy;
              earlier periods are not reconstructed.
            </p>
            {error ? <p style={{ color: "var(--destructive)" }}>{error}</p> : null}
            <p>
              Granularity once recording runs: one sample every 5 minutes from the scheduled
              health check.
            </p>
          </div>
        ) : (
          <>
            <p data-testid="status-uptime" style={{ color: "var(--ink)" }}>
              <strong>{formatPercent(summary.uptimePercent)}</strong> over the last{" "}
              {summary.windowDays} days, counted over {summary.counts.total} present samples (
              {summary.counts.up} up, {summary.counts.degraded} degraded, {summary.counts.down}{" "}
              down).
            </p>
            <p data-testid="status-coverage">
              Coverage: {summary.coverage.presentSamples} of {summary.coverage.expectedSamples}{" "}
              expected samples present
              {summary.coverage.coveragePercent != null
                ? ` (${summary.coverage.coveragePercent}%)`
                : ""}
              . One sample every {summary.intervalMinutes} minutes
              {summary.coverage.dataFrom
                ? `, data from ${summary.coverage.dataFrom.slice(0, 10)}`
                : ""}
              {summary.coverage.partialWindow
                ? ". Partial window: less than 90 days of history exists so far."
                : "."}
            </p>
            <p>
              Latest snapshot: {summary.current.status}
              {summary.current.ts ? ` at ${summary.current.ts}` : ""}. Missing samples are
              unknown gaps, not uptime or downtime. Degraded counts as not up.
            </p>

            <div
              data-testid="status-days"
              aria-label="Daily status, oldest to newest"
              style={{ display: "flex", gap: 2, alignItems: "flex-end", height: 64 }}
            >
              {summary.days.map((day) => (
                <div
                  key={day.date}
                  data-testid="status-day"
                  data-date={day.date}
                  data-status={day.status}
                  title={`${day.date}: ${
                    day.status === "no-data"
                      ? "no samples"
                      : `${day.status}, ${day.uptimePercent ?? "—"}% uptime, ${day.samples}/${day.expectedSamples} samples`
                  }`}
                  style={{
                    flex: "1 1 0",
                    minWidth: 2,
                    height: day.samples > 0 ? "100%" : "18%",
                    borderRadius: 2,
                    backgroundColor: dayColor(day.status),
                  }}
                />
              ))}
            </div>
            <p>
              Each bar is one UTC day: green up all day, orange degraded samples present, red
              down samples present, faint no samples recorded.
            </p>

            {summary.incidents.length > 0 ? (
              <>
                <h3>Recorded degraded and down runs</h3>
                <ul>
                  {summary.incidents.map((incident, index) => (
                    <li key={`${incident.startedAt}-${index}`}>
                      <strong>{incident.status}</strong>{" "}
                      {incident.startedAt.slice(0, 19).replace("T", " ")} →{" "}
                      {incident.endedAt.slice(0, 19).replace("T", " ")} · {incident.samples}{" "}
                      samples
                      {incident.ongoing ? " · ongoing at last sample" : ""}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p>No recorded degraded or down runs in this window.</p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
