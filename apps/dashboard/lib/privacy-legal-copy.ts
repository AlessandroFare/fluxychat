/**
 * Privacy / GDPR copy for the operator console (May 2026).
 * Retention numbers match Worker defaults; change here when product policy changes.
 */

export const PRIVACY_UPDATED = "September 2026";

export const RETENTION_DEFAULTS = [
  { label: "Messages", detail: "365 days by default; soft-deleted rows are purged on schedule" },
  { label: "Audit events", detail: "90 days" },
  { label: "Agent runs", detail: "180 days" },
  { label: "Usage records", detail: "730 days (24 months) for billing reconciliation" },
  { label: "Webhook deliveries", detail: "30 days" },
] as const;

export const SUB_PROCESSORS_UPDATED = "December 2026";

/**
 * Single source for the public subprocessor list. Production rows only:
 * anything that never runs in production belongs in DEMO_SUB_PROCESSORS.
 * Transfer note per vendor is checked at MSA signing time (DPF where the
 * vendor is certified for the relevant categories, otherwise SCCs).
 */
export const SUB_PROCESSORS = [
  {
    name: "Cloudflare",
    role: "Hosts the Worker, D1, R2, and Durable Objects when you deploy on Cloudflare",
  },
  {
    name: "Vercel",
    role: "Hosts the marketing site and console (Next.js)",
  },
  {
    name: "Clerk",
    role: "Hosted sign-in for the dashboard, when Clerk keys are configured",
  },
  {
    name: "Stripe",
    role: "Subscription billing when payments are enabled on your Worker",
  },
  {
    name: "OpenAI / Anthropic (or your gateway)",
    role: "LLM inference when in-room agents are configured to call them",
  },
] as const;

export const DEMO_SUB_PROCESSORS = [
  {
    name: "OpenCode Zen",
    role: "Optional demo model in the docs curl example only. Not used in production, not an SLA. Production should set llmBaseUrl and a key you control.",
  },
] as const;
