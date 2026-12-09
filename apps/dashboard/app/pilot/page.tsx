import Link from "next/link";
import { buildPageMetadata } from "@/lib/site-metadata";
import { MarketingShell } from "../components/marketing-shell";

export const metadata = buildPageMetadata({
  title: "FluxyChat hosted pilot program",
  description:
    "A small paid pilot for teams that want hosted FluxyChat rooms with a written agreement: defined limits, support response targets, and migration help from PartyKit, Pusher, Stream, or Ably.",
  path: "/pilot",
});

export default function PilotPage() {
  return (
    <MarketingShell className="py-16">
      <h1 className="font-heading text-3xl font-bold tracking-tight sm:text-4xl">
        Hosted pilot program
      </h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Hosted FluxyChat is still in beta, and beta is not a procurement answer. The pilot program
        is the honest middle path: a small cohort of teams runs production rooms on hosted
        FluxyChat under a written agreement — defined plan limits, support response targets,
        data export on exit — instead of a public SLA percentage nobody should invent for a beta.
      </p>

      <h2 className="mt-10 font-heading text-xl font-semibold">What pilots get</h2>
      <ul className="mt-4 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
        <li>A hosted tenant room stack (Worker + Durable Objects + D1) with the same SDK as self-host.</li>
        <li>Migration help from PartyKit (hosted shut down Oct 2026), Pusher, Ably, Stream, or Liveblocks — including the room-id and auth mapping.</li>
        <li>Written pilot agreement: usage limits, support response targets, retention, and export-on-exit. Numbers are agreed per pilot, in writing, before you depend on them.</li>
        <li>Direct line to the founder for the cohort&apos;s duration.</li>
      </ul>

      <h2 className="mt-10 font-heading text-xl font-semibold">What pilots do not get (yet)</h2>
      <ul className="mt-4 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
        <li>No public uptime percentage. If a vendor page shows one for a beta, do not trust it.</li>
        <li>No SOC 2 / HIPAA attestation. Subprocessors and DPA are public at /subprocessors.</li>
        <li>No SFU, no MQTT broker, no finished helpdesk — those are deliberate non-goals.</li>
      </ul>

      <h2 className="mt-10 font-heading text-xl font-semibold">Pricing shape</h2>
      <p className="mt-3 max-w-2xl text-sm text-muted-foreground">
        Self-serve tiers (Free / Starter $20 / Pro $50 / Team $99) stay the reference. Pilot pricing
        is agreed per workload in the pilot agreement. Compare your current bill on the{" "}
        <Link href="/compare#parity-costs" className="text-brand underline underline-offset-2">
          parity table
        </Link>{" "}
        before we talk.
      </p>

      <p className="mt-8 max-w-2xl text-sm text-muted-foreground">
        Apply:{" "}
        <a
          href="mailto:founder@fluxychat.com?subject=FluxyChat%20hosted%20pilot"
          className="text-brand underline underline-offset-2"
        >
          founder@fluxychat.com
        </a>{" "}
        — tell us your current realtime vendor, monthly users/messages, and what breaks first.
        Prefer to run it yourself? Self-host is MIT on your Cloudflare account; the SDK is identical.
      </p>
    </MarketingShell>
  );
}
