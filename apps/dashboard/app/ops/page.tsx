"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ClipboardCheck, Loader2, Send } from "lucide-react";
import { ConsoleShell } from "../components/console-shell";
import { ConsolePageHeader } from "../components/console-page-header";
import { Banner, Button, Panel, Section, SkeletonCard, Textarea } from "../components/ui";
import { useDashboardSession } from "../components/dashboard-session";
import { messageFromUnknown } from "@/lib/error-message";
import {
  opsBuilderChat,
  opsDecideApproval,
  opsInstallTemplate,
  opsListTemplates,
  opsPublish,
  opsPublishRequest,
  opsStartRun,
  type OpsChatResult,
  type OpsTemplate,
} from "@/lib/ops-client";

const EXAMPLES = [
  "When someone requests time off, their manager approves and HR is notified.",
  "Production access needs a security review, two-person approval, then the IAM tool runs.",
  "Supplier invoices: extract the file, check the orders view, finance approves, then register payment.",
  "P1 incident: on-call reviews, commander approves the comms, then notify engineering.",
];

export default function OpsBuilderPage() {
  const { memberJwt, adminJwt, hasHydrated } = useDashboardSession();
  const token = memberJwt.trim() || adminJwt.trim();
  const [text, setText] = useState("");
  const [sessionId, setSessionId] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OpsChatResult | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingApprovalId, setPendingApprovalId] = useState<string | null>(null);
  const [templates, setTemplates] = useState<OpsTemplate[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const [templateContexts, setTemplateContexts] = useState<Record<string, string>>({});
  const [installed, setInstalled] = useState<Record<string, string>>({});
  const [templateBusy, setTemplateBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loader sets loading synchronously; data itself arrives from async callbacks
    setTemplatesLoading(true);
    void (async () => {
      try {
        const next = await opsListTemplates(token);
        if (!cancelled) setTemplates(next.templates || []);
      } catch {
        /* the builder still works without the template list */
      } finally {
        if (!cancelled) setTemplatesLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function submit(prompt?: string) {
    const message = (prompt ?? text).trim();
    if (!token || !message) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = await opsBuilderChat(token, message, sessionId);
      setResult(next);
      setSessionId(next.session?.id);
      setText("");
    } catch (err) {
      setError(messageFromUnknown(err, "Could not draft this process"));
    } finally {
      setBusy(false);
    }
  }

  async function requestPublish() {
    const versionId = result?.drafted?.version?.id;
    if (!token || !versionId) return;
    setBusy(true);
    try {
      const req = await opsPublishRequest(token, versionId);
      if (!req.approvalId) {
        setError(req.error || "A reviewer must approve publication");
        return;
      }
      setPendingApprovalId(req.approvalId);
      setNotice("A reviewer must approve this exact draft. The builder cannot publish by itself.");
    } catch (err) {
      setError(messageFromUnknown(err, "Publish request failed"));
    } finally {
      setBusy(false);
    }
  }

  async function approvePublish() {
    const versionId = result?.drafted?.version?.id;
    if (!token || !pendingApprovalId || !versionId) return;
    setBusy(true);
    setError(null);
    try {
      await opsDecideApproval(token, pendingApprovalId, "approve", versionId);
      await opsPublish(token, pendingApprovalId);
      setNotice("Published. You can start a run.");
      setPendingApprovalId(null);
    } catch (err) {
      setError(messageFromUnknown(err, "Reviewer approval failed"));
    } finally {
      setBusy(false);
    }
  }

  async function startRun() {
    const versionId = result?.drafted?.version?.id;
    if (!token || !versionId) return;
    setBusy(true);
    try {
      const started = await opsStartRun(token, { versionId });
      setNotice(`Run ${started.run.id} is ${started.run.status}. Open Runs to complete tasks.`);
    } catch (err) {
      setError(messageFromUnknown(err, "This version is not published yet"));
    } finally {
      setBusy(false);
    }
  }

  function sampleContext(template: OpsTemplate) {
    const sample = Object.fromEntries(
      (template.inputs || []).map((input) => [input.name, input.type === "number" ? 0 : ""]),
    );
    return JSON.stringify(sample, null, 2);
  }

  async function installTemplate(slug: string) {
    if (!token) return;
    setTemplateBusy(`install:${slug}`);
    setError(null);
    setNotice(null);
    try {
      const installedTemplate = await opsInstallTemplate(token, slug);
      if (!installedTemplate.ok || !installedTemplate.version) {
        setError("Template install failed");
        return;
      }
      setInstalled((current) => ({ ...current, [slug]: `v${installedTemplate.version!.version}` }));
      setNotice(`${slug} installed. Provide the run context, then start it.`);
    } catch (err) {
      setError(messageFromUnknown(err, "Could not install the template"));
    } finally {
      setTemplateBusy(null);
    }
  }

  async function startTemplate(slug: string) {
    if (!token) return;
    let context: Record<string, unknown> = {};
    const raw = templateContexts[slug]?.trim();
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          setError("Run context must be a JSON object");
          return;
        }
        context = parsed;
      } catch {
        setError("Run context must be valid JSON");
        return;
      }
    }
    setTemplateBusy(`start:${slug}`);
    setError(null);
    setNotice(null);
    try {
      const started = await opsStartRun(token, { slug, context });
      setNotice(`Run ${started.run.id} is ${started.run.status}. Open Runs to approve and complete tasks.`);
    } catch (err) {
      setError(messageFromUnknown(err, "Install the template before starting it"));
    } finally {
      setTemplateBusy(null);
    }
  }

  const lintOk = result?.drafted?.lint?.ok;
  const steps = result?.drafted?.definition?.steps || [];

  return (
    <ConsoleShell>
      <ConsolePageHeader
        icon={ClipboardCheck}
        title="Processes"
        description="Describe how work should flow. The builder drafts a process from your connected tools. You write no YAML. Agent steps can use your model; people still approve anything that writes data."
        actions={
          <div className="flex gap-2">
            <Link
              href="/ops/runs"
              className="inline-flex h-7 items-center rounded-md border border-border bg-background px-2.5 text-xs font-semibold hover:bg-muted/60 [@media(pointer:coarse)]:min-h-11"
            >
              Runs
            </Link>
            <Link
              href="/ops/settings"
              className="inline-flex h-7 items-center rounded-md border border-border bg-background px-2.5 text-xs font-semibold hover:bg-muted/60 [@media(pointer:coarse)]:min-h-11"
            >
              Tools and policy
            </Link>
          </div>
        }
      />

      {hasHydrated && !token ? (
        <Banner variant="warn">Sign in to the console with a project token to draft processes.</Banner>
      ) : null}
      {error ? <Banner variant="error">{error}</Banner> : null}
      {notice ? <Banner variant="info">{notice}</Banner> : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Section
          title="Describe the work"
          description="Use everyday language. The builder only uses tools your admin enabled. It will ask if something is missing."
        >
          <div className="mb-3 flex flex-wrap gap-2">
            {EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                className="rounded-full border border-border px-3 py-1 text-left text-xs text-muted-foreground hover:bg-muted [@media(pointer:coarse)]:min-h-11"
                onClick={() => void submit(example)}
              >
                {example.slice(0, 48)}…
              </button>
            ))}
          </div>
          <label htmlFor="ops-describe" className="mb-1 block text-xs font-medium text-muted-foreground">
            Process description
          </label>
          <Textarea
            id="ops-describe"
            rows={6}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Example: When a new hire starts, security approves laptop access, IT provisions accounts, then notify the manager."
          />
          <div className="mt-3 flex justify-end">
            <Button type="button" className="[@media(pointer:coarse)]:min-h-11" aria-describedby={!busy && token && !text.trim() ? "ops-draft-hint" : undefined} onClick={() => void submit()} disabled={busy || !token || !text.trim()}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
              Draft process
            </Button>
          </div>
          {!busy && token && !text.trim() ? (
            <p id="ops-draft-hint" className="mt-2 text-right text-xs text-muted-foreground">
              Describe the work above to draft a process.
            </p>
          ) : null}
          {result?.reply ? <p className="mt-4 text-sm leading-relaxed text-foreground">{result.reply}</p> : null}
        </Section>

        <Section title="Live draft" description="Plain-language summary. Writes never run without a person approving the exact payload.">
          {!result ? (
            <p className="text-sm text-muted-foreground">The diagram and steps appear here after you send a request.</p>
          ) : (
            <>
              {result.drafted.missing?.length ? (
                <Banner variant="warn">Missing connections: {result.drafted.missing.join(", ")}</Banner>
              ) : null}
              {result.drafted.questions?.length ? (
                <Banner variant="info">{result.drafted.questions.join(" ")}</Banner>
              ) : null}
              <p className="mb-3 text-sm font-medium">{result.panel?.summary || "Draft"}</p>
              <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm">
                {steps
                  .filter((s) => s.type !== "end")
                  .map((step) => (
                    <li key={step.id}>
                      <span className="font-medium">{step.id}</span>: {step.type.replaceAll("_", " ")}
                    </li>
                  ))}
              </ol>
              {lintOk ? (
                <p id="ops-lint-status" className="mb-3 text-sm text-[var(--accent-text)]">Guardrails passed. Ready for human publish.</p>
              ) : (
                <ul id="ops-lint-status" className="mb-3 text-sm text-destructive">
                  {(result.drafted.lint?.errors || []).map((err) => (
                    <li key={err.code + err.message}>{err.message}</li>
                  ))}
                </ul>
              )}
              {result.panel?.assumptions?.length ? (
                <p className="mb-3 text-xs text-muted-foreground">Assumptions: {result.panel.assumptions.join(" ")}</p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" className="[@media(pointer:coarse)]:min-h-11" aria-describedby={!lintOk ? "ops-lint-status" : undefined} onClick={() => void requestPublish()} disabled={busy || !lintOk}>
                  Request publish
                </Button>
                {pendingApprovalId ? (
                  <Button type="button" size="sm" variant="secondary" className="[@media(pointer:coarse)]:min-h-11" onClick={() => void approvePublish()} disabled={busy}>
                    Reviewer: approve publish
                  </Button>
                ) : null}
                <Button type="button" size="sm" variant="outline" className="[@media(pointer:coarse)]:min-h-11" onClick={() => void startRun()} disabled={busy}>
                  Start a run
                </Button>
              </div>
            </>
          )}
        </Section>
      </div>

      <Section
        title="Start from a template"
        description="Installs a published process into this project. Agent steps use your model and only read tools; every write has its own approval."
      >
        {hasHydrated && token && templatesLoading ? (
          <div aria-busy="true">
            <SkeletonCard />
          </div>
        ) : !templates.length ? (
          <p className="text-sm text-muted-foreground">
            {token ? "No templates available." : "Sign in to load the templates."}
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {templates.map((template) => (
              <div key={template.slug} className="flex flex-col rounded-sm border border-border p-4">
                <p className="font-medium">{template.title}</p>
                <p className="mt-1 text-sm text-muted-foreground">{template.description}</p>
                <p className="mt-2 text-xs text-muted-foreground">
                  Trigger: {template.trigger?.type || "manual"}
                  {template.inputs?.length
                    ? ` · inputs: ${template.inputs.map((input) => input.name).join(", ")}`
                    : ""}
                  {template.tools?.length ? ` · tools: ${template.tools.join(", ")}` : ""}
                  {installed[template.slug] ? ` · installed ${installed[template.slug]}` : ""}
                </p>
                <label htmlFor={`ops-template-context-${template.slug}`} className="mt-3 mb-1 block text-xs font-medium text-muted-foreground">
                  Run context (JSON)
                </label>
                <Textarea
                  id={`ops-template-context-${template.slug}`}
                  rows={3}
                  className="font-mono text-xs"
                  value={templateContexts[template.slug] ?? "{}"}
                  onChange={(e) =>
                    setTemplateContexts((current) => ({ ...current, [template.slug]: e.target.value }))
                  }
                  placeholder={sampleContext(template)}
                />
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="[@media(pointer:coarse)]:min-h-11"
                    disabled={!token || templateBusy === `install:${template.slug}`}
                    onClick={() => void installTemplate(template.slug)}
                  >
                    {templateBusy === `install:${template.slug}` ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : null}
                    Install
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="[@media(pointer:coarse)]:min-h-11"
                    disabled={!token || templateBusy === `start:${template.slug}`}
                    onClick={() => void startTemplate(template.slug)}
                  >
                    {templateBusy === `start:${template.slug}` ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : null}
                    Start run
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Panel className="mt-6 text-sm text-muted-foreground">
        Admins enable tools under Tools and policy. External guests only get a signed link with upload or comment rights.
        Every write is hashed: if the payload changes after approval, the approval is void.
      </Panel>
    </ConsoleShell>
  );
}
