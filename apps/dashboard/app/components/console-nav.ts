import type { LucideIcon } from "lucide-react";
import {
  Activity,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  CreditCard,
  FileText,
  FolderKanban,
  Globe,
  Code2,
  Headphones,
  Inbox,
  LayoutDashboard,
  LayoutTemplate,
  MessageSquare,
  MessagesSquare,
  Plug,
  Search,
  Settings2,
  Star,
  Users,
  Sparkles,
  Shield,
  ShieldCheck,
  Scale,
  Terminal,
  UserCircle,
  Zap,
  Store,
  ArrowRightLeft,
  Boxes,
  Coins,
  Truck,
  Smartphone,
  Pen,
  Video,
  Radio,
  Gamepad2,
  Cpu,
  GraduationCap,
  HeartPulse,
  CalendarRange,
  Landmark,
  Network,
  ClipboardCheck,
  Handshake,
  Map,
  Mic,
  Gavel,
  Layers,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { HOSTED_PATHS, isMarketingPath } from "@/lib/hosted-product";
import { filterDashboardNavItems } from "@/lib/dashboard-feature-flags";

export interface ConsoleNavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  description?: string;
  /** Public marketing page (no console chrome): open in a new tab so the console is not ejected. */
  newTab?: boolean;
}

export interface ConsoleNavSubgroup {
  label: string;
  items: ConsoleNavItem[];
}

export interface ConsoleNavGroup {
  label: string;
  items?: ConsoleNavItem[];
  subgroups?: ConsoleNavSubgroup[];
  defaultOpen?: boolean;
}

export const CONSOLE_NAV_BUILD: ConsoleNavItem[] = [
  { href: HOSTED_PATHS.console, label: "Overview", icon: LayoutDashboard, description: "Session and shortcuts" },
  { href: "/onboarding", label: "Quickstart", icon: BookOpen, description: "Connect, project, first room" },
  { href: "/projects", label: "Projects", icon: FolderKanban, description: "API keys, plans, quotas" },
  { href: "/rooms", label: "Rooms", icon: MessageSquare, description: "Join rooms and read traffic" },
  { href: "/inbox", label: "Inbox", icon: Inbox, description: "Mentions, unread, snooze, follow-ups" },
  { href: "/threads", label: "Threads", icon: MessagesSquare, description: "Reply threads, unread, jump to parent" },
  { href: "/saved", label: "Saved", icon: Star, description: "Messages saved for later" },
];

export const CONSOLE_NAV_AGENTS: ConsoleNavItem[] = [
  { href: "/agents", label: "Agents", icon: Bot, description: "Configure in-room AI" },
  { href: "/agents/platform", label: "AI Agent Platform", icon: Bot, description: "No-code builder, sandbox, CI/CD" },
  { href: "/agents/observability", label: "Agent observability", icon: Activity, description: "Run latency and failure sampling" },
  { href: "/agents/eval", label: "Agent eval datasets", icon: ClipboardCheck, description: "Eval datasets + OTel export" },
  { href: "/agents/a2a", label: "A2A protocol", icon: Network, description: "Agent cards, tasks, envelopes" },
  { href: "/agents/cross-org", label: "Cross-org agent rooms", icon: Handshake, description: "Multi-org agent negotiation" },
  { href: "/agents/debate", label: "Multi-agent debate", icon: Scale, description: "Multi-perspective debate" },
  { href: "/agents/rehearsal", label: "Rehearsal rooms", icon: Sparkles, description: "Ephemeral practice rooms" },
  { href: "/agents/ambient", label: "Ambient agents", icon: Radio, description: "Event-driven agent policies" },
];

export const CONSOLE_NAV_CONNECT: ConsoleNavItem[] = [
  { href: "/knowledge", label: "Knowledge base", icon: BookOpen, description: "KB connectors and RAG search" },
  { href: "/customers", label: "Customers & segments", icon: Users, description: "CDP profiles and campaigns" },
  { href: "/integrations", label: "Integrations", icon: Plug, description: "Entity rooms, Turnstile, SMS" },
  { href: "/bridges", label: "Bridges", icon: ArrowRightLeft, description: "Slack, Discord, Matrix" },
  { href: "/bridges/forms", label: "WhatsApp / RCS forms", icon: MessageSquare, description: "WhatsApp / RCS structured forms" },
];

