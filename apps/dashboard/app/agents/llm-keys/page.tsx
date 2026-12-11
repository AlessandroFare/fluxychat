"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { LlmProviderRegistryOverview } from "@/app/components/llm-provider-registry-overview";
import { LlmProviderCredentials } from "@/app/components/llm-provider-credentials";
import { Button, Panel } from "@/app/components/ui";
import { useAgentsConsole } from "../agents-console-context";

export default function AgentsLlmKeysPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const returnTo = searchParams.get("return")?.trim() || "/agents";
  const focusProvider = searchParams.get("provider")?.trim() || null;
  const { adminJwt, llmCatalog, loadLiveModels, setLoadLiveModels, reloadLlmCatalog } =
    useAgentsConsole();

  if (!adminJwt.trim()) {
    return (
      <Panel className="p-4 text-sm text-muted-foreground">
        Admin JWT required to configure LLM keys.{" "}
        <Link href="/onboarding" className="font-medium underline">
          Complete quickstart
        </Link>
        .
      </Panel>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border bg-muted/40 px-4 py-3 text-sm">
        <span className="text-foreground">Return to your previous page after saving keys.</span>
        <Button variant="neutral" size="sm" className="[@media(pointer:coarse)]:min-h-11" onClick={() => router.push(returnTo)}>
          Back
        </Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="inline-flex min-h-8 items-center gap-2 text-sm text-muted-foreground [@media(pointer:coarse)]:min-h-11">
          <input
            type="checkbox"
            checked={loadLiveModels}
            onChange={(e) => setLoadLiveModels(e.target.checked)}
          />
          Load live OpenRouter models in catalog
        </label>
        <Button variant="ghost" size="sm" className="[@media(pointer:coarse)]:min-h-11" onClick={() => router.push(returnTo)}>
          Close
        </Button>
      </div>
      <LlmProviderRegistryOverview catalog={llmCatalog} />
      <LlmProviderCredentials
        adminJwt={adminJwt}
        focusProviderId={focusProvider}
        onSaved={() => void reloadLlmCatalog()}
      />
    </div>
  );
}
