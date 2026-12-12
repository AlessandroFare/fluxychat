"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Terminal as TerminalIcon,
  ArrowRight,
} from "lucide-react";
import { ConsoleShell } from "../components/console-shell";
import { ConsolePageHeader } from "../components/console-page-header";
import { Panel } from "~/components/ui/Panel";
import { Button } from "~/components/ui/button";
import { cn } from "@/lib/utils";

/* -------------------------------------------------------------------------- */
/*  CLI Data                                                                  */
/* -------------------------------------------------------------------------- */

const TEMPLATES = [
  {
    id: "basic",
    name: "basic",
    description: "Minimal FluxyChat setup: one room, real-time messaging, no auth.",
    features: ["WebSocket rooms", "REST API", "One-line embed"],
    command: "npx @fluxy-chat/create-fluxy-chat@latest my-app --template basic",
  },
  {
    id: "slack",
    name: "slack",
    description: "Slack-style workspace with channels, DMs, and presence.",
    features: ["Channels & DMs", "Presence indicators", "Threaded replies"],
    command: "npx @fluxy-chat/create-fluxy-chat@latest my-app --template slack",
  },
  {
    id: "telegram",
    name: "telegram",
    description: "Telegram-style client with bots, inline queries, and secret chats.",
    features: ["Bot framework", "Inline queries", "Secret chats"],
    command: "npx @fluxy-chat/create-fluxy-chat@latest my-app --template telegram",
  },
  {
    id: "discord",
    name: "discord",
    description: "Discord-style guild with voice-ready rooms, roles, and permissions.",
    features: ["Guild model", "Roles & permissions", "Voice-ready rooms"],
    command: "npx @fluxy-chat/create-fluxy-chat@latest my-app --template discord",
  },
] as const;

const CLI_STEPS = [
  {
    prompt: "Project name",
    description: "Enter your project name. This will be used for the directory and package.json.",
    placeholder: "my-fluxy-app",
    defaultValue: "my-fluxy-app",
  },
  {
    prompt: "Choose a template",
    description: "Select from 4 starter templates. Each comes with pre-configured adapters.",
    placeholder: "basic | slack | telegram | discord",
    defaultValue: "basic",
  },
  {
    prompt: "Select adapters",
    description: "Pick which platform adapters to include. You can add more later.",
    placeholder: "slack, telegram, discord (space to toggle)",
    defaultValue: "slack",
  },
  {
    prompt: "Configure authentication",
    description: "Choose Clerk (hosted) or JWT (self-hosted). Both work with the SDK.",
    placeholder: "clerk | jwt",
    defaultValue: "jwt",
  },
  {
    prompt: "Install dependencies?",
    description: "We'll run npm install for you. Skip if you prefer pnpm or yarn.",
    placeholder: "Yes / No",
    defaultValue: "Yes",
  },
] as const;

const QUICK_COMMANDS = [
  {
    label: "Hosted app (recommended)",
    command: "npx @fluxy-chat/create-fluxy-chat@latest my-app --mode hosted -y",
    description: "Vite chat + Clerk. No wrangler.",
  },
  {
    label: "Self-host Worker",
    command: "npx @fluxy-chat/create-fluxy-chat@latest my-app --mode self-host",
    description: "Same app pointed at your Worker.",
  },
  {
    label: "With a template",
    command: "npx @fluxy-chat/create-fluxy-chat@latest my-app --template slack",
    description: "Skip the prompt and specify a template directly.",
  },
  {
    label: "With adapters",
    command: "npx @fluxy-chat/create-fluxy-chat@latest my-app --template discord --adapters slack,telegram",
    description: "Pre-select adapters from the CLI.",
  },
  {
    label: "Install globally",
    command: "npm install -g @fluxy-chat/create-fluxy-chat",
    description: "Scoped package only. The unscoped create-fluxy-chat 404s on npm.",
  },
] as const;

const GITHUB_URL = "https://github.com/AlessandroFare/fluxychat/tree/main/packages/create-fluxy-chat";

/* -------------------------------------------------------------------------- */
/*  Page                                                                      */
/* -------------------------------------------------------------------------- */

