import { MarketingGuidePage } from "@/components/marketing/marketing-guide-page";
import { DO_BILL_SHOCK_GUIDE } from "@/lib/guides/durable-objects-bill-shock";
import { relatedGuidesExcept } from "@/lib/guides/related-guides";
import { MARKETING_GUIDE_PATHS } from "@/lib/marketing-links";
import { buildPageMetadata } from "@/lib/site-metadata";

export const metadata = buildPageMetadata({
  title: "Durable Objects bill shock: alarm loops, duration, hibernation",
  description:
    "The $34k alarm-loop story, Cloudflare's DO meters (requests, duration, SQLite storage billed since Jan 2026), and the hibernation lever worth 7×. Checklist included.",
  path: MARKETING_GUIDE_PATHS.doBillShock,
});

export default function DoBillShockPage() {
  return (
    <MarketingGuidePage
      content={DO_BILL_SHOCK_GUIDE}
      path={MARKETING_GUIDE_PATHS.doBillShock}
      relatedGuides={relatedGuidesExcept(MARKETING_GUIDE_PATHS.doBillShock)}
    />
  );
}
