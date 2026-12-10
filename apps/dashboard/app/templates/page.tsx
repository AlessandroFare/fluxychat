"use client";

import React, { useCallback, useEffect, useState } from "react";
import { FileText, Plus, RefreshCw, Trash2 } from "lucide-react";
import { FluxyChatClient } from "@fluxy-chat/sdk";
import { useDashboardSession } from "../components/dashboard-session";
import { ConsoleShell } from "../components/console-shell";
import { ConsolePageHeader } from "../components/console-page-header";
import { ConfirmDialog } from "../components/confirm-dialog";
import { Banner, Button, EmptyState, Input, Panel, SkeletonCard, Textarea } from "../components/ui";
import { getPublicWorkerUrl } from "@/lib/worker-url-client";
import { messageFromUnknown } from "@/lib/error-message";
import { formatDateTime } from "@/lib/format-datetime";
import styles from "./templates.module.css";

const WORKER_URL = getPublicWorkerUrl();

interface TemplateRow {
  id: string;
  name: string;
  body: string;
  updatedAt: string;
}

export default function TemplatesPage() {
  const { adminJwt, activeProject } = useDashboardSession();
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [body, setBody] = useState("");
  const [previewVars, setPreviewVars] = useState('{"name":"Ada"}');
  const [previewOut, setPreviewOut] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const client = React.useMemo(() => {
    const token = adminJwt.trim();
    if (!token) return null;
    return new FluxyChatClient({
      baseUrl: WORKER_URL,
      userId: "console-admin",
      token,
    });
  }, [adminJwt]);

  const loadTemplates = useCallback(async () => {
    if (!client) {
      setError("Admin JWT required (owner/admin). Connect from Projects or Onboarding.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const rows = await client.listMessageTemplates();
      setTemplates(
        rows.map((t) => ({
          id: t.id,
          name: t.name,
          body: t.body,
          updatedAt: t.updatedAt ?? (t as { updated_at?: string }).updated_at ?? "",
        })),
      );
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Failed to load templates"));
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loader sets loading/error synchronously; data itself arrives from async callbacks
    if (adminJwt.trim()) void loadTemplates();
  }, [adminJwt, loadTemplates]);

  const selected = templates.find((t) => t.id === selectedId) ?? null;

  useEffect(() => {
    if (selected) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- state initialised or synced from an external source after mount
      setName(selected.name);
      setBody(selected.body);
    }
  }, [selected]);

  const resetForm = () => {
    setSelectedId(null);
    setName("");
    setBody("");
    setPreviewOut("");
  };

  const saveTemplate = async () => {
    if (!client) return;
    if (!name.trim() || !body.trim()) {
      setError("Name and body are required.");
      return;
    }
    setError(null);
    setNotice(null);
    try {
      if (selectedId) {
        await client.updateMessageTemplate(selectedId, {
          name: name.trim(),
          body: body.trim(),
        });
        setNotice("Template updated.");
      } else {
        const created = await client.createMessageTemplate(name.trim(), body.trim());
        if (created) setSelectedId(created.id);
        setNotice("Template created.");
      }
      await loadTemplates();
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Save failed"));
    }
  };

  const runPreview = async () => {
    if (!client) return;
    setError(null);
    try {
      let vars: Record<string, string> = {};
      if (previewVars.trim()) {
        const parsed = JSON.parse(previewVars) as Record<string, string>;
        vars = parsed;
      }
      const content = await client.renderMessageTemplate({
        templateId: selectedId ?? undefined,
        body: selectedId ? undefined : body,
        vars,
      });
      setPreviewOut(content);
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Preview failed"));
    }
  };

  const confirmDelete = async () => {
    if (!client || !deleteId) return;
    try {
      await client.deleteMessageTemplate(deleteId);
      if (selectedId === deleteId) resetForm();
      setNotice("Template deleted.");
      await loadTemplates();
    } catch (err: unknown) {
      setError(messageFromUnknown(err, "Delete failed"));
    } finally {
      setDeleteId(null);
    }
  };

  return (
    <ConsoleShell className={`max-w-5xl ${styles.templatesPage}`}>
      <ConsolePageHeader
        title="Message templates"
        description={
          <>
            Reusable bodies with <code>{"{{var}}"}</code> placeholders. Project:{" "}
            <code>{activeProject?.name || "none"}</code>
          </>
        }
        actions={
          <Button variant="outline" className="min-h-11" onClick={() => void loadTemplates()} disabled={loading}>
            <RefreshCw className="mr-2 h-4 w-4" aria-hidden />
            Refresh
          </Button>
        }
      />

      {notice ? <Banner variant="success">{notice}</Banner> : null}
      {error ? <Banner variant="error">{error}</Banner> : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <Panel className="p-4">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-heading text-lg leading-6 font-semibold">Templates</h2>
            <Button variant="outline" size="sm" className="min-h-11" onClick={resetForm}>
              <Plus className="mr-1 h-4 w-4" aria-hidden />
              New
            </Button>
          </div>
          {loading ? (
            <SkeletonCard />
          ) : templates.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No templates yet"
              description="Create one to send structured messages via POST /messages with templateId."
            />
          ) : (
            <ul className={styles.templateList}>
              {templates.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(t.id)}
                    aria-pressed={selectedId === t.id}
                    className={`${styles.templateRow} ${selectedId === t.id ? styles.templateRowSelected : ""}`}
                  >
                    <div className={styles.templateRowName}>{t.name}</div>
                    <div className={styles.templateRowMeta}>
                      {t.id} · {t.updatedAt ? formatDateTime(t.updatedAt) : "No date recorded"}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel className="p-4">
          <h2 className="mb-4 font-heading text-lg leading-6 font-semibold">
            {selectedId ? "Edit template" : "New template"}
          </h2>
          <div className="flex flex-col gap-3">
            <label className="text-xs text-muted-foreground">
              Name
              <Input
                className="mt-1 min-h-11"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="welcome"
              />
            </label>
            <label className="text-xs text-muted-foreground">
              Body
              <Textarea
                className="mt-1 min-h-[140px] font-mono text-xs"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Hello {{name}}, welcome to the room."
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button className="min-h-11" onClick={() => void saveTemplate()}>Save</Button>
              {selectedId ? (
                <Button variant="outline" className="min-h-11" onClick={() => setDeleteId(selectedId)}>
                  <Trash2 className="mr-1 h-4 w-4" aria-hidden />
                  Delete
                </Button>
              ) : null}
            </div>

            <hr className="my-2 border-border/60" />

            <label className="text-xs text-muted-foreground">
              Preview vars (JSON)
              <Input
                className="mt-1 min-h-11 font-mono text-xs"
                value={previewVars}
                onChange={(e) => setPreviewVars(e.target.value)}
              />
            </label>
            <Button variant="outline" className="min-h-11" onClick={() => void runPreview()}>
              Render preview
            </Button>
            {previewOut ? (
              <pre className="rounded-sm border border-border/60 bg-muted/30 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">
                {previewOut}
              </pre>
            ) : null}
          </div>
        </Panel>
      </div>

      <ConfirmDialog
        open={Boolean(deleteId)}
        title="Delete template?"
        description="This cannot be undone. Messages already sent are not affected."
        confirmLabel="Delete"
        variant="destructive"
        onConfirm={() => void confirmDelete()}
        onOpenChange={(open) => {
          if (!open) setDeleteId(null);
        }}
      />
    </ConsoleShell>
  );
}
