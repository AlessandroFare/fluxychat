"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ChevronRight,
  FolderOpen,
  Pencil,
  Plus,
  RefreshCw,
  Settings2,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useDashboardSession } from "../components/dashboard-session";
import { ConsoleShell } from "../components/console-shell";
import { ConsolePageHeader } from "../components/console-page-header";
import { persistActiveProjectToClerk } from "@/lib/persist-active-project";
import { FormField } from "../components/form-field";
import { BILLING_STATUS_OPTIONS, PLAN_NAME_OPTIONS } from "@/lib/plan-options";
import { PUBLIC_PLAN_CATALOG } from "@/lib/plan-catalog";
import { isHostedCloudMode } from "@/lib/hosted-worker";
import { isPlatformOperatorProjectId } from "@/lib/platform-operator";
import { readJwtTenantId } from "@/lib/jwt-claims";
import { formatDateTime } from "@/lib/format-datetime";
import { formatNumber } from "@/lib/format-number";
import { cn } from "@/lib/utils";
import { Banner, Button, EmptyState, Input, Panel, SkeletonCard, Textarea } from "../components/ui";
import { ConsoleFeedback } from "../components/console-feedback";

import { getPublicWorkerUrl } from "@/lib/worker-url-client";
import { messageFromUnknown } from "@/lib/error-message";
import { fetchWorkerJson } from "@/lib/worker-fetch";

const WORKER_URL = getPublicWorkerUrl();

type WorkspacePanel = "none" | "create" | "edit-plan" | "edit-name" | "session";

interface Project {
  id: string;
  name: string;
  created_at?: string;
  plan?: {
    planName: string;
    billingStatus: string;
    messageLimitMonthly: number;
    agentInvokeLimitMonthly: number;
    webhookDeliveryLimitMonthly: number;
    pricingVersion: string;
  } | null;
}

function StatRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border/50 py-2.5 last:border-0">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-right text-sm font-medium tabular-nums text-foreground">{value}</span>
    </div>
  );
}

