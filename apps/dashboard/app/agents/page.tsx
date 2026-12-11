"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bot, Download, Loader2, Puzzle, RefreshCw, Sparkles } from "lucide-react";
import { ConsoleFeedback } from "@/app/components/console-feedback";
import { EmptyState, Panel, SkeletonCard } from "@/app/components/ui";
import { Button } from "~/components/ui/button";
import { Badge } from "~/components/ui/badge";
import { useDashboardSession } from "../components/dashboard-session";
import {
  createAgentFromTemplate,
  listMarketplaceAgents,
  type MarketplaceAgent,
} from "@/lib/marketplace-client";
import { messageFromUnknown } from "@/lib/error-message";

const STARTER_TEMPLATES: MarketplaceAgent[] = [
  {
    id: "starter-support",
    publisherId: "fluxy",
    name: "Support assistant",
    slug: "support-assistant",
    description: "Answers FAQs and escalates to humans when confidence is low.",
    longDescription: null,
    category: "support",
    iconUrl: null,
    configTemplate: { provider: "openai", model: "gpt-4o-mini" },
    systemPrompt: "You are a helpful support agent. Be concise and escalate when unsure.",
    tools: null,
    integrations: null,
    pricing: "free",
    pricingConfig: null,
    version: "1.0.0",
    status: "published",
    installCount: 0,
    avgRating: 0,
    reviewCount: 0,
    featured: true,
    tags: ["support", "hitl"],
    createdAt: "",
    updatedAt: "",
  },
  {
    id: "starter-sales",
    publisherId: "fluxy",
    name: "Sales copilot",
    slug: "sales-copilot",
    description: "Qualifies leads and summarizes conversations for CRM handoff.",
    longDescription: null,
    category: "sales",
    iconUrl: null,
    configTemplate: { provider: "openai", model: "gpt-4o-mini" },
    systemPrompt: "You qualify inbound leads and capture contact details professionally.",
    tools: null,
    integrations: null,
    pricing: "free",
    pricingConfig: null,
    version: "1.0.0",
    status: "published",
    installCount: 0,
    avgRating: 0,
    reviewCount: 0,
    featured: false,
    tags: ["sales"],
    createdAt: "",
    updatedAt: "",
  },
];

/** Category already renders as its own chip: drop it (and repeats) from the tag list. */
function templateTags(template: MarketplaceAgent): string[] {
  const category = String(template.category || "").toLowerCase();
  return [...new Set(template.tags ?? [])]
    .filter((tag) => tag.toLowerCase() !== category)
    .slice(0, 2);
}

type CatalogState = "loading" | "ready" | "empty" | "error";

