import type { Metadata } from "next";
import Link from "next/link";
import { MarketingShell } from "../components/marketing-shell";
import { HOSTED_PATHS } from "@/lib/hosted-product";
import { PRIVACY_UPDATED, RETENTION_DEFAULTS, SUB_PROCESSORS } from "@/lib/privacy-legal-copy";
import { buildPageMetadata } from "@/lib/site-metadata";
import styles from "../landing/landing-c.module.css";

export const metadata: Metadata = buildPageMetadata({
  title: "Privacy policy: FluxyChat",
  description: "What hosted FluxyChat stores. GDPR export lives in the signed-in console.",
  path: "/privacy-policy",
});

export default function PrivacyPolicyPage() {
  return (
    <MarketingShell className={`${styles.pageNarrow} ${styles.legalPage}`}>
      <div className={styles.legalBody}>
        <h1 className={styles.pageTitle}>Privacy policy</h1>
        <p className={styles.legalMeta}>
          Last updated {PRIVACY_UPDATED}. Public policy for hosted cloud.
        </p>

        <div className={styles.legalText}>
          <p>
            You are the controller for chat your users send through your app. We store what the Worker
            needs to run rooms: messages, presence, Yjs documents, attachments if you upload them, and
            account/billing fields. Dashboard login may use Clerk.
          </p>
          <p>
            Export and delete for a signed-in operator: console{" "}
            <Link href="/privacy">/privacy</Link> (JWT required). DPA:{" "}
            <Link href={HOSTED_PATHS.dpa}>/dpa</Link>. Processors:{" "}
            <Link href={HOSTED_PATHS.subprocessors}>/subprocessors</Link>.
          </p>
        </div>

        <h2 className={styles.pageH2} id="default-retention">
          Default retention
        </h2>
        <dl className={styles.legalRows}>
          {RETENTION_DEFAULTS.map((row) => (
            <div key={row.label} className={styles.legalRow}>
              <dt>{row.label}.</dt>
              <dd>{row.detail}</dd>
            </div>
          ))}
        </dl>

        <h2 className={styles.pageH2} id="processors-summary">
          Processors (summary)
        </h2>
        <dl className={styles.legalRows}>
          {SUB_PROCESSORS.map((row) => (
            <div key={row.name} className={styles.legalRow}>
              <dt>{row.name}.</dt>
              <dd>{row.role}</dd>
            </div>
          ))}
        </dl>
      </div>
    </MarketingShell>
  );
}
