import React from "react";
import { Skeleton } from "@/components/ui/skeleton";

export function SkeletonCard() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading"
      className="rounded-sm border border-border bg-surface-card p-4"
    >
      <Skeleton aria-hidden className="mb-2 h-4 w-1/3" />
      <Skeleton aria-hidden className="mb-1.5 h-3 w-1/2" />
      <Skeleton aria-hidden className="mb-4 h-3 w-2/5" />
      <Skeleton aria-hidden className="h-7 w-24" />
    </div>
  );
}