export default function AgentsIndexPage() {
  const router = useRouter();
  const { adminJwt, memberJwt } = useDashboardSession();
  const token = adminJwt.trim() || memberJwt.trim();
  const [templates, setTemplates] = useState<MarketplaceAgent[]>([]);
  const [catalogState, setCatalogState] = useState<CatalogState>("loading");
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [deployingId, setDeployingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadTemplates = useCallback(async () => {
    setCatalogState("loading");
    setCatalogError(null);
    try {
      const remote = await listMarketplaceAgents({ sort: "featured", limit: 12 });
      if (remote.length > 0) {
        setTemplates(remote);
        setCatalogState("ready");
      } else {
        setTemplates([]);
        setCatalogState("empty");
      }
    } catch (err: unknown) {
      setCatalogError(messageFromUnknown(err, "Could not load agent templates"));
      setCatalogState("error");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loader sets loading/error synchronously; data itself arrives from async callbacks
    void loadTemplates();
  }, [loadTemplates]);

  async function installTemplate(template: MarketplaceAgent) {
    if (!token) {
      setError("Connect a project session first (Onboarding or Projects).");
      return;
    }
    setDeployingId(template.id);
    setError(null);
    try {
      const res = await createAgentFromTemplate(token, template);
      setNotice(`Installed "${template.name}".`);
      if (res.agent?.id) {
        router.push(`/agents/${res.agent.id}`);
      }
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Install failed"));
    } finally {
      setDeployingId(null);
    }
  }

  function renderTemplateRow(template: MarketplaceAgent) {
    const busy = deployingId === template.id;
    const hintId = `install-hint-${template.id}`;
    return (
      <li key={template.id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-start">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm border border-border bg-surface-muted">
            {template.featured ? (
              <Sparkles className="h-5 w-5 text-primary" aria-hidden />
            ) : (
              <Bot className="h-5 w-5 text-primary" aria-hidden />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h4 className="text-sm font-semibold text-foreground">{template.name}</h4>
            {template.slug ? (
              <p className="mt-0.5 font-mono text-xs text-muted-foreground">@{template.slug}</p>
            ) : null}
            <p className="mt-1 break-words text-sm text-muted-foreground">
              {template.description || "No description provided."}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {template.category ? (
                <Badge variant="outline">{template.category}</Badge>
              ) : null}
              {templateTags(template).map((tag) => (
                <Badge key={tag} variant="secondary">
                  {tag}
                </Badge>
              ))}
              {template.featured ? (
                <Badge variant="outline" className="font-semibold text-foreground">
                  Featured
                </Badge>
              ) : null}
              {template.version ? (
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  v{template.version}
                </span>
              ) : null}
            </div>
          </div>
        </div>
        <div className="shrink-0 sm:w-44">
          <Button
            size="sm"
            variant={template.featured ? "default" : "outline"}
            className="w-full [@media(pointer:coarse)]:min-h-11"
            disabled={!token || busy}
            aria-describedby={!token ? hintId : undefined}
            onClick={() => void installTemplate(template)}
          >
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Download className="mr-2 h-4 w-4" aria-hidden />}
            Install 1-click
          </Button>
          {!token ? (
            <p id={hintId} className="mt-1.5 text-xs text-muted-foreground">
              Connect a project session first (Onboarding or Projects) to install.
            </p>
          ) : null}
        </div>
      </li>
    );
  }

  return (
    <div className="space-y-8">
      <Panel className="flex min-h-[160px] flex-col items-center justify-center rounded-sm border border-dashed border-border/80 p-8 text-center">
        <Bot className="mb-3 h-10 w-10 text-muted-foreground/50" aria-hidden />
        <h2 className="font-heading text-lg font-medium">Select or install an agent</h2>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">
          Pick an agent from the sidebar, create one with <strong>New agent</strong>, or install a template below in one click.
        </p>
        <p className="mt-2 max-w-md text-sm text-muted-foreground">
          Building or versioning agents? Open the{" "}
          <Link href="/agents/platform" className="font-medium underline-offset-2 hover:underline">AI Agent Platform</Link>.
          Event rules live in{" "}
          <Link href="/automations" className="font-medium underline-offset-2 hover:underline">Automations</Link>{" "}
          and the{" "}
          <Link href="/chatbot-builder" className="font-medium underline-offset-2 hover:underline">Chatbot builder</Link>.
        </p>
      </Panel>

      <ConsoleFeedback error={error} notice={notice} className="space-y-3" />

      <section aria-labelledby="agent-templates-heading">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Puzzle className="h-5 w-5 text-primary" aria-hidden />
            <h3 id="agent-templates-heading" className="font-heading text-base font-semibold">Agent templates</h3>
          </div>
          <Link
            href="/marketplace"
            className="inline-flex items-center text-xs text-muted-foreground underline underline-offset-2 [@media(pointer:coarse)]:min-h-11"
          >
            Full marketplace
          </Link>
        </div>

        {catalogState === "loading" ? (
          <div className="space-y-2" aria-busy="true" aria-label="Loading agent templates">
            <SkeletonCard />
            <SkeletonCard />
          </div>
        ) : catalogState === "error" ? (
          <>
            <div
              role="alert"
              className="rounded-sm border border-border bg-surface-muted px-4 py-5 text-center"
            >
              <p className="text-sm font-medium text-foreground">Could not load agent templates.</p>
              <p className="mt-1 text-xs break-words text-muted-foreground">
                {catalogError} Check your connection, then try again.
              </p>
              <Button
                size="sm"
                className="mt-3 [@media(pointer:coarse)]:min-h-11"
                onClick={() => void loadTemplates()}
              >
                <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden />
                Retry
              </Button>
            </div>
            <h4 className="mt-6 text-sm font-semibold text-foreground">Built-in starters</h4>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Installed from built-in templates, not from the marketplace catalog.
            </p>
            <ul className="mt-3 divide-y divide-border rounded-sm border border-border bg-card">
              {STARTER_TEMPLATES.map(renderTemplateRow)}
            </ul>
          </>
        ) : catalogState === "empty" ? (
          <>
            <EmptyState
              compact
              icon={Puzzle}
              title="No templates published yet"
              description="The marketplace catalog is empty. Built-in starters below can still be installed."
            />
            <h4 className="mt-6 text-sm font-semibold text-foreground">Built-in starters</h4>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Installed from built-in templates, not from the marketplace catalog.
            </p>
            <ul className="mt-3 divide-y divide-border rounded-sm border border-border bg-card">
              {STARTER_TEMPLATES.map(renderTemplateRow)}
            </ul>
          </>
        ) : (
          <ul className="divide-y divide-border rounded-sm border border-border bg-card">
            {templates.map(renderTemplateRow)}
          </ul>
        )}
      </section>
    </div>
  );
}
