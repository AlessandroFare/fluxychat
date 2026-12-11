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
  delivered: "bg-success/10 text-[var(--accent-text)] border-[var(--accent-text)]/40",
  failed: "bg-destructive/10 text-destructive border-destructive/40",
  pending: "bg-muted text-muted-foreground border-border",
  processing: "bg-muted text-muted-foreground border-border",
  cancelled: "bg-muted text-muted-foreground border-border",
};

const RESENDABLE = new Set(["failed", "delivered", "pending"]);

export function WebhookDeliveriesPanel({ token, hydrated = true }: { token: string; hydrated?: boolean }) {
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

  if (!hydrated) {
    return (
      <div className="flex flex-col gap-2" aria-busy="true">
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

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
        <div className="flex flex-col gap-2" aria-busy="true">
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : error && (deliveries == null || deliveries.length === 0) ? (
        <div className="rounded-sm border border-dashed border-border bg-muted/30 p-3">
          <p className="text-sm font-medium text-foreground">Could not load deliveries</p>
          <p className="mt-0.5 text-xs text-muted-foreground">Check the error above, then try again.</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="mt-2 [@media(pointer:coarse)]:min-h-11"
            onClick={() => void load()}
            disabled={loading}
          >
            Retry
          </Button>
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
              className="flex flex-col gap-2 rounded-sm border border-border p-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <code className="font-mono text-xs text-foreground">{d.eventType}</code>
                  <span
                    className={`inline-flex items-center rounded-sm border px-2 py-0.5 text-xs font-medium uppercase tracking-wide ${STATUS_TONE[d.status] ?? STATUS_TONE.pending}`}
                  >
                    {d.status}
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    Attempts: {d.attemptCount}
                  </span>
                </div>
                <p className="mt-1 break-words text-xs text-muted-foreground">
                  {d.webhookUrl ?? d.webhookId} ·{" "}
                  <time dateTime={d.createdAt}>{formatDateTime(d.createdAt)}</time>
                  {d.lastHttpStatus != null ? <span className="tabular-nums"> · HTTP {d.lastHttpStatus}</span> : ""}
                </p>
                {d.lastError ? (
                  <p className="mt-1 break-all text-xs text-destructive">Last error: {d.lastError}</p>
                ) : null}
              </div>
              {RESENDABLE.has(d.status) ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="[@media(pointer:coarse)]:min-h-11"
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
          className="[@media(pointer:coarse)]:min-h-11"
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
