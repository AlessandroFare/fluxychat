import { MarketingGuidePage } from "@/components/marketing/marketing-guide-page";
import { AGENT_SAFE_DO_GUIDE } from "@/lib/guides/agent-safe-durable-objects";
import { relatedGuidesExcept } from "@/lib/guides/related-guides";
import { MARKETING_GUIDE_PATHS } from "@/lib/marketing-links";
import { buildPageMetadata } from "@/lib/site-metadata";

export const metadata = buildPageMetadata({
  title: "Agent-written Durable Objects, without the five-figure invoice",
  description:
    "Reported DO alarm loops billed $34k in 8 days — one written by a coding agent cost $10,811. Rules for agent-generated DO code, and productized rooms with enforced quotas.",
  path: MARKETING_GUIDE_PATHS.agentSafeDo,
});

export default function AgentSafeDoPage() {
  return (
    <MarketingGuidePage
      content={AGENT_SAFE_DO_GUIDE}
      path={MARKETING_GUIDE_PATHS.agentSafeDo}
      relatedGuides={relatedGuidesExcept(MARKETING_GUIDE_PATHS.agentSafeDo)}
    />
  );
}
