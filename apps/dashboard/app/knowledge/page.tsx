"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { BookOpen, Loader2, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { ConsoleShell } from "../components/console-shell";
import { ConsolePageHeader } from "../components/console-page-header";
import { ConsoleFeedback } from "../components/console-feedback";
import { ConfirmDialog } from "../components/confirm-dialog";
import { Button, EmptyState, Input, Panel, Section, SkeletonCard, Textarea } from "../components/ui";
import { Badge } from "~/components/ui/badge";
import { docsSiteHref } from "@/lib/hosted-product";
import { useDashboardSession } from "../components/dashboard-session";
import { formatDateTime } from "@/lib/format-datetime";
import { messageFromUnknown } from "@/lib/error-message";
import {
  createKbSource,
  deleteKbSource,
  listKbSources,
  searchKb,
  syncKbSource,
  type KbSource,
  type KbSourceType,
  type KbSearchHit,
} from "@/lib/kb-client";

const SOURCE_TYPES: { value: KbSourceType; label: string }[] = [
  { value: "url", label: "URL / web page" },
  { value: "file", label: "Manual paste" },
  { value: "notion", label: "Notion" },
  { value: "confluence", label: "Confluence" },
  { value: "google_drive", label: "Google Drive" },
  { value: "intercom", label: "Intercom" },
  { value: "zendesk", label: "Zendesk" },
];

