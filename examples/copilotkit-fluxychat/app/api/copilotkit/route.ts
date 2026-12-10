import { HttpAgent } from "@ag-ui/client";
import { CopilotRuntime, createCopilotRuntimeHandler } from "@copilotkit/runtime/v2";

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

// Server-side only config. The JWT lives in FLUXY_DEMO_JWT on this host and is
// attached here, never sent to the browser. roomId/agentId default to env and
// can be overridden per request with ?roomId= and ?agentId= on this endpoint.
const runtime = new CopilotRuntime({
  // Demo only: every visitor shares the one server-side Fluxy JWT, so there
  // is no per-user identity to scope threads to. A real deployment should
  // pass identifyUser instead of sharing threads across callers.
  threads: { access: "open" },
  agents: ({ request }) => {
    const url = new URL(request.url);
    const roomId =
      url.searchParams.get("roomId") || process.env.FLUXY_ROOM_ID || "dev-local-general";
    const agentId = url.searchParams.get("agentId") || process.env.FLUXY_AGENT_ID || "";
    const jwt = process.env.FLUXY_DEMO_JWT || "";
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
  if (!process.env.FLUXY_DEMO_JWT) {
    return Response.json(
      {
        error: "server_not_configured",
        message:
          "FLUXY_DEMO_JWT is not set on the CopilotKit host. See README.md in this example.",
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
