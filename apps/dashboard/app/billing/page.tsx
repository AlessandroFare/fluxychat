"use client";

import React, { useMemo, useState } from "react";
import { useDashboardSession } from "../components/dashboard-session";
import { ConsoleShell } from "../components/console-shell";
import { ConsolePageHeader } from "../components/console-page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { Button, Panel, Section } from "../components/ui";
import { ConsoleFeedback } from "../components/console-feedback";
import { formatNumber } from "@/lib/format-number";
import { formatDateTime } from "@/lib/format-datetime";
import { messageFromUnknown } from "@/lib/error-message";
import { fetchWorkerJson } from "@/lib/worker-fetch";
import { PUBLIC_PLAN_CATALOG } from "../../lib/plan-catalog";

import { getPublicWorkerUrl } from "@/lib/worker-url-client";

const WORKER_URL = getPublicWorkerUrl();

/** Validate that a redirect URL points to an allowed domain (e.g. Stripe). */
function isAllowedRedirectUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      (parsed.hostname.endsWith(".stripe.com") || parsed.hostname === "localhost")
    );
  } catch {
    return false;
  }
}

interface PlanInfo {
  projectId: string;
  planName: string;
  billingStatus: string;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  messageLimitMonthly?: number | null;
  agentInvokeLimitMonthly?: number | null;
  webhookDeliveryLimitMonthly?: number | null;
}

interface UsageData {
  messages_created?: number;
  agent_invokes?: number;
  webhook_deliveries?: number;
}

const PLAN_DETAILS = PUBLIC_PLAN_CATALOG;

function pct(used: number, limit: number | null | undefined): number {
  if (!limit || limit <= 0) return 0;
  return Math.min(100, Math.round((used / limit) * 100));
}

function usageBarFillColor(percent: number): string {
  return percent >= 90 ? "bg-red-500" : percent >= 70 ? "bg-amber-500" : "bg-green-500";
}

/** Status text derived only from thresholds already present on this page (80% warning, 90% red fill). */
function usageStatusText(used: number, limit: number, percent: number): string | null {
  if (!limit || limit <= 0) return null;
  if (used >= limit) return "Limit reached";
  if (percent >= 90) return "90% or more used";
  if (percent >= 80) return "80% or more used";
  return null;
}

