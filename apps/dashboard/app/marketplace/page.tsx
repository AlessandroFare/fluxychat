"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import {
  CheckCircle2, Globe, Package, Puzzle, Search, Star, Store,
  Plus, Trash2, Download, Key, Cpu, Layers, Zap, ArrowUpRight,
  Bot, Sparkles, MessageSquare, Shield, BookOpen, Code, Boxes,
  Loader2, X, AlertCircle, ChevronDown,
} from "lucide-react";
import Link from "next/link";
import { ConsoleShell } from "../components/console-shell";
import { ConsolePageHeader } from "../components/console-page-header";
import { Panel } from "~/components/ui/Panel";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Badge } from "~/components/ui/badge";
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogClose } from "~/components/ui/dialog";
import { type LlmProvider } from "@fluxy-chat/sdk";
import { useDashboardSession } from "../components/dashboard-session";
import { SkeletonCard } from "../components/ui";
import { useClerkUser } from "@/lib/clerk-user";
import { fluxyUserIdFromClerk } from "@/lib/fluxy-clerk-user";
import { messageFromUnknown } from "@/lib/error-message";
import {
  listMarketplaceAgents,
  getMarketplaceStats,
  installMarketplaceAgent,
  uninstallMarketplaceAgent,
  listInstalledMarketplaceAgents,
  createAgentFromTemplate,
  publishMarketplaceAgent,
  submitMarketplaceAgentForReview,
  reviewMarketplaceAgent,
  listPublisherMarketplaceAgents,
  type MarketplaceAgent,
  type MarketplaceInstall,
  type MarketplaceStats,
} from "@/lib/marketplace-client";
import {
  installMcpApp,
  listInstalledMcpApps,
  listMcpAppsCatalog,
  uninstallMcpApp,
  type McpAppCatalogEntry,
  type McpAppInstall,
} from "@/lib/mcp-apps-client";
import {
  deleteProjectMarketplaceApp,
  listProjectMarketplaceApps,
  publishProjectMarketplaceApp,
  type ProjectMarketplaceApp,
} from "@/lib/marketplace-apps-client";

/* ─── Provider helpers ─── */

