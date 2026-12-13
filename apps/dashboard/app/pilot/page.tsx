import Link from "next/link";
import { buildPageMetadata } from "@/lib/site-metadata";
import { DemoVideo } from "../components/demo-video";
import { MarketingShell } from "../components/marketing-shell";
import styles from "../landing/landing-c.module.css";

export const metadata = buildPageMetadata({
  title: "FluxyChat hosted pilot program",
  description:
    "A small paid pilot for teams that want hosted FluxyChat rooms with a written agreement: defined limits, support response targets, and migration help from PartyKit, Pusher, Stream, or Ably.",
  path: "/pilot",
});

export default function PilotPage() {
  return (
    <MarketingShell className={`${styles.pageNarrow} ${styles.restPage}`}>
      <header className={styles.pageHero}>
        <div className={styles.pageHeroCopy}>
          <h1 className={styles.pageTitle}>Hosted pilot program</h1>
          <p className={styles.pageLede}>
            Hosted FluxyChat is still in beta, and beta is not a procurement answer. The pilot program
            is the honest middle path: a small cohort of teams runs production rooms on hosted
            FluxyChat under a written agreement (defined plan limits, support response targets and
            data export on exit) instead of a public SLA percentage nobody should invent for a beta.
          </p>
        </div>
      </header>

      <div className="mt-8">
        <DemoVideo
          slug="chat-core"
          title="Hosted pilot room demo"
          caption="What pilots run: the hosted room stack, recorded from a scripted demo room. Hosted is beta; pilot terms are agreed in writing."
        />
      </div>

      <section className={styles.pageSection}>
        <div className={styles.pageSectionHead}>
          <h2 className={styles.pageH2}>What pilots get</h2>
        </div>
        <div className={styles.pageBody}>
          <ul>
            <li>A hosted tenant room stack (Worker + Durable Objects + D1) with the same SDK as self-host.</li>
            <li>Migration help from PartyKit (hosted shut down Oct 2026), Pusher, Ably, Stream, or Liveblocks, including the room-id and auth mapping.</li>
            <li>Written pilot agreement: usage limits, support response targets, retention, and export-on-exit. Numbers are agreed per pilot, in writing, before you depend on them.</li>
            <li>Direct line to the founder for the cohort&apos;s duration.</li>
          </ul>
        </div>
      </section>

      <section className={styles.pageSection}>
        <div className={styles.pageSectionHead}>
          <h2 className={styles.pageH2}>What pilots do not get (yet)</h2>
        </div>
        <div className={styles.pageBody}>
          <ul>
            <li>No public uptime percentage. If a vendor page shows one for a beta, do not trust it.</li>
            <li>No SOC 2 / HIPAA attestation. Subprocessors and DPA are public at /subprocessors.</li>
            <li>No SFU, no MQTT broker, no finished helpdesk. Those are deliberate non-goals.</li>
          </ul>
        </div>
      </section>

      <section className={styles.pageSection}>
        <div className={styles.pageSectionHead}>
          <h2 className={styles.pageH2}>Pricing shape</h2>
        </div>
        <div className={styles.pageBody}>
          <p>
            Self-serve tiers (Free / Starter $20 / Pro $50 / Team $99) stay the reference. Pilot pricing
            is agreed per workload in the pilot agreement. Compare your current bill on the{" "}
            <Link href="/compare#parity-costs">parity table</Link> before we talk.
          </p>
          <p>
            Apply:{" "}
            <a href="mailto:founder@fluxychat.com?subject=FluxyChat%20hosted%20pilot">
              founder@fluxychat.com
            </a>
            . Tell us your current realtime vendor, monthly users/messages, and what breaks first.
            Prefer to run it yourself? Self-host is MIT on your Cloudflare account; the SDK is identical.
          </p>
        </div>
      </section>
    </MarketingShell>
  );
}
