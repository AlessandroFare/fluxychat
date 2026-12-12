"use client";

import React from "react";
import { TrendingUp, Users, Truck, Euro } from "lucide-react";
import { cn } from "@/lib/utils";

interface PricingData {
  basePrice: number; surgeMultiplier: number; surgePrice: number;
  surgeLabel: string; activeTrips: number; availableDrivers: number;
  demandRatio: number; currency: string;
}

interface DynamicPricingProps {
  data: PricingData | null;
  loading: boolean;
}

function surgeColor(mult: number) {
  if (mult <= 1) return "text-[var(--accent-text)] bg-muted";
  if (mult <= 1.25) return "text-amber-800 bg-amber-100 dark:text-amber-300 dark:bg-amber-950";
  return "text-destructive bg-destructive/10";
}

export function DynamicPricing({ data, loading }: DynamicPricingProps) {
  if (loading) return <div className="rounded-sm border p-3 text-xs text-muted-foreground animate-pulse" aria-busy="true">Calculating pricing...</div>;
  if (!data) return null;

  return (
    <div className="rounded-sm border border-border bg-card p-3 text-xs">
      <div className="mb-2 flex items-center gap-1.5 font-semibold text-foreground">
        <Euro className="h-4 w-4" /> Dynamic Pricing
      </div>

      <div className="mb-2 flex items-center justify-center gap-4">
        <div className="text-center">
          <div className="text-lg font-bold font-mono tabular-nums">{data.basePrice.toFixed(2)} {data.currency}</div>
          <div className="text-muted-foreground">Base price</div>
        </div>
        {data.surgeMultiplier > 1 && (
          <>
            <span className="text-2xl text-muted-foreground">&times;</span>
            <div className="text-center">
              <div className={cn("rounded-sm px-1", surgeColor(data.surgeMultiplier))}>
                <span className="text-lg font-bold font-mono tabular-nums">{data.surgeMultiplier.toFixed(2)}x</span>
                <div className="text-[10px]">{data.surgeLabel}</div>
              </div>
            </div>
            <span className="text-2xl text-muted-foreground">=</span>
            <div className="text-center">
              <div className="text-lg font-bold font-mono tabular-nums text-foreground">{data.surgePrice.toFixed(2)} {data.currency}</div>
              <div className="text-muted-foreground">Final price</div>
            </div>
          </>
        )}
      </div>

      <div className="flex flex-wrap gap-3 tabular-nums text-muted-foreground">
        <span><Truck className="mr-0.5 inline h-3 w-3" /> {data.activeTrips} active</span>
        <span><Users className="mr-0.5 inline h-3 w-3" /> {data.availableDrivers} available</span>
        <span><TrendingUp className="mr-0.5 inline h-3 w-3" /> Demand ratio: {data.demandRatio.toFixed(1)}</span>
      </div>

      <div className="mt-2 text-[10px] text-muted-foreground/70">Demand ratio is live; base price is demo-grade.</div>
    </div>
  );
}