export default function CLIPage() {
  const [activeStep, setActiveStep] = useState(0);
  const [terminalLines, setTerminalLines] = useState<
    Array<{ type: "input" | "output" | "prompt"; text: string }>
  >([
    { type: "output", text: "$ npx @fluxy-chat/create-fluxy-chat@latest my-app" },
    { type: "output", text: "" },
    { type: "prompt", text: "FluxyChat CLI v1.0.0" },
    { type: "output", text: "Let's scaffold your chat app!\n" },
  ]);
  const [running, setRunning] = useState(false);
  const [completedSteps, setCompletedSteps] = useState<Set<number>>(new Set());

  const runStep = useCallback(
    (stepIdx: number) => {
      if (running) return;
      setRunning(true);

      const step = CLI_STEPS[stepIdx];
      const newLines = [
        { type: "prompt" as const, text: `? ${step.prompt}` },
        { type: "output" as const, text: `  ${step.description}` },
        { type: "input" as const, text: `  ❯ ${step.defaultValue}` },
        { type: "output" as const, text: "  ✓ " + step.placeholder },
        { type: "output" as const, text: "" },
      ];

      setTerminalLines((prev) => [...prev, ...newLines]);
      setCompletedSteps((prev) => new Set(prev).add(stepIdx));

      setTimeout(() => {
        setRunning(false);
        if (stepIdx < CLI_STEPS.length - 1) {
          setActiveStep(stepIdx + 1);
        } else {
          setTerminalLines((prev) => [
            ...prev,
            { type: "output", text: "✓ Project created successfully!" },
            { type: "output", text: "✓ Dependencies installed" },
            { type: "output", text: "" },
            { type: "output", text: "  cd my-app && npm run dev" },
            { type: "output", text: "" },
            { type: "output", text: "  → http://localhost:3000" },
          ]);
        }
      }, 800);
    },
    [running],
  );

  const resetDemo = useCallback(() => {
    setActiveStep(0);
    setCompletedSteps(new Set());
    setTerminalLines([
      { type: "output", text: "$ npx @fluxy-chat/create-fluxy-chat@latest my-app" },
      { type: "output", text: "" },
      { type: "prompt", text: "FluxyChat CLI v1.0.0" },
      { type: "output", text: "Let's scaffold your chat app!\n" },
    ]);
  }, []);

  return (
    <ConsoleShell>
      <ConsolePageHeader
        title="CLI Scaffolding"
        description={
          <>
            Spin up a new FluxyChat project with the <code className="text-xs">create-fluxy-chat</code> CLI.
            Choose a template, select adapters, and start building in under a minute.
          </>
        }
        actions={
          <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer">
            <Button variant="outline" size="sm">
              <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
              GitHub
            </Button>
          </a>
        }
      />

      {/* Quick start commands */}
      <Panel title="Quick start" className="mb-6">
        <div className="grid gap-3 sm:grid-cols-2">
          {QUICK_COMMANDS.map((cmd) => (
            <div
              key={cmd.label}
              className="min-w-0 rounded-sm border border-border bg-muted/30 p-3"
            >
              <div className="mb-1">
                <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">{cmd.label}</span>
              </div>
              <CodeBlock command={cmd.command} />
              <p className="mt-1.5 text-xs text-muted-foreground">{cmd.description}</p>
            </div>
          ))}
        </div>
      </Panel>

      {/* Interactive terminal demo */}
      <Panel
        title="Interactive demo"
        className="mb-6"
      >
        <p className="mb-3 text-sm text-muted-foreground">
          Walk through the CLI prompts step by step. Click{" "}
          <span className="font-medium text-foreground">Run step</span> to simulate each prompt.
        </p>

        {/* Step indicator */}
        <p className="mb-2 text-xs text-muted-foreground tabular-nums">
          Step {Math.min(activeStep + 1, CLI_STEPS.length)} of {CLI_STEPS.length} · {completedSteps.size} completed
        </p>
        <div className="mb-4 flex flex-wrap gap-2">
          {CLI_STEPS.map((step, idx) => (
            <div
              key={idx}
              aria-current={idx === activeStep && !completedSteps.has(idx) ? "step" : undefined}
              className={cn(
                "flex items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-medium",
                completedSteps.has(idx)
                  ? "border-success/30 bg-success/10 text-[var(--accent-text)]"
                  : idx === activeStep
                    ? "border-border bg-muted font-semibold text-foreground"
                    : "border-transparent bg-muted text-muted-foreground",
              )}
            >
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-background/70 text-[11px] tabular-nums">
                {completedSteps.has(idx) ? "✓" : idx + 1}
              </span>
              {step.prompt}
              <span className="font-normal">
                ({completedSteps.has(idx) ? "done" : idx === activeStep ? "current" : "todo"})
              </span>
            </div>
          ))}
        </div>

        {/* Terminal */}
        <div className="overflow-hidden rounded-sm border border-border bg-foreground text-background">
          {/* Title bar */}
          <div className="flex items-center gap-2 border-b border-background/20 px-3 py-2">
            <div className="flex gap-1.5" aria-hidden>
              <span className="h-3 w-3 rounded-full bg-background/40" />
              <span className="h-3 w-3 rounded-full bg-background/40" />
              <span className="h-3 w-3 rounded-full bg-background/40" />
            </div>
            <span className="ml-2 font-mono text-xs text-background/60">Terminal: create-fluxy-chat</span>
          </div>
          {/* Terminal body */}
          <div className="max-h-80 min-h-[200px] overflow-x-hidden overflow-y-auto p-3 font-mono text-xs">
            {terminalLines.map((line, idx) => (
              <div
                key={idx}
                className={cn(
                  "whitespace-pre-wrap",
                  line.type === "input" && "text-background",
                  line.type === "output" && "text-background/70",
                  line.type === "prompt" && "font-semibold text-background",
                )}
              >
                {line.text || "\u00A0"}
              </div>
            ))}
            {running ? (
              <div className="flex items-center gap-1 text-background/60" role="status">
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                <span>processing…</span>
              </div>
            ) : null}
            {/* Cursor */}
            {!running && activeStep < CLI_STEPS.length ? (
              <div className="mt-1 flex items-center gap-1 text-background">
                <span aria-hidden>?</span>
                <span>{CLI_STEPS[activeStep].prompt}</span>
                <span className="ml-1 inline-block h-3.5 w-1.5 animate-pulse bg-background" aria-hidden />
              </div>
            ) : null}
          </div>
        </div>

        {/* Controls */}
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          {activeStep < CLI_STEPS.length && !running ? (
            <Button size="sm" className="[@media(pointer:coarse)]:min-h-11" onClick={() => runStep(activeStep)}>
              <TerminalIcon className="mr-1 h-3 w-3" />
              Run step {activeStep + 1}
            </Button>
          ) : null}
          <Button variant="outline" size="sm" className="[@media(pointer:coarse)]:min-h-11" onClick={resetDemo} disabled={running}>
            Reset
          </Button>
        </div>
      </Panel>

      {/* Templates */}
      <Panel title="Templates">
        <div className="grid gap-4 sm:grid-cols-2">
          {TEMPLATES.map((tpl) => (
            <div
              key={tpl.id}
              className="min-w-0 rounded-sm border border-border bg-muted/20 p-4"
            >
              <div className="mb-2">
                <h3 className="font-mono text-sm font-semibold text-foreground">{tpl.name}</h3>
              </div>
              <p className="mb-3 text-xs text-muted-foreground">{tpl.description}</p>
              <ul className="mb-3 space-y-1">
                {tpl.features.map((f) => (
                  <li key={f} className="flex items-center gap-1.5 text-xs text-foreground">
                    <Check className="h-3 w-3 text-[var(--accent-text)]" aria-hidden />
                    {f}
                  </li>
                ))}
              </ul>
              <CodeBlock command={tpl.command} />
            </div>
          ))}
        </div>
      </Panel>

      {/* CTA */}
      <div className="mt-8 flex flex-col items-center gap-3 rounded-sm border border-border bg-muted/20 p-6 text-center">
        <h3 className="font-heading text-lg font-semibold text-foreground">
          Ready to build?
        </h3>
        <p className="max-w-md text-sm text-muted-foreground">
          Clone the repo, read the docs, or jump straight into the quickstart guide.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer">
            <Button size="lg">
              <ExternalLink className="mr-1.5 h-4 w-4" />
              Get Started
            </Button>
          </a>
          <Link href="/get-started">
            <Button variant="outline" size="lg">
              Quickstart guide
              <ArrowRight className="ml-1.5 h-4 w-4" />
            </Button>
          </Link>
        </div>
      </div>
    </ConsoleShell>
  );
}

/* -------------------------------------------------------------------------- */
/*  CodeBlock with copy                                                        */
/* -------------------------------------------------------------------------- */

function CodeBlock({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);

  const copy = useCallback(() => {
    navigator.clipboard.writeText(command).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }, [command]);

  return (
    <div className="group/code relative">
      <pre className="overflow-x-auto rounded-sm border border-border bg-foreground p-2.5 pr-8 font-mono text-xs whitespace-pre-wrap break-all text-background">
        {command}
      </pre>
      <button
        onClick={copy}
        className="absolute right-1.5 top-1.5 rounded-sm p-1 text-background/60 opacity-0 transition-opacity hover:bg-background/10 hover:text-background focus-visible:opacity-100 group-hover/code:opacity-100 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11"
        aria-label="Copy command"
      >
        {copied ? <Check className="h-3 w-3" aria-hidden /> : <Copy className="h-3 w-3" aria-hidden />}
        <span className="sr-only">{copied ? "Copied" : ""}</span>
      </button>
    </div>
  );
}
