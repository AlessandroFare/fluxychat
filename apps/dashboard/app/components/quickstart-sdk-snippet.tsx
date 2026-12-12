"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { getPublicWorkerUrl, isPublicHostedCloud } from "@/lib/worker-url-client";

const INSTALL = "pnpm add @fluxy-chat/react";

const USE_CHAT_SNIPPET = `import { FluxyRealtimeProvider, useChat } from "@fluxy-chat/react";

<FluxyRealtimeProvider workerUrl={workerUrl} publishableKey="pk_...">
  <Chat />
</FluxyRealtimeProvider>

function Chat() {
  const { messages, sendMessage } = useChat({ roomId: "general" });
}`

const STREAM_BOT_HINT =
  "Custom bots: FluxyMessageStream. See docs/cookbook/bot-streaming-fluxy-message-stream.md";

export function QuickstartSdkSnippet() {
  const [workerUrl, setWorkerUrl] = useState(getPublicWorkerUrl());
  const [copied, setCopied] = useState<"install" | "env" | "hook" | null>(null);

  useEffect(() => {
    void fetch("/api/fluxy/config")
      .then((r) => r.json())
      .then((json: { workerUrl?: string }) => {
        if (json.workerUrl) setWorkerUrl(json.workerUrl);
      })
      .catch(() => {
        // keep build-time public env fallback
      });
  }, []);

  const envLine = isPublicHostedCloud()
    ? `NEXT_PUBLIC_FLUXYCHAT_CLOUD_URL=${workerUrl}`
    : `NEXT_PUBLIC_FLUXYCHAT_WORKER_URL=${workerUrl}`;

  async function copy(text: string, key: "install" | "env" | "hook") {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      // ignore
    }
  }

  return (
    <div
      data-dark-surface
      className="mt-8 space-y-3 rounded-sm border border-border bg-foreground p-4 text-background"
    >
      <p className="text-xs font-semibold uppercase tracking-wide text-background/70">SDK quickstart</p>
      <div className="flex items-center gap-2 font-mono text-sm">
        <code className="min-w-0 flex-1 truncate">{INSTALL}</code>
        <button
          type="button"
          onClick={() => void copy(INSTALL, "install")}
          className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-background/25 px-2 py-1 text-xs hover:bg-background/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--background)] [@media(pointer:coarse)]:min-h-11"
        >
          {copied === "install" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          Copy
        </button>
      </div>
      <div className="flex items-center gap-2 font-mono text-xs sm:text-sm">
        <code className="min-w-0 flex-1 break-all">{envLine}</code>
        <button
          type="button"
          onClick={() => void copy(envLine, "env")}
          className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-background/25 px-2 py-1 text-xs hover:bg-background/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--background)] [@media(pointer:coarse)]:min-h-11"
        >
          {copied === "env" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          Copy
        </button>
      </div>
      <pre className="overflow-x-auto rounded-sm border border-background/15 bg-background/10 p-3 font-mono text-xs leading-relaxed">
        {USE_CHAT_SNIPPET}
      </pre>
      <button
        type="button"
        onClick={() => void copy(USE_CHAT_SNIPPET, "hook")}
        className="inline-flex items-center gap-1 rounded-sm border border-background/25 px-2 py-1 text-xs hover:bg-background/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--background)] [@media(pointer:coarse)]:min-h-11"
      >
        {copied === "hook" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        Copy useChat
      </button>
      <p className="text-xs text-background/70">{STREAM_BOT_HINT}</p>
    </div>
  );
}

