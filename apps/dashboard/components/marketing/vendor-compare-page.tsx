import Link from "next/link";
import { HOSTED_PATHS } from "@/lib/hosted-product";
import { Button } from "~/components/ui/button";
import { DemoVideo } from "../../app/components/demo-video";
import { MarketingShell } from "../../app/components/marketing-shell";

const DEMO_BY_PATH: Record<string, string> = {
  "/compare/ably": "agui-stream",
  "/compare/centrifugo": "chat-core",
  "/compare/liveblocks": "fluxy-collab",
  "/compare/partykit": "chat-core",
  "/compare/pusher": "chat-core",
  "/compare/stream": "fluxy-stream",
};
import styles from "../../app/landing/landing-c.module.css";

export interface VendorCompareContent {
  vendorName: string;
  path: string;
  intro: string;
  sourceUrl: string;
  sourceLabel: string;
  asOf: string;
  priceRows: readonly { plan: string; list: string }[];
  notes: readonly string[];
  buying: readonly string[];
  stayWith: readonly string[];
  migration: readonly string[];
}

export function VendorComparePage({ content }: { content: VendorCompareContent }) {
  return (
    <MarketingShell className={`${styles.comparePage} ${styles.compareSubPage}`}>
      <nav aria-label="Breadcrumb" className={styles.compareSubCrumb}>
        <Link href={HOSTED_PATHS.compare} className={styles.compareSubCrumbLink}>
          ← Compare
        </Link>
      </nav>
      <h1 className={styles.pageTitle}>FluxyChat vs {content.vendorName}</h1>
      <p className={styles.pageLede}>{content.intro}</p>
      <p className={`${styles.compareSubPara} mt-4`}>
        Numbers below are from{" "}
        <a href={content.sourceUrl} className={styles.compareSubInlineLink}>
          {content.sourceLabel}
        </a>{" "}
        as of {content.asOf}. They change. Open that page before you sign anything.
      </p>

      {DEMO_BY_PATH[content.path] ? (
        <div className="mt-6">
          <DemoVideo
            slug={DEMO_BY_PATH[content.path]}
            title={`FluxyChat demo next to ${content.vendorName} pricing`}
            caption="The FluxyChat side, recorded from a scripted demo room."
          />
        </div>
      ) : null}

      <h2 className="mt-10">Public list price</h2>
      <ul className={styles.compareSubPriceList}>
        {content.priceRows.map((row) => (
          <li key={row.plan}>
            <strong>{row.plan}.</strong> {row.list}
          </li>
        ))}
      </ul>
      {content.notes.map((note) => (
        <p key={note.slice(0, 32)} className={`${styles.compareSubPara} mt-4`}>
          {note}
        </p>
      ))}

      <h2 className="mt-10">What you are actually buying</h2>
      <ul className={`${styles.compareSubList} mt-4`}>
        {content.buying.map((item) => (
          <li key={item.slice(0, 32)}>{item}</li>
        ))}
      </ul>

      <h2 className="mt-10">When to stay with {content.vendorName}</h2>
      <ul className={`${styles.compareSubList} mt-4`}>
        {content.stayWith.map((item) => (
          <li key={item.slice(0, 32)}>{item}</li>
        ))}
      </ul>

      <h2 className="mt-10">Migration sketch</h2>
      <ul className={`${styles.compareSubList} mt-4`}>
        {content.migration.map((item) => (
          <li key={item.slice(0, 32)}>{item}</li>
        ))}
      </ul>
      <p className={`${styles.compareSubPara} mt-6`}>
        Worked example with the scenario math:{" "}
        <Link href={HOSTED_PATHS.compare} className={styles.compareSubInlineLink}>
          the parity table on /compare
        </Link>
        .
      </p>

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
