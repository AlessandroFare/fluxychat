"use client";

import { useCallback, useEffect, useState } from "react";
import { History } from "lucide-react";
import { ConfirmDialog } from "../components/confirm-dialog";
import { Banner, Button, EmptyState, SkeletonCard } from "../components/ui";
import { getPublicWorkerUrl } from "@/lib/worker-url-client";
import { messageFromUnknown } from "@/lib/error-message";
import { fetchWorkerJson } from "@/lib/worker-fetch";
import { formatDateTime } from "@/lib/format-datetime";

const WORKER_URL = getPublicWorkerUrl();

export interface WebhookDelivery {
  id: string;
  webhookId: string;
  webhookUrl: string | null;
  eventType: string;
  status: string;
  attemptCount: number;
  lastHttpStatus: number | null;
  lastError: string | null;
  createdAt: string;
}

const STATUS_TONE: Record<string, string> = {
  delivered: "bg-emerald-50 text-emerald-700 border-emerald-200",
  failed: "bg-red-50 text-red-700 border-red-200",
  pending: "bg-slate-50 text-slate-600 border-slate-200",
  processing: "bg-slate-50 text-slate-600 border-slate-200",
  cancelled: "bg-slate-50 text-slate-600 border-slate-200",
};

const RESENDABLE = new Set(["failed", "delivered", "pending"]);

export function WebhookDeliveriesPanel({ token }: { token: string }) {
  const [deliveries, setDeliveries] = useState<WebhookDelivery[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingResend, setPendingResend] = useState<WebhookDelivery | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchWorkerJson<{ deliveries: WebhookDelivery[] }>(
        `${WORKER_URL}/admin/webhooks/deliveries?limit=25`,
        { headers: { Authorization: `Bearer ${token.trim()}` } },
      );
      setDeliveries(data?.deliveries ?? []);
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Failed to load deliveries"));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loader sets loading/error synchronously; data itself arrives from async callbacks
    void load();
  }, [load]);

  const resend = useCallback(
    async (delivery: WebhookDelivery) => {
      setBusyId(delivery.id);
      setActionError(null);
      try {
        await fetchWorkerJson(
          `${WORKER_URL}/admin/webhooks/deliveries/${encodeURIComponent(delivery.id)}/resend`,
          {
            method: "POST",
            headers: { Authorization: `Bearer ${token.trim()}` },
          },
        );
        await load();
      } catch (err: unknown) {
        setActionError(messageFromUnknown(err, "Failed to resend delivery"));
      } finally {
        setBusyId(null);
      }
    },
    [load, token],
  );

  if (!token.trim()) {
    return (
      <p className="text-sm text-muted-foreground">
        Add an admin JWT above to inspect deliveries for this project.
      </p>
    );
  }

  return (
    <div>
      {error ? <Banner variant="error">{error}</Banner> : null}
      {actionError ? <Banner variant="error">{actionError}</Banner> : null}
      {loading && deliveries == null ? (
        <div className="flex flex-col gap-2">
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : deliveries == null ? null : deliveries.length === 0 ? (
        <EmptyState
          icon={History}
          title="No deliveries yet"
          description="Deliveries will appear here once an event is sent to one of your webhook endpoints."
          compact
        />
      ) : (
        <ul className="flex flex-col gap-2">
          {deliveries.map((d) => (
            <li
              key={d.id}
              className="flex flex-col gap-2 rounded-xl bg-muted/20 p-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <code className="font-mono text-xs text-slate-800">{d.eventType}</code>
                  <span
                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide ${STATUS_TONE[d.status] ?? STATUS_TONE.pending}`}
                  >
                    {d.status}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Attempts: {d.attemptCount}
                  </span>
                </div>
                <p className="mt-1 truncate text-xs text-muted-foreground">
                  {d.webhookUrl ?? d.webhookId} · {formatDateTime(d.createdAt)}
                  {d.lastHttpStatus != null ? ` · HTTP ${d.lastHttpStatus}` : ""}
                </p>
                {d.lastError ? (
                  <p className="mt-1 truncate text-xs text-red-700">Last error: {d.lastError}</p>
                ) : null}
              </div>
              {RESENDABLE.has(d.status) ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busyId === d.id}
                  onClick={() => setPendingResend(d)}
                >
                  {busyId === d.id ? "Resending..." : "Resend"}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 flex justify-end">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void load()}
          disabled={loading}
        >
          {loading ? "Refreshing..." : "Refresh"}
        </Button>
      </div>
      <ConfirmDialog
        open={pendingResend != null}
        onOpenChange={(open) => {
          if (!open) setPendingResend(null);
        }}
        title="Resend this delivery?"
        description={`The stored payload will be sent again to ${pendingResend?.webhookUrl ?? "the webhook endpoint"}. The attempt count resets to zero and the previous error is cleared. If the first attempt actually reached your endpoint, it may receive a duplicate.`}
        confirmLabel="Send again"
        onConfirm={() => {
          if (pendingResend) void resend(pendingResend);
        }}
      />
    </div>
  );
}
