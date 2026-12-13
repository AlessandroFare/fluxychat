import Link from "next/link";
import { SENDBIRD_CHAT_PRICES } from "@/lib/compare-vendor-prices";
import { HOSTED_PATHS } from "@/lib/hosted-product";
import { buildPageMetadata } from "@/lib/site-metadata";
import { Button } from "~/components/ui/button";
import { DemoVideo } from "../../components/demo-video";
import { MarketingShell } from "../../components/marketing-shell";
import styles from "../../landing/landing-c.module.css";

export const metadata = buildPageMetadata({
  title: "FluxyChat vs Sendbird Chat pricing",
  description:
    "Sendbird Chat MAU list prices from sendbird.com/pricing/chat, dated 30 Sep 2026, next to FluxyChat’s room Durable Object.",
  path: "/compare/sendbird",
});

export default function CompareSendbirdPage() {
  const prices = SENDBIRD_CHAT_PRICES;
  return (
    <MarketingShell className={`${styles.comparePage} ${styles.compareSubPage}`}>
      <nav aria-label="Breadcrumb" className={styles.compareSubCrumb}>
        <Link href={HOSTED_PATHS.compare} className={styles.compareSubCrumbLink}>
          ← Compare
        </Link>
      </nav>
      <h1 className={styles.pageTitle}>FluxyChat vs Sendbird Chat</h1>
      <p className={styles.pageLede}>
        Sendbird sells Chat on monthly active users. FluxyChat sells a room: chat, presence, Yjs, and{" "}
        <code>invokeAgent</code> on one Cloudflare Durable Object. Hosted FluxyChat is
        still beta. Self-host is MIT on your account.
      </p>
      <p className={`${styles.compareSubPara} mt-4`}>
        Numbers below are from{" "}
        <a href={prices.sourceUrl} className={styles.compareSubInlineLink}>
          sendbird.com/pricing/chat
        </a>{" "}
        as of {prices.asOf}. They change. Open that page before you sign anything.
      </p>

      <div className="mt-6">
        <DemoVideo
          slug="embed-widget"
          title="FluxyChat guest widget demo"
          caption="Guest mode on a public room, the same pk_ path Sendbird buyers usually start from."
        />
      </div>

      <h2 className="mt-10">Public Chat list price</h2>
      <ul className={styles.compareSubPriceList}>
        {prices.rows.map((row) => (
          <li key={row.plan}>
            <strong>{row.plan}.</strong> {row.list}
          </li>
        ))}
      </ul>
      <p className={`${styles.compareSubPara} mt-4`}>{prices.mauNote}</p>
      <p className={`${styles.compareSubPara} mt-2`}>{prices.agentNote}</p>

      <h2 className="mt-10">What you are actually buying</h2>
      <ul className={`${styles.compareSubList} mt-4`}>
        <li>Sendbird: UI kits, moderation SKUs, Calls as a separate product, sales-led Enterprise.</li>
        <li>
          FluxyChat: tenant rooms on Workers + D1. Guest widget with a publishable key. Member JWT when you ship.
          No Sendbird-shaped mobile UI kit.
        </li>
        <li>
          HITL lives in the room (quorum, chain, HMAC from AI SDK 7). That is not a Chat MAU line item on their page.
        </li>
      </ul>

      <div className={styles.compareSubFinal}>
        <Button asChild>
          <Link href={HOSTED_PATHS.getStarted}>Get started</Link>
        </Button>
        <p className={styles.compareFinalLinks}>
          <Link href="/demo">Open the playground</Link>
        </p>
      </div>
    </MarketingShell>
  );
}
