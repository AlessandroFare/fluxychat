import type { Metadata } from "next";
import Link from "next/link";
import { MarketingShell } from "../components/marketing-shell";
import { docsSiteHref, HOSTED_PATHS } from "@/lib/hosted-product";
import { buildPageMetadata } from "@/lib/site-metadata";
import styles from "../landing/landing-c.module.css";

export const metadata: Metadata = buildPageMetadata({
  title: "AI data use: FluxyChat",
  description:
    "What happens to room data when an agent calls a model: providers you configure, no training on your content for public models, retention defaults, and chat without any LLM.",
  path: "/ai-data-use",
});

export default function AiDataUsePage() {
  return (
    <MarketingShell className={`${styles.pageNarrow} ${styles.legalPage}`}>
      <div className={styles.legalBody}>
        <h1 className={styles.pageTitle}>AI data use</h1>
        <p className={styles.pageLede}>
          The short version for buyers and reviewers. The contract text stays in the{" "}
          <Link href={HOSTED_PATHS.dpa}>DPA</Link> and the{" "}
          <Link href={HOSTED_PATHS.subprocessors}>subprocessor list</Link>. Where this page and
          the DPA differ, the DPA wins. Full detail:{" "}
          <a href={docsSiteHref("learn/ai-data-use")}>AI data use in the docs</a>.
        </p>

        <h2 className={styles.pageH2}>No training on your content for public models</h2>
        <p className={styles.legalBody}>
          Hosted FluxyChat processes your data to provide the Worker APIs, dashboard, and related
          support. It does not sell your data and does not use it to train public models. Run and
          audit rows are used to operate the service (support, billing reconciliation, debugging,
          and your own agent eval datasets when you supply them).
        </p>

        <h2 className={styles.pageH2}>When an agent runs, the provider you chose sees the turn</h2>
        <p className={styles.legalBody}>
          FluxyChat does not silently pick a model for your hosted project. When an agent runs, the
          Worker sends the turn to the provider you configured (OpenAI, Anthropic, or your own
          gateway): the prompt, the room context the agent may read, and tool results. That text is
          visible to that provider, and their retention and training terms apply to what you send
          them. Room envelopes do not change this: an envelope is not end-to-end encryption and does
          not hide a turn from the model.
        </p>

        <h2 className={styles.pageH2}>Chat without any LLM</h2>
        <p className={styles.legalBody}>
          With no provider configured, rooms, presence, history, webhooks, and manual approvals
          work without any model call. Configure a provider only for the rooms that need agent
          turns. Tenant projects bring their own keys; a provider only receives your data when you
          configure it.
        </p>

        <h2 className={styles.pageH2}>Retention defaults</h2>
        <p className={styles.legalBody}>
          Messages 365 days, audit events 90 days, agent runs 180 days, usage records 730 days,
          webhook deliveries 30 days. Project policy rows govern where set, and EU AI Act project
          settings can hold logs longer (default 365 days) for deployers who must keep them at
          least six months. No BAA is offered: do not put PHI in hosted FluxyChat.
        </p>

        <p className={styles.legalClosing}>
          Security contact: see{" "}
          <a href="/.well-known/security.txt">security.txt</a>. Trust position:{" "}
          <Link href={HOSTED_PATHS.trust}>/trust</Link>.
        </p>
      </div>
    </MarketingShell>
  );
}