const BUILTIN_PROVIDERS: LlmProvider[] = [
  { id: "openai", name: "OpenAI", models: [
    { id: "gpt-4o", name: "GPT-4o", providerId: "openai", capabilities: ["chat", "vision", "function_calling"], maxTokens: 128000, costPer1kInput: 0.005, costPer1kOutput: 0.015 },
    { id: "gpt-4o-mini", name: "GPT-4o Mini", providerId: "openai", capabilities: ["chat", "function_calling"], maxTokens: 128000, costPer1kInput: 0.00015, costPer1kOutput: 0.0006 },
    { id: "o3", name: "o3", providerId: "openai", capabilities: ["chat", "reasoning"], maxTokens: 200000, costPer1kInput: 0.01, costPer1kOutput: 0.04 },
  ], supportsStreaming: true, requiresApiKey: true, docsUrl: "https://platform.openai.com/docs" },
  { id: "anthropic", name: "Anthropic", models: [
    { id: "claude-3.5-sonnet", name: "Claude 3.5 Sonnet", providerId: "anthropic", capabilities: ["chat", "vision", "function_calling"], maxTokens: 200000, costPer1kInput: 0.003, costPer1kOutput: 0.015 },
    { id: "claude-3.5-haiku", name: "Claude 3.5 Haiku", providerId: "anthropic", capabilities: ["chat", "vision"], maxTokens: 200000, costPer1kInput: 0.0008, costPer1kOutput: 0.004 },
  ], supportsStreaming: true, requiresApiKey: true, docsUrl: "https://docs.anthropic.com" },
  { id: "google", name: "Google", models: [
    { id: "gemini-2.0-flash", name: "Gemini 2.0 Flash", providerId: "google", capabilities: ["chat", "vision", "multimodal"], maxTokens: 1000000, costPer1kInput: 0.0001, costPer1kOutput: 0.0004 },
    { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", providerId: "google", capabilities: ["chat", "vision", "reasoning"], maxTokens: 2000000, costPer1kInput: 0.00125, costPer1kOutput: 0.005 },
  ], supportsStreaming: true, requiresApiKey: true, docsUrl: "https://ai.google.dev/docs" },
];

/* ─── Page layout ─── */

export default function MarketplacePage() {
  const [tab, setTab] = useState<"apps" | "templates" | "providers" | "mcp-apps">("templates");

  return (
    <ConsoleShell>
      <ConsolePageHeader
        title="Marketplace"
        description="Agent templates and MCP apps on the Worker. Apps tab persists manifests per project."
      />

      <div role="tablist" className="mt-6 flex gap-1 overflow-x-auto border-b border-border">
        {([
          { id: "apps", label: "App Marketplace", icon: Package },
          { id: "templates", label: "Agent Templates", icon: Puzzle },
          { id: "mcp-apps", label: "MCP Apps", icon: Boxes },
          { id: "providers", label: "AI Providers", icon: Cpu },
        ] as const).map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`-mb-px flex shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-4 [@media(pointer:coarse)]:min-h-11 ${tab === t.id ? "font-semibold" : ""}`}
            style={{ borderColor: tab === t.id ? "var(--fluxy-cta-color)" : "transparent", color: tab === t.id ? "var(--foreground)" : "var(--muted-foreground)" }}
          >
            <t.icon className="h-4 w-4" />
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" className="mt-6">
        {tab === "apps" && <AppMarketplaceTab />}
        {tab === "templates" && <AgentTemplateGallery />}
        {tab === "mcp-apps" && <McpAppsMarketplaceTab />}
        {tab === "providers" && <ProviderMarketplaceTab />}
      </div>
    </ConsoleShell>
  );
}

/* ─── Apps (Worker KV per project) ─── */

function AppMarketplaceTab() {
  const { adminJwt, hasHydrated } = useDashboardSession();
  const token = adminJwt.trim();
  const [apps, setApps] = useState<ProjectMarketplaceApp[]>([]);
  const [appName, setAppName] = useState("");
  const [appGrants, setAppGrants] = useState("chat:write");
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      const data = await listProjectMarketplaceApps(token);
      setApps(data.apps ?? []);
      setError(null);
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Failed to load apps"));
    }
  }, [token]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loader sets loading/error synchronously; data itself arrives from async callbacks
    void load();
  }, [load]);

  async function handlePublish() {
    if (!token || !appName.trim()) return;
    setBusy(true);
    setNotice(null);
    try {
      await publishProjectMarketplaceApp(token, {
        name: appName.trim(),
        permissions: appGrants.split(",").map((g) => g.trim()).filter(Boolean),
      });
      setAppName("");
      setAppGrants("chat:write");
      setNotice("App saved on the Worker for this project.");
      await load();
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Publish failed"));
    } finally {
      setBusy(false);
    }
  }

  const filtered = search ? apps.filter((a) => a.name.toLowerCase().includes(search.toLowerCase())) : apps;

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Manifests persist in Worker KV for the active project (`/admin/marketplace/apps`). Agent
        templates and MCP installs are separate tabs.
      </p>
      {hasHydrated && !token ? <p className="text-sm text-muted-foreground">Admin JWT required.</p> : null}
      {error ? (
        <div role="alert">
          <p className="text-sm text-destructive">{error}</p>
          {apps.length === 0 ? (
            <Button onClick={() => void load()} size="sm" variant="outline" className="mt-2 [@media(pointer:coarse)]:min-h-11">
              Retry
            </Button>
          ) : null}
        </div>
      ) : null}
      {notice ? <p className="text-sm text-[var(--accent-text)]" role="status">{notice}</p> : null}
      <Panel className="p-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Package className="h-4 w-4" /> Publish a new app
        </h3>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <div>
            <label htmlFor="market-app-name" className="mb-1 block text-xs font-medium text-muted-foreground">App name</label>
            <Input id="market-app-name" value={appName} onChange={(e) => setAppName(e.target.value)} placeholder="App name" className="max-w-[160px]" />
          </div>
          <div>
            <label htmlFor="market-app-grants" className="mb-1 block text-xs font-medium text-muted-foreground">Permissions (grants)</label>
            <Input id="market-app-grants" value={appGrants} onChange={(e) => setAppGrants(e.target.value)} placeholder="grants: chat:write, chat:read" className="max-w-[200px] font-mono text-xs" />
          </div>
          <Button onClick={() => void handlePublish()} size="sm" className="[@media(pointer:coarse)]:min-h-11" disabled={busy || !token} aria-describedby={!appName.trim() ? "market-app-name-hint" : undefined}>
            {busy ? "Saving…" : "Publish"}
          </Button>
        </div>
        {!appName.trim() ? (
          <p id="market-app-name-hint" className="mt-2 text-xs text-muted-foreground">App name is required.</p>
        ) : null}
      </Panel>

      <div>
        <label htmlFor="market-app-search" className="mb-1 block text-xs font-medium text-muted-foreground">Search apps</label>
        <div className="flex gap-2 items-center">
          <Search className="h-4 w-4 text-muted-foreground" />
          <Input id="market-app-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search apps..." className="max-w-xs" />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {filtered.length === 0 ? (
          <p className="col-span-full text-sm text-muted-foreground">{apps.length === 0 ? "No published apps yet. Create one above." : "No matches."}</p>
        ) : filtered.map((a) => (
          <Panel key={a.appId} className="p-4">
            <h4 className="flex items-center gap-1.5 text-sm font-medium">
              <Store className="h-3.5 w-3.5" /> {a.name}
            </h4>
            <p className="text-xs text-muted-foreground">{a.description || "No description"}</p>
            <p className="text-xs tabular-nums text-muted-foreground">v{a.version}</p>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {a.permissions.map((g) => (
                <Badge key={g} variant="outline" className="text-[11px]">{g}</Badge>
              ))}
            </div>
            <Button
              size="sm"
              variant="outline"
              aria-label={`Remove ${a.name}`}
              className="mt-3 [@media(pointer:coarse)]:min-h-11"
              onClick={() => {
                void deleteProjectMarketplaceApp(token, a.appId).then(load).catch((err: unknown) => {
                  setError(messageFromUnknown(err, "Delete failed"));
                });
              }}
            >
              <Trash2 className="h-3 w-3 mr-1" /> Remove
            </Button>
          </Panel>
        ))}
      </div>
    </div>
  );
}

