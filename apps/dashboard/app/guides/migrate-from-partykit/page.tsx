import { MarketingGuidePage } from "@/components/marketing/marketing-guide-page";
import { MIGRATE_FROM_PARTYKIT_GUIDE } from "@/lib/guides/migrate-from-partykit";
import { relatedGuidesExcept } from "@/lib/guides/related-guides";
import { MARKETING_GUIDE_PATHS } from "@/lib/marketing-links";
import { buildPageMetadata } from "@/lib/site-metadata";

export const metadata = buildPageMetadata({
  title: "Migrate from PartyKit to FluxyChat",
  description:
    "PartyKit's hosted platform shut down in October 2026. Map Server hooks, PartySocket, storage, and y-partykit to FluxyChat rooms on Cloudflare — or redeploy the open-source stack yourself.",
  path: MARKETING_GUIDE_PATHS.migrateFromPartykit,
});

export default function MigrateFromPartykitPage() {
  return (
    <MarketingGuidePage
      content={MIGRATE_FROM_PARTYKIT_GUIDE}
      path={MARKETING_GUIDE_PATHS.migrateFromPartykit}
      relatedGuides={relatedGuidesExcept(MARKETING_GUIDE_PATHS.migrateFromPartykit)}
    />
  );
}
