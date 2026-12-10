"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Power } from "lucide-react";
import { ConfirmDialog } from "@/app/components/confirm-dialog";
import { Button } from "@/app/components/ui";
import {
  fetchAgentKillSwitch,
  setAgentKillSwitch,
} from "@/lib/hitl-approval-client";
import { messageFromUnknown } from "@/lib/error-message";

interface AgentSafetyPanelProps {
  agentId: string;
  token: string;
}

export function AgentSafetyPanel({ agentId, token }: AgentSafetyPanelProps) {
  const [disabled, setDisabled] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const state = await fetchAgentKillSwitch(token, agentId);
      setDisabled(state.disabled);
    } catch (err) {
      setDisabled(null);
      setError(messageFromUnknown(err, "Failed to load the kill-switch state"));
    } finally {
      setLoading(false);
    }
  }, [agentId, token]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loader sets loading/error synchronously; data itself arrives from async callbacks
    void load();
  }, [load]);

  async function save(nextDisabled: boolean) {
    if (!token.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const state = await setAgentKillSwitch(token, agentId, nextDisabled);
      setDisabled(state.disabled);
    } catch (err) {
      setError(messageFromUnknown(err, "Kill-switch update failed"));
    } finally {
      setSaving(false);
    }
  }

  const targetDisabled = disabled !== true;

  return (
    <div className="mt-6 rounded-xl border border-border/60 bg-muted/20 p-4">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Agent safety
      </h3>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-foreground">
          {loading || disabled === null ? (
            <span className="inline-flex items-center gap-2 text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading kill-switch state…
            </span>
          ) : disabled ? (
            <>
              Kill-switch on: this agent is disabled and invoke or mention runs are refused before
              any LLM call.
            </>
          ) : (
            <>Kill-switch off: this agent can be invoked.</>
          )}
        </p>
        <Button
          type="button"
          size="sm"
          variant={disabled ? "neutral" : "destructive"}
          disabled={loading || saving || disabled === null || !token.trim()}
          onClick={() => setConfirmOpen(true)}
        >
          <Power className="mr-1.5 h-3.5 w-3.5" />
          {saving ? "Saving…" : disabled ? "Re-enable agent" : "Disable agent (kill-switch)"}
        </Button>
      </div>
      {error ? <p className="mt-2 text-xs text-destructive">{error}</p> : null}
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={targetDisabled ? "Disable this agent?" : "Re-enable this agent?"}
        description={
          targetDisabled
            ? "Invoke and mention runs for this agent are refused before any LLM call. Runs already in flight are not stopped."
            : "This agent can be invoked again on the invoke and mention paths."
        }
        confirmLabel={targetDisabled ? "Disable agent" : "Re-enable agent"}
        variant={targetDisabled ? "destructive" : "default"}
        onConfirm={() => void save(targetDisabled)}
      />
    </div>
  );
}
