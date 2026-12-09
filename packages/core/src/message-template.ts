const TEMPLATE_VAR_RE = /\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g;

type TemplateVars = Record<string, string | number | boolean | null | undefined>;

export interface FluxyMessageTemplate {
  id: string;
  projectId: string;
  name: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export type FluxyMessageVisibility = "room" | "whisper" | `role:${string}`;

export interface FluxySendMessageOptions {
  templateId?: string;
  templateVars?: TemplateVars;
  /** Ephemeral message TTL in seconds (server max applies, default cap 7 days). */
  expiresInSeconds?: number;
  expiresAt?: string;
  visibility?: FluxyMessageVisibility;
  visibleTo?: string[];
  metadata?: Record<string, unknown>;
  headers?: Record<string, string>;
  /** Stream quote — stored in metadata, does not start a reply thread. */
  quotedMessageId?: number | null;
  /**
   * Reply only: also post the message to the parent's channel, as well as the
   * thread ("also send to channel"). Ignored without a reply parent.
   */
  alsoSendToChannel?: boolean;
}

export type FluxyPresenceIntent = "composing" | "away" | "viewing_thread" | "idle";

export interface FluxyProjectActivity {
  id: string;
  kind: "automation" | "webhook" | "agent_run";
  title: string;
  status: string;
  roomId?: string;
  createdAt: string;
  detail?: string;
  webhookId?: string;
  agentId?: string;
}

/**
 * Render `{{var}}` placeholders in a template body.
 *
 * Accepts both the SDK signature `(body, vars)` and the legacy RN signature
 * `(template, vars)` where template is any object with a `body`.
 */
export function renderMessageTemplate(body: string, vars?: TemplateVars): string;
export function renderMessageTemplate(template: { body: string }, vars?: TemplateVars): string;
export function renderMessageTemplate(
  bodyOrTemplate: string | { body: string },
  vars: TemplateVars = {},
): string {
  const body = typeof bodyOrTemplate === "string" ? bodyOrTemplate : bodyOrTemplate.body;
  return body.replace(TEMPLATE_VAR_RE, (_match, key: string) => {
    const value = vars[key];
    if (value === undefined || value === null) return "";
    return String(value);
  });
}

/** Unique `{{var}}` keys in template body (declaration order). */
export function extractTemplateVarNames(body: string): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  const re = new RegExp(TEMPLATE_VAR_RE.source, "g");
  let match: RegExpExecArray | null;
  while ((match = re.exec(body)) !== null) {
    const key = match[1];
    if (!seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
  }
  return keys;
}
