import Link from "next/link";
import { COMETCHAT_PRICES } from "@/lib/compare-vendor-prices";
import { HOSTED_PATHS } from "@/lib/hosted-product";
import { buildPageMetadata } from "@/lib/site-metadata";
import { Button } from "~/components/ui/button";
import { DemoVideo } from "../../components/demo-video";
import { MarketingShell } from "../../components/marketing-shell";
import styles from "../../landing/landing-c.module.css";

export const metadata = buildPageMetadata({
  title: "FluxyChat vs CometChat pricing",
  description:
    "CometChat Chat MAU and Agent credit list prices from cometchat.com/pricing.md, checked 30 Sep 2026.",
  path: "/compare/cometchat",
});

export default function CompareCometChatPage() {
  const prices = COMETCHAT_PRICES;
  return (
    <MarketingShell className={`${styles.comparePage} ${styles.compareSubPage}`}>
      <nav aria-label="Breadcrumb" className={styles.compareSubCrumb}>
        <Link href={HOSTED_PATHS.compare} className={styles.compareSubCrumbLink}>
          ← Compare
        </Link>
      </nav>
      <h1 className={styles.pageTitle}>FluxyChat vs CometChat</h1>
      <p className={styles.pageLede}>
        CometChat splits Chat (MAU plans) and AI agents (credits). FluxyChat keeps humans and the agent on the same
        room object. Hosted is beta. MIT self-host if you want the Worker in your Cloudflare account.
      </p>
      <p className={`${styles.compareSubPara} mt-4`}>
        Chat and agent numbers from{" "}
        <a href={prices.chatSourceUrl} className={styles.compareSubInlineLink}>
          cometchat.com/pricing.md
        </a>
        . Their file says last verified {prices.chatVerifiedOnPage}. We opened it again on {prices.asOf}.
      </p>

      <div className="mt-6">
        <DemoVideo
          slug="agent-hitl"
          title="FluxyChat agent approval demo"
          caption="Agents on the same timeline as humans, with approvals before writes."
        />
      </div>

      <h2 className="mt-10">Chat (yearly, monthly equivalent)</h2>
      <p className={`${styles.compareSubPara} mt-2`}>{prices.chatNote}</p>
      <div className={`mt-4 ${styles.compareTableWrap}`}>
        <table
          className={`w-full border-collapse text-left ${styles.compareSubTable} ${styles.compareSubNums}`}
        >
          <thead>
            <tr className="border-b border-border bg-muted/50">
              <th className="px-4 py-3">MAU</th>
              <th className="px-4 py-3">Basic</th>
              <th className="px-4 py-3">Advanced</th>
              <th className="px-4 py-3">Enterprise</th>
            </tr>
          </thead>
          <tbody>
            {prices.chatYearlyRows.map((row) => (
              <tr key={row.mau} className="border-b border-border last:border-0">
                <td data-label="MAU" className="px-4 py-3 font-medium">{row.mau}</td>
                <td data-label="Basic" className="px-4 py-3">{row.basic}</td>
                <td data-label="Advanced" className="px-4 py-3">{row.advanced}</td>
                <td data-label="Enterprise" className="px-4 py-3">{row.enterprise}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="mt-10">AI Agent credits</h2>
      <ul className={`${styles.compareSubList} mt-4`}>
        {prices.agentRows.map((row) => (
          <li key={row.plan}>
            <strong>{row.plan}.</strong> {row.list}
          </li>
        ))}
      </ul>
      <p className={`${styles.compareSubPara} mt-4`}>{prices.extraCredits}</p>

      <h2 className="mt-10">Where FluxyChat is a different product</h2>
      <p className={`${styles.compareSubPara} mt-4`}>
        We do not sell MAU. You pay Cloudflare for the Worker, D1, and DO. Approvals are room HITL, including an
        ephemeral room from <code>requireApproval()</code> if you never built chat UI.
        Quorum still wins over a single SDK HMAC.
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
