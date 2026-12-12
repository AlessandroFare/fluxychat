"use client";

import React from "react";
import { Clock, TrendingUp, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

interface WindowData {
  distanceKm: number; estimatedMinutes: number;
  windowLowMinutes: number; windowHighMinutes: number;
  windowLow: string; windowHigh: string;
  confidencePercent: number; sampleSize: number;
  factors: { peakHour: boolean; averageSpeedKmph: number };
}

interface DeliveryWindowProps {
  data: WindowData | null;
  loading: boolean;
}

function confidenceColor(pct: number) {
  if (pct >= 90) return "text-[var(--accent-text)] bg-muted";
  if (pct >= 80) return "text-amber-800 bg-amber-100 dark:text-amber-300 dark:bg-amber-950";
  return "text-destructive bg-destructive/10";
}

export function DeliveryWindow({ data, loading }: DeliveryWindowProps) {
  if (loading) return <div className="rounded-sm border border-border p-3 text-xs text-muted-foreground animate-pulse" aria-busy="true">Predicting delivery window...</div>;
  if (!data) return null;

  const low = new Date(data.windowLow);
  const high = new Date(data.windowHigh);

  return (
    <div className="rounded-sm border border-border bg-card p-3 text-xs">
      <div className="mb-2 flex items-center gap-1.5 font-semibold text-foreground">
        <Sparkles className="h-4 w-4" /> Predictive Delivery Window
      </div>

      <div className="mb-2 flex items-center justify-center gap-4">
        <div className="text-center">
          <time dateTime={data.windowLow} className="block font-mono text-lg font-bold tabular-nums">{low.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
          <div className="text-muted-foreground">to</div>
          <time dateTime={data.windowHigh} className="block font-mono text-lg font-bold tabular-nums">{high.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
        </div>
      </div>

      <div className="mb-2 flex items-center justify-center gap-1">
        <div className="h-2 flex-1 rounded-full bg-muted" role="progressbar" aria-valuenow={data.confidencePercent} aria-valuemin={0} aria-valuemax={100} aria-label="Confidence">
          <div className="h-2 rounded-full bg-[var(--accent-text)]" style={{ width: `${data.confidencePercent}%` }} />
        </div>
        <span className={cn("rounded-sm px-1 tabular-nums", confidenceColor(data.confidencePercent))}>
          {data.confidencePercent}% confidence
        </span>
      </div>

      <div className="flex flex-wrap gap-2 tabular-nums text-muted-foreground">
        <span><Clock className="mr-0.5 inline h-3 w-3" /> Est. {data.estimatedMinutes} min</span>
        <span><TrendingUp className="mr-0.5 inline h-3 w-3" /> Avg {data.factors.averageSpeedKmph} km/h</span>
        {data.factors.peakHour && <span className="text-amber-800 dark:text-amber-300">Peak hour</span>}
        <span className="opacity-60">{data.sampleSize} samples</span>
      </div>

      <div className="mt-2 text-[10px] text-muted-foreground/70">Average-speed heuristic from past trips, not an ML model.</div>
    </div>
  );
}