/** @deprecated Use CONSOLE_NAV_BUILD — kept for imports that expect the old name. */
export const CONSOLE_NAV_MAIN = CONSOLE_NAV_BUILD;

export const CONSOLE_NAV_OPERATE: ConsoleNavItem[] = [
  { href: "/webhooks", label: "Webhooks", icon: Plug, description: "Register, verify, and replay deliveries" },
  { href: "/agent-queue", label: "Agent queue", icon: Headphones, description: "Claim rooms, SLA timers, handoffs" },
  { href: "/automations", label: "Automations", icon: Zap, description: "IF-THEN workflow rules" },
  { href: "/ops", label: "Processes", icon: ClipboardCheck, description: "Describe work in plain language; people still approve writes" },
  { href: "/analytics", label: "Analytics & costs", icon: BarChart3, description: "Room stats and cost estimates" },
  { href: "/activities", label: "Activities", icon: Activity, description: "Webhooks, agents, automation" },
  { href: "/admin", label: "Admin: users and announcements", icon: Shield, description: "Users, announcements, webhooks" },
];

export const CONSOLE_NAV_TRUST: ConsoleNavItem[] = [
  { href: "/moderation", label: "Moderation", icon: Shield, description: "Reports, auto-flags, HITL queue" },
  { href: "/ai-governance", label: "AI Governance", icon: ShieldCheck, description: "Model/prompt/tool registry" },
  { href: "/ai-governance/eu-ai-act", label: "EU AI Act compliance", icon: Scale, description: "Risk classification & conformity" },
  { href: "/soc2", label: "SOC 2 Compliance", icon: ShieldCheck, description: "Controls and evidence export" },
  { href: "/privacy", label: "Privacy", icon: ShieldCheck, description: "GDPR export and retention" },
  { href: "/ediscovery", label: "E-discovery", icon: Landmark, description: "Legal cases and preservation" },
  { href: "/security", label: "Security & Encryption", icon: Shield, description: "Token encryption and checklist" },
  { href: "/settings/status", label: "Public status page", icon: Activity, description: "Public uptime (Upptime)" },
];

export const CONSOLE_NAV_TOOLS: ConsoleNavItem[] = [
  { href: "/devtools", label: "DevTools Playground", icon: Terminal, description: "LLM inspector, tool calls, tokens" },
  { href: "/middleware", label: "LLM middleware", icon: Settings2, description: "Guardrails, RAG, PII redaction" },
  { href: "/playground", label: "Card builder", icon: LayoutTemplate, description: "Rich message cards" },
  { href: "/cli", label: "CLI Scaffolding", icon: Code2, description: "create-fluxy-chat scaffold" },
  { href: "/custom-domains", label: "Custom domains", icon: Globe, description: "White-label chat subdomain" },
  { href: "/embed", label: "Embed widget", icon: Code2, description: "One-line script embed" },
  { href: "/templates", label: "Message templates", icon: FileText, description: "Message templates" },
  { href: "/templates/code", label: "Code Templates", icon: Code2, description: "StackBlitz starters" },
  { href: "/search", label: "Search messages", icon: Search, description: "Keyword + semantic search" },
  { href: "/transcripts", label: "Conversation Transcripts", icon: Users, description: "Cross-platform transcripts" },
];

