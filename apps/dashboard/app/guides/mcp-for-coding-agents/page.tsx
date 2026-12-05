import { MarketingGuidePage } from "@/components/marketing/marketing-guide-page";
import { MCP_FOR_CODING_AGENTS_GUIDE } from "@/lib/guides/mcp-for-coding-agents";
import { relatedGuidesExcept } from "@/lib/guides/related-guides";
import { MARKETING_GUIDE_PATHS } from "@/lib/marketing-links";
import { buildPageMetadata } from "@/lib/site-metadata";

export const metadata = buildPageMetadata({
  title: "FluxyChat MCP server for coding agents",
  description:
    "POST /mcp project-wide tools (list_rooms, search_chat, send_message) and room-scoped MCP for agents — plus the public SKILL.md quickstart at fluxychat.com/SKILL.md.",
  path: MARKETING_GUIDE_PATHS.mcpForCodingAgents,
});

export default function McpForCodingAgentsPage() {
  return (
    <MarketingGuidePage
      content={MCP_FOR_CODING_AGENTS_GUIDE}
      path={MARKETING_GUIDE_PATHS.mcpForCodingAgents}
      relatedGuides={relatedGuidesExcept(MARKETING_GUIDE_PATHS.mcpForCodingAgents)}
    />
  );
}
