import type { Metadata } from "next";
import Link from "next/link";
import { MarketingShell } from "../components/marketing-shell";
import { HOSTED_PATHS } from "@/lib/hosted-product";
import { buildPageMetadata } from "@/lib/site-metadata";
import styles from "../landing/landing-c.module.css";

export const metadata: Metadata = buildPageMetadata({
  title: "Accessibility: FluxyChat",
  description:
    "Accessibility statement for fluxychat.com: what is tested automatically, known limitations, and how to report a barrier. WCAG 2.2 AA conformance is not claimed yet.",
  path: "/accessibility",
});

export default function AccessibilityPage() {
  return (
    <MarketingShell className={`${styles.pageNarrow} ${styles.legalPage}`}>
      <div className={styles.legalBody}>
        <h1 className={styles.pageTitle}>Accessibility statement</h1>
        <p className={styles.pageLede}>
          Last reviewed: December 2026. FluxyChat aims for WCAG 2.2 AA on its public pages and
          console, but conformance is <strong>not claimed yet</strong>: automated checks run in CI,
          and a manual audit is still pending. This page says what is tested, what is known to fall
          short, and how to report a barrier.
        </p>

        <h2 className={styles.pageH2}>What is tested today</h2>
        <ul className={styles.legalBody}>
          <li>
            Automated axe checks on the main public pages (home, pricing, trust, features,
            compare, docs, guides, and more) run in the dashboard test suite and gate releases.
          </li>
          <li>
            Text contrast is computed from the design tokens for the roles used as text, in light
            and dark themes. Sent chat bubbles in the UI package themes carry a regression test
            that requires AA contrast (4.5:1) on every preset.
          </li>
          <li>Pages respect reduced-motion preferences for animation and video.</li>
        </ul>

        <h2 className={styles.pageH2}>Known limitations</h2>
        <ul className={styles.legalBody}>
          <li>
            The authenticated console is not covered by the axe harness yet (it needs a live
            session), so console checks today are token-based contrast computation, static checks,
            and manual review, not a full automated pass.
          </li>
          <li>
            Locked navigation items (routes your plan cannot open) are shown disabled with a
            tooltip and are not keyboard-focusable; the pattern fix is pending a design decision.
          </li>
          <li>The mobile navigation panel does not trap focus yet.</li>
          <li>
            Native bindings (React Native, Swift) have not been audited under WCAG2ICT; web results
            do not automatically extend to them.
          </li>
          <li>
            Some realtime interactions (live message announcements, focus after send, attachment
            flows) still need manual screen-reader and keyboard testing.
          </li>
        </ul>

        <h2 className={styles.pageH2}>Feedback</h2>
        <p className={styles.legalBody}>
          Found a barrier on fluxychat.com or in the console? Email{" "}
          <a href="mailto:support@fluxychat.com">support@fluxychat.com</a> with the page URL and
          what you were trying to do. Barriers reported this way are tracked like bugs. Security
          reports still go through <a href="/.well-known/security.txt">security.txt</a>.
        </p>

        <p className={styles.legalClosing}>
          See also <Link href={HOSTED_PATHS.trust}>/trust</Link> for the security position.
        </p>
      </div>
    </MarketingShell>
  );
}