export const CONSOLE_NAV_PLATFORM: ConsoleNavItem[] = [
  { href: "/collab", label: "FluxyCollab", icon: Pen, description: "Whiteboard, notes, kanban, docs, and comments on Yjs" },
  { href: "/stream", label: "FluxyStream", icon: Video, description: "Live broadcast, HLS, and chat overlay" },
  { href: "/voice-ai", label: "Voice AI pipeline", icon: Mic, description: "STT, TTS, and realtime voice pipeline" },
  { href: "/game", label: "FluxyGame", icon: Gamepad2, description: "Matchmaking, ticks, and game rooms" },
  { href: "/iot", label: "FluxyIoT", icon: Cpu, description: "HTTP ingest, device shadow, room fan-out" },
  { href: "/fleet", label: "Fleet Tracking", icon: Truck, description: "Live GPS tracks and fleet rooms" },
  { href: "/marketplace", label: "Marketplace", icon: Store, description: "Apps and agent skills" },
  { href: "/chatbot-builder", label: "Chatbot builder", icon: Bot, description: "Trigger-action rules" },
  { href: "/cross-channel", label: "Cross-channel", icon: ArrowRightLeft, description: "Unified sessions across channels" },
  { href: "/web3", label: "Web3 rooms", icon: Coins, description: "Wallet auth and token-gated rooms" },
  { href: "/driver", label: "Driver app", icon: Smartphone, description: "PWA driver client for fleet rooms" },
];

export const CONSOLE_NAV_INDUSTRIES: ConsoleNavItem[] = [
  { href: "/edu", label: "FluxyEdu", icon: GraduationCap, description: "Live classes, breakouts, polls, attendance" },
  { href: "/health", label: "FluxyHealth", icon: HeartPulse, description: "Care rooms and consent workflows" },
  { href: "/events", label: "FluxyEvent", icon: CalendarRange, description: "Venues, stages, Q&A, check-in" },
  { href: "/finance", label: "FluxyFinance", icon: Landmark, description: "Market rooms, risk alerts, approvals" },
  { href: "/continuity", label: "Cross-Reality Continuity", icon: Network, description: "Cross-device handoff and checkpoints" },
];

/** Console surfaces the product itself ships as labs. Keep in sync with DASHBOARD_LAB_HREFS. */
export const CONSOLE_NAV_LAB_SURFACES: ConsoleNavItem[] = [
  { href: "/huddles", label: "Huddles", icon: Headphones, description: "Audio and video huddles in the room" },
  { href: "/stream/demo", label: "Stream studio", icon: Radio, description: "Go live with ingest and room chat" },
  { href: "/spatial", label: "Spatial twins", icon: Boxes, description: "3D rooms, entities, and spatial grants" },
  { href: "/transport", label: "WebTransport Readiness", icon: Zap, description: "WebTransport, WebSocket, SSE, long-poll" },
  { href: "/truth-market", label: "Truth Market", icon: Gavel, description: "Stake and dispute claims in-room" },
  { href: "/cartography", label: "Chat cartography", icon: Map, description: "Thematic room maps" },
];

/** Marketing pages grouped under Labs: they leave the console, so they open in a new tab. */
export const CONSOLE_NAV_LABS_LINKS: ConsoleNavItem[] = [
  { href: "/labs", label: "Platform catalog", icon: Layers, description: "All product modules", newTab: true },
  { href: "/features", label: "Features hub", icon: Sparkles, description: "Capability overview with links", newTab: true },
  { href: "/features/realtime", label: "Realtime features", icon: Zap, description: "Live SDK demos", newTab: true },
];

/** Account-scoped console pages. */
export const CONSOLE_NAV_ACCOUNT: ConsoleNavItem[] = [
  { href: "/profile", label: "Profile", icon: UserCircle, description: "Your user profile" },
  { href: "/notifications", label: "Notifications", icon: Bell, description: "Mentions, DMs, and read state" },
  { href: "/user-activity", label: "My activity", icon: Bell, description: "Cross-room mentions feed" },
  { href: "/billing", label: "Billing & usage", icon: CreditCard, description: "Usage and plan changes" },
  { href: "/settings", label: "Settings", icon: Settings2, description: "Tenant and project configuration" },
];

function filterItems(items: ConsoleNavItem[]): ConsoleNavItem[] {
  return filterDashboardNavItems(items);
}

/**
 * Single-level groups: one collapsible per section, items directly under it.
 * Two collapsible levels (group > subgroup) put 13 labels before the first
 * page link; the group holding the current page auto-opens via hasActiveChild.
 */
