import { formatNumber } from "@/lib/format-number";
import { cn } from "@/lib/utils";

interface StatCardProps {
  label: string;
  value: string;
  hint?: string;
  accent?: "default" | "success" | "warning" | "danger";
  /** Single-line value with native tooltip for long ids. */
  truncate?: boolean;
}

const accentRing: Record<NonNullable<StatCardProps["accent"]>, string> = {
  default: "border border-border bg-card",
  success: "border border-l-[3px] border-l-[var(--accent-text)] bg-success/10",
  warning: "border border-l-[3px] border-l-amber-700 bg-amber-500/10",
  danger: "border border-l-[3px] border-l-[var(--destructive)] bg-destructive/10",
};

export function StatCard({ label, value, hint, accent = "default", truncate = false }: StatCardProps) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col rounded-sm p-4",
        accentRing[accent],
      )}
    >
      <p className="text-xs font-normal uppercase tracking-[0.05em] text-[color:var(--text-tertiary)]">{label}</p>
      <p
        className={cn(
          "mt-1 font-heading font-bold tracking-tight text-foreground tabular-nums",
          truncate ? "truncate text-sm sm:text-base" : "text-2xl",
        )}
        title={truncate ? value : undefined}
      >
        {value}
      </p>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

interface BarItem {
  label: string;
  value: number;
  formatted?: string;
  color?: string;
}

export function HorizontalBarChart({ items, unit = "" }: { items: BarItem[]; unit?: string }) {
  const max = Math.max(...items.map((i) => i.value), 0.0001);
  return (
    <div className="space-y-3">
      {items.map((item) => {
        const pct = Math.min(100, (item.value / max) * 100);
        return (
          <div key={item.label}>
            <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
              <span className="font-medium text-foreground">{item.label}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">
                {item.formatted ?? formatNumber(item.value)}
                {unit}
              </span>
            </div>
            {/* Decorative only: bars compare items against the largest value, not a quota. Values stay in text above. */}
            <div aria-hidden="true" className="h-2.5 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${pct}%`,
                  backgroundColor: item.color ?? "var(--success)",
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

interface UsageMeterProps {
  label: string;
  used: number;
  limit: number;
}

export function UsageMeter({ label, used, limit }: UsageMeterProps) {
  const rawPct = limit > 0 ? (used / limit) * 100 : 0;
  const pct = Math.min(100, rawPct);
  const tone = pct >= 90 ? "bg-destructive" : pct >= 70 ? "bg-amber-500" : "bg-primary";
  return (
    <div>
      <div className="mb-1 flex justify-between text-sm">
        <span className="font-medium text-foreground">{label}</span>
        <span className="tabular-nums text-muted-foreground">
          {formatNumber(used)} / {formatNumber(limit)}
          {limit > 0 ? <span> ({rawPct.toFixed(0)}%)</span> : null}
        </span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-muted"
        {...(limit > 0
          ? {
              role: "progressbar" as const,
              "aria-label": label,
              "aria-valuemin": 0,
              "aria-valuemax": limit,
              "aria-valuenow": Math.min(used, limit),
              "aria-valuetext": `${formatNumber(used)} of ${formatNumber(limit)} (${rawPct.toFixed(0)}%)`,
            }
          : { "aria-hidden": true })}
      >
        <div className={cn("h-full rounded-full transition-all", tone)} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

interface HealthGaugeProps {
  label: string;
  value: number;
  max?: number;
  format?: (v: number) => string;
  ok?: boolean;
}

export function HealthGauge({ label, value, max = 100, format, ok }: HealthGaugeProps) {
  const pct = Math.min(100, (value / max) * 100);
  const display = format ? format(value) : `${value.toFixed(1)}%`;
  return (
    <div className="rounded-sm border border-border bg-card p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-1 text-xl font-bold tabular-nums",
          ok === false ? "text-destructive" : ok ? "text-[var(--accent-text)]" : "text-foreground",
        )}
      >
        {display}
      </p>
      <div
        className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={Math.min(Math.max(value, 0), max)}
        aria-valuetext={display}
      >
        <div
          className={cn("h-full rounded-full", ok === false ? "bg-destructive" : ok ? "bg-[var(--success)]" : "bg-muted-foreground")}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

interface DonutSegment {
  label: string;
  value: number;
  color: string;
}

export function DonutChart({
  segments,
  centerLabel,
  centerValue,
}: {
  segments: DonutSegment[];
  centerLabel: string;
  centerValue: string;
}) {
  const total = segments.reduce((s, x) => s + x.value, 0) || 1;
  const stops = segments.map((seg, i) => {
    const before = segments.slice(0, i).reduce((s, x) => s + x.value, 0);
    const start = (before / total) * 100;
    const end = ((before + seg.value) / total) * 100;
    return `${seg.color} ${start}% ${end}%`;
  });

  const summary = `${centerLabel}: ${centerValue}. ${segments
    .map((seg) => `${seg.label} ${((seg.value / total) * 100).toFixed(0)}%`)
    .join(", ")}`;
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center sm:gap-8">
      <div
        className="relative h-36 w-36 shrink-0 rounded-full"
        style={{ background: `conic-gradient(${stops.join(", ")})` }}
        role="img"
        aria-label={summary}
      >
        <div className="absolute inset-4 flex flex-col items-center justify-center rounded-full bg-card text-center">
          <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{centerLabel}</span>
          <span className="font-heading text-lg font-bold text-foreground">{centerValue}</span>
        </div>
      </div>
      <ul className="w-full space-y-2 text-sm">
        {segments.map((seg) => (
          <li key={seg.label} className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: seg.color }} />
              {seg.label}
            </span>
            <span className="tabular-nums text-muted-foreground">{((seg.value / total) * 100).toFixed(0)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

