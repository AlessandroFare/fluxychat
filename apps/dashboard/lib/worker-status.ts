import { getWorkerUrl } from "@/lib/hosted-worker";

/** Mirrors the worker GET /status aggregate (lib/health-snapshot.js). */
export type WorkerStatusState = "up" | "degraded" | "down" | "unknown";

export interface WorkerStatusDay {
  date: string;
  status: "up" | "degraded" | "down" | "no-data";
  uptimePercent: number | null;
  samples: number;
  expectedSamples: number;
  up: number;
  degraded: number;
  down: number;
}

export interface WorkerStatusIncident {
  status: "degraded" | "down";
  startedAt: string;
  endedAt: string;
  samples: number;
  ongoing: boolean;
}

export interface WorkerStatusPayload {
  ok: boolean;
  status: WorkerStatusState;
  current: { status: WorkerStatusState; ts: string | null; ageMs: number | null };
  uptimePercent: number | null;
  windowDays: number;
  windowStart: string;
  generatedAt: string;
  intervalMinutes: number;
  counts: { up: number; degraded: number; down: number; total: number };
  coverage: {
    presentSamples: number;
    expectedSamples: number;
    expectedWindowSamples: number;
    missingSamples: number;
    coveragePercent: number | null;
    dataFrom: string | null;
    partialWindow: boolean;
  };
  latency: { avgMs: number | null; samplesWithLatency: number };
  latestVersion: string | null;
  days: WorkerStatusDay[];
  incidents: WorkerStatusIncident[];
  dataAvailable?: boolean;
}

export interface WorkerStatusResult {
  workerUrl: string;
  httpStatus: number | null;
  data: WorkerStatusPayload | null;
  error: string | null;
}

export async function fetchWorkerStatus(): Promise<WorkerStatusResult> {
  const workerUrl = getWorkerUrl();
  try {
    const res = await fetch(`${workerUrl}/status`, {
      cache: "no-store",
      next: { revalidate: 0 },
    });
    if (!res.ok) {
      return {
        workerUrl,
        httpStatus: res.status,
        data: null,
        error: `Worker status HTTP ${res.status}`,
      };
    }
    const data = (await res.json()) as WorkerStatusPayload;
    return { workerUrl, httpStatus: res.status, data, error: null };
  } catch (err) {
    return {
      workerUrl,
      httpStatus: null,
      data: null,
      error: err instanceof Error ? err.message : "Worker unreachable",
    };
  }
}