export default function BillingPage() {
  const { adminJwt, activeProject, hasHydrated } = useDashboardSession();
  const [plan, setPlan] = useState<PlanInfo | null>(null);
  const [usage, setUsage] = useState<UsageData>({});
  const [monthKey, setMonthKey] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [upgrading, setUpgrading] = useState(false);
  const [portalLoading, setPortalLoading] = useState(false);
  const [paymentsEnabled, setPaymentsEnabled] = useState(false);
  const [lastLoadedAt, setLastLoadedAt] = useState<Date | null>(null);

  const loadPlan = async () => {
    if (!adminJwt.trim() || !activeProject?.id) {
      setError("JWT and active project required");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await fetchWorkerJson<{
        plan: PlanInfo;
        usage?: UsageData;
        monthKey?: string;
        paymentsEnabled?: boolean;
      }>(`${WORKER_URL}/billing/plan`, {
        headers: { Authorization: `Bearer ${adminJwt}`, "X-Project-Id": activeProject.id },
      });
      setPlan(data.plan);
      setUsage(data.usage || {});
      setMonthKey(data.monthKey || "");
      setPaymentsEnabled(Boolean(data.paymentsEnabled));
      setLastLoadedAt(new Date());
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Failed to load billing info"));
    } finally {
      setLoading(false);
    }
  };

  const handleUpgrade = async (planName: string) => {
    if (!adminJwt.trim() || !activeProject?.id) return;
    setUpgrading(true);
    setError(null);
    try {
      const data = await fetchWorkerJson<{ url?: string; error?: string }>(
        `${WORKER_URL}/billing/checkout`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${adminJwt}`,
            "X-Project-Id": activeProject.id,
          },
          body: JSON.stringify({
            planName,
            successUrl: `${window.location.origin}/billing?success=1`,
            cancelUrl: `${window.location.origin}/billing?cancelled=1`,
          }),
        }
      );
      if (data.url) {
        if (!isAllowedRedirectUrl(data.url)) {
          throw new Error("Invalid checkout URL: untrusted domain");
        }
        window.location.href = data.url;
      } else {
        throw new Error(data.error || "Checkout failed");
      }
    } catch (err: unknown) {
      const msg = messageFromUnknown(err, "Checkout failed");
      if (msg === "billing_not_configured") {
        setError(
          "Card checkout is not enabled on this server. Use the Free plan or ask an operator to change your plan in Projects.",
        );
      } else {
        setError(msg);
      }
    } finally {
      setUpgrading(false);
    }
  };

  const handlePortal = async () => {
    if (!adminJwt.trim() || !activeProject?.id) return;
    setPortalLoading(true);
    setError(null);
    try {
      const data = await fetchWorkerJson<{ url?: string; error?: string }>(
        `${WORKER_URL}/billing/portal`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${adminJwt}`,
            "X-Project-Id": activeProject.id,
          },
          body: JSON.stringify({ returnUrl: `${window.location.origin}/billing` }),
        }
      );
      if (data.url) {
        if (!isAllowedRedirectUrl(data.url)) {
          throw new Error("Invalid portal URL: untrusted domain");
        }
        window.location.href = data.url;
      } else {
        throw new Error(data.error || "Portal failed");
      }
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Failed to open billing portal"));
    } finally {
      setPortalLoading(false);
    }
  };

  const currentPlanDetail = plan ? PLAN_DETAILS[plan.planName] || PLAN_DETAILS.free : PLAN_DETAILS.free;
  const canLoad = Boolean(adminJwt.trim() && activeProject?.id);
  const showInitialSkeleton = !hasHydrated || (loading && !plan);

  return (
    <ConsoleShell className="max-w-3xl lg:max-w-3xl" data-testid="billing-page">
      <ConsolePageHeader
        title="Billing & usage"
        description="Plan, monthly usage, and Stripe checkout for the active project."
      />

      <ConsoleFeedback error={error} notice={notice} className="mb-3 space-y-3" />

      {showInitialSkeleton && (
        <div
          role="status"
          aria-busy="true"
          aria-label="Loading plan and usage"
          className="mb-6 rounded-sm border border-border bg-surface-card p-4"
        >
          <p className="mb-4 text-sm text-muted-foreground">Loading plan and usage</p>
          <div className="mb-4 flex items-center gap-4">
            <Skeleton className="h-6 w-20" />
            <Skeleton className="h-4 w-16" />
          </div>
          <div className="mb-4">
            <Skeleton className="mb-1 h-3 w-1/3" />
            <Skeleton className="h-2 w-full rounded-sm" />
          </div>
          <div className="mb-4">
            <Skeleton className="mb-1 h-3 w-1/3" />
            <Skeleton className="h-2 w-full rounded-sm" />
          </div>
          <div>
            <Skeleton className="mb-1 h-3 w-1/3" />
            <Skeleton className="h-2 w-full rounded-sm" />
          </div>
        </div>
      )}

      {!plan && !showInitialSkeleton && (
        <Section title="Load plan and usage" description="Pull current plan and this month&apos;s counters from the Worker.">
          {error ? (
            <div className="rounded-sm border border-border bg-surface-muted px-4 py-5 text-center">
              <p className="text-sm font-medium text-foreground">Could not load plan and usage.</p>
              <p className="mt-1 text-xs text-muted-foreground">Check the error above, then try again.</p>
              <Button
                variant="primary"
                className="mt-3 [@media(pointer:coarse)]:min-h-11"
                onClick={loadPlan}
                disabled={!canLoad}
                data-testid="billing-retry-btn"
              >
                Retry
              </Button>
            </div>
          ) : (
            <Button variant="primary" className="[@media(pointer:coarse)]:min-h-11" onClick={loadPlan} disabled={!canLoad} data-testid="billing-load-btn">
              Load plan and usage
            </Button>
          )}
          {(!adminJwt.trim() || !activeProject?.id) && (
            <>
              <p className="mt-3 text-sm text-muted-foreground">
                The button stays disabled until both are set in this browser session (
                <code className="text-xs">sessionStorage</code>):
              </p>
              <ul className="mt-2 max-w-xl list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                {!adminJwt.trim() ? (
                  <li>
                    Paste an <strong>admin JWT</strong> (owner or admin) in{" "}
                    <a href="/onboarding" className="text-foreground underline underline-offset-2">
                      /onboarding
                    </a>{" "}
                    step 0. A member JWT alone is not enough for billing.
                  </li>
                ) : null}
                {!activeProject?.id ? (
                  <li>
                    Set an <strong>active project</strong> in{" "}
                    <a href="/onboarding" className="text-foreground underline underline-offset-2">
                      /onboarding
                    </a>{" "}
                    (step 1) or choose &quot;Use in dashboard&quot; under{" "}
                    <a href="/projects" className="text-foreground underline underline-offset-2">
                      /projects
                    </a>
                    .
                  </li>
                ) : null}
              </ul>
            </>
          )}
        </Section>
      )}

      {plan && (
        <div aria-busy={loading || undefined}>
          <Section
            title="Current Plan"
            description={`Billing status: ${plan.billingStatus}${monthKey ? ` | Usage period: ${monthKey}` : ""}`}
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  className="[@media(pointer:coarse)]:min-h-11"
                  onClick={loadPlan}
                  disabled={loading}
                >
                  {loading ? "Refreshing..." : "Refresh"}
                </Button>
                {plan.billingStatus === "active" ? (
                  <Button className="[@media(pointer:coarse)]:min-h-11" onClick={handlePortal} disabled={portalLoading}>
                    {portalLoading ? "Opening..." : "Manage Subscription"}
                  </Button>
                ) : null}
              </div>
            }
          >
            {lastLoadedAt ? (
              <p className="mb-3 text-xs text-muted-foreground tabular-nums">
                Last loaded{" "}
                <time dateTime={lastLoadedAt.toISOString()}>{formatDateTime(lastLoadedAt)}</time>
              </p>
            ) : null}
            <div className="mb-4 flex flex-wrap items-center gap-4">
              <div
                className={[
                  "rounded-sm px-4 py-2 text-base font-semibold",
                  plan.planName === "free"
                    ? "bg-muted text-muted-foreground"
                    : "border border-success/40 bg-success/10 text-[var(--accent-text)]",
                ].join(" ")}
              >
                {currentPlanDetail.label}
              </div>
              <div className="text-sm text-muted-foreground tabular-nums">{currentPlanDetail.price}</div>
            </div>

            {plan.billingStatus !== "active" && paymentsEnabled ? (
              <div className="mt-2 flex flex-wrap gap-3">
                <Button variant="primary" className="[@media(pointer:coarse)]:min-h-11" onClick={() => handleUpgrade("starter")} disabled={upgrading}>
                  {upgrading ? "Redirecting..." : "Upgrade to Starter"}
                </Button>
                <Button variant="primary" className="[@media(pointer:coarse)]:min-h-11" onClick={() => handleUpgrade("pro")} disabled={upgrading}>
                  {upgrading ? "Redirecting..." : "Upgrade to Pro"}
                </Button>
              </div>
            ) : null}
            {plan.billingStatus !== "active" && !paymentsEnabled ? (
              <p className="mt-3 text-sm text-muted-foreground">
                This beta host runs without Stripe. You stay on the Free tier with monthly quotas, or an operator can set
                plan limits under <strong>Projects → Edit plan</strong>.
              </p>
            ) : null}
          </Section>

          <Section title="Monthly Usage">
            <div className="mb-3 text-xs text-muted-foreground">
              Quotas are enforced with <code>402 quota_exceeded</code> when a monthly limit is reached.
              See <code>docs/billing-overage-policy.md</code>.
            </div>
            {(() => {
              const metrics = [
                {
                  label: "Messages",
                  used: usage.messages_created || 0,
                  limit: plan.messageLimitMonthly || currentPlanDetail.messages,
                },
                {
                  label: "Agent Invokes",
                  used: usage.agent_invokes || 0,
                  limit: plan.agentInvokeLimitMonthly || currentPlanDetail.agents,
                },
                {
                  label: "Webhook Deliveries",
                  used: usage.webhook_deliveries || 0,
                  limit: plan.webhookDeliveryLimitMonthly || currentPlanDetail.webhooks,
                },
              ];
              const maxPct = Math.max(...metrics.map((m) => pct(m.used, m.limit)));
              return (
                <>
                  {maxPct >= 80 && (
                    <div className="mb-4 rounded-sm border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-foreground tabular-nums">
                      {maxPct}% of a monthly quota is used. Over-plan calls return{" "}
                      <code>402 quota_exceeded</code>. Upgrade before your users feel it.
                    </div>
                  )}
                  {metrics.map((metric) => {
              const p = pct(metric.used, metric.limit);
              const hasFiniteLimit = metric.limit > 0;
              const statusText = usageStatusText(metric.used, metric.limit, p);
              const valueText = hasFiniteLimit
                ? `${formatNumber(metric.used)} of ${formatNumber(metric.limit)} (${p}%)${statusText ? `, ${statusText}` : ""}`
                : `${formatNumber(metric.used)} of Unlimited`;
              return (
                <div key={metric.label} className="mb-4">
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
                    <span className="text-foreground">{metric.label}</span>
                    <span className="text-muted-foreground tabular-nums">
                      {formatNumber(metric.used)} of {metric.limit === -1 ? "Unlimited" : formatNumber(metric.limit)}
                      {hasFiniteLimit ? ` (${p}%)` : ""}
                    </span>
                  </div>
                  {hasFiniteLimit ? (
                    <div
                      role="progressbar"
                      aria-label={metric.label}
                      aria-valuemin={0}
                      aria-valuemax={metric.limit}
                      aria-valuenow={Math.min(metric.used, metric.limit)}
                      aria-valuetext={valueText}
                      className="mt-1 h-2 overflow-hidden rounded-sm bg-muted"
                    >
                      <div className={`h-full rounded-sm transition-all ${usageBarFillColor(p)}`} style={{ width: `${p}%` }} />
                    </div>
                  ) : (
                    <div aria-hidden="true" className="mt-1 h-2 overflow-hidden rounded-sm bg-muted" />
                  )}
                  {statusText ? <p className="mt-1 text-xs font-medium text-foreground">{statusText}</p> : null}
                </div>
                  );
                  })}
                </>
              );
            })()}
          </Section>

          <Section
            title="Budget guardrails"
            description="Plan quotas above are enforced by the Worker before Cloudflare meters anything. For self-hosted deployments, add Cloudflare's own outer guardrail too."
          >
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>
                <strong className="text-foreground">Durable Objects spend limits.</strong> Set a
                spending limit for requests, duration, and storage operations in your Cloudflare
                dashboard (stored-data charges can continue during a pause, so treat it as a
                seatbelt, not the cure).{" "}
                <a
                  className="underline underline-offset-2"
                  href="https://developers.cloudflare.com/durable-objects/platform/spend-management/"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Durable Objects spend management
                </a>
              </p>
              <p>
                <strong className="text-foreground">Hibernation is the lever.</strong> Rooms
                hibernate when idle, so duration stops accumulating. Cloudflare&apos;s worked
                chat example runs ~7× cheaper hibernated. The classic bill-shock is an alarm
                loop rescheduling itself forever.{" "}
                <a className="underline underline-offset-2" href="/guides/durable-objects-bill-shock">
                  Durable Objects bill shock: causes and checklist
                </a>
              </p>
              <p>
                At 90%+ of any quota above, the bar turns red and the Worker rejects over-plan
                usage. Upgrade before your users feel it.
              </p>
            </div>
          </Section>

          <Section title="Plan Comparison">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {Object.entries(PLAN_DETAILS).map(([key, detail]) => (
                <Panel
                  key={key}
                  className={cn(plan.planName === key ? "border-2 border-primary/40 ring-2 ring-primary/15" : "")}
                >
                  <div className="mb-1 font-semibold">{detail.label}</div>
                  <div className="mb-2 text-xl tabular-nums">{detail.price}</div>
                  <div className="text-xs text-muted-foreground tabular-nums">
                    <div>Messages: {detail.messages === -1 ? "Unlimited" : formatNumber(detail.messages)}</div>
                    <div>Agents: {detail.agents === -1 ? "Unlimited" : formatNumber(detail.agents)}</div>
                    <div>Webhooks: {detail.webhooks === -1 ? "Unlimited" : formatNumber(detail.webhooks)}</div>
                  </div>
                  {plan.planName !== key && key !== "free" && plan.billingStatus !== "active" && paymentsEnabled && (
                    <Button
                      variant="outline"
                      className="mt-2 w-full [@media(pointer:coarse)]:min-h-11"
                      onClick={() => handleUpgrade(key)}
                      disabled={upgrading}
                    >
                      Upgrade
                    </Button>
                  )}
                  {plan.planName === key && (
                    <div className="mt-2 text-center text-sm font-semibold text-[var(--accent-text)]">Current Plan</div>
                  )}
                </Panel>
              ))}
            </div>
          </Section>

        </div>
      )}
    </ConsoleShell>
  );
}