export default function KnowledgePage() {
  const { adminJwt, hasHydrated } = useDashboardSession();
  const token = adminJwt.trim();

  const [sources, setSources] = useState<KbSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<KbSourceType>("url");
  const [newUrl, setNewUrl] = useState("");
  const [creating, setCreating] = useState(false);

  const [syncSourceId, setSyncSourceId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<KbSource | null>(null);
  const [pasteTitle, setPasteTitle] = useState("");
  const [pasteContent, setPasteContent] = useState("");

  const [searchQ, setSearchQ] = useState("");
  const [hits, setHits] = useState<KbSearchHit[]>([]);
  const [searching, setSearching] = useState(false);

  const loadSources = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await listKbSources(token);
      setSources(res.sources ?? []);
    } catch (err) {
      setError(messageFromUnknown(err, "Failed to load KB sources"));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loader sets loading/error synchronously; data itself arrives from async callbacks
    void loadSources();
  }, [loadSources]);

  async function handleCreate() {
    if (!token || !newName.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const config: Record<string, string> = {};
      if (newType === "url" && newUrl.trim()) config.url = newUrl.trim();
      await createKbSource(token, { type: newType, name: newName.trim(), config });
      setNewName("");
      setNewUrl("");
      setNotice("Source created.");
      await loadSources();
    } catch (err) {
      setError(messageFromUnknown(err, "Failed to create source"));
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(id: string) {
    if (!token) return;
    try {
      await deleteKbSource(token, id);
      setNotice("Source removed.");
      await loadSources();
    } catch (err) {
      setError(messageFromUnknown(err, "Failed to delete source"));
    }
  }

  async function handleSync(source: KbSource) {
    if (!token) return;
    setSyncSourceId(source.id);
    setError(null);
    try {
      if (source.type === "url") {
        await syncKbSource(token, source.id, { url: source.config?.url });
      } else {
        if (!pasteContent.trim()) {
          setError("Paste content below before syncing manual sources.");
          return;
        }
        await syncKbSource(token, source.id, {
          title: pasteTitle.trim() || source.name,
          content: pasteContent,
        });
        setPasteContent("");
        setPasteTitle("");
      }
      setNotice(`Synced ${source.name}.`);
    } catch (err) {
      setError(messageFromUnknown(err, "Sync failed"));
    } finally {
      setSyncSourceId(null);
    }
  }

  async function handleSearch() {
    if (!token || !searchQ.trim()) return;
    setSearching(true);
    setError(null);
    try {
      const res = await searchKb(token, searchQ.trim());
      setHits(res.hits ?? []);
    } catch (err) {
      setError(messageFromUnknown(err, "Search failed"));
    } finally {
      setSearching(false);
    }
  }

  return (
    <ConsoleShell>
      <ConsolePageHeader
        title="Knowledge base"
        description="Connect URL or manual sources, ingest documents, and search for RAG agent context."
      />

      <ConsoleFeedback error={error} notice={notice} />

      {!hasHydrated ? (
        <div className="space-y-2" aria-busy="true">
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : !token ? (
        <Panel className="p-6 text-sm text-muted-foreground">
          Admin JWT required. Open{" "}
          <Link href="/projects" className="font-medium underline-offset-2 hover:underline">
            Projects
          </Link>{" "}
          first.
        </Panel>
      ) : (
        <div className="space-y-8">
          <Section title="Add connector">
            <div className="grid gap-3 md:grid-cols-3">
              <div>
                <label htmlFor="kb-source-name" className="mb-1 block text-xs font-medium text-muted-foreground">
                  Source name
                </label>
                <Input id="kb-source-name" placeholder="Source name" value={newName} onChange={(e) => setNewName(e.target.value)} />
              </div>
              <div>
                <label htmlFor="kb-source-type" className="mb-1 block text-xs font-medium text-muted-foreground">
                  Source type
                </label>
                <select
                  id="kb-source-type"
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-sm [@media(pointer:coarse)]:min-h-11"
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as KbSourceType)}
                >
                  {SOURCE_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              {newType === "url" ? (
                <div>
                  <label htmlFor="kb-source-url" className="mb-1 block text-xs font-medium text-muted-foreground">
                    URL
                  </label>
                  <Input id="kb-source-url" placeholder="https://docs.example.com/page" value={newUrl} onChange={(e) => setNewUrl(e.target.value)} />
                </div>
              ) : (
                <span className="flex items-center text-xs text-muted-foreground">OAuth sync: paste content on sync</span>
              )}
            </div>
            <Button className="mt-3 [@media(pointer:coarse)]:min-h-11" size="sm" disabled={creating} onClick={() => void handleCreate()}>
              {creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
              Add source
            </Button>
          </Section>

          <Section title="Sources">
            {loading ? (
              <div className="space-y-2" aria-busy="true">
                <SkeletonCard />
                <SkeletonCard />
              </div>
            ) : error && sources.length === 0 ? (
              <div className="rounded-sm border border-dashed border-border bg-muted/30 p-3">
                <p className="text-sm font-medium text-foreground">Could not load sources</p>
                <p className="mt-0.5 text-xs text-muted-foreground">Check the error above, then try again.</p>
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-2 [@media(pointer:coarse)]:min-h-11"
                  onClick={() => void loadSources()}
                >
                  Retry
                </Button>
              </div>
            ) : sources.length === 0 ? (
              <EmptyState
                compact
                icon={BookOpen}
                title="No sources yet"
                description="Add a URL or paste content in the connector form above to start ingesting."
                action={{
                  label: "Add a source",
                  onClick: () => document.getElementById("kb-source-name")?.focus(),
                }}
              />
            ) : (
              <ul className="divide-y rounded-sm border border-border bg-card">
                {sources.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                    <div>
                      <p className="font-medium">{s.name}</p>
                      <p className="text-xs text-muted-foreground">
                        <Badge variant="outline" className="mr-2">{s.type}</Badge>
                        {s.config?.url ? s.config.url : s.id}
                        {s.lastSyncedAt ? (
                          <>
                            {" · synced "}
                            <time dateTime={s.lastSyncedAt}>{formatDateTime(s.lastSyncedAt)}</time>
                          </>
                        ) : (
                          " · Not synced yet"
                        )}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        className="[@media(pointer:coarse)]:min-h-11"
                        disabled={syncSourceId === s.id}
                        onClick={() => void handleSync(s)}
                      >
                        {syncSourceId === s.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <>
                            <RefreshCw className="mr-1 h-3 w-3" /> Sync
                          </>
                        )}
                      </Button>
                      <Button size="sm" variant="ghost" className="text-destructive [@media(pointer:coarse)]:min-h-11" aria-label={`Delete source ${s.name}`} onClick={() => setPendingDelete(s)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Manual ingest (non-URL sources)">
            <label htmlFor="kb-doc-title" className="mb-1 block text-xs font-medium text-muted-foreground">
              Document title
            </label>
            <Input id="kb-doc-title" className="mb-2" placeholder="Document title" value={pasteTitle} onChange={(e) => setPasteTitle(e.target.value)} />
            <label htmlFor="kb-doc-content" className="mb-1 block text-xs font-medium text-muted-foreground">
              Document content
            </label>
            <Textarea
              id="kb-doc-content"
              rows={5}
              placeholder="Paste Markdown or plain text, then click Sync on the source row."
              value={pasteContent}
              onChange={(e) => setPasteContent(e.target.value)}
            />
          </Section>

          <Section title="Search index">
            <div className="flex flex-wrap items-end gap-2">
              <div className="max-w-md flex-1">
                <label htmlFor="kb-search" className="mb-1 block text-xs font-medium text-muted-foreground">
                  Search query
                </label>
                <Input
                  id="kb-search"
                  placeholder="Ask or keyword search…"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && void handleSearch()}
                />
              </div>
              <Button size="sm" className="[@media(pointer:coarse)]:min-h-11" disabled={searching} onClick={() => void handleSearch()}>
                {searching ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Search className="mr-2 h-4 w-4" />}
                Search
              </Button>
            </div>
            {hits.length > 0 ? (
              <ul className="mt-4 space-y-2">
                {hits.map((h) => (
                  <li key={h.id} className="rounded-sm border border-border bg-card p-3 text-sm">
                    <p className="font-medium">{h.title}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{h.excerpt}</p>
                  </li>
                ))}
              </ul>
            ) : null}
          </Section>

          <p className="text-xs text-muted-foreground">
            <BookOpen className="mr-1 inline h-3 w-3" />
            Wire RAG into agents via{" "}
            <Link href={docsSiteHref("cookbook/kb-rag-agent")} className="font-medium underline-offset-2 hover:underline">
              KB + RAG cookbook
            </Link>{" "}
            and <code className="text-[11px]">POST /admin/kb/rag</code>.
          </p>
        </div>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => { if (!open) setPendingDelete(null); }}
        title={`Delete source “${pendingDelete?.name ?? ""}”?`}
        description="The source is removed. Indexed documents remain in D1 until purged. This cannot be undone."
        confirmLabel="Delete source"
        variant="destructive"
        onConfirm={() => { if (pendingDelete) void handleDelete(pendingDelete.id); }}
      />
    </ConsoleShell>
  );
}
