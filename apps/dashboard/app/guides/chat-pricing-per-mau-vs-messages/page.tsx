import { MarketingGuidePage } from "@/components/marketing/marketing-guide-page";
import { CHAT_PRICING_GUIDE } from "@/lib/guides/chat-pricing-per-mau-vs-messages";
import { relatedGuidesExcept } from "@/lib/guides/related-guides";
import { MARKETING_GUIDE_PATHS } from "@/lib/marketing-links";
import { buildPageMetadata } from "@/lib/site-metadata";

export const metadata = buildPageMetadata({
  title: "In-app chat pricing: per-MAU vs per-message",
  description:
    "Stream $399/mo at 10K MAU, Ably from $29/1K MAU, Pusher per delivery, FluxyChat from $20 per persisted messages. Same chat priced four ways, assumptions stated.",
  path: MARKETING_GUIDE_PATHS.chatPricingPerMau,
});

export default function ChatPricingGuidePage() {
  return (
    <MarketingGuidePage
      content={CHAT_PRICING_GUIDE}
      path={MARKETING_GUIDE_PATHS.chatPricingPerMau}
      relatedGuides={relatedGuidesExcept(MARKETING_GUIDE_PATHS.chatPricingPerMau)}
    />
  );
}
