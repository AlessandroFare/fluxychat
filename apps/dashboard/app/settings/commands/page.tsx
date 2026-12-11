"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, Terminal, Trash2 } from "lucide-react";
import { ConsoleShell } from "../../components/console-shell";
import { ConsolePageHeader } from "../../components/console-page-header";
import { ConsoleFeedback } from "../../components/console-feedback";
import { ConfirmDialog } from "../../components/confirm-dialog";
import { Button, EmptyState, Input, Panel, Section, SkeletonCard } from "../../components/ui";
import { Badge } from "~/components/ui/badge";
import { useDashboardSession } from "../../components/dashboard-session";
import { messageFromUnknown } from "@/lib/error-message";
import {
  createCustomSlashCommand,
  deleteCustomSlashCommand,
  listCustomSlashCommands,
  listSlashCommands,
  type RoomCommand,
} from "@/lib/slash-commands-client";

export default function SlashCommandsSettingsPage() {
  const { adminJwt } = useDashboardSession();
  const token = adminJwt.trim();

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [builtIn, setBuiltIn] = useState<RoomCommand[]>([]);
  const [custom, setCustom] = useState<RoomCommand[]>([]);
  const [newCommand, setNewCommand] = useState("/standup");
  const [newDescription, setNewDescription] = useState("Post daily standup template");
  const [newTemplate, setNewTemplate] = useState("Standup time! What did you do yesterday? What's next?");
  const [pendingDelete, setPendingDelete] = useState<RoomCommand | null>(null);

  const load = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    setError(null);
    try {
      const [allRes, customRes] = await Promise.all([
        listSlashCommands(token),
        listCustomSlashCommands(token),
      ]);
      const all = allRes.commands ?? [];
      const customIds = new Set((customRes.commands ?? []).map((c) => c.command));
      setBuiltIn(all.filter((c) => !customIds.has(c.command)));
      setCustom(customRes.commands ?? []);
    } catch (err) {
      setError(messageFromUnknown(err, "Failed to load slash commands"));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      // Async boundary: keeps the effect body free of synchronous setState.
      await Promise.resolve();
      if (!cancelled) await load();
    })();
    return () => {
      cancelled = true;
    };
  }, [load]);

  async function handleCreate() {
    if (!token) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await createCustomSlashCommand(token, {
        command: newCommand,
        description: newDescription,
        handler: "echo",
        config: { responseTemplate: newTemplate.replace(/\{args\}/g, "").trim() || newDescription },
      });
      setNotice(`Created ${newCommand.startsWith("/") ? newCommand : `/${newCommand}`}`);
      await load();
    } catch (err) {
      setError(messageFromUnknown(err, "Create failed"));
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(command: RoomCommand) {
    if (!token || !command.id) return;
    setBusy(true);
    setError(null);
    try {
      await deleteCustomSlashCommand(token, command.id);
      setNotice(`Deleted ${command.command}`);
      await load();
    } catch (err) {
      setError(messageFromUnknown(err, "Delete failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ConsoleShell>
      <ConsolePageHeader
        title="Slash commands"
        description="Built-in /poll, /remind, /assign plus tenant custom commands registered in room_commands."
        icon={Terminal}
      />
      <ConsoleFeedback error={error} notice={notice} />
      {error ? (
        <div className="mb-4">
          <Button size="sm" variant="outline" className="[@media(pointer:coarse)]:min-h-11" onClick={() => void load()}>
            Retry loading
          </Button>
        </div>
      ) : null}

      {loading ? (
        <div className="space-y-4">
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : (
        <div className="space-y-6">
          <Panel>
            <Section title="Built-in commands" description="Deterministic handlers intercepted on message send.">
              <div className="space-y-2">
                {builtIn.map((cmd) => (
                  <div key={cmd.command} className="flex items-start justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm">
                    <div>
                      <div className="font-mono font-semibold">{cmd.command}</div>
                      <div className="text-muted-foreground">{cmd.description}</div>
                      {cmd.usage ? <div className="mt-1 font-mono text-xs text-muted-foreground/80">{cmd.usage}</div> : null}
                    </div>
                    <Badge variant="secondary">{cmd.required_role ?? "member"}</Badge>
                  </div>
                ))}
              </div>
            </Section>
          </Panel>

          <Panel>
            <Section title="Custom tenant commands" description="Echo handler posts a room message from responseTemplate.">
              <div className="mb-4 space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1 block text-sm font-medium">Command</span>
                    <Input className="[@media(pointer:coarse)]:min-h-11" value={newCommand} onChange={(e) => setNewCommand(e.target.value)} placeholder="/mycommand" />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-sm font-medium">Description</span>
                    <Input className="[@media(pointer:coarse)]:min-h-11" value={newDescription} onChange={(e) => setNewDescription(e.target.value)} placeholder="Description" />
                  </label>
                </div>
                <label className="block">
                  <span className="mb-1 block text-sm font-medium">Response template</span>
                  <Input
                    className="[@media(pointer:coarse)]:min-h-11"
                    value={newTemplate}
                    onChange={(e) => setNewTemplate(e.target.value)}
                    placeholder="Response template (use {args} for remainder)"
                  />
                </label>
                <Button type="button" className="[@media(pointer:coarse)]:min-h-11" aria-describedby={!token ? "add-command-hint" : undefined} disabled={busy || !token} onClick={() => void handleCreate()}>
                  <Plus className="size-4" />
                  Add command
                </Button>
                {!token ? (
                  <p id="add-command-hint" className="text-xs text-muted-foreground">
                    Admin JWT required. Copy one from Projects.
                  </p>
                ) : null}
              </div>
              {custom.length === 0 ? (
                <EmptyState
                  compact
                  className="border-0 bg-transparent"
                  title="No custom commands"
                  description="Add one above to extend the built-in set."
                />
              ) : (
                <div className="space-y-2">
                  {custom.map((cmd) => (
                    <div key={cmd.id ?? cmd.command} className="flex items-start justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm">
                      <div>
                        <div className="font-mono font-semibold">{cmd.command}</div>
                        <div className="text-muted-foreground">{cmd.description}</div>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="[@media(pointer:coarse)]:min-h-11 min-w-11"
                        disabled={busy}
                        onClick={() => setPendingDelete(cmd)}
                        aria-label={`Delete ${cmd.command}`}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </Section>
          </Panel>
        </div>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => { if (!open) setPendingDelete(null); }}
        title={`Delete ${pendingDelete?.command ?? ""}?`}
        description="The custom command stops working in every room. Built-in commands are unaffected. This cannot be undone."
        confirmLabel="Delete command"
        variant="destructive"
        onConfirm={() => { if (pendingDelete) void handleDelete(pendingDelete); }}
      />
    </ConsoleShell>
  );
}
