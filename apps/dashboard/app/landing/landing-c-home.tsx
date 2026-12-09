import type { Metadata } from "next";
import Link from "next/link";
import { PAGE_METADATA } from "@/lib/marketing-copy";
import { LANDING_FAQ } from "@/lib/marketing-faq";
import { MARKETING_FINAL_CTA } from "@/lib/marketing-landing";
import { formatNumber } from "@/lib/format-number";
import {
  HOSTED_PATHS,
  consoleEntryHref,
  docsSiteHref,
  isClerkClientConfigured,
} from "@/lib/hosted-product";
import { FREE_TIER_LIMITS, landingPlanEntries } from "@/lib/plan-catalog";
import { parityCostsForMau } from "@/lib/compare-parity-costs";
import { CloudflareCostTable } from "~/components/marketing/cloudflare-cost-table";
import { SpotlightCard } from "~/components/marketing/spotlight-card";
import { cMono, cSans } from "./c-fonts";
import { HighlightedCode } from "./landing-code";
import { LandingConsole } from "./landing-console";
import { CopyButton } from "./landing-copy";
import { LandingFooter, LandingHeader } from "./landing-chrome";
import { LandingIntro } from "./landing-intro";
import { LandingLiveRoom } from "./landing-live-room";
import { LandingMotion } from "./landing-motion";
import { LandingRoomAtlas } from "./landing-room-atlas";
import { LandingStructuredData } from "./landing-structured-data";
import { ScrubText, SplitText } from "./landing-text";
import styles from "./landing-c.module.css";

export const metadata: Metadata = PAGE_METADATA.landing;

const QUICKSTART_SNIPPET = `import { FluxyRealtimeProvider, useChat } from "@fluxy-chat/react";

function App() {
  return (
    <FluxyRealtimeProvider
      workerUrl={process.env.NEXT_PUBLIC_FLUXYCHAT_WORKER_URL!}
      publishableKey="pk_..."
    >
      <Room />
    </FluxyRealtimeProvider>
  );
}

function Room() {
  const { messages, sendMessage, connectionState } = useChat({
    roomId: "general",
  });
}`;

const STEPS = [
  {
    term: "Wake",
    body: "A quiet room hibernates. The next message wakes the object with its state intact. No idle socket bill.",
  },
  {
    term: "Replay",
    body: "History lives in D1. After a reconnect the SDK resumes from a cursor instead of an empty screen.",
  },
  {
    term: "Invoke",
    body: "Agents stream replies and tool calls on the same WebSocket as the humans. One timeline, one replay.",
  },
] as const;

const USE_CASES = [
  {
    eyebrow: "Ops",
    title: "Incident room",
    body: "On-call and an agent that summarizes the last hour. Still chat, not PagerDuty.",
    href: "/incident",
  },
  {
    eyebrow: "Support",
    title: "Support copilot",
    body: "The bot drafts. A human can stop the stream, deny a tool, or take the thread.",
    href: "/support",
  },
  {
    eyebrow: "Engineering",
    title: "PR review room",
    body: "Reviewers and an agent on one timeline. Import is a JSON dump you already have.",
    href: "/pr-review",
  },
] as const;

