import { HttpAgent } from "@ag-ui/client";
import { CopilotRuntime, createCopilotRuntimeHandler } from "@copilotkit/runtime/v2";
import { FluxyAgentRunner } from "./fluxy-runner";

// The Worker routes every run from forwardedProps: roomId selects the Fluxy
// room, agentId selects the room agent. One AG-UI thread per Fluxy room, so
// threadId is forced to the roomId (same pattern as the generative-ui guide).
class FluxyAgent extends HttpAgent {
  private roomId: string;
  private targetAgentId: string;

  constructor(config: {
    url: string;
    headers: Record<string, string>;
    roomId: string;
    targetAgentId: string;
  }) {
    super({ url: config.url, headers: config.headers });
    this.roomId = config.roomId;
    this.targetAgentId = config.targetAgentId;
    this.threadId = config.roomId;
  }

  // The runtime clones the agent per request, and @ag-ui/client clone()
  // copies only its own known fields: subclass fields would be lost and
  // run() below would inject undefined routing values. Restore them here.
  override clone(): FluxyAgent {
    const copy = super.clone() as FluxyAgent;
    copy.roomId = this.roomId;
    copy.targetAgentId = this.targetAgentId;
    return copy;
  }

  run(input: Parameters<HttpAgent["run"]>[0]) {
    return super.run({
      ...input,
      threadId: this.roomId,
      forwardedProps: {
        ...input.forwardedProps,
        roomId: this.roomId,
        agentId: this.targetAgentId,
      },
    });
  }
}

function workerBaseUrl(): string {
  return (process.env.FLUXY_WORKER_URL || "http://127.0.0.1:8787").replace(/\/$/, "");
}

type MintedToken = { token: string; expiresIn: number };
const tokenCache = new Map<string, { token: string; refreshAfterMs: number }>();

// Mint a fresh room-scoped member JWT from the server-side secret API key
// (FLUXY_API_KEY) and cache it until shortly before it expires. Without the
// API key this falls back to the static FLUXY_DEMO_JWT, which dies at its
// own expiry: that fallback is demo-grade only, see README "Known limits".
async function mintRoomToken(roomId: string): Promise<MintedToken> {
  const apiKey = process.env.FLUXY_API_KEY || "";
  const userId = process.env.FLUXY_USER_ID || "demo-user";
  const res = await fetch(`${workerBaseUrl()}/auth/token`, {
    method: "POST",
    headers: { "X-Fluxy-Api-Key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ userId, roomId }),
  });
  if (!res.ok) {
    throw new Error(`FluxyChat token mint failed with HTTP ${res.status} for room ${roomId}`);
  }
  const body = (await res.json()) as { token?: string; expiresIn?: number };
  if (!body.token) throw new Error("FluxyChat token mint response had no token field");
  return { token: body.token, expiresIn: body.expiresIn ?? 3600 };
}

async function fluxyJwtForRoom(roomId: string): Promise<string> {
  if (!process.env.FLUXY_API_KEY) return process.env.FLUXY_DEMO_JWT || "";
  const cached = tokenCache.get(roomId);
  if (cached && Date.now() < cached.refreshAfterMs) return cached.token;
  try {
    const minted = await mintRoomToken(roomId);
    const ttlMs = Math.max(30_000, minted.expiresIn * 1000);
    const marginMs = Math.min(60_000, Math.floor(ttlMs * 0.2));
    tokenCache.set(roomId, {
      token: minted.token,
      refreshAfterMs: Date.now() + ttlMs - marginMs,
    });
    return minted.token;
  } catch {
    // A failed mint must not strand a working static fallback behind a 500.
    return process.env.FLUXY_DEMO_JWT || "";
  }
}

// Server-side only config. When FLUXY_API_KEY is set, a room-scoped member
// JWT is minted here per room and cached until shortly before expiry (see
// fluxyJwtForRoom); otherwise the static FLUXY_DEMO_JWT is attached. Either
// way the credential never reaches the browser. roomId/agentId default to
// env and can be overridden per request with ?roomId= and ?agentId=.
const runtime = new CopilotRuntime({
  // Demo only: every visitor shares the one server-side Fluxy identity, so
  // there is no per-user identity to scope threads to. A real deployment
  // should pass identifyUser instead of sharing threads across callers.
  threads: { access: "open" },
  // Phase 1 resume: unknown threads replay the room's latest run from the
  // Worker instead of completing empty. FluxyAgent.connect() deliberately
  // does not exist: in the local SSE path connect() is the runner's, and an
  // agent-level override would be dead code with a false sense of coverage.
  runner: new FluxyAgentRunner({ workerBaseUrl: workerBaseUrl(), jwtForRoom: fluxyJwtForRoom }),
  agents: async ({ request }) => {
    const url = new URL(request.url);
    const roomId =
      url.searchParams.get("roomId") || process.env.FLUXY_ROOM_ID || "dev-local-general";
    const agentId = url.searchParams.get("agentId") || process.env.FLUXY_AGENT_ID || "";
    const jwt = await fluxyJwtForRoom(roomId);
    return {
      fluxy: new FluxyAgent({
        url: `${workerBaseUrl()}/ag-ui/run`,
        headers: { Authorization: `Bearer ${jwt}` },
        roomId,
        targetAgentId: agentId,
      }),
    };
  },
});

// single-route: the browser POSTs a JSON envelope to this exact path
// (provider useSingleEndpoint), which is the path Next routes here. The
// default multi-route mode expects /agent/:agentId/run subpaths that a
// plain route.ts file does not receive.
const handler = createCopilotRuntimeHandler({
  runtime,
  basePath: "/api/copilotkit",
  mode: "single-route",
});

export const dynamic = "force-dynamic";

function missingConfigResponse(): Response | null {
  if (!process.env.FLUXY_API_KEY && !process.env.FLUXY_DEMO_JWT) {
    return Response.json(
      {
        error: "server_not_configured",
        message:
          "Set FLUXY_API_KEY (preferred: the host mints fresh room tokens) or FLUXY_DEMO_JWT on the CopilotKit host. See README.md in this example.",
      },
      { status: 500 },
    );
  }
  return null;
}

export async function GET(request: Request): Promise<Response> {
  return missingConfigResponse() ?? handler(request);
}

export async function POST(request: Request): Promise<Response> {
  return missingConfigResponse() ?? handler(request);
}
