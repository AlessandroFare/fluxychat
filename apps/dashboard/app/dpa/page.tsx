import type { Metadata } from "next";
import Link from "next/link";
import { MarketingShell } from "../components/marketing-shell";
import { HOSTED_PATHS } from "@/lib/hosted-product";
import { buildPageMetadata } from "@/lib/site-metadata";
import styles from "../landing/landing-c.module.css";

export const metadata: Metadata = buildPageMetadata({
  title: "Data processing addendum: FluxyChat",
  description: "Standard DPA for hosted FluxyChat. Customer is controller. FluxyChat is processor.",
  path: "/dpa",
});

export default function DpaPage() {
  return (
    <MarketingShell className={`${styles.pageNarrow} ${styles.legalPage}`}>
      <div className={styles.legalBody}>
        <h1 className={styles.pageTitle}>Data processing addendum</h1>
        <p className={styles.legalMeta}>Effective 7 September 2026.</p>
        <p className={styles.pageLede}>
          This is the standard DPA for hosted FluxyChat. Print or save this page. A signed PDF with
          custom clauses is only with a written MSA. Hosted is open beta. Self-host if you need the
          Worker in your Cloudflare account with no Clerk or Stripe.
        </p>

        <ol className={styles.legalClauses}>
          <li id="roles">
            <strong>Roles.</strong> You (the customer) are the controller of end-user chat, presence, and room
            documents. FluxyChat is the processor for hosted cloud. If you self-host, you are both controller
            and operator; this DPA does not apply to your Cloudflare account.
          </li>
          <li id="subject-matter">
            <strong>Subject matter.</strong> We process message bodies, room ids, user ids you send, presence
            and Yjs updates, files you upload to R2, and billing/account data needed to run the service.
          </li>
          <li id="instructions">
            <strong>Instructions.</strong> We process that data to provide the Worker APIs, dashboard, and
            related support. We do not sell it. We do not use it to train public models.
          </li>
          <li id="subprocessors">
            <strong>Subprocessors.</strong> Listed at{" "}
            <Link href={HOSTED_PATHS.subprocessors}>/subprocessors</Link>. LLM providers only run if you
            configure in-room agents.
          </li>
          <li id="security">
            <strong>Security.</strong> TLS in transit. Access to hosted production is limited to operators who
            need it. Report issues via <a href="/.well-known/security.txt">security.txt</a>. This is not a
            SOC 2 report.
          </li>
          <li id="assistance">
            <strong>Assistance.</strong> GDPR export and erasure: console Privacy tools, or Worker{" "}
            <code>GET /gdpr/export</code> and related delete routes, with a member or admin JWT.
          </li>
          <li id="retention">
            <strong>Retention.</strong> Defaults are on the privacy policy. You can shorten retention in
            project settings where the Worker supports it.
          </li>
          <li id="international-transfers">
            <strong>International transfers.</strong> Cloudflare and Vercel may process outside the EEA. Their
            terms apply to those transfers.
          </li>
          <li id="term">
            <strong>Term.</strong> This DPA lasts while you use hosted FluxyChat. After deletion or account
            close, we delete or anonymize remaining copies on the schedule in the privacy policy, except
            where law requires a longer hold.
          </li>
          <li id="liability">
            <strong>Liability.</strong> Hosted is open beta. Liability is as in the{" "}
            <Link href={HOSTED_PATHS.terms}>terms</Link>. Written SLA only in a signed MSA.
          </li>
        </ol>

        <p className={styles.legalClosing}>
          Questions:{" "}
          <a href="mailto:support@fluxychat.com">support@fluxychat.com</a>. Privacy policy:{" "}
          <Link href={HOSTED_PATHS.privacyPolicy}>/privacy-policy</Link>.
        </p>
      </div>
    </MarketingShell>
  );
}