function buildConsoleNavGroups(): ConsoleNavGroup[] {
  // Canonical agent doors in the sidebar are Agents (hub) and Automations.
  // /agents/platform and /chatbot-builder stay reachable at their URLs and via
  // the hub cross-links, but are de-emphasized here instead of sibling entries
  // (audit P1-8). They remain in the exported catalog arrays above.
  const agentsItems = filterItems(CONSOLE_NAV_AGENTS).filter((item) => item.href !== "/agents/platform");
  const platformItems = filterItems([...CONSOLE_NAV_PLATFORM, ...CONSOLE_NAV_INDUSTRIES]).filter(
    (item) => item.href !== "/chatbot-builder",
  );
  return [
    { label: "Build", items: filterItems(CONSOLE_NAV_BUILD), defaultOpen: true },
    { label: "Agents", items: agentsItems },
    { label: "Connect", items: filterItems(CONSOLE_NAV_CONNECT) },
    { label: "Operate", items: filterItems(CONSOLE_NAV_OPERATE) },
    { label: "Trust & compliance", items: filterItems(CONSOLE_NAV_TRUST) },
    { label: "AI & dev tools", items: filterItems(CONSOLE_NAV_TOOLS) },
    {
      label: "Platform",
      items: platformItems,
    },
    {
      label: "Labs",
      items: filterItems([...CONSOLE_NAV_LAB_SURFACES, ...CONSOLE_NAV_LABS_LINKS]),
    },
    { label: "Account", items: filterItems(CONSOLE_NAV_ACCOUNT) },
  ];
}

export const CONSOLE_NAV_GROUPS: ConsoleNavGroup[] = buildConsoleNavGroups();

/** Flat list of all sidebar routes (for command palette + breadcrumbs). */
export function flattenConsoleNavItems(): ConsoleNavItem[] {
  return CONSOLE_NAV_GROUPS.flatMap((group) => [
    ...(group.items ?? []),
    ...(group.subgroups ?? []).flatMap((sg) => sg.items),
  ]);
}

/** Full platform catalog (sidebar + /labs hub). */
export const CONSOLE_NAV_LABS_CATALOG: ConsoleNavItem[] = [
  ...CONSOLE_NAV_PLATFORM,
  ...CONSOLE_NAV_LAB_SURFACES,
  ...CONSOLE_NAV_INDUSTRIES,
];

/** @deprecated Use CONSOLE_NAV_LABS_CATALOG */
export const CONSOLE_NAV_LABS = CONSOLE_NAV_LABS_CATALOG;

/** @deprecated Use CONSOLE_NAV_TOOLS */
export const CONSOLE_NAV_DEV_TOOLS = CONSOLE_NAV_TOOLS;

/** Selects only the deepest configured route that contains the current pathname. */
export function isConsoleNavItemActive(href: string, pathname: string | null): boolean {
  if (!pathname) return false;
  if (href === HOSTED_PATHS.console) return pathname === HOSTED_PATHS.console;
  if (pathname !== href && !pathname.startsWith(`${href}/`)) return false;

  const allHrefs = CONSOLE_NAV_GROUPS.flatMap((group) => [
    ...(group.items ?? []).map((item) => item.href),
    ...(group.subgroups ?? []).flatMap((sg) => sg.items.map((item) => item.href)),
  ]);
  return !allHrefs.some(
    (other) =>
      other !== href &&
      other.startsWith(`${href}/`) &&
      (pathname === other || pathname.startsWith(`${other}/`)),
  );
}

export function isConsoleRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  return !isMarketingPath(pathname);
}

export function consoleNavLinkClass(isActive: boolean) {
  return cn(
    "flex min-h-9 items-center gap-2.5 rounded-sm border-l-[3px] px-2.5 py-2 text-sm transition-colors",
    isActive
      ? "border-l-[var(--ring)] bg-muted font-semibold text-foreground"
      : "border-l-transparent font-normal text-muted-foreground hover:bg-muted hover:text-foreground",
  );
}

export function consoleNavIconClass(isActive: boolean) {
  return cn("h-4 w-4 shrink-0", isActive ? "opacity-100" : "opacity-40");
}
