"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Globe, RefreshCw } from "lucide-react";
import { FluxyChatClient, type FluxyCustomDomain } from "@fluxy-chat/sdk";
import { useDashboardSession } from "../components/dashboard-session";
import { ConsoleShell } from "../components/console-shell";
import { ConsolePageHeader } from "../components/console-page-header";
import { Banner, Button, EmptyState, Panel, SkeletonCard } from "../components/ui";
import { Badge } from "~/components/ui/badge";
import { getPublicWorkerUrl } from "@/lib/worker-url-client";
import { cn } from "@/lib/utils";

export default function CustomDomainsPage() {
  const { adminJwt, hasHydrated } = useDashboardSession();
  const token = adminJwt.trim();
  const [domains, setDomains] = useState<FluxyCustomDomain[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hostname, setHostname] = useState("");
  const [defaultRoomId, setDefaultRoomId] = useState("");
  const [brandName, setBrandName] = useState("");

  const client = useMemo(() => {
    if (!token) return null;
    return new FluxyChatClient({
      baseUrl: getPublicWorkerUrl(),
      userId: "console",
      token,
    });
  }, [token]);

  const reload = useCallback(async () => {
    if (!client) return;
    setLoading(true);
    setError(null);
    try {
      const list = await client.listCustomDomains();
      setDomains(list?.domains ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load domains");
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loader sets loading/error synchronously; data itself arrives from async callbacks
    void reload();
  }, [reload]);

  async function handleCreate() {
    if (!client || !hostname.trim()) return;
    await client.createCustomDomain({
      hostname: hostname.trim(),
      defaultRoomId: defaultRoomId.trim() || null,
      brandName: brandName.trim() || null,
    });
    setHostname("");
    setDefaultRoomId("");
    setBrandName("");
    await reload();
  }

  async function handleActivate(id: string) {
    if (!client) return;
    await client.updateCustomDomain(id, { status: "active" });
    await reload();
  }

  async function handleDisable(id: string) {
    if (!client) return;
    await client.updateCustomDomain(id, { status: "disabled" });
    await reload();
  }

  async function handleDelete(id: string) {
    if (!client) return;
    await client.deleteCustomDomain(id);
    await reload();
  }

  return (
    <ConsoleShell className="max-w-3xl">
      <ConsolePageHeader
        title="Custom domains"
        description="Map chat.yourcompany.com to your project. Attach the hostname in Cloudflare for SaaS, then activate here."
        actions={
          <Button variant="secondary" size="sm" className="[@media(pointer:coarse)]:min-h-11" onClick={() => void reload()} disabled={loading}>
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
            Refresh
          </Button>
        }
      />

      {!hasHydrated ? (
        <div className="mb-4 space-y-2" aria-busy="true">
          <SkeletonCard />
        </div>
      ) : null}
      {hasHydrated && !token && (
        <Banner variant="info">Sign in with an admin JWT to manage custom domains.</Banner>
      )}
      {error && <Banner variant="error">{error}</Banner>}

      <Panel className="space-y-3">
        <h2 className="text-sm font-medium text-foreground">Add hostname</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="custom-domain-hostname" className="mb-1 block text-xs font-medium text-muted-foreground">
              Hostname
            </label>
            <input
              id="custom-domain-hostname"
              className="w-full rounded-sm border border-border bg-background px-3 py-2 text-sm [@media(pointer:coarse)]:min-h-11"
              placeholder="chat.acme.com"
              value={hostname}
              onChange={(e) => setHostname(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="custom-domain-room" className="mb-1 block text-xs font-medium text-muted-foreground">
              Default room id (optional)
            </label>
            <input
              id="custom-domain-room"
              className="w-full rounded-sm border border-border bg-background px-3 py-2 text-sm [@media(pointer:coarse)]:min-h-11"
              placeholder="Default room id (optional)"
              value={defaultRoomId}
              onChange={(e) => setDefaultRoomId(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="custom-domain-brand" className="mb-1 block text-xs font-medium text-muted-foreground">
              Brand name (optional)
            </label>
            <input
              id="custom-domain-brand"
              className="w-full rounded-sm border border-border bg-background px-3 py-2 text-sm [@media(pointer:coarse)]:min-h-11"
              placeholder="Brand name (optional)"
              value={brandName}
              onChange={(e) => setBrandName(e.target.value)}
            />
          </div>
        </div>
        <Button className="[@media(pointer:coarse)]:min-h-11" onClick={() => void handleCreate()} disabled={!client || !hostname.trim()} aria-describedby="custom-domain-hint">
          Register domain
        </Button>
        {!client || !hostname.trim() ? (
          <p id="custom-domain-hint" className="text-xs text-muted-foreground">
            Enter a hostname and sign in with an admin JWT to register a domain.
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground">
          Use a subdomain (not www). Point DNS to your Worker via Cloudflare custom hostnames, then
          set status to active after TLS is ready.
        </p>
      </Panel>

      {loading && !domains.length ? (
        <div className="mt-4 space-y-3" aria-busy="true">
          <SkeletonCard />
        </div>
      ) : null}

      {error && domains.length === 0 && !loading ? (
        <div className="mt-4 rounded-sm border border-dashed border-border bg-muted/30 p-3">
          <p className="text-sm font-medium text-foreground">Could not load domains</p>
          <p className="mt-0.5 text-xs text-muted-foreground">Check the error above, then try again.</p>
          <Button size="sm" variant="outline" className="mt-2 [@media(pointer:coarse)]:min-h-11" onClick={() => void reload()}>
            Retry
          </Button>
        </div>
      ) : null}

      {domains.length === 0 && !loading && !error ? (
        <EmptyState
          className="mt-6"
          icon={Globe}
          title="No custom domains"
          description="Register chat.yourcompany.com to white-label the Worker API for your project."
        />
      ) : null}

      <ul className="mt-4 space-y-3">
        {domains.map((d) => (
          <li key={d.id}>
            <Panel className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-medium">{d.hostname}</p>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant={d.status === "active" ? "success" : d.status === "pending" ? "warning" : "outline"}>{d.status}</Badge>
                  <span>{d.defaultRoomId ? `default room ${d.defaultRoomId}` : "default room Not configured"}</span>
                  <span>{d.brandName ? d.brandName : "brand Not configured"}</span>
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {d.status === "pending" ? (
                  <Button size="sm" className="[@media(pointer:coarse)]:min-h-11" onClick={() => void handleActivate(d.id)}>
                    Activate
                  </Button>
                ) : null}
                {d.status === "active" ? (
                  <Button size="sm" variant="secondary" className="[@media(pointer:coarse)]:min-h-11" onClick={() => void handleDisable(d.id)}>
                    Disable
                  </Button>
                ) : null}
                <Button size="sm" variant="secondary" className="[@media(pointer:coarse)]:min-h-11" onClick={() => void handleDelete(d.id)}>
                  Delete
                </Button>
              </div>
            </Panel>
          </li>
        ))}
      </ul>
    </ConsoleShell>
  );
}
