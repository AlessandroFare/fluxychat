import type { Metadata } from "next";
import Link from "next/link";
import { MarketingShell } from "../components/marketing-shell";
import { HOSTED_PATHS } from "@/lib/hosted-product";
import { DEMO_SUB_PROCESSORS, SUB_PROCESSORS, SUB_PROCESSORS_UPDATED } from "@/lib/privacy-legal-copy";
import { buildPageMetadata } from "@/lib/site-metadata";
import styles from "../landing/landing-c.module.css";

export const metadata: Metadata = buildPageMetadata({
  title: "Subprocessors: FluxyChat",
  description: "Processors that may handle data when you use hosted FluxyChat.",
  path: "/subprocessors",
});

export default function SubprocessorsPage() {
  return (
    <MarketingShell className={`${styles.pageNarrow} ${styles.legalPage}`}>
      <div className={styles.legalBody}>
        <h1 className={styles.pageTitle}>Subprocessors</h1>
        <p className={styles.pageLede}>
          Hosted FluxyChat may use the processors below. Self-host in your Cloudflare account if you
          do not want Clerk, Stripe, or our LLM path. Standard DPA:{" "}
          <Link href={HOSTED_PATHS.dpa}>/dpa</Link>. A signed PDF with custom clauses is only with a
          written MSA.
        </p>
        <table className={styles.legalTable}>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Role</th>
            </tr>
          </thead>
          <tbody>
            {SUB_PROCESSORS.map((row) => (
              <tr key={row.name}>
                <td data-label="Name">{row.name}</td>
                <td data-label="Role">{row.role}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className={styles.legalBody}>
          Last updated: {SUB_PROCESSORS_UPDATED}. When a production subprocessor changes, this
          page is updated before the change where practical. Customers under a signed MSA can
          object to a new subprocessor through their MSA contact; self-hosting on your own
          Cloudflare account removes the hosted rows above.
        </p>
        <h2 className={styles.pageH2}>Demo only, not production</h2>
        <table className={styles.legalTable}>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Role</th>
            </tr>
          </thead>
          <tbody>
            {DEMO_SUB_PROCESSORS.map((row) => (
              <tr key={row.name}>
                <td data-label="Name">{row.name}</td>
                <td data-label="Role">{row.role}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className={styles.legalClosing}>
          Security contact: see{" "}
          <a href="/.well-known/security.txt">security.txt</a>.
        </p>
      </div>
    </MarketingShell>
  );
}