export default function LandingHomePage() {
  const clerkOn = isClerkClientConfigured();
  const startHref = clerkOn ? HOSTED_PATHS.signUp : HOSTED_PATHS.getStarted;
  const plans = landingPlanEntries();
  const parity10k = parityCostsForMau(10_000);
  const stream10k = parity10k.find((row) => row.vendor.startsWith("Stream"));
  const ably10k = parity10k.find((row) => row.vendor.startsWith("Ably"));
  const fluxy10k = parity10k.find((row) => row.vendor.startsWith("FluxyChat"));
  const usd = (value: number | null | undefined) =>
    value == null ? "Custom" : `$${value.toLocaleString("en-US")}`;

  return (
    <div className={`${styles.root} ${styles.themeable} ${cSans.variable} ${cMono.variable}`}>
      <LandingStructuredData />
      <a className={styles.skipLink} href="#main">
        Skip to content
      </a>
      <LandingIntro />
      <div className={styles.progress} aria-hidden="true" />
      <LandingMotion />
      <LandingHeader startHref={startHref} accountHref={consoleEntryHref()} themeToggle />

      <main id="main" tabIndex={-1}>
        <section className={`${styles.wrap} ${styles.hero}`}>
          <div className={styles.heroCopy}>
            <span className={styles.label}>
              In-app chat + AI agents on Cloudflare · MIT self-host or hosted free
            </span>
            <h1 className={styles.display}>Humans and agents in the same room.</h1>
            <p className={styles.lead}>
              Rooms, presence, history and streaming agent replies on one WebSocket. Replay from
              D1 after a reconnect, approve every agent write before it runs, and pay per
              persisted message — not per seat. Hosted from $20/mo, not $399. Free tier, no
              card. Self-host the MIT Worker on
              your Cloudflare account.
            </p>
            <div className={styles.actions}>
              <Link href="/demo" className={`${styles.btn} ${styles.btnPrimary}`}>
                Open the live room — no signup
              </Link>
              <Link href="/get-started" className={`${styles.btn} ${styles.btnGhost}`}>
                Read the 2-minute quickstart
              </Link>
            </div>
            <p className={styles.note}>
              Free: {formatNumber(FREE_TIER_LIMITS.messageLimitMonthly)} messages/mo · Hosted
              beta · MIT on your account · Stream Start lists {usd(stream10k?.monthlyUsd)}/mo at
              the same volume —{" "}
              <Link href="/compare#parity-costs">see the parity table</Link>
            </p>
            <p className={styles.note}>
              In the playground: approve a tool call, recover from a disconnect —{" "}
              <Link href="/demo">guided missions, no signup →</Link>
            </p>
            <p className={styles.install}>
              <span className={styles.prompt}>$</span>
              <code>pnpm add @fluxy-chat/react</code>
              <CopyButton text="pnpm add @fluxy-chat/react" label="Copy install command" />
            </p>
            <p className={styles.install}>
              <span className={styles.prompt}>$</span>
              <span>Ask your coding agent: </span>
              <a href="/SKILL.md" className="underline underline-offset-2">
                <code>Add a chat room with an AI agent — fluxychat.com/SKILL.md</code>
              </a>
            </p>
          </div>
        </section>

        <LandingConsole />

        <section className={styles.specs} aria-label="Stack">
          <div className={`${styles.wrap} ${styles.specsGrid}`}>
            <section className={styles.spec}>
              <span className={styles.label}>Runtime</span>
              <p className={styles.specValue}>Worker + Durable Objects</p>
              <p className={styles.specText}>per room, with hibernation when quiet</p>
            </section>
            <section className={styles.spec}>
              <span className={styles.label}>History</span>
              <p className={styles.specValue}>D1</p>
              <p className={styles.specText}>every message kept and queryable</p>
            </section>
            <section className={styles.spec}>
              <span className={styles.label}>Client</span>
              <p className={styles.specValue}>React · Vue · Svelte · React Native</p>
              <p className={styles.specText}>
                on a unified core · Flutter in repo (git) — one WebSocket, typed
                events
              </p>
            </section>
            <section className={styles.spec}>
              <span className={styles.label}>Licence</span>
              <p className={styles.specValue}>MIT</p>
              <p className={styles.specText}>self-host on your account, or hosted beta</p>
            </section>
          </div>
        </section>

        <section className={`${styles.section} ${styles.wrap}`} id="live-room" data-fx>
          <div className={styles.sectionHead} data-fx-rise>
            <span className={styles.label}>Live</span>
            <h2 className={styles.h2}>
              <SplitText text="Try the room here. Then open the real one." />
            </h2>
            <p className={styles.sectionLead}>
              Presence, fan-out, agent replies and replay from D1 — simulated in your browser.
              The real room runs the same path on a Worker, with no signup.
            </p>
          </div>
          <div className={styles.liveWrap} data-fx-rise>
            <LandingLiveRoom />
          </div>
          <div className={styles.actions} data-fx-rise>
            <Link href="/demo" className={`${styles.btn} ${styles.btnPrimary}`}>
              Open the real room — no signup
            </Link>
          </div>
        </section>

        <LandingRoomAtlas />

        <section className={`${styles.section} ${styles.wrap}`} id="mechanism" data-fx>
          <div className={styles.chapterScenes} data-chapters>
            <div className={styles.chapterSticky}>
              <div className={styles.mechanism}>
                <div className={styles.mechanismCopy}>
                  <div data-fx-rise>
                    <span className={styles.label}>Kernel</span>
                    <h2 className={styles.h2}>
                      <SplitText text="Every room is one Durable Object." />
                    </h2>
                    <p className={styles.sectionLead}>
                      Chat, presence, agent streams and tool calls land in the same room object.
                      Quiet rooms hibernate — the next message wakes them with state intact.
                      After a disconnect, the SDK resumes from a D1 cursor instead of an empty
                      screen.
                    </p>
                  </div>
                  <div className={styles.chapterDeck} aria-label="How a room runs">
                    {STEPS.map((step, index) => (
                      <article key={step.term} className={styles.chapter} data-chapter>
                        <span className={styles.chapterIndex}>0{index + 1}</span>
                        <div>
                          <h3 className={styles.chapterTerm}>{step.term}</h3>
                          <p className={styles.chapterBody}>{step.body}</p>
                        </div>
                      </article>
                    ))}
                  </div>
                  <div className={styles.chapterRail} aria-hidden="true">
                    <span className={styles.chapterRailTrack}>
                      <span className={styles.chapterRailFill} />
                    </span>
                    <span className={styles.chapterRailText} data-chapter-current>
                      01 / 03
                    </span>
                  </div>
                </div>
                <div className={styles.codePanel} data-fx-rise>
                  <div className={styles.codeHead}>
                    <span>app/room.tsx</span>
                    <span className={styles.codeMeta}>
                      <span>react</span>
                      <CopyButton text={QUICKSTART_SNIPPET} label="Copy code" />
                    </span>
                  </div>
                  <SpotlightCard
                    className="rounded-none bg-transparent shadow-none backdrop-blur-none"
                    spotlightColor="rgba(255, 106, 26, 0.12)"
                  >
                    <pre className={styles.codeBody}>
                      <code>
                        <HighlightedCode source={QUICKSTART_SNIPPET} />
                      </code>
                    </pre>
                  </SpotlightCard>
                  <p className={styles.note}>
                    Your first room: provider + useChat. Copy, run, send a message.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className={`${styles.section} ${styles.wrap}`} id="quickstart" data-fx>
          <div className={styles.sectionHead} data-fx-rise>
            <span className={styles.label}>Quickstart</span>
            <h2 className={styles.h2}>
              <ScrubText text="Chat in two commands." />
            </h2>
            <p className={styles.sectionLead}>
              Scaffold a public room, or install the SDK into the app you already have. Expected:
              your first message live in the room. Public rooms take a publishableKey (
              <code>pk_</code>); private rooms take a member JWT minted on your server.
            </p>
          </div>
          <p className={styles.install}>
            <span className={styles.prompt}>$</span>
            <code>npx @fluxy-chat/create-fluxy-chat@latest my-room --example shared-ai-room</code>
            <CopyButton
              text="npx @fluxy-chat/create-fluxy-chat@latest my-room --example shared-ai-room"
              label="Copy scaffold command"
            />
          </p>
          <p className={styles.install}>
            <span className={styles.prompt}>$</span>
            <code>pnpm add @fluxy-chat/react</code>
            <CopyButton text="pnpm add @fluxy-chat/react" label="Copy install command" />
          </p>
          <p className={styles.note}>
            Full steps → <Link href="/get-started">/get-started</Link>
          </p>
        </section>

        <section className={`${styles.section} ${styles.wrap}`} id="use-cases" data-fx>
          <div className={styles.sectionHead} data-fx-rise>
            <span className={styles.label}>Use cases</span>
            <h2 className={styles.h2}>
              <ScrubText text="Three rooms teams build first." />
            </h2>
            <p className={styles.sectionLead}>
              Each is the same kernel with a different scaffold. The cards stack as you scroll;
              open one and change the copy.
            </p>
          </div>
          <div className={styles.stack}>
            {USE_CASES.map((item, index) => (
              <Link key={item.href} href={item.href} className={styles.stackItem}>
                <article className={styles.stackCard}>
                  <div className={styles.stackTop}>
                    <span className={styles.stackIndex}>0{index + 1}</span>
                    <span className={styles.stackEyebrow}>{item.eyebrow}</span>
                    <span className={styles.stackOpen}>
                      Open{" "}
                      <span className={styles.stackArrow} aria-hidden="true">
                        →
                      </span>
                    </span>
                  </div>
                  <h3 className={styles.stackTitle}>{item.title}</h3>
                  <p className={styles.stackBody}>{item.body}</p>
                  <span className={styles.stackGhost} aria-hidden="true">
                    0{index + 1}
                  </span>
                </article>
              </Link>
            ))}
          </div>
          <p className={styles.note}>
            More gallery apps in <Link href="/labs">Labs</Link>.
          </p>
        </section>

        <section className={`${styles.section} ${styles.wrap}`} id="operations" data-fx>
          <div className={styles.sectionHead} data-fx-rise>
            <span className={styles.label}>HITL — human in the loop</span>
            <h2 className={styles.h2}>
              <ScrubText text="Agents draft. Humans approve every write." />
            </h2>
            <p className={styles.sectionLead}>
              Agent steps read only the tools you declare, and search hits must cite their source
              or the step fails. Anything that writes — a refund, a message, a deploy — stops in
              the timeline until a named person approves it. Every call lands in the audit.
            </p>
            <div className={styles.actions}>
              <Link href="/demo" className={`${styles.btn} ${styles.btnPrimary}`}>
                Try the approval in the live room
              </Link>
              <Link href="/operations" className={`${styles.btn} ${styles.btnGhost}`}>
                AI agents for operations
              </Link>
              <Link href="/ops" className={`${styles.btn} ${styles.btnGhost}`}>
                Open Processes
              </Link>
            </div>
          </div>
          <div className={`${styles.specsGrid} ${styles.opsSpecs}`} data-fx-rise>
            <article className={styles.spec}>
              <span className={styles.label}>Agent step</span>
              <p className={styles.specValue}>Read-only</p>
              <p className={styles.specText}>
                The model chooses among declared read tools. It cannot call a write.
              </p>
            </article>
            <article className={styles.spec}>
              <span className={styles.label}>Write</span>
              <p className={styles.specValue}>Human approval</p>
              <p className={styles.specText}>
                Each write is a separate step with a frozen payload hash and a named approver.
              </p>
            </article>
            <article className={styles.spec}>
              <span className={styles.label}>Evidence</span>
              <p className={styles.specValue}>Cited</p>
              <p className={styles.specText}>
                Search hits must come with citations, or the step fails. Every tool call is in the
                audit.
              </p>
            </article>
            <article className={styles.spec}>
              <span className={styles.label}>Model</span>
              <p className={styles.specValue}>Your key</p>
              <p className={styles.specText}>
                OpenAI-compatible, project-scoped. Without a key the step runs its reads only.
              </p>
            </article>
          </div>
        </section>

        <section className={`${styles.section} ${styles.wrap}`} id="connect" data-fx>
          <div className={styles.sectionHead} data-fx-rise>
            <span className={styles.label}>Connect your stack</span>
            <h2 className={styles.h2}>
              <ScrubText text="Wire webhooks, MCP, and agents into the room." />
            </h2>
            <p className={styles.sectionLead}>
              The room is not chat-only: events leave signed, agents enter over MCP, and every
              tool call stays on the record.
            </p>
          </div>
          <div className={styles.specsGrid} data-fx-rise>
            <article className={styles.spec}>
              <span className={styles.label}>Webhooks</span>
              <p className={styles.specValue}>Signed + retries</p>
              <p className={styles.specText}>
                Every delivery carries an <code>X-Fluxy-Signature</code> (HMAC-SHA256) your server
                can verify, with retries on failure.
              </p>
            </article>
            <article className={styles.spec}>
              <span className={styles.label}>MCP</span>
              <p className={styles.specValue}>Room MCP server</p>
              <p className={styles.specText}>
                Point an MCP client at a room (<code>POST /mcp/rooms/:roomId</code>) — tools/list
                and tools/call on the same timeline. FluxyChat also acts as an MCP client,
                converting external tools to LLM function calls.
              </p>
            </article>
            <article className={styles.spec}>
              <span className={styles.label}>Agent events</span>
              <p className={styles.specValue}>One timeline</p>
              <p className={styles.specText}>
                <code>tool_call</code> and <code>tool_result</code> ride the same WebSocket as user
                messages — replay one timeline instead of guessing what the agent did. AG-UI on{" "}
                <code>/ag-ui/run</code>: streamed events, client tools, interrupt/resume on the
                same room bus.
              </p>
            </article>
          </div>
        </section>

        <section className={`${styles.section} ${styles.wrap}`} id="compare-mini" data-fx>
          <div className={styles.sectionHead} data-fx-rise>
            <span className={styles.label}>Compare</span>
            <h2 className={styles.h2}>
              <SplitText text="Pub/sub moves bytes. FluxyChat keeps the room." />
            </h2>
            <p className={styles.sectionLead}>
              At 10K MAU chatting (200 persisted messages per MAU/month), Stream Start lists{" "}
              {usd(stream10k?.monthlyUsd)}/mo and Ably Pro from {usd(ably10k?.monthlyUsd)}/mo;
              FluxyChat Pro is {usd(fluxy10k?.monthlyUsd)}/mo at that message volume.{" "}
              <Link href="/compare#parity-costs">Full parity table with sources →</Link>
            </p>
          </div>
          <div className={styles.specsGrid} data-fx-rise>
            <article className={styles.spec}>
              <span className={styles.label}>Self-host</span>
              <p className={styles.specValue}>MIT</p>
              <p className={styles.specText}>the Worker and D1 run on your Cloudflare account</p>
            </article>
            <article className={styles.spec}>
              <span className={styles.label}>Agents</span>
              <p className={styles.specValue}>HITL on the timeline</p>
              <p className={styles.specText}>approvals, tool calls, and audit in the same room</p>
            </article>
            <article className={styles.spec}>
              <span className={styles.label}>History</span>
              <p className={styles.specValue}>Replay from D1</p>
              <p className={styles.specText}>cursors are not billed as messages</p>
            </article>
            <article className={styles.spec}>
              <span className={styles.label}>Pricing model</span>
              <p className={styles.specValue}>Per persisted message</p>
              <p className={styles.specText}>not per MAU, not per seat</p>
            </article>
          </div>
        </section>

        <section className={`${styles.section} ${styles.wrap}`} id="pricing" data-fx>
          <div className={styles.sectionHead} data-fx-rise>
            <span className={styles.label}>Pricing</span>
            <h2 className={styles.h2}>
              <SplitText text="Free until the rooms get busy." />
            </h2>
            <p className={styles.sectionLead}>
              Pay for persisted messages, agent invokes and webhook deliveries. Cursors and
              presence are free; agents are invokes, not seats. Free includes{" "}
              {formatNumber(FREE_TIER_LIMITS.messageLimitMonthly)} persisted messages,{" "}
              {formatNumber(FREE_TIER_LIMITS.agentInvokeLimitMonthly)} agent invokes and{" "}
              {formatNumber(FREE_TIER_LIMITS.webhookDeliveryLimitMonthly)} webhook deliveries per
              month. Hosted is beta; self-host is MIT.
            </p>
          </div>

          <div className={styles.plans} data-fx-rise>
            {plans.map(([key, plan]) => (
              <div
                key={key}
                className={`${styles.plan} ${key === "starter" ? styles.planFeatured : ""}`}
              >
                <div className={styles.planHead}>
                  <h3 className={styles.planName}>{plan.label}</h3>
                  <span className={styles.planPrice}>{plan.price}</span>
                </div>
                <p className={styles.planTagline}>{plan.tagline}</p>
                <dl className={styles.planLimits}>
                  <div className={styles.planLimit}>
                    <dt>messages / mo</dt>
                    <dd>
                      {plan.messages === -1 ? "fair use" : formatNumber(plan.messages)}
                    </dd>
                  </div>
                  <div className={styles.planLimit}>
                    <dt>agent invokes / mo</dt>
                    <dd>{plan.agents === -1 ? "fair use" : formatNumber(plan.agents)}</dd>
                  </div>
                  <div className={styles.planLimit}>
                    <dt>webhooks / mo</dt>
                    <dd>{plan.webhooks === -1 ? "fair use" : formatNumber(plan.webhooks)}</dd>
                  </div>
                </dl>
                <ul className={styles.planList}>
                  {plan.bullets.map((bullet) => (
                    <li key={bullet}>{bullet}</li>
                  ))}
                </ul>
                <Link
                  href={key === "free" ? startHref : clerkOn ? HOSTED_PATHS.signUp : HOSTED_PATHS.getStarted}
                  className={styles.planCta}
                >
                  {key === "free" ? "Start free" : `Choose ${plan.label}`}
                </Link>
              </div>
            ))}
          </div>

          <p className={styles.note}>
            Self-serve plans, hosted beta. Self-host is MIT on your Cloudflare account — you pay
            Cloudflare for usage, metered by the same message counts. Self-serve Stripe checkout
            runs when the Worker has <code>STRIPE_SECRET_KEY</code>; if{" "}
            <code>/health.paymentsEnabled</code> is false, cards will not charge — pick a plan in
            the console or email us.{" "}
            <Link href="/pricing">Full pricing →</Link>
          </p>
        </section>

        <section className={`${styles.section} ${styles.wrap}`} id="cloudflare-cost" data-fx>
          <div className={styles.sectionHead} data-fx-rise>
            <h2 className={styles.h2}>What does it actually cost on Cloudflare?</h2>
            <p className={styles.sectionLead}>
              Cloudflare&apos;s own worked example (100 rooms × 100 connections) lands at
              $20.65/mo with WebSocket hibernation vs $142.95/mo without — FluxyChat rooms
              hibernate when idle. Treat the table below as a request-side estimate, not an
              invoice: Cloudflare&apos;s sample was dominated by duration, not request count, and
              idle-socket duration from a real invoice is not published.{" "}
              <Link href={docsSiteHref("learn/status-and-limits")}>Status and limits</Link>.
            </p>
          </div>
          <div className={styles.costTable} data-fx-rise>
            <CloudflareCostTable variant="light" />
          </div>
        </section>

        <section className={`${styles.section} ${styles.wrap}`} id="faq" data-fx>
          <div className={styles.faqGrid} data-fx-rise>
            <div className={styles.faqIntro}>
              <span className={styles.label}>FAQ</span>
              <h2 className={styles.h2}>
                <SplitText text="Straight answers." />
              </h2>
              <p className={styles.sectionLead}>
                What this is, what it is not, and where the hosted beta stops.
              </p>
            </div>
            <div className={styles.faqList}>
              {LANDING_FAQ.map((item) => (
                <details key={item.q} className={styles.faqItem}>
                  <summary className={styles.faqSummary}>{item.q}</summary>
                  <p className={styles.faqBody}>{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className={`${styles.wrap} ${styles.finalCta}`} data-fx>
          <h2 className={styles.h2} data-fx-rise>
            <SplitText text={MARKETING_FINAL_CTA.title} />
          </h2>
          <p className={styles.sectionLead} data-fx-rise>
            {MARKETING_FINAL_CTA.body}
          </p>
          <div className={styles.actions}>
            <Link href={startHref} className={`${styles.btn} ${styles.btnPrimary}`}>
              {MARKETING_FINAL_CTA.primaryLabel}
            </Link>
            <a
              href={MARKETING_FINAL_CTA.secondaryHref}
              target="_blank"
              rel="noopener noreferrer"
              className={`${styles.btn} ${styles.btnGhost}`}
            >
              {MARKETING_FINAL_CTA.secondaryLabel}
            </a>
          </div>
        </section>
      </main>

      <LandingFooter />
    </div>
  );
}
