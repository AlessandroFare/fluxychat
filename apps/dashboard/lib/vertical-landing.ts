export interface VerticalLandingPage {
  slug: "incident" | "support" | "pr-review" | "operations";
  title: string;
  eyebrow: string;
  lede: string;
  scaffold: string;
  scaffoldHeading?: string;
  scaffoldNote?: string;
  secondaryHref?: string;
  secondaryLabel?: string;
  meta?: Array<{ label: string; value: string }>;
  nextHeading?: string;
  nextBody?: string;
  sections: Array<{ heading: string; body: string }>;
}

export const VERTICAL_LANDINGS: VerticalLandingPage[] = [
  {
    slug: "incident",
    title: "Incident room",
    eyebrow: "Ops",
    lede:
      "One room for the people on call and an agent that can summarize the last hour. It is still chat on a Durable Object, not PagerDuty.",
    scaffold: "npx @fluxy-chat/create-fluxy-chat@latest my-war --example war-room",
    secondaryHref: "/pilot",
    secondaryLabel: "Join the hosted pilot",
    nextHeading: "Run the incident room as a hosted pilot.",
    nextBody:
      "Pilots run production rooms under a written agreement (limits, support targets, export on exit) with migration help included. Self-host stays MIT on your account.",
    sections: [
      {
        heading: "What you get",
        body: "Two-tab presence, invokeAgent on the same WebSocket, optional HITL when a tool can page or write. Feeds stay a log, not the transcript.",
      },
      {
        heading: "What you bring",
        body: "Your status page, your ticket system, your on-call rota. We do not pretend the room is an incident commander.",
      },
    ],
  },
  {
    slug: "support",
    title: "Support copilot with a human",
    eyebrow: "Support",
    lede:
      "The bot drafts in the room. A human can stop the stream, deny a tool, or take the thread. Handoff is a queue, not a magic escalate button.",
    scaffold: "npx @fluxy-chat/create-fluxy-chat@latest my-room --example shared-ai-room",
    sections: [
      {
        heading: "What you get",
        body: "Guest pk_ or member JWT, Ask agent / Stop on the widget, approval chain for tools that send mail or mutate records.",
      },
      {
        heading: "What you bring",
        body: "Zendesk/Intercom stay your system of record unless you wire a bridge. This page is the in-app room, not a helpdesk SKU.",
      },
    ],
  },
  {
    slug: "pr-review",
    title: "PR review room",
    eyebrow: "Engineering",
    lede:
      "Reviewers and an agent share one timeline. Import is a JSON export you already have, not scraping GitHub.",
    scaffold: "npx @fluxy-chat/create-fluxy-chat@latest my-deal --example deal-room",
    sections: [
      {
        heading: "What you get",
        body: "Same pattern as deal-room: seats, whispers, invokeAgent. POST /rooms/import-transcript if you dump a chat export into a room.",
      },
      {
        heading: "What you bring",
        body: "GitHub Checks, CODEOWNERS, CI. We do not ship a GitHub App. deal-room is the closest gallery app; there is no pr-review template yet.",
      },
    ],
  },
  {
    slug: "operations",
    title: "AI agents for operations",
    eyebrow: "Operations",
    lede:
      "Agent steps read the systems you enable. The process engine holds state, budgets and audit; a person approves every write.",
    scaffold:
      'curl -X POST "$WORKER/ops/runs" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d \'{"slug":"invoice-intake","context":{"invoiceNumber":"INV-1042","total":1240,"supplier":"Acme"}}\'',
    scaffoldHeading: "Start a run.",
    scaffoldNote:
      "Install a template in Processes, enable the tools it lists, and add a project LLM key for agent steps. Without a key the step runs its allow-listed reads deterministically. Writes wait for approval.",
    secondaryHref: "/ops",
    secondaryLabel: "Open Processes",
    meta: [
      { label: "Agent step", value: "read-only" },
      { label: "Write", value: "human approval" },
      { label: "Model", value: "BYO key" },
    ],
    nextHeading: "Bring your model and your tools.",
    nextBody:
      "Agent steps use the project LLM key and the tools you enable. The engine does not ship a model or an ERP connector; it enforces the run. The built-in ERP payment tool is a stub.",
    sections: [
      {
        heading: "Where the agent stops",
        body: "The model chooses among read-only tools declared on the step. It cannot call a write. Writes are separate tool_call steps, and the gateway refuses one without a matching approval hash. Tool ACLs, quotas, budgets and a kill switch apply to both paths.",
      },
      {
        heading: "What a run leaves behind",
        body: "Every run opens a room and writes an audit event for each tool call and approval. Evidence exports the step, the payload hash, the approver and the result. A file search that returns hits must cite its source or the step fails.",
      },
      {
        heading: "Templates, not a blank canvas",
        body: "Install incident response, invoice intake, production access or onboarding. Each template declares its run inputs, tools, approvals and writes. Start from one and write your own steps; the engine stays generic.",
      },
      {
        heading: "What you bring",
        body: "Your LLM key for the OpenAI-compatible custom provider, your named views and MCP servers. The built-in ERP payment tool is a stub; replace it with your adapter before relying on it. We do not pretend to be your identity provider or your ledger.",
      },
    ],
  },
];

export function verticalLandingBySlug(slug: string) {
  return VERTICAL_LANDINGS.find((page) => page.slug === slug) ?? null;
}
