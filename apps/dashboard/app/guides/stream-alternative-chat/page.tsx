import { MarketingGuidePage } from "@/components/marketing/marketing-guide-page";
import { STREAM_ALTERNATIVE_CHAT_GUIDE } from "@/lib/guides/stream-alternative-chat";
import { relatedGuidesExcept } from "@/lib/guides/related-guides";
import { MARKETING_GUIDE_PATHS } from "@/lib/marketing-links";
import { buildPageMetadata } from "@/lib/site-metadata";

export const metadata = buildPageMetadata({
  title: "Stream Chat alternative without the MAU bill",
  description:
    "Stream Start is $399/mo at 10K MAU before video. FluxyChat rooms bill persisted messages from $20. Includes a migration sketch and guidance on when to stay on Stream.",
  path: MARKETING_GUIDE_PATHS.streamAlternativeChat,
});

export default function StreamAlternativeChatPage() {
  return (
    <MarketingGuidePage
      content={STREAM_ALTERNATIVE_CHAT_GUIDE}
      path={MARKETING_GUIDE_PATHS.streamAlternativeChat}
      relatedGuides={relatedGuidesExcept(MARKETING_GUIDE_PATHS.streamAlternativeChat)}
    />
  );
}
