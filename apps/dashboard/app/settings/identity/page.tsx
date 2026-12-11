"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Copy, Download, Loader2, Trash2 } from "lucide-react";
import { ConsoleShell } from "../../components/console-shell";
import { ConsolePageHeader } from "../../components/console-page-header";
import { ConsoleFeedback } from "../../components/console-feedback";
import { ConfirmDialog } from "../../components/confirm-dialog";
import { Banner, Button, EmptyState, Input, Panel, Section, SkeletonCard, Textarea } from "../../components/ui";
import { Badge } from "~/components/ui/badge";
import { useDashboardSession } from "../../components/dashboard-session";
import { messageFromUnknown } from "@/lib/error-message";
import { formatDateTime } from "@/lib/format-datetime";
import {
  createScimToken,
  deleteScimToken,
  deletePasskeyCredential,
  fetchSamlMetadata,
  finishPasskeyRegistration,
  getSamlConfig,
  listPasskeyCredentials,
  listScimTokens,
  saveSamlConfig,
  scimGroupsEndpoint,
  scimUsersEndpoint,
  startPasskeyRegistration,
  type PasskeyCredentialRow,
  type ScimTokenRow,
} from "@/lib/identity-client";
import { startRegistration } from "@simplewebauthn/browser";

export default function IdentitySettingsPage() {
  const { adminJwt, activeProject } = useDashboardSession();
  const token = adminJwt.trim();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [idpEntityId, setIdpEntityId] = useState("");
  const [idpSsoUrl, setIdpSsoUrl] = useState("");
  const [idpCertificate, setIdpCertificate] = useState("");
  const [spEntityId, setSpEntityId] = useState("");
  const [spAcsUrl, setSpAcsUrl] = useState("");
  const [emailAttr, setEmailAttr] = useState("email");
  const [nameAttr, setNameAttr] = useState("displayName");
  const [samlConfigured, setSamlConfigured] = useState(false);

  const [scimTokens, setScimTokens] = useState<ScimTokenRow[]>([]);
  const [newTokenDesc, setNewTokenDesc] = useState("");
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [creatingToken, setCreatingToken] = useState(false);

  const [passkeys, setPasskeys] = useState<PasskeyCredentialRow[]>([]);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [pendingRevoke, setPendingRevoke] = useState<
    { kind: "scim"; row: ScimTokenRow } | { kind: "passkey"; row: PasskeyCredentialRow } | null
  >(null);

  const projectId = activeProject?.id ?? "";
  const scimUsersUrl = useMemo(() => (projectId ? scimUsersEndpoint(projectId) : ""), [projectId]);
  const scimGroupsUrl = useMemo(() => (projectId ? scimGroupsEndpoint(projectId) : ""), [projectId]);

  const loadAll = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [saml, scim, passkeyList] = await Promise.all([
        getSamlConfig(token),
        listScimTokens(token),
        listPasskeyCredentials(token).catch(() => ({ credentials: [] as PasskeyCredentialRow[] })),
      ]);
      setSamlConfigured(saml.configured);
      if (saml.configured) {
        setIdpEntityId(saml.idp_entity_id ?? "");
        setIdpSsoUrl(saml.idp_sso_url ?? "");
        setSpEntityId(saml.sp_entity_id ?? "");
        setSpAcsUrl(saml.sp_acs_url ?? "");
        setEmailAttr(saml.attribute_mapping?.email ?? "email");
        setNameAttr(saml.attribute_mapping?.name ?? "displayName");
      } else if (projectId) {
        setSpEntityId(`fluxychat-${projectId}`);
      }
      setScimTokens(scim.tokens ?? []);
      setPasskeys(passkeyList.credentials ?? []);
    } catch (err) {
      setError(messageFromUnknown(err, "Failed to load identity settings"));
    } finally {
      setLoading(false);
    }
  }, [token, projectId]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      // Async boundary: keeps the effect body free of synchronous setState.
      await Promise.resolve();
      if (!cancelled) await loadAll();
    })();
    return () => {
      cancelled = true;
    };
  }, [loadAll]);

  async function handleSaveSaml() {
    if (!token) return;
    if (!idpEntityId.trim() || !idpSsoUrl.trim() || !idpCertificate.trim() || !spAcsUrl.trim()) {
      setError("IdP entity ID, SSO URL, certificate, and SP ACS URL are required.");
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await saveSamlConfig(token, {
        idp_entity_id: idpEntityId.trim(),
        idp_sso_url: idpSsoUrl.trim(),
        idp_certificate: idpCertificate.trim(),
        sp_entity_id: spEntityId.trim() || undefined,
        sp_acs_url: spAcsUrl.trim(),
        attribute_mapping: { email: emailAttr.trim() || "email", name: nameAttr.trim() || "displayName" },
      });
      setSamlConfigured(true);
      setNotice("SAML configuration saved.");
    } catch (err) {
      setError(messageFromUnknown(err, "Failed to save SAML config"));
    } finally {
      setSaving(false);
    }
  }

  async function handleDownloadMetadata() {
    if (!token) return;
    setError(null);
    try {
      const xml = await fetchSamlMetadata(token);
      const blob = new Blob([xml], { type: "application/xml" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "fluxychat-sp-metadata.xml";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(messageFromUnknown(err, "Save SAML config before downloading SP metadata"));
    }
  }

  async function handleCreateScimToken() {
    if (!token) return;
    setCreatingToken(true);
    setError(null);
    setCreatedToken(null);
    try {
      const result = await createScimToken(token, newTokenDesc.trim() || "SCIM provisioner");
      setCreatedToken(result.token);
      setNewTokenDesc("");
      await loadAll();
      setNotice("SCIM token created. Copy it now; it will not be shown again.");
    } catch (err) {
      setError(messageFromUnknown(err, "Failed to create SCIM token"));
    } finally {
      setCreatingToken(false);
    }
  }

  async function handleDeleteScimToken(id: string) {
    if (!token) return;
    setError(null);
    try {
      await deleteScimToken(token, id);
      setNotice("SCIM token revoked.");
      await loadAll();
    } catch (err) {
      setError(messageFromUnknown(err, "Failed to revoke SCIM token"));
    }
  }

  async function handleRegisterPasskey() {
    if (!token) return;
    setPasskeyBusy(true);
    setError(null);
    setNotice(null);
    try {
      const options = await startPasskeyRegistration(token);
      const attestation = await startRegistration({ optionsJSON: options });
      await finishPasskeyRegistration(token, attestation);
      setNotice("Passkey registered for this admin user.");
      await loadAll();
    } catch (err) {
      setError(messageFromUnknown(err, "Passkey registration failed"));
    } finally {
      setPasskeyBusy(false);
    }
  }

  async function handleDeletePasskey(id: number) {
    if (!token) return;
    setError(null);
    try {
      await deletePasskeyCredential(token, id);
      setNotice("Passkey removed.");
      await loadAll();
    } catch (err) {
      setError(messageFromUnknown(err, "Failed to remove passkey"));
    }
  }

  function copyText(value: string) {
    void navigator.clipboard.writeText(value);
    setNotice("Copied to clipboard.");
  }

  return (
    <ConsoleShell>
      <ConsolePageHeader
        title="Identity & access"
        description="Configure SAML SSO for your IdP and SCIM tokens for user provisioning."
      />

      <p className="mb-4 text-sm text-muted-foreground">
        <Link href="/settings" className="font-medium underline-offset-4 hover:underline">
          ← Back to settings
        </Link>
      </p>

      <ConsoleFeedback error={error} notice={notice} />
      {error ? (
        <div className="mb-4">
          <Button size="sm" variant="outline" className="[@media(pointer:coarse)]:min-h-11" onClick={() => void loadAll()}>
            Retry loading
          </Button>
        </div>
      ) : null}

      {!token ? (
        <Panel className="p-6 text-sm text-muted-foreground">
          Open{" "}
          <Link href="/projects" className="font-medium underline-offset-2 hover:underline">
            Projects
          </Link>{" "}
          to paste an admin JWT, then return here.
        </Panel>
      ) : loading ? (
        <div className="space-y-4">
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : (
        <div className="space-y-8">
          <Section title="SAML SSO">
            <p className="mb-4 text-sm text-muted-foreground">
              Map your identity provider to FluxyChat. After saving, download SP metadata for Okta, Azure AD, or Google Workspace.
            </p>
            {samlConfigured ? (
              <Badge variant="secondary" className="mb-4">Configured</Badge>
            ) : (
              <Badge variant="outline" className="mb-4">Not configured</Badge>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              <label className="block text-sm">
                <span className="mb-1 block font-medium">IdP entity ID</span>
                <Input className="[@media(pointer:coarse)]:min-h-11" value={idpEntityId} onChange={(e) => setIdpEntityId(e.target.value)} placeholder="https://idp.example.com/entity" />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium">IdP SSO URL</span>
                <Input className="[@media(pointer:coarse)]:min-h-11" value={idpSsoUrl} onChange={(e) => setIdpSsoUrl(e.target.value)} placeholder="https://idp.example.com/sso" />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium">SP entity ID</span>
                <Input className="[@media(pointer:coarse)]:min-h-11" value={spEntityId} onChange={(e) => setSpEntityId(e.target.value)} placeholder={`fluxychat-${projectId || "project"}`} />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium">SP ACS URL</span>
                <Input className="[@media(pointer:coarse)]:min-h-11" value={spAcsUrl} onChange={(e) => setSpAcsUrl(e.target.value)} placeholder="https://your-worker/saml/acs" />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium">Email attribute</span>
                <Input className="[@media(pointer:coarse)]:min-h-11" value={emailAttr} onChange={(e) => setEmailAttr(e.target.value)} />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium">Display name attribute</span>
                <Input className="[@media(pointer:coarse)]:min-h-11" value={nameAttr} onChange={(e) => setNameAttr(e.target.value)} />
              </label>
            </div>

            <label className="mt-4 block text-sm">
              <span className="mb-1 block font-medium">IdP X.509 certificate (PEM)</span>
              <Textarea
                value={idpCertificate}
                onChange={(e) => setIdpCertificate(e.target.value)}
                rows={6}
                placeholder="-----BEGIN CERTIFICATE-----"
                className="font-mono text-xs"
              />
              <span className="mt-1 block text-xs text-muted-foreground">
                Required on every save. The certificate is not returned by the API after storage.
              </span>
            </label>

            <div className="mt-4 flex flex-wrap gap-2">
              <Button className="[@media(pointer:coarse)]:min-h-11" onClick={() => void handleSaveSaml()} disabled={saving}>
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Save SAML config
              </Button>
              <Button variant="outline" className="[@media(pointer:coarse)]:min-h-11" aria-describedby={!samlConfigured ? "sp-metadata-hint" : undefined} onClick={() => void handleDownloadMetadata()} disabled={!samlConfigured}>
                <Download className="mr-2 h-4 w-4" /> SP metadata
              </Button>
            </div>
            {!samlConfigured ? (
              <p id="sp-metadata-hint" className="mt-2 text-xs text-muted-foreground">
                Save the SAML config before downloading SP metadata.
              </p>
            ) : null}
          </Section>

          <Section title="SCIM provisioning">
            <p className="mb-4 text-sm text-muted-foreground">
              Create bearer tokens for your IdP SCIM app. Use the endpoints below with{" "}
              <code className="rounded bg-muted px-1 text-xs">Authorization: Bearer &lt;token&gt;</code>.
            </p>

            {projectId ? (
              <div className="mb-4 space-y-2 rounded-sm border border-border bg-card p-4 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">Users endpoint</p>
                    <code className="break-all text-xs text-muted-foreground">{scimUsersUrl}</code>
                  </div>
                  <Button size="sm" variant="ghost" className="[@media(pointer:coarse)]:min-h-11" aria-label="Copy users endpoint" onClick={() => copyText(scimUsersUrl)}>
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">Groups endpoint</p>
                    <code className="break-all text-xs text-muted-foreground">{scimGroupsUrl}</code>
                  </div>
                  <Button size="sm" variant="ghost" className="[@media(pointer:coarse)]:min-h-11" aria-label="Copy groups endpoint" onClick={() => copyText(scimGroupsUrl)}>
                    <Copy className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ) : (
              <p className="mb-4 text-sm text-amber-700 dark:text-amber-300">Select an active project to see SCIM endpoint URLs.</p>
            )}

            <div className="mb-4 flex flex-wrap items-end gap-2">
              <label className="flex-1 text-sm">
                <span className="mb-1 block font-medium">Token description</span>
                <Input
                  className="[@media(pointer:coarse)]:min-h-11"
                  value={newTokenDesc}
                  onChange={(e) => setNewTokenDesc(e.target.value)}
                  placeholder="Okta SCIM (production)"
                />
              </label>
              <Button className="[@media(pointer:coarse)]:min-h-11" onClick={() => void handleCreateScimToken()} disabled={creatingToken}>
                {creatingToken ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Create token
              </Button>
            </div>

            {createdToken ? (
              <Banner variant="warn" className="mb-4">
                <p className="text-sm font-medium">New token (copy now)</p>
                <code className="mt-2 block break-all rounded bg-muted p-2 font-mono text-xs">{createdToken}</code>
                <Button size="sm" variant="outline" className="mt-2 [@media(pointer:coarse)]:min-h-11" onClick={() => copyText(createdToken)}>
                  <Copy className="mr-2 h-3 w-3" /> Copy
                </Button>
              </Banner>
            ) : null}

            {scimTokens.length === 0 ? (
              <EmptyState
                compact
                title="No SCIM tokens"
                description="Create one above to provision users and groups from your IdP."
              />
            ) : (
              <ul className="divide-y divide-border rounded-sm border border-border bg-card">
                {scimTokens.map((row) => (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                    <div>
                      <p className="font-medium">{row.description || "SCIM token"}</p>
                      <p className="text-xs text-muted-foreground">
                        {row.scopes} · created {formatDateTime(row.created_at)}
                        {row.last_used_at ? ` · last used ${formatDateTime(row.last_used_at)}` : ""}
                      </p>
                    </div>
                    <Button size="sm" variant="ghost" className="text-destructive [@media(pointer:coarse)]:min-h-11" onClick={() => setPendingRevoke({ kind: "scim", row })}>
                      <Trash2 className="mr-1 h-3 w-3" /> Revoke
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Passkeys (WebAuthn)">
            <p className="mb-4 text-sm text-muted-foreground">
              Register a passkey for the current admin JWT user. Sign-in with passkey uses{" "}
              <code className="rounded bg-muted px-1 text-xs">POST /webauthn/login/*</code> and your project API key.
              Set <code className="text-xs">WEBAUTHN_RP_ID</code> and <code className="text-xs">WEBAUTHN_ORIGIN</code> on the Worker for production.
            </p>
            <Button className="[@media(pointer:coarse)]:min-h-11" onClick={() => void handleRegisterPasskey()} disabled={passkeyBusy}>
              {passkeyBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Add passkey
            </Button>
            {passkeys.length === 0 ? (
              <EmptyState
                compact
                className="mt-4"
                title="No passkeys"
                description="Register one above to sign in without a password."
              />
            ) : (
              <ul className="mt-4 divide-y divide-border rounded-sm border border-border bg-card">
                {passkeys.map((row) => (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                    <div>
                      <p className="font-medium">{row.deviceType || "Passkey"}</p>
                      <p className="text-xs text-muted-foreground">
                        Added {formatDateTime(row.createdAt)}
                        {row.lastUsedAt ? ` · last used ${formatDateTime(row.lastUsedAt)}` : ""}
                        {row.backedUp ? " · synced" : ""}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive [@media(pointer:coarse)]:min-h-11"
                      onClick={() => setPendingRevoke({ kind: "passkey", row })}
                    >
                      <Trash2 className="mr-1 h-3 w-3" /> Remove
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      )}

      <ConfirmDialog
        open={pendingRevoke !== null}
        onOpenChange={(open) => { if (!open) setPendingRevoke(null); }}
        title={
          pendingRevoke?.kind === "scim"
            ? `Revoke SCIM token “${pendingRevoke.row.description || "SCIM token"}”?`
            : pendingRevoke
              ? `Remove passkey “${pendingRevoke.row.deviceType || "Passkey"}”?`
              : ""
        }
        description={
          pendingRevoke?.kind === "scim"
            ? "IdP provisioning with this token will stop working immediately. This cannot be undone; create a new token to re-enable it."
            : "You will need another sign-in method for this account. This cannot be undone."
        }
        confirmLabel={pendingRevoke?.kind === "scim" ? "Revoke token" : "Remove passkey"}
        variant="destructive"
        onConfirm={() => {
          if (!pendingRevoke) return;
          if (pendingRevoke.kind === "scim") void handleDeleteScimToken(pendingRevoke.row.id);
          else void handleDeletePasskey(pendingRevoke.row.id);
        }}
      />
    </ConsoleShell>
  );
}