/* ─── Agent Template Gallery (production) ─── */

const CATEGORIES = ["general", "support", "onboarding", "moderation", "analytics", "sales", "developer", "productivity"];
const SORT_OPTIONS = [
  { value: "", label: "Popular" },
  { value: "rating", label: "Top rated" },
  { value: "newest", label: "Newest" },
  { value: "name", label: "Name A-Z" },
];

const CATEGORY_ICONS: Record<string, typeof Bot> = {
  general: Bot,
  support: MessageSquare,
  onboarding: BookOpen,
  moderation: Shield,
  analytics: Layers,
  sales: Zap,
  developer: Code,
  productivity: Sparkles,
};

function AgentTemplateGallery() {
  const { adminJwt, memberJwt, activeProject, hasHydrated } = useDashboardSession();
  const { user: clerkUser } = useClerkUser();
  const memberUserId = clerkUser?.id ? fluxyUserIdFromClerk(clerkUser.id) : "dashboard";
  const token = (adminJwt || memberJwt).trim();

  const [agents, setAgents] = useState<MarketplaceAgent[]>([]);
  const [installedIds, setInstalledIds] = useState<Set<string>>(new Set());
  const [stats, setStats] = useState<MarketplaceStats | null>(null);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedAgent, setSelectedAgent] = useState<MarketplaceAgent | null>(null);
  const [deployingId, setDeployingId] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [showPublish, setShowPublish] = useState(false);
  const [pubName, setPubName] = useState("");
  const [pubSlug, setPubSlug] = useState("");
  const [pubDescription, setPubDescription] = useState("");
  const [pubCategory, setPubCategory] = useState("general");
  const [pubSystemPrompt, setPubSystemPrompt] = useState("");
  const [pubVersion, setPubVersion] = useState("1.0.0");
  const [publishing, setPublishing] = useState(false);
  const [myAgents, setMyAgents] = useState<MarketplaceAgent[]>([]);
  const [reviewBusy, setReviewBusy] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const [agentList, marketplaceStats] = await Promise.all([
        listMarketplaceAgents({
          category: category || undefined,
          search: search || undefined,
          sort: sort || undefined,
          token: token || undefined,
        }),
        getMarketplaceStats(token || undefined),
      ]);
      setAgents(agentList);
      setStats(marketplaceStats);

      if (token) {
        const [installed, publisherAgents] = await Promise.all([
          listInstalledMarketplaceAgents(token),
          listPublisherMarketplaceAgents(token),
        ]);
        setInstalledIds(new Set(installed.map((i) => i.agentId)));
        setMyAgents(publisherAgents);
      }
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Failed to load marketplace"));
    } finally {
      setLoading(false);
    }
  }, [category, search, sort, token]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loader sets loading/error synchronously; data itself arrives from async callbacks
    void fetchData();
  }, [fetchData]);

  const filteredAgents = useMemo(() => {
    let result = agents;
    if (category) result = result.filter((a) => a.category === category);
    if (search) {
      const q = search.toLowerCase();
      result = result.filter((a) => a.name.toLowerCase().includes(q) || a.description?.toLowerCase().includes(q));
    }
    if (sort === "rating") result = [...result].sort((a, b) => b.avgRating - a.avgRating);
    else if (sort === "newest") result = [...result].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    else if (sort === "name") result = [...result].sort((a, b) => a.name.localeCompare(b.name));
    else result = [...result].sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0) || b.installCount - a.installCount);
    return result;
  }, [agents, category, search, sort]);

  const handlePublish = async () => {
    if (!token) {
      setError("Admin JWT required. Configure a project first.");
      return;
    }
    if (!pubName.trim() || !pubSlug.trim()) {
      setError("Name and slug are required.");
      return;
    }
    setPublishing(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const result = await publishMarketplaceAgent(token, {
        name: pubName.trim(),
        slug: pubSlug.trim().toLowerCase().replace(/\s+/g, "-"),
        description: pubDescription || undefined,
        category: pubCategory,
        systemPrompt: pubSystemPrompt || undefined,
        version: pubVersion,
        configTemplate: { model: "gpt-4o-mini", provider: "openai" },
        tags: ["dashboard"],
      });
      setSuccessMsg(`Template "${pubName}" created as draft (${result.id}). Submit for review when ready.`);
      setPubName("");
      setPubSlug("");
      setPubDescription("");
      setPubSystemPrompt("");
      setShowPublish(false);
      await fetchData();
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Publish failed"));
    } finally {
      setPublishing(false);
    }
  };

  const handleSubmitReview = async (agentId: string) => {
    if (!token) return;
    setReviewBusy(agentId);
    setError(null);
    try {
      await submitMarketplaceAgentForReview(token, agentId);
      setSuccessMsg("Submitted for review.");
      await fetchData();
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Submit failed"));
    } finally {
      setReviewBusy(null);
    }
  };

  const handleApproveAgent = async (agentId: string) => {
    if (!token) return;
    setReviewBusy(agentId);
    try {
      await reviewMarketplaceAgent(token, agentId, "published");
      setSuccessMsg("Agent published to marketplace.");
      await fetchData();
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Review failed"));
    } finally {
      setReviewBusy(null);
    }
  };

  const handleInstall = async (agent: MarketplaceAgent) => {
    if (!token) {
      setError("Admin JWT required. Configure a project first.");
      return;
    }
    setDeployingId(agent.id);
    setError(null);
    setSuccessMsg(null);
    try {
      await installMarketplaceAgent(token, agent.id, { installedBy: memberUserId });
      await createAgentFromTemplate(token, agent);
      setInstalledIds((p) => new Set([...p, agent.id]));
      setSuccessMsg(`"${agent.name}" deployed in project.`);
      void fetchData();
    } catch (err: unknown) {
      setError(messageFromUnknown(err, `Failed to deploy "${agent.name}"`));
    } finally {
      setDeployingId(null);
    }
  };

  const handleUninstall = async (agent: MarketplaceAgent) => {
    if (!token) return;
    setError(null);
    try {
      await uninstallMarketplaceAgent(token, agent.id);
      setInstalledIds((p) => { const n = new Set(p); n.delete(agent.id); return n; });
      setSuccessMsg(`"${agent.name}" uninstalled.`);
      void fetchData();
    } catch (err: unknown) {
      setError(messageFromUnknown(err, `Failed to uninstall "${agent.name}"`));
    }
  };

  if ((!hasHydrated || loading) && agents.length === 0) {
    return (
      <div className="space-y-3" aria-busy="true">
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="flex items-start gap-2 rounded-sm border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
          {agents.length === 0 ? (
            <Button size="sm" variant="outline" className="ml-2 shrink-0 [@media(pointer:coarse)]:min-h-11" onClick={() => void fetchData()}>
              Retry
            </Button>
          ) : null}
          <button onClick={() => setError(null)} aria-label="Dismiss error" className="ml-auto inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center"><X className="h-4 w-4" /></button>
        </div>
      )}
      {successMsg && (
        <div className="flex items-center gap-2 rounded-sm border border-border bg-card p-3 text-sm text-foreground" role="status">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--accent-text)]" />
          <span>{successMsg}</span>
          <button onClick={() => setSuccessMsg(null)} aria-label="Dismiss message" className="ml-auto inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center"><X className="h-4 w-4" /></button>
        </div>
      )}

      {token && (
        <Panel className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold">Publish agent template</h3>
              <p className="text-xs text-muted-foreground">Create a draft, then submit for review to list in the gallery.</p>
            </div>
            <Button size="sm" variant="outline" className="[@media(pointer:coarse)]:min-h-11" aria-expanded={showPublish} onClick={() => setShowPublish((v) => !v)}>
              {showPublish ? "Hide" : "New template"}
            </Button>
          </div>
          {showPublish && (
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <label htmlFor="market-tpl-name" className="mb-1 block text-xs font-medium text-muted-foreground">Name</label>
                <Input id="market-tpl-name" placeholder="Name" value={pubName} onChange={(e) => setPubName(e.target.value)} />
              </div>
              <div>
                <label htmlFor="market-tpl-slug" className="mb-1 block text-xs font-medium text-muted-foreground">Slug</label>
                <Input id="market-tpl-slug" placeholder="Slug" value={pubSlug} onChange={(e) => setPubSlug(e.target.value)} />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="market-tpl-description" className="mb-1 block text-xs font-medium text-muted-foreground">Description</label>
                <Input id="market-tpl-description" placeholder="Description" value={pubDescription} onChange={(e) => setPubDescription(e.target.value)} />
              </div>
              <div>
                <label htmlFor="market-tpl-category" className="mb-1 block text-xs font-medium text-muted-foreground">Category</label>
                <select id="market-tpl-category" className="w-full rounded-sm border border-border bg-background px-2 py-1.5 text-sm [@media(pointer:coarse)]:min-h-11" value={pubCategory} onChange={(e) => setPubCategory(e.target.value)}>
                  {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="market-tpl-version" className="mb-1 block text-xs font-medium text-muted-foreground">Version</label>
                <Input id="market-tpl-version" placeholder="Version" value={pubVersion} onChange={(e) => setPubVersion(e.target.value)} />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="market-tpl-prompt" className="mb-1 block text-xs font-medium text-muted-foreground">System prompt (optional)</label>
                <Input id="market-tpl-prompt" placeholder="System prompt (optional)" value={pubSystemPrompt} onChange={(e) => setPubSystemPrompt(e.target.value)} />
              </div>
              <Button size="sm" className="[@media(pointer:coarse)]:min-h-11" disabled={publishing} onClick={() => void handlePublish()}>
                {publishing ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <Plus className="h-3 w-3 mr-1" />}
                Publish draft
              </Button>
            </div>
          )}
          {myAgents.length > 0 && (
            <div className="border-t border-border pt-3 space-y-2">
              <p className="text-xs font-medium text-muted-foreground">Your templates</p>
              {myAgents.map((a) => (
                <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>{a.name} <Badge variant="outline" className="ml-1 text-[11px]">{a.status}</Badge></span>
                  <div className="flex gap-1">
                    {a.status === "draft" && (
                      <Button size="sm" variant="outline" className="[@media(pointer:coarse)]:min-h-11" disabled={reviewBusy === a.id} onClick={() => void handleSubmitReview(a.id)}>
                        Submit for review
                      </Button>
                    )}
                    {a.status === "review" && (
                      <Button size="sm" variant="default" className="[@media(pointer:coarse)]:min-h-11" disabled={reviewBusy === a.id} onClick={() => void handleApproveAgent(a.id)}>
                        Approve &amp; publish
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-full sm:basis-auto">
          <label htmlFor="market-tpl-search" className="mb-1 block text-xs font-medium text-muted-foreground">Search templates</label>
          <div className="flex items-center gap-2">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <Input
              id="market-tpl-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search templates..."
              className="max-w-xs"
            />
          </div>
        </div>
        <div>
          <label htmlFor="market-tpl-filter-category" className="mb-1 block text-xs font-medium text-muted-foreground">Category</label>
          <select
            id="market-tpl-filter-category"
            className="rounded-sm border border-border bg-background px-3 py-2 text-sm [@media(pointer:coarse)]:min-h-11"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">All categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{c.charAt(0).toUpperCase() + c.slice(1)}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="market-tpl-sort" className="mb-1 block text-xs font-medium text-muted-foreground">Sort</label>
          <select
            id="market-tpl-sort"
            className="rounded-sm border border-border bg-background px-3 py-2 text-sm [@media(pointer:coarse)]:min-h-11"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          >
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
        <Button size="sm" variant="outline" className="[@media(pointer:coarse)]:min-h-11" onClick={fetchData} disabled={loading}>
          {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
          Refresh
        </Button>
      </div>

      {stats && (
        <div className="flex flex-wrap gap-4 text-xs tabular-nums text-muted-foreground">
          <span>{stats.totalAgents} templates</span>
          <span>{stats.totalInstalls} total installs</span>
          {stats.avgRating > 0 && <span>{stats.avgRating.toFixed(1)} avg rating</span>}
        </div>
      )}

      {filteredAgents.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-16 text-center">
          <Puzzle className="h-10 w-10 text-muted-foreground/40" />
          <p className="text-sm text-muted-foreground">
            {agents.length === 0
              ? "No agent templates published yet."
              : "No templates match your filters."}
          </p>
          {agents.length === 0 && token && (
            <p className="text-xs text-muted-foreground">
              Use <strong>Publish agent template</strong> above to create your first draft.
            </p>
          )}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredAgents.map((agent) => {
            const isInstalled = installedIds.has(agent.id);
            const CatIcon = CATEGORY_ICONS[agent.category] || Bot;
            const isDeploying = deployingId === agent.id;

            return (
              <Panel key={agent.id} className="group relative flex flex-col overflow-hidden p-0">
                <button
                  onClick={() => setSelectedAgent(agent)}
                  className="flex flex-1 flex-col p-4 text-left transition-colors hover:bg-muted/20"
                >
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm border border-border bg-muted">
                      <CatIcon className="h-5 w-5 text-primary" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="truncate text-sm font-semibold">{agent.name}</h3>
                        {agent.featured && (
                          <Badge variant="default" className="text-[11px]">Featured</Badge>
                        )}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                        {agent.description || "No description"}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2 text-[10px] tabular-nums text-muted-foreground">
                    <Badge variant="outline" className="text-[11px]">
                      {agent.category}
                    </Badge>
                    <span>v{agent.version}</span>
                    {agent.installCount > 0 && (
                      <span className="flex items-center gap-1">
                        <Download className="h-3 w-3" /> {agent.installCount}
                      </span>
                    )}
                    {agent.avgRating > 0 && (
                      <span className="flex items-center gap-1">
                        <Star className="h-3 w-3 fill-amber-400 text-amber-400" /> {agent.avgRating.toFixed(1)}
                      </span>
                    )}
                  </div>

                  {agent.tags && agent.tags.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {agent.tags.slice(0, 3).map((t) => (
                        <Badge key={t} variant="outline" className="text-[11px]">{t}</Badge>
                      ))}
                      {agent.tags.length > 3 && (
                        <span className="text-[11px] tabular-nums text-muted-foreground">+{agent.tags.length - 3}</span>
                      )}
                    </div>
                  )}
                </button>

                <div className="flex items-center gap-1 border-t border-border px-4 py-2.5">
                  <Button
                    size="sm"
                    variant={isInstalled ? "secondary" : "default"}
                    className="flex-1 text-xs [@media(pointer:coarse)]:min-h-11"
                    disabled={!token || isDeploying}
                    aria-describedby={!token && hasHydrated ? `install-hint-${agent.id}` : undefined}
                    onClick={() => isInstalled ? handleUninstall(agent) : handleInstall(agent)}
                  >
                    {isDeploying ? (
                      <><Loader2 className="h-3 w-3 animate-spin mr-1" /> Deploying...</>
                    ) : isInstalled ? (
                      <><CheckCircle2 className="h-3 w-3 mr-1" /> Installed</>
                    ) : (
                      <><Download className="h-3 w-3 mr-1" /> Install in 1-click</>
                    )}
                  </Button>
                  {!token && hasHydrated ? (
                    <span id={`install-hint-${agent.id}`} className="sr-only">Admin JWT required to install.</span>
                  ) : null}
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`View ${agent.name} details`}
                    className="min-h-11 min-w-11 p-0"
                    onClick={() => setSelectedAgent(agent)}
                  >
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </Panel>
            );
          })}
        </div>
      )}

      {selectedAgent && (
        <AgentTemplateDetail
          agent={selectedAgent}
          isInstalled={installedIds.has(selectedAgent.id)}
          token={token}
          memberUserId={memberUserId}
          onClose={() => setSelectedAgent(null)}
          onInstall={(a) => { void handleInstall(a); setSelectedAgent(null); }}
          onUninstall={(a) => { void handleUninstall(a); setSelectedAgent(null); }}
        />
      )}
    </div>
  );
}

/* ─── Agent Template Detail Dialog ─── */

function AgentTemplateDetail({
  agent,
  isInstalled,
  token,
  memberUserId,
  onClose,
  onInstall,
  onUninstall,
}: {
  agent: MarketplaceAgent;
  isInstalled: boolean;
  token: string;
  memberUserId: string;
  onClose: () => void;
  onInstall: (agent: MarketplaceAgent) => void;
  onUninstall: (agent: MarketplaceAgent) => void;
}) {
  const CatIcon = CATEGORY_ICONS[agent.category] || Bot;
  const [deploying, setDeploying] = useState(false);

  const handleAction = async () => {
    setDeploying(true);
    try {
      if (isInstalled) {
        await onUninstall(agent);
      } else {
        await onInstall(agent);
      }
    } finally {
      setDeploying(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <div className="flex items-start gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-sm border border-border bg-muted">
              <CatIcon className="h-7 w-7 text-primary" />
            </div>
            <div className="min-w-0 flex-1">
              <DialogTitle className="text-lg">{agent.name}</DialogTitle>
              <DialogDescription className="mt-1">
                {agent.description || "No description"}
              </DialogDescription>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs tabular-nums text-muted-foreground">
                <Badge variant="outline" className="text-[11px]">{agent.category}</Badge>
                <span>v{agent.version}</span>
                {agent.installCount > 0 && (
                  <span className="flex items-center gap-1"><Download className="h-3 w-3" /> {agent.installCount} installs</span>
                )}
                {agent.avgRating > 0 && (
                  <span className="flex items-center gap-1"><Star className="h-3 w-3 fill-amber-400 text-amber-400" /> {agent.avgRating.toFixed(1)}</span>
                )}
              </div>
            </div>
          </div>
        </DialogHeader>

        <div className="max-h-80 space-y-4 overflow-y-auto">
          {agent.longDescription && (
            <div>
              <h4 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">About</h4>
              <p className="whitespace-pre-wrap text-sm">{agent.longDescription}</p>
            </div>
          )}

          {agent.systemPrompt && (
            <div>
              <h4 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">System prompt</h4>
              <pre className="max-h-32 overflow-y-auto whitespace-pre-wrap rounded-sm bg-muted/30 p-3 text-xs font-mono text-muted-foreground">
                {agent.systemPrompt}
              </pre>
            </div>
          )}

          {agent.tags && agent.tags.length > 0 && (
            <div>
              <h4 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Tags</h4>
              <div className="flex flex-wrap gap-1">
                {agent.tags.map((t) => (
                  <Badge key={t} variant="outline" className="text-[10px]">{t}</Badge>
                ))}
              </div>
            </div>
          )}

          {agent.tools && agent.tools.length > 0 && (
            <div>
              <h4 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Tools</h4>
              <div className="flex flex-wrap gap-1">
                {(agent.tools as Array<{ name?: string; description?: string }>).map((t, i) => (
                  <Badge key={i} variant="secondary" className="text-[10px]">{t.name || `tool_${i}`}</Badge>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-sm bg-muted/20 p-2">
              <span className="text-muted-foreground">Model</span>
              <p className="font-medium">{(agent.configTemplate.model as string) || "gpt-4o-mini"}</p>
            </div>
            <div className="rounded-sm bg-muted/20 p-2">
              <span className="text-muted-foreground">Provider</span>
              <p className="font-medium">{(agent.configTemplate.provider as string) || "openai"}</p>
            </div>
            <div className="rounded-sm bg-muted/20 p-2">
              <span className="text-muted-foreground">Pricing</span>
              <p className="font-medium capitalize">{agent.pricing}</p>
            </div>
            <div className="rounded-sm bg-muted/20 p-2">
              <span className="text-muted-foreground">Published</span>
              <time dateTime={agent.createdAt} className="block font-medium tabular-nums">{new Date(agent.createdAt).toLocaleDateString()}</time>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
          <p className="text-xs text-muted-foreground">
            {isInstalled
              ? "Installed in current project. Uninstall to remove."
              : "Deploy this agent template to your project with 1 click."}
          </p>
          <Button
            size="sm"
            variant={isInstalled ? "secondary" : "default"}
            className="[@media(pointer:coarse)]:min-h-11"
            disabled={!token || deploying}
            onClick={handleAction}
          >
            {deploying ? (
              <><Loader2 className="h-3 w-3 animate-spin mr-1" /> {isInstalled ? "Removing..." : "Deploying..."}</>
            ) : isInstalled ? (
              <><Trash2 className="h-3 w-3 mr-1" /> Uninstall</>
            ) : (
              <><Download className="h-3 w-3 mr-1" /> Deploy to project</>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ─── Providers (SDK demo) ─── */

function ProviderMarketplaceTab() {
  return (
    <div className="space-y-6">
      <Panel className="p-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Key className="h-4 w-4" /> LLM keys
        </h3>
        <p className="mt-2 text-sm text-muted-foreground">
          Provider keys belong on the Worker, not in this tab. Store them under Agents → LLM keys.
        </p>
        <Link
          href="/agents/llm-keys"
          className="mt-3 inline-flex text-sm font-medium text-brand underline underline-offset-2"
        >
          Open LLM keys
        </Link>
      </Panel>
      <Panel className="p-4">
        <h3 className="text-sm font-semibold">Catalog</h3>
        <p className="mt-1 text-xs text-muted-foreground">Reference pricing only. Billing is on the provider.</p>
        <div className="mt-3 space-y-3">
          {BUILTIN_PROVIDERS.map((p) => (
            <div key={p.id} className="rounded-sm border border-border p-3">
              <p className="text-sm font-medium">{p.name}</p>
              <p className="text-[10px] text-muted-foreground">{p.models.map((m) => m.id).join(" · ")}</p>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}

/* ─── MCP Apps marketplace (curated + 1-click install) ─── */

function McpAppsMarketplaceTab() {
  const { adminJwt, hasHydrated } = useDashboardSession();
  const token = adminJwt.trim();

  const [apps, setApps] = useState<McpAppCatalogEntry[]>([]);
  const [installed, setInstalled] = useState<McpAppInstall[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [agentId, setAgentId] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const catalog = await listMcpAppsCatalog();
      setApps(catalog.apps ?? []);
      if (token) {
        const inst = await listInstalledMcpApps(token);
        setInstalled(inst.installed ?? []);
      }
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Failed to load MCP apps"));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loader sets loading/error synchronously; data itself arrives from async callbacks
    void loadAll();
  }, [loadAll]);

  const installedIds = useMemo(() => new Set(installed.map((i) => i.appId)), [installed]);

  async function handleInstall(appId: string) {
    if (!token) {
      setError("Admin JWT required.");
      return;
    }
    setBusy(appId);
    setNotice(null);
    try {
      await installMcpApp(token, appId, agentId.trim() || undefined);
      setNotice("MCP app installed. Tools registered in MCP identity.");
      await loadAll();
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Install failed"));
    } finally {
      setBusy(null);
    }
  }

  async function handleUninstall(appId: string) {
    if (!token) return;
    setBusy(`un-${appId}`);
    try {
      await uninstallMcpApp(token, appId, agentId.trim() || undefined);
      setNotice("MCP app uninstalled.");
      await loadAll();
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Uninstall failed"));
    } finally {
      setBusy(null);
    }
  }

  if (!hasHydrated || loading) {
    return (
      <div className="space-y-3" aria-busy="true">
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="flex items-start gap-2 rounded-sm border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive" role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
          {apps.length === 0 ? (
            <Button size="sm" variant="outline" className="ml-2 shrink-0 [@media(pointer:coarse)]:min-h-11" onClick={() => void loadAll()}>
              Retry
            </Button>
          ) : null}
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss error" className="ml-auto inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center"><X className="h-4 w-4" /></button>
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-sm border border-border bg-card p-3 text-sm text-foreground" role="status">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--accent-text)]" />
          <span>{notice}</span>
        </div>
      )}

      <Panel className="p-4 space-y-2 max-w-md">
        <label htmlFor="market-mcp-agent-id" className="block text-xs font-medium text-muted-foreground">Optional agent ID to scope the install (leave empty for project-wide).</label>
        <Input id="market-mcp-agent-id" placeholder="Agent ID (optional)" value={agentId} onChange={(e) => setAgentId(e.target.value)} />
      </Panel>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {apps.map((app) => {
          const isInstalled = installedIds.has(app.id);
          const isBusy = busy === app.id || busy === `un-${app.id}`;
          return (
            <Panel key={app.id} className="flex flex-col p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">{app.name}</h3>
                  <p className="text-xs text-muted-foreground">{app.vendor}</p>
                </div>
                {app.verified && <Badge variant="default" className="text-[11px]">Verified</Badge>}
                {app.auditGrade && (
                  <Badge
                    variant="outline"
                    className={`text-[11px] font-mono ${app.auditGrade === "A" || app.auditGrade === "B" ? "border-[var(--accent-text)] text-[var(--accent-text)]" : app.auditSeverityCritical ? "border-destructive/40 text-destructive" : ""}`}
                    title={
                      [
                        app.auditScore != null ? `Score ${app.auditScore}` : null,
                        app.auditScannedAt ? `Scanned ${new Date(app.auditScannedAt).toLocaleDateString()}` : null,
                        app.auditSeverityCritical ? `${app.auditSeverityCritical} critical findings` : null,
                      ].filter(Boolean).join(" · ") || undefined
                    }
                  >
                    Audit {app.auditGrade}
                  </Badge>
                )}
              </div>
              <p className="mt-2 flex-1 text-xs text-muted-foreground line-clamp-3">{app.description}</p>
              {app.docsUrl ? (
                <a
                  href={app.docsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 text-[11px] underline underline-offset-2"
                >
                  Connect docs
                </a>
              ) : null}
              {app.connectUrlEu ? (
                <p className="mt-1 font-mono text-[10px] text-muted-foreground">
                  EU {app.connectUrlEu}
                  {app.connectUrlUs ? ` · US ${app.connectUrlUs}` : ""}
                </p>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-1">
                {app.tools.slice(0, 3).map((t) => (
                  <Badge key={t} variant="outline" className="text-[11px]">{t}</Badge>
                ))}
              </div>
              <Button
                size="sm"
                className="mt-3 w-full [@media(pointer:coarse)]:min-h-11"
                variant={isInstalled ? "secondary" : "default"}
                disabled={!token || isBusy}
                aria-describedby={!token && hasHydrated ? `mcp-install-hint-${app.id}` : undefined}
                onClick={() => void (isInstalled ? handleUninstall(app.id) : handleInstall(app.id))}
              >
                {isBusy ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : null}
                {isInstalled ? "Uninstall" : "Install 1-click"}
              </Button>
              {!token && hasHydrated ? (
                <span id={`mcp-install-hint-${app.id}`} className="mt-1 text-[11px] text-muted-foreground">Admin JWT required.</span>
              ) : null}
            </Panel>
          );
        })}
      </div>

      {apps.length === 0 && (
        <p className="text-center text-sm text-muted-foreground py-8">No curated MCP apps in catalog yet.</p>
      )}
    </div>
  );
}
