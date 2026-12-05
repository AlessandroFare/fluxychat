import type { GuideContent } from "@/lib/guides/types";

export const MCP_FOR_CODING_AGENTS_GUIDE: GuideContent = {
  title: "FluxyChat MCP for coding agents",
  subtitle:
    "Your coding agent should be able to read and write rooms, not just generate code that might. FluxyChat exposes MCP over Streamable HTTP — project-wide and room-scoped — plus a public SKILL.md quickstart your agent can follow end to end.",
  sections: [
    {
      title: "Two ways in",
      bullets: [
        "Skill: point your agent at https://fluxychat.com/SKILL.md (or install the fluxychat skill from the repo). It contains the install, the pk_ vs member-JWT choice, and the mistakes to avoid.",
        "MCP endpoint: POST /mcp for project-wide tools, POST /mcp/rooms/:roomId for room-scoped tools. Authenticated requests only — unauthenticated calls return 401.",
      ],
    },
    {
      title: "Project-wide tools (POST /mcp)",
      bullets: [
        "list_rooms — enumerate tenant rooms in the project.",
        "get_room_messages — read a room's persisted timeline (the same D1 history the SDK replays).",
        "send_message — publish into a room server-side, e.g. a support bot posting a summary.",
        "search_chat — search across room history.",
        "get_room_info — room metadata and participants summary.",
      ],
    },
    {
      title: "Room-scoped tools (POST /mcp/rooms/:roomId)",
      bullets: [
        "send_message — post into this room as the authenticated identity.",
        "read_timeline — the room timeline including agent steps and tool calls.",
        "list_participants — who is in the room.",
        "subscribe_events — event stream for the room (SSE alias: GET /mcp/rooms/:roomId/events).",
        "search_knowledge — search room knowledge/history for grounding.",
      ],
    },
    {
      title: "A safe first prompt",
      code: `Using the FluxyChat skill (https://fluxychat.com/SKILL.md):
1) scaffold a public room with a publishable key,
2) switch it to member JWTs minted on my server,
3) add an agent with invokeAgent that summarizes the room every hour.`,
      paragraphs: [
        "In the room, agent steps and tool calls land on the timeline (feeds), not as fake user messages. Whispers stay server-filtered per user — including across tabs, if each seat uses its own guest key or member identity.",
      ],
    },
    {
      title: "Skills vs MCP, honestly",
      paragraphs: [
        "A skill teaches your agent how to build with FluxyChat (code shape, auth choice, pitfalls). MCP lets the agent operate a live project (list rooms, read history, post messages). Use the skill to build, MCP to run. Stream and Liveblocks ship the same pairing; FluxyChat is no exception.",
      ],
    },
  ],
  seoTopics: [
    "fluxychat mcp server",
    "chat mcp for coding agents",
    "model context protocol chat rooms",
    "add chat with ai agent skill",
  ],
};
