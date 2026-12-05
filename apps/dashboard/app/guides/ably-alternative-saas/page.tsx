import { MarketingGuidePage } from "@/components/marketing/marketing-guide-page";
import { ABLY_ALTERNATIVE_SAAS_GUIDE } from "@/lib/guides/ably-alternative-saas";
import { relatedGuidesExcept } from "@/lib/guides/related-guides";
import { MARKETING_GUIDE_PATHS } from "@/lib/marketing-links";
import { buildPageMetadata } from "@/lib/site-metadata";

export const metadata = buildPageMetadata({
  title: "Ably alternative for tenant in-app chat",
  description:
    "Ably bills per MAU from $29/1K with AI Transport included. For tenant rooms with D1 history and agents in the timeline, a Cloudflare room kernel is the narrower, cheaper buy.",
  path: MARKETING_GUIDE_PATHS.ablyAlternativeSaas,
});

export default function AblyAlternativeSaasPage() {
  return (
    <MarketingGuidePage
      content={ABLY_ALTERNATIVE_SAAS_GUIDE}
      path={MARKETING_GUIDE_PATHS.ablyAlternativeSaas}
      relatedGuides={relatedGuidesExcept(MARKETING_GUIDE_PATHS.ablyAlternativeSaas)}
    />
  );
}