export default function ProjectsPage() {
  const { adminJwt, setAdminJwt, activeProject, setActiveProject, authHeader, hasHydrated } =
    useDashboardSession();
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panel, setPanel] = useState<WorkspacePanel>("none");

  const [name, setName] = useState("");
  const [planName, setPlanName] = useState("free");
  const [billingStatus, setBillingStatus] = useState("manual");
  const [messageLimitMonthly, setMessageLimitMonthly] = useState(50000);
  const [agentInvokeLimitMonthly, setAgentInvokeLimitMonthly] = useState(1000);
  const [webhookDeliveryLimitMonthly, setWebhookDeliveryLimitMonthly] = useState(10000);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const selectedProject =
    projects.find((p) => p.id === selectedId) ??
  (activeProject?.id ? projects.find((p) => p.id === activeProject.id) : null) ??
    null;

  const isDashboardActive = activeProject?.id === selectedProject?.id;
  const sessionTenantId = readJwtTenantId(adminJwt);
  const isPlatformOperator = isPlatformOperatorProjectId(sessionTenantId);
  const hostedCloud = isHostedCloudMode();
  const canManageTenantPlans = !hostedCloud || isPlatformOperator;
  const canCreateProjects = canManageTenantPlans;
  const canRenameProject = Boolean(adminJwt.trim() && selectedProject?.id);

  const selectedPlanCatalog = PUBLIC_PLAN_CATALOG[planName] ?? PUBLIC_PLAN_CATALOG.free;

  const syncPlanFormFromProject = useCallback((project: Project | null) => {
    if (!project?.plan) return;
    setPlanName(project.plan.planName || "free");
    setBillingStatus(project.plan.billingStatus || "manual");
    setMessageLimitMonthly(project.plan.messageLimitMonthly || 50000);
    setAgentInvokeLimitMonthly(project.plan.agentInvokeLimitMonthly || 1000);
    setWebhookDeliveryLimitMonthly(project.plan.webhookDeliveryLimitMonthly || 10000);
  }, []);

  const selectedIdRef = useRef(selectedId);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref synced during render by design
  selectedIdRef.current = selectedId;

  const selectProject = useCallback((project: Project) => {
    setSelectedId(project.id);
    syncPlanFormFromProject(project);
    setPanel("none");
    setError(null);
    setNotice(null);
  }, [syncPlanFormFromProject]);

  const load = useCallback(async () => {
    if (!adminJwt.trim()) {
      setError("Paste an admin JWT under Session settings to load projects.");
      setProjects([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const json = await fetchWorkerJson<{ projects?: Project[] }>(`${WORKER_URL}/admin/projects`, {
        headers: authHeader(adminJwt),
      });
      const list: Project[] = json.projects || [];
      setProjects(list);
      const sid = selectedIdRef.current;
      if (sid && !list.some((p) => p.id === sid)) {
        setSelectedId(null);
      }
      if (!sid && list.length === 1) {
        selectProject(list[0]);
      }
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Unknown error"));
    } finally {
      setLoading(false);
    }
  }, [adminJwt, authHeader, selectProject]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loader sets loading/error synchronously; data itself arrives from async callbacks
    void load();
  }, [load]);

  useEffect(() => {
    if (activeProject?.id && projects.some((p) => p.id === activeProject.id)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- state initialised or synced from an external source after mount
      setSelectedId(activeProject.id);
      syncPlanFormFromProject(
        projects.find((p) => p.id === activeProject.id) ?? activeProject,
      );
    }
  }, [activeProject?.id, projects, syncPlanFormFromProject]);

  const createProject = async () => {
    if (!adminJwt.trim() || !name.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const json = await fetchWorkerJson<{ project: Project }>(`${WORKER_URL}/admin/projects`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(authHeader(adminJwt) || {}),
        },
        body: JSON.stringify({ name: name.trim() }),
      });
      setProjects((prev) => [...prev, json.project]);
      setActiveProject(json.project);
      void persistActiveProjectToClerk(json.project);
      selectProject(json.project);
      setName("");
      setPanel("none");
      setNotice(`Created “${json.project.name}” and set it as the active dashboard project.`);
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Unknown error"));
    } finally {
      setLoading(false);
    }
  };

  const renameProject = async () => {
    if (!adminJwt.trim() || !selectedProject?.id || !name.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const json = await fetchWorkerJson<{ project: Project }>(
        `${WORKER_URL}/admin/projects/${selectedProject.id}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            ...(authHeader(adminJwt) || {}),
          },
          body: JSON.stringify({ name: name.trim() }),
        },
      );
      setProjects((prev) =>
        prev.map((p) => (p.id === selectedProject.id ? { ...p, ...json.project } : p)),
      );
      if (activeProject?.id === selectedProject.id) {
        setActiveProject({ ...activeProject, ...json.project });
        void persistActiveProjectToClerk({ ...activeProject, ...json.project });
      }
      setPanel("none");
      setNotice(`Renamed to “${json.project.name}”.`);
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Unknown error"));
    } finally {
      setLoading(false);
    }
  };

  const savePlan = async () => {
    if (!adminJwt.trim() || !selectedProject?.id) return;
    setLoading(true);
    setError(null);
    try {
      const json = await fetchWorkerJson<{ plan: NonNullable<Project["plan"]> }>(
        `${WORKER_URL}/admin/projects/${selectedProject.id}/plan`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(authHeader(adminJwt) || {}),
          },
          body: JSON.stringify({
            planName,
            billingStatus,
            pricingVersion: "v1",
          }),
        }
      );
      const updated = { ...selectedProject, plan: json.plan };
      setProjects((prev) =>
        prev.map((p) => (p.id === selectedProject.id ? updated : p)),
      );
      if (activeProject?.id === selectedProject.id) {
        setActiveProject(updated);
      }
      syncPlanFormFromProject(updated);
      setPanel("none");
      setNotice("Plan and quotas saved.");
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Unknown error"));
    } finally {
      setLoading(false);
    }
  };

  function activateForDashboard() {
    if (!selectedProject) return;
    setActiveProject(selectedProject);
    void persistActiveProjectToClerk(selectedProject);
    setNotice(`“${selectedProject.name}” is now the active project for Agents, Rooms, and Analytics.`);
  }

  return (
    <ConsoleShell>
      <ConsolePageHeader
        title="Projects"
        description="One project = one tenant. Select a project, then create or edit when something changes."
        actions={
          <Button
            variant="ghost"
            size="sm"
            className="[@media(pointer:coarse)]:min-h-11"
            onClick={() => setPanel(panel === "session" ? "none" : "session")}
          >
            <Settings2 className="mr-1.5 h-4 w-4" />
            Session
          </Button>
        }
      />

      <ConsoleFeedback error={error} notice={notice} className="mb-4" />
      {hostedCloud && !isPlatformOperator ? (
        <Banner variant="warning" className="mb-4">
          Hosted cloud includes one project per account. Use <strong>Rename</strong> to change its display name.
          Plan tiers and quotas are managed by the platform; use{" "}
          <a href="/billing" className="font-medium underline underline-offset-2">
            Billing
          </a>{" "}
          to upgrade when card checkout is enabled.
        </Banner>
      ) : null}

      {panel === "session" ? (
        <Panel className="mb-6 p-5">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h2 className="font-heading text-lg font-semibold">Admin session</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Owner/admin JWT used by Projects, Agents, Analytics, and Onboarding. Never put this
                token in a customer-facing app.
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setPanel("none")} aria-label="Close">
              <X className="h-4 w-4" />
            </Button>
          </div>
          <label htmlFor="projects-admin-jwt" className="mb-1.5 block text-sm font-medium text-foreground">
            Admin JWT
          </label>
          <Textarea
            id="projects-admin-jwt"
            value={adminJwt}
            onChange={(e) => setAdminJwt(e.target.value)}
            rows={4}
            placeholder="Paste admin JWT…"
            className="font-mono text-xs"
          />
          <Button variant="neutral" className="mt-3 [@media(pointer:coarse)]:min-h-11" onClick={() => void load()} disabled={loading}>
            <RefreshCw className="mr-1.5 h-4 w-4" />
            {loading ? "Loading…" : "Reload projects"}
          </Button>
        </Panel>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(240px,300px)_1fr]">
        {/*  Project list  */}
        {/* <div> not <aside>: the root layout already provides <main>,
            and nested <aside> inside <main> is a "landmark nested
            inside another landmark" violation (axe `landmark-unique` /
            `region`). The aria-label keeps it discoverable. */}
        <div className="flex flex-col gap-3" aria-label="Your projects">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Your projects
            </h2>
            <Button
              variant="ghost"
              size="sm"
              className="[@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11"
              onClick={() => void load()}
              disabled={loading}
              aria-label="Refresh list"
            >
              <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
            </Button>
          </div>

          {canCreateProjects ? (
            <Button
              variant={panel === "create" ? "neutral" : "outline"}
              className="w-full justify-start [@media(pointer:coarse)]:min-h-11"
              onClick={() => {
                setPanel(panel === "create" ? "none" : "create");
                setError(null);
              }}
            >
              <Plus className="mr-2 h-4 w-4" />
              New project
            </Button>
          ) : null}

          {!hasHydrated || (loading && projects.length === 0) ? (
            <div className="flex flex-col gap-2">
              <SkeletonCard />
              <SkeletonCard />
            </div>
          ) : null}

          {hasHydrated && projects.length === 0 && !loading && (!error || !adminJwt.trim()) ? (
            <EmptyState
              icon={FolderOpen}
              title={adminJwt.trim() ? "No projects" : "Connect a session"}
              description={
                adminJwt.trim()
                  ? "Click New project to add your first tenant."
                  : "Paste an admin JWT under Session settings to load projects."
              }
            />
          ) : null}

          {hasHydrated && projects.length === 0 && !loading && error && adminJwt.trim() ? (
            <div className="rounded-sm border border-border bg-surface-card p-4">
              <p className="text-sm font-medium text-foreground">Could not load projects</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Check the admin session, then try again.
              </p>
              <Button
                variant="outline"
                size="sm"
                className="mt-3 [@media(pointer:coarse)]:min-h-11"
                onClick={() => void load()}
              >
                Retry
              </Button>
            </div>
          ) : null}

          <ul className="flex flex-col gap-1.5">
            {projects.map((p) => {
              const isSelected = selectedId === p.id;
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => selectProject(p)}
                    aria-current={isSelected || undefined}
                    className={cn(
                      "w-full rounded-sm border px-3 py-3 text-left transition-colors [@media(pointer:coarse)]:min-h-11",
                      isSelected
                        ? "border-border bg-muted/40 shadow-[inset_3px_0_0_var(--brand-text)]"
                        : "border-border/60 bg-surface-card hover:bg-muted/30",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={cn("truncate text-foreground", isSelected ? "font-semibold" : "font-medium")}>{p.name}</span>
                      {activeProject?.id === p.id ? (
                        <Badge variant="success" className="shrink-0 text-[10px]">
                          Active
                        </Badge>
                      ) : null}
                    </div>
                    <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">
                      {p.id}
                    </p>
                    {p.plan ? (
                      <p className="mt-1.5 text-xs text-muted-foreground">
                        {p.plan.planName} · {p.plan.billingStatus}
                      </p>
                    ) : (
                      <p className="mt-1.5 text-xs text-amber-700 dark:text-amber-300">No plan configured</p>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        {/*  Detail / editor  */}
        {/* <div> not <main>: the root layout already provides the single
            <main> landmark; nesting another <main> violates
            `landmark-main-is-top-level`. */}
        <div className="min-w-0">
          {panel === "create" ? (
            <Panel className="p-5">
              <div className="mb-5 flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-heading text-xl font-semibold">Create project</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    A new tenant with its own API keys, rooms, and quotas.
                  </p>
                </div>
                <Button variant="ghost" size="sm" aria-label="Close" onClick={() => setPanel("none")}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
              <FormField label="Project name" htmlFor="project-create-name" hint="Shown in the console and in JWT tenant claims.">
                <Input
                  id="project-create-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Acme Corp"
                  autoFocus
                />
              </FormField>
              <div className="mt-6 flex flex-wrap gap-2">
                <Button
                  className="[@media(pointer:coarse)]:min-h-11"
                  onClick={() => void createProject()}
                  disabled={loading || !name.trim()}
                >
                  {loading ? "Creating…" : "Create project"}
                </Button>
                <Button variant="ghost" className="[@media(pointer:coarse)]:min-h-11" onClick={() => setPanel("none")}>
                  Cancel
                </Button>
              </div>
            </Panel>
          ) : null}

          {panel === "edit-name" && selectedProject ? (
            <Panel className="p-5">
              <div className="mb-5 flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-heading text-xl font-semibold">Rename project</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Updates the display name for <strong>{selectedProject.id}</strong>.
                  </p>
                </div>
                <Button variant="ghost" size="sm" aria-label="Close" onClick={() => setPanel("none")}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
              <FormField label="Project name" htmlFor="project-rename-name" hint="Shown in the console and in JWT tenant claims.">
                <Input
                  id="project-rename-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Acme Corp"
                  autoFocus
                />
              </FormField>
              <div className="mt-6 flex flex-wrap gap-2">
                <Button
                  className="[@media(pointer:coarse)]:min-h-11"
                  onClick={() => void renameProject()}
                  disabled={loading || !name.trim()}
                >
                  {loading ? "Saving…" : "Save name"}
                </Button>
                <Button variant="ghost" className="[@media(pointer:coarse)]:min-h-11" onClick={() => setPanel("none")}>
                  Cancel
                </Button>
              </div>
            </Panel>
          ) : null}

          {panel === "edit-plan" && selectedProject && canManageTenantPlans ? (
            <Panel className="p-5">
              <div className="mb-5 flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-heading text-xl font-semibold">Plan & quotas</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Editing <strong>{selectedProject.name}</strong>. Limits are fixed per plan tier
                    on the server.
                  </p>
                </div>
                <Button variant="ghost" size="sm" aria-label="Close" onClick={() => setPanel("none")}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  label="Plan tier"
                  htmlFor="project-plan-tier"
                  hint={
                    PLAN_NAME_OPTIONS.find((o) => o.value === planName)?.description ??
                    "Sets monthly message, agent, and webhook quotas."
                  }
                >
                  <select
                    id="project-plan-tier"
                    className="flex h-10 w-full rounded-sm border border-input bg-background px-3 py-2 text-sm"
                    value={planName}
                    onChange={(e) => setPlanName(e.target.value)}
                  >
                    {!PLAN_NAME_OPTIONS.some((o) => o.value === planName) && planName ? (
                      <option value={planName}>{planName}</option>
                    ) : null}
                    {PLAN_NAME_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}: {opt.description}
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField
                  label="Billing status"
                  htmlFor="project-billing-status"
                  hint={
                    BILLING_STATUS_OPTIONS.find((o) => o.value === billingStatus)?.description ??
                    "How this tenant is billed."
                  }
                >
                  <select
                    id="project-billing-status"
                    className="flex h-10 w-full rounded-sm border border-input bg-background px-3 py-2 text-sm"
                    value={billingStatus}
                    onChange={(e) => setBillingStatus(e.target.value)}
                  >
                    {!BILLING_STATUS_OPTIONS.some((o) => o.value === billingStatus) &&
                    billingStatus ? (
                      <option value={billingStatus}>{billingStatus}</option>
                    ) : null}
                    {BILLING_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}: {opt.description}
                      </option>
                    ))}
                  </select>
                </FormField>
                <p className="sm:col-span-2 text-xs text-muted-foreground">
                  In production, upgrades go through{" "}
                  <a href="/billing" className="font-medium text-primary underline-offset-2 hover:underline">
                    Billing (Stripe)
                  </a>
                  . This form is an operator override for self-hosted or dev tenants. It does not charge a card.
                  Compare tiers on{" "}
                  <Link href="/#pricing" className="font-medium text-primary underline-offset-2 hover:underline">
                    pricing
                  </Link>
                  .
                </p>
                <div className="sm:col-span-2 rounded-sm border border-border/60 bg-muted/30 p-3 text-sm text-muted-foreground tabular-nums">
                  <p className="font-medium text-foreground">{selectedPlanCatalog.label} limits</p>
                  <ul className="mt-2 space-y-1">
                    <li>Messages / month: {formatNumber(selectedPlanCatalog.messages)}</li>
                    <li>Agent invokes / month: {formatNumber(selectedPlanCatalog.agents)}</li>
                    <li>Webhook deliveries / month: {formatNumber(selectedPlanCatalog.webhooks)}</li>
                  </ul>
                </div>
              </div>
              <div className="mt-6 flex flex-wrap gap-2">
                <Button variant="neutral" className="[@media(pointer:coarse)]:min-h-11" onClick={() => void savePlan()} disabled={loading}>
                  {loading ? "Saving…" : "Save changes"}
                </Button>
                <Button variant="ghost" className="[@media(pointer:coarse)]:min-h-11" onClick={() => setPanel("none")}>
                  Cancel
                </Button>
              </div>
            </Panel>
          ) : null}

          {panel === "none" && selectedProject ? (
            <Panel className="p-5">
              <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-heading text-2xl font-semibold tracking-tight">
                      {selectedProject.name}
                    </h2>
                    {isDashboardActive ? (
                      <Badge variant="success">Dashboard active</Badge>
                    ) : null}
                  </div>
                  <p className="mt-1 font-mono text-xs text-muted-foreground">{selectedProject.id}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {selectedProject.created_at ? (
                      <>
                        Created{" "}
                        <time dateTime={selectedProject.created_at}>
                          {formatDateTime(selectedProject.created_at)}
                        </time>
                      </>
                    ) : (
                      "Created date not available"
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {!isDashboardActive ? (
                    <Button variant="neutral" size="sm" className="[@media(pointer:coarse)]:min-h-11" onClick={activateForDashboard}>
                      Use in dashboard
                      <ChevronRight className="ml-1 h-4 w-4" />
                    </Button>
                  ) : null}
                  {canRenameProject ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="[@media(pointer:coarse)]:min-h-11"
                      onClick={() => {
                        setName(selectedProject.name);
                        setPanel("edit-name");
                      }}
                    >
                      <Pencil className="mr-1.5 h-4 w-4" />
                      Rename
                    </Button>
                  ) : null}
                  {canManageTenantPlans ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="[@media(pointer:coarse)]:min-h-11"
                      onClick={() => {
                        syncPlanFormFromProject(selectedProject);
                        setPanel("edit-plan");
                      }}
                    >
                      <Pencil className="mr-1.5 h-4 w-4" />
                      Edit plan
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                <div className="rounded-sm border border-border/60 bg-muted/20 p-4">
                  <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Subscription
                  </h3>
                  {selectedProject.plan ? (
                    <>
                      <StatRow
                        label="Plan"
                        value={
                          <Badge variant="secondary">{selectedProject.plan.planName}</Badge>
                        }
                      />
                      <StatRow
                        label="Billing"
                        value={
                          <Badge variant="outline">{selectedProject.plan.billingStatus}</Badge>
                        }
                      />
                      <StatRow
                        label="Pricing version"
                        value={selectedProject.plan.pricingVersion}
                      />
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {canManageTenantPlans
                        ? "No plan on file. Use Edit plan to assign a tier."
                        : "No plan on file. Upgrade from Billing when payments are enabled."}
                    </p>
                  )}
                </div>

                <div className="rounded-sm border border-border/60 bg-muted/20 p-4">
                  <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Monthly quotas
                  </h3>
                  {selectedProject.plan ? (
                    <>
                      <StatRow
                        label="Messages"
                        value={formatNumber(selectedProject.plan.messageLimitMonthly)}
                      />
                      <StatRow
                        label="Agent invokes"
                        value={formatNumber(selectedProject.plan.agentInvokeLimitMonthly)}
                      />
                      <StatRow
                        label="Webhook deliveries"
                        value={formatNumber(selectedProject.plan.webhookDeliveryLimitMonthly)}
                      />
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {canManageTenantPlans
                        ? "No plan on file. Use Edit plan to assign a tier."
                        : "No plan on file. Upgrade from Billing when payments are enabled."}
                    </p>
                  )}
                </div>
              </div>

            </Panel>
          ) : null}

          {panel === "none" && !selectedProject ? (
            <Panel className="flex min-h-[280px] flex-col items-center justify-center border-dashed border-border/80 p-8 text-center">
              <FolderOpen className="mb-3 h-10 w-10 text-muted-foreground/50" />
              <h2 className="font-heading text-lg font-medium">Select a project</h2>
              <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                Choose a tenant from the list, or create one with <strong>New project</strong>.
              </p>
              {!adminJwt.trim() ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-4 [@media(pointer:coarse)]:min-h-11"
                  onClick={() => setPanel("session")}
                >
                  <Settings2 className="mr-1.5 h-4 w-4" />
                  Open session settings
                </Button>
              ) : null}
            </Panel>
          ) : null}
        </div>
      </div>
    </ConsoleShell>
  );
}

