import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { streamText } from "ai";

/**
 * Server-only Ask AI handler.
 *
 * Provider resolution mirrors the Worker AI env convention
 * (apps/worker/src/lib/ai-gateway.js): Cloudflare AI Gateway first,
 * then legacy AI_BASE_URL + AI_API_KEY. All keys stay server-side;
 * the client only ever calls this route.
 */

interface ProviderConfig {
  name: string;
  baseURL: string;
  apiKey?: string;
  headers?: Record<string, string>;
  model: string;
}

function trimTrailingSlashes(url: string): string {
  let out = url;
  while (out.endsWith("/")) out = out.slice(0, -1);
  return out;
}

function openAiCompatBase(raw: string): string {
  const normalized = trimTrailingSlashes(raw.trim());
  return normalized.endsWith("/v1") ? normalized : `${normalized}/v1`;
}

function resolveProvider(): ProviderConfig | null {
  const model = process.env.AI_MODEL?.trim() || "deepseek-v4-flash-free";

  // 1) Cloudflare AI Gateway (same vars as the Worker).
  const gatewayEnabled = !["false", "0"].includes(
    process.env.AI_GATEWAY_ENABLED?.trim() ?? "",
  );
  const gatewayUrl = process.env.AI_GATEWAY_URL?.trim();
  const accountId = process.env.AI_GATEWAY_ACCOUNT_ID?.trim();
  const gatewayId = process.env.AI_GATEWAY_ID?.trim();
  if (gatewayEnabled && (gatewayUrl || (accountId && gatewayId))) {
    const providerKey =
      process.env.AI_GATEWAY_PROVIDER_KEY?.trim() || process.env.AI_API_KEY?.trim();
    const gatewayToken =
      process.env.AI_GATEWAY_TOKEN?.trim() ||
      process.env.CLOUDFLARE_API_TOKEN?.trim() ||
      process.env.CF_API_TOKEN?.trim();
    const headers: Record<string, string> = {};
    if (gatewayToken) headers.Authorization = `Bearer ${gatewayToken}`;
    else if (providerKey) headers.Authorization = `Bearer ${providerKey}`;
    if (gatewayToken && providerKey)
      headers["cf-aig-authorization"] = `Bearer ${providerKey}`;
    const cacheTtl = process.env.AI_GATEWAY_CACHE_TTL?.trim();
    if (cacheTtl) headers["cf-aig-cache-ttl"] = cacheTtl;

    const provider = process.env.AI_GATEWAY_PROVIDER?.trim() || "openai";
    return {
      name: "cloudflare-ai-gateway",
      baseURL: gatewayUrl
        ? trimTrailingSlashes(gatewayUrl)
        : `https://gateway.ai.cloudflare.com/v1/${accountId}/${gatewayId}/${provider}`,
      apiKey: gatewayToken || providerKey,
      headers,
      model,
    };
  }

  // 2) Legacy direct OpenAI-compatible endpoint (same vars as the Worker).
  const legacyBase = process.env.AI_BASE_URL?.trim();
  if (legacyBase) {
    return {
      name: "openai-compatible",
      baseURL: openAiCompatBase(legacyBase),
      apiKey: process.env.AI_API_KEY?.trim() || undefined,
      model,
    };
  }

  // 3) Convenience fallbacks for docs-host-only deployments.
  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (groqKey) {
    return {
      name: "groq",
      baseURL: "https://api.groq.com/openai/v1",
      apiKey: groqKey,
      model: process.env.GROQ_MODEL?.trim() || "llama-3.3-70b-versatile",
    };
  }
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (openaiKey) {
    return {
      name: "openai",
      baseURL: "https://api.openai.com/v1",
      apiKey: openaiKey,
      model: process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini",
    };
  }
  const mistralKey = process.env.MISTRAL_API_KEY?.trim();
  if (mistralKey) {
    return {
      name: "mistral",
      baseURL: "https://api.mistral.ai/v1",
      apiKey: mistralKey,
      model: process.env.MISTRAL_MODEL?.trim() || "open-mistral-nemo",
    };
  }

  return null;
}

/** Lets the sidebar show an honest disabled state instead of failing on send. */
export async function GET() {
  return Response.json({ configured: resolveProvider() !== null });
}

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid request body." }, { status: 400 });
  }

  const rawMessages = (body as { messages?: unknown })?.messages;
  const messages = Array.isArray(rawMessages)
    ? rawMessages.filter(
        (m): m is { role: "system" | "user" | "assistant"; content: string } =>
          typeof m === "object" &&
          m !== null &&
          ["system", "user", "assistant"].includes(
            (m as { role?: unknown }).role as string,
          ) &&
          typeof (m as { content?: unknown }).content === "string" &&
          (m as { content: string }).content.trim().length > 0,
      )
    : [];
  if (messages.length === 0) {
    return Response.json({ error: "No messages provided." }, { status: 400 });
  }

  const active = resolveProvider();
  if (!active) {
    return Response.json(
      { code: "ai_not_configured", error: "Ask AI is not configured." },
      { status: 503 },
    );
  }

  const provider = createOpenAICompatible({
    name: active.name,
    baseURL: active.baseURL,
    apiKey: active.apiKey,
    headers: active.headers,
  });

  try {
    const result = streamText({
      model: provider.languageModel(active.model),
      system:
        `You are a documentation assistant for FluxyChat (provider: ${active.name}, model: ${active.model}). ` +
        "Answer in English, concisely and technically. " +
        "Use accurate API paths: POST /auth/token (X-Fluxy-Api-Key, never in the browser), POST /messages. " +
        "FluxyRealtimeProvider takes workerUrl plus publishableKey (public rooms), authTokenProvider, or connectUrl (not token/config.baseUrl). FluxyYjsProvider takes token. " +
        "Cursors: sendCursor / type cursor, not client_event. Feeds ≠ chat. Threads ≠ parentId. Copilot ≠ invokeAgent. " +
        "Never invent MQTT, HIPAA, netcode, or Liveblocks keys. Point agents to /llms.txt. Include code examples when helpful. Say when unsure.",
      messages,
    });

    return result.toTextStreamResponse();
  } catch {
    return Response.json({ error: "AI provider request failed." }, { status: 502 });
  }
}
