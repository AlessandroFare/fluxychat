import type { Metadata } from "next";
import Link from "next/link";
import { MarketingShell } from "../components/marketing-shell";
import { HOSTED_PATHS } from "@/lib/hosted-product";
import { buildPageMetadata } from "@/lib/site-metadata";
import styles from "../landing/landing-c.module.css";

export const metadata: Metadata = buildPageMetadata({
  title: "Terms of service: FluxyChat",
  description: "Hosted FluxyChat terms. Open beta. Pin npm. Self-host is MIT.",
  path: "/terms",
});

export default function TermsPage() {
  return (
    <MarketingShell className={`${styles.pageNarrow} ${styles.legalPage}`}>
      <div className={styles.legalBody}>
        <h1 className={styles.pageTitle}>Terms of service</h1>
        <p className={styles.legalMeta}>Effective 7 September 2026. Hosted FluxyChat only.</p>

        <div className={styles.legalText}>
          <p>
            FluxyChat is a room layer: chat, presence, Yjs, and agents on a Cloudflare Worker. Hosted cloud
            is open beta. Pin npm versions. The MIT Worker in this repo is the self-host product; those
            terms are the license in the repository.
          </p>
          <p>
            You must not use hosted FluxyChat for abuse, illegal content, or to attack the service. You keep
            the rights to your content. You are responsible for end-user notices in your app.
          </p>
          <p>
            Free and paid self-serve plans are usage-capped as shown on{" "}
            <Link href="/pricing">/pricing</Link>. Growth, Business, and Enterprise rows on that page are
            quotes, not a click-to-buy SLA.
          </p>
          <p>
            We can change the beta, rate-limit, or suspend accounts that break these terms. Data processing
            is in the <Link href={HOSTED_PATHS.dpa}>DPA</Link>. Privacy:{" "}
            <Link href={HOSTED_PATHS.privacyPolicy}>/privacy-policy</Link>.
          </p>
          <p>
            Contact{" "}
            <a href="mailto:support@fluxychat.com">support@fluxychat.com</a>.
          </p>
        </div>
      </div>
    </MarketingShell>
  );
}
