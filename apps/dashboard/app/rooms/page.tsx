"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ConfidentialRoomClient,
  FluxyChatClient,
  createConfidentialRoom,
  type FluxyChatRoom,
  type FluxyRoomFolder,
} from "@fluxy-chat/sdk";
import { createMemberFluxyClient } from "@/lib/fluxy-member-client";
import { useDashboardSession } from "../components/dashboard-session";
import { ConsoleShell } from "../components/console-shell";
import { ConsolePageHeader } from "../components/console-page-header";
import { ConfirmDialog } from "../components/confirm-dialog";
import { useClerkUser } from "@/lib/clerk-user";
import { fluxyUserIdFromClerk } from "@/lib/fluxy-clerk-user";
import { readJwtSub } from "@/lib/jwt-claims";
import { RoomTypeSelect } from "../components/room-type-select";
import { isRoomType } from "@/lib/room-types";
import { roomsListEmptyCopy } from "@/lib/rooms-empty-copy";
import { Banner, Button, Input, Section } from "../components/ui";
import { getPublicWorkerUrl } from "@/lib/worker-url-client";
import { messageFromUnknown } from "@/lib/error-message";
import { fetchWorkerJson } from "@/lib/worker-fetch";
import { AssistantRoomPanel } from "../components/assistant-room-panel";
import { RoomHealthCard } from "../components/room-health-card";
import { RoomScheduledCompose } from "../components/room-scheduled-compose";
import { FluxyChat } from "@/components/chat";
import { provisionDecisionRoomPack } from "@/lib/decision-rooms-client";
import { provisionEnterpriseAgentRoom } from "@/lib/enterprise-agent-room-client";
import dynamic from "next/dynamic";
import { FileJson, Lock } from "lucide-react";

const SEED_PROMPT_SEEN_KEY = "fluxychat.confidential.seedPromptSeen.v1";

const RoomAdvancedPanels = dynamic(
  () => import("./room-advanced-panels").then((m) => m.RoomAdvancedPanels),
  { ssr: false, loading: () => <p className="text-sm text-muted-foreground">Loading advanced…</p> },
);

const WORKER_URL = getPublicWorkerUrl();

export default function RoomsPage() {
  const searchParams = useSearchParams();
  const roomFromQuery = searchParams.get("room")?.trim() || null;
  const messageIdFromQuery = Number(searchParams.get("messageId")) || undefined;
  const { adminJwt, memberJwt, activeProject } = useDashboardSession();
  const { user: clerkUser } = useClerkUser();
  const memberToken = memberJwt.trim();
  const fluxyMemberUserId =
    (clerkUser?.id ? fluxyUserIdFromClerk(clerkUser.id) : null) ??
    readJwtSub(memberToken) ??
    "";
  const token = (adminJwt || memberJwt).trim();
  /** Prefer member JWT for listing — matches quickstart; admin still used for mutations when needed. */
  const listToken = (memberJwt || adminJwt).trim();
  const [rooms, setRooms] = useState<(FluxyChatRoom & { unreadCount?: number })[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [roomTab, setRoomTab] = useState<"chat" | "members" | "advanced">("chat");
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState("group");
  const [creating, setCreating] = useState(false);
  const [newConfidential, setNewConfidential] = useState(false);
  const [seedPromptFingerprint, setSeedPromptFingerprint] = useState<string | null>(null);
  const [creatingDecisionRoom, setCreatingDecisionRoom] = useState(false);
  const [creatingEnterpriseRoom, setCreatingEnterpriseRoom] = useState(false);
  const [importingTranscript, setImportingTranscript] = useState(false);

  const [editName, setEditName] = useState("");
  const [saving, setSaving] = useState(false);

  const [folders, setFolders] = useState<FluxyRoomFolder[]>([]);
  const [folderBusy, setFolderBusy] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [folderSelection, setFolderSelection] = useState("");

  const [memberUserId, setMemberUserId] = useState("");
  const [memberBusy, setMemberBusy] = useState(false);
  const [memberListKey, setMemberListKey] = useState(0);

  const [memberToRemove, setMemberToRemove] = useState<string | null>(null);
  const [deleteRoomOpen, setDeleteRoomOpen] = useState(false);

  const client = useMemo(
    () =>
      new FluxyChatClient({
        baseUrl: WORKER_URL,
        userId: "dashboard",
        token: token || undefined,
      }),
    [token]
  );

  const listClient = useMemo(
    () =>
      new FluxyChatClient({
        baseUrl: WORKER_URL,
        userId: "dashboard",
        token: listToken || undefined,
      }),
    [listToken]
  );

  const adminClient = useMemo(
    () =>
      new FluxyChatClient({
        baseUrl: WORKER_URL,
        userId: "dashboard-admin",
        token: adminJwt.trim() || undefined,
      }),
    [adminJwt]
  );

  const chatClient = useMemo(
    () =>
      createMemberFluxyClient({
        memberJwt: memberToken,
        memberUserId: fluxyMemberUserId || undefined,
        clerkUserId: clerkUser?.id ?? null,
      }),
    [memberToken, fluxyMemberUserId, clerkUser?.id],
  );

  const loadRooms = useCallback(async (opts?: { quiet?: boolean }) => {
    if (!listToken) {
      setError("JWT required (member or admin from Projects / Onboarding).");
      return;
    }
    setLoading(true);
    setError(null);
    if (!opts?.quiet) setNotice(null);
    try {
      const list = await listClient.listRooms();
      setRooms(list);
      const folderList = await listClient.listRoomFoldersRest().catch(() => []);
      setFolders(folderList);
      if (!opts?.quiet) setNotice(`Loaded ${list.length} rooms.`);
      setSelectedId((prev) => {
        if (prev && list.some((r) => r.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (e: unknown) {
      setError(messageFromUnknown(e, "Failed to load rooms"));
    } finally {
      setLoading(false);
    }
  }, [listClient, listToken]);

  useEffect(() => {
    if (!listToken) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loader sets loading/error synchronously; data itself arrives from async callbacks
    void loadRooms();
  }, [listToken, loadRooms]);

  useEffect(() => {
    if (!roomFromQuery) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state initialised or synced from an external source after mount
    setSelectedId(roomFromQuery);
  }, [roomFromQuery]);

  useEffect(() => {
    if (!selectedId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- state initialised or synced from an external source after mount
      setFolderSelection("");
      return;
    }
    setFolderSelection(folders.find((f) => f.roomIds.includes(selectedId))?.id ?? "");
  }, [selectedId, folders]);

  async function createFolder() {
    const name = newFolderName.trim();
    if (!listToken || folderBusy || !name) return;
    setFolderBusy(true);
    setError(null);
    try {
      await listClient.createRoomFolderRest(name);
      setNewFolderName("");
      await loadRooms({ quiet: true });
    } catch (e) {
      setError(messageFromUnknown(e, "Could not create folder"));
    } finally {
      setFolderBusy(false);
    }
  }

  async function removeFolder(folderId: string) {
    if (folderBusy) return;
    setFolderBusy(true);
    setError(null);
    try {
      await listClient.deleteRoomFolderRest(folderId);
      await loadRooms({ quiet: true });
    } catch (e) {
      setError(messageFromUnknown(e, "Could not delete folder"));
    } finally {
      setFolderBusy(false);
    }
  }

  async function assignFolder(folderId: string) {
    if (!selectedId || folderBusy) return;
    setFolderBusy(true);
    setError(null);
    try {
      const current = folders.find((f) => f.roomIds.includes(selectedId));
      if (current) await listClient.removeRoomFolderItemRest(current.id, selectedId);
      if (folderId) await listClient.setRoomFolderItemRest(folderId, selectedId);
      await loadRooms({ quiet: true });
    } catch (e) {
      setError(messageFromUnknown(e, "Could not move room"));
    } finally {
      setFolderBusy(false);
    }
  }

  const renderRoomButton = (r: FluxyChatRoom & { unreadCount?: number }) => (
    <button
      key={r.id}
      type="button"
      onClick={() => setSelectedId(r.id)}
      className={[
        "w-full rounded-md border px-3 py-2 text-left text-sm transition-colors",
        selectedId === r.id
          ? "border-primary/50 bg-primary/10 text-foreground"
          : "border-border bg-muted/30 text-foreground hover:bg-muted/50",
      ].join(" ")}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold">
          {r.encryptionMode === "confidential" ? (
            <Lock className="mr-1 inline size-3.5 align-[-2px]" aria-hidden />
          ) : null}
          {r.name}
        </span>
        {typeof r.unreadCount === "number" && r.unreadCount > 0 ? (
          <span className="shrink-0 rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold text-primary-foreground">
            {r.unreadCount > 99 ? "99+" : r.unreadCount}
          </span>
        ) : null}
      </div>
      <div className="mt-0.5 text-xs text-muted-foreground">
        {r.id} · {r.type}
      </div>
    </button>
  );

  const createClient = useMemo(
    () =>
      new FluxyChatClient({
        baseUrl: WORKER_URL,
        userId: fluxyMemberUserId || "dashboard",
        token: (memberJwt.trim() || adminJwt.trim()) || undefined,
      }),
    [memberJwt, adminJwt, fluxyMemberUserId],
  );

  const importTranscriptFile = async (file: File | undefined) => {
    const createToken = memberJwt.trim() || adminJwt.trim();
    if (!createToken || !file) return;
    setImportingTranscript(true);
    setError(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const result = await fetchWorkerJson<{
        ok: boolean;
        roomId: string;
        roomName: string;
        inserted: number;
        truncated?: boolean;
        extraConversations?: number;
      }>(`${WORKER_URL}/rooms/import-transcript`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${createToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          export: parsed,
          inviteUserIds: fluxyMemberUserId ? [fluxyMemberUserId] : [],
        }),
      });
      setNotice(
        `Imported ${result.inserted} messages into ${result.roomName}.` +
          (result.truncated ? " Hit the 400-message cap." : "") +
          (result.extraConversations ? ` Extra conversations in the file were skipped.` : ""),
      );
      await loadRooms({ quiet: true });
      if (result.roomId) setSelectedId(result.roomId);
    } catch (err) {
      setError(messageFromUnknown(err, "Import failed. Use a ChatGPT or Claude JSON export you already downloaded."));
    } finally {
      setImportingTranscript(false);
    }
  };

  async function promptSeedOnce(confidentialClient: ConfidentialRoomClient) {
    try {
      if (window.localStorage.getItem(SEED_PROMPT_SEEN_KEY)) return;
      setSeedPromptFingerprint(await confidentialClient.fingerprint());
    } catch {
      /* seed prompt is best-effort; creation already succeeded */
    }
  }

  const dismissSeedPrompt = () => {
    try {
      window.localStorage.setItem(SEED_PROMPT_SEEN_KEY, "1");
    } catch {
      /* ignore */
    }
    setSeedPromptFingerprint(null);
  };

  const createRoom = async () => {
    const createToken = memberJwt.trim() || adminJwt.trim();
    if (!createToken || !newName.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const roomType = isRoomType(newType) ? newType : "group";
      const members = fluxyMemberUserId
        ? [{ userId: fluxyMemberUserId, role: "owner" }]
        : undefined;
      let created: FluxyChatRoom;
      let confidentialClient: ConfidentialRoomClient | null = null;
      if (newConfidential) {
        const made = await createConfidentialRoom(createClient, {
          name: newName.trim(),
          type: roomType,
          ...(members ? { members } : {}),
        });
        created = made.room as unknown as FluxyChatRoom;
        confidentialClient = made.client;
      } else {
        created = await createClient.createRoom({
          name: newName.trim(),
          type: roomType,
          ...(members ? { members } : {}),
        });
      }
      if (confidentialClient) {
        setNewConfidential(false);
        void promptSeedOnce(confidentialClient);
      }
      setNewName("");
      await loadRooms({ quiet: true });
      if (created?.id) {
        const listType: FluxyChatRoom["type"] =
          created.type === "dm" || created.type === "group" || created.type === "public"
            ? created.type
            : "group";
        const createdRow: FluxyChatRoom & { unreadCount?: number } = {
          id: created.id,
          name: created.name,
          type: listType,
          created_at: created.created_at,
          unreadCount: 0,
          ...(created.encryptionMode ? { encryptionMode: created.encryptionMode } : {}),
        };
        setRooms((prev) => (prev.some((r) => r.id === created.id) ? prev : [createdRow, ...prev]));
        setSelectedId(created.id);
      }
      setNotice(`Room created: ${created?.name || created?.id || "ok"}`);
    } catch (e: unknown) {
      if ((e as { code?: string })?.code === "feature_disabled") {
        setError(
          "Confidential rooms are not enabled for this project. Create the room without the confidential option, or ask an admin to enable it.",
        );
      } else {
        setError(messageFromUnknown(e, "Create failed"));
      }
    } finally {
      setCreating(false);
    }
  };

  const createDecisionRoom = async () => {
    const patchToken = adminJwt.trim();
    if (!patchToken) {
      setError("Decision Rooms pack requires an admin JWT.");
      return;
    }
    const name = newName.trim() || "Decision Room";
    setCreatingDecisionRoom(true);
    setError(null);
    try {
      const result = await provisionDecisionRoomPack(patchToken, name);
      setNewName("");
      setNotice(
        `Decision Room created (${result.templatesCreated} templates seeded). Open ${result.room.id}`,
      );
      setSelectedId(result.room.id);
      await loadRooms();
    } catch (e: unknown) {
      setError(messageFromUnknown(e, "Decision Room creation failed"));
    } finally {
      setCreatingDecisionRoom(false);
    }
  };

  const createEnterpriseAgentRoom = async () => {
    const patchToken = adminJwt.trim();
    if (!patchToken) {
      setError("Enterprise Agent Room requires an admin JWT.");
      return;
    }
    const name = newName.trim() || "Enterprise Agent Room";
    setCreatingEnterpriseRoom(true);
    setError(null);
    try {
      const result = await provisionEnterpriseAgentRoom(patchToken, name);
      setNewName("");
      setNotice(`Enterprise Agent Room created: ${result.room.id}`);
      setSelectedId(result.room.id);
      await loadRooms();
    } catch (e: unknown) {
      setError(messageFromUnknown(e, "Enterprise room creation failed"));
    } finally {
      setCreatingEnterpriseRoom(false);
    }
  };

  const saveRoom = async () => {
    if (!selectedId || !editName.trim()) return;
    const patchToken = adminJwt.trim();
    if (!patchToken) {
      setError("Renaming a room needs an admin JWT (from Quickstart or Projects → Session).");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await fetchWorkerJson<{ ok?: boolean }>(
        `${WORKER_URL}/rooms/${encodeURIComponent(selectedId)}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${patchToken}`,
          },
          body: JSON.stringify({ name: editName.trim() }),
        },
      );
      setNotice("Room updated.");
      await loadRooms();
    } catch (e: unknown) {
      setError(messageFromUnknown(e, "Update failed"));
    } finally {
      setSaving(false);
    }
  };

  const deleteRoomConfirmed = async () => {
    if (!token || !selectedId) return;
    setError(null);
    try {
      await client.deleteRoom(selectedId);
      setNotice("Room deleted.");
      setSelectedId(null);
      setEditName("");
      await loadRooms();
    } catch (e: unknown) {
      setError(messageFromUnknown(e, "Delete failed"));
    }
  };

  const removeMemberConfirmed = async (userId: string) => {
    if (!token || !selectedId || !adminJwt.trim()) return;
    setMemberBusy(true);
    setError(null);
    try {
      const c = new FluxyChatClient({
        baseUrl: WORKER_URL,
        userId: "dashboard",
        token: adminJwt.trim(),
      });
      await c.removeRoomMember(selectedId, userId);
      setNotice("Member removed.");
      setMemberListKey((k) => k + 1);
    } catch (e: unknown) {
      setError(messageFromUnknown(e, "Remove member failed"));
    } finally {
      setMemberBusy(false);
      setMemberToRemove(null);
    }
  };

  const addMember = async () => {
    if (!token || !selectedId || !memberUserId.trim()) return;
    if (!adminJwt.trim()) {
      setError("Adding members requires admin JWT (owner/admin role).");
      return;
    }
    setMemberBusy(true);
    setError(null);
    try {
      const c = new FluxyChatClient({
        baseUrl: WORKER_URL,
        userId: "dashboard",
        token: adminJwt.trim(),
      });
      await c.addRoomMember(selectedId, memberUserId.trim(), "member");
      setMemberUserId("");
      setNotice("Member added.");
      setMemberListKey((k) => k + 1);
    } catch (e: unknown) {
      setError(messageFromUnknown(e, "Add member failed"));
    } finally {
      setMemberBusy(false);
    }
  };

  const selected = rooms.find((r) => r.id === selectedId);
  const roomsEmpty = roomsListEmptyCopy(Boolean(token));

  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state initialised or synced from an external source after mount
    if (selected) setEditName(selected.name || "");
  }, [selected?.id, selected?.name]);

  return (
    <ConsoleShell>
      <ConsolePageHeader
        description={
          <>
            Create, rename, and delete rooms. Members need an admin JWT. Project:{" "}
            <code>{activeProject?.name || "none"}</code>
          </>
        }
      />
      {error ? <Banner variant="error">Error: {error}</Banner> : null}
      {notice ? <Banner variant="success">{notice}</Banner> : null}
      {seedPromptFingerprint ? (
        <Banner variant="warn">
          <p>
            In this version the seed stays on this device. Losing it means losing access to
            confidential rooms.
          </p>
          <p className="mt-1">
            Your fingerprint: <code className="break-all">{seedPromptFingerprint}</code>
          </p>
          <div className="mt-2 flex gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                void navigator.clipboard?.writeText(seedPromptFingerprint);
                setNotice("Fingerprint copied.");
              }}
            >
              Copy fingerprint
            </Button>
            <Button size="sm" variant="outline" onClick={dismissSeedPrompt}>
              Got it
            </Button>
          </div>
        </Banner>
      ) : null}

      <AssistantRoomPanel
        memberJwt={memberJwt}
        adminJwt={adminJwt}
        projectId={activeProject?.id ?? ""}
        client={chatClient}
      />

      <Section title="Session">
        <Button onClick={() => void loadRooms()} disabled={loading || !token}>
          {loading ? "Loading…" : "Load rooms"}
        </Button>
      </Section>

      <div id="create-room-form">
        <Section
          title="Create a room"
          description="Pick a name and a type. Public rooms anyone with the link can join; group rooms are invitation-only."
        >
        <div className="grid gap-3 sm:grid-cols-[minmax(12rem,1fr)_minmax(10rem,auto)_auto] sm:items-end">
          <div>
            <label htmlFor="new-room-name" className="mb-1 block text-xs font-medium text-muted-foreground">
              Display name
            </label>
            <Input
              id="new-room-name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. support"
            />
          </div>
          <RoomTypeSelect value={newType} onChange={setNewType} disabled={creating || !token} className="gap-1" />
          <Button
            variant="primary"
            onClick={createRoom}
            disabled={creating || !newName.trim() || !token}
          >
            {creating ? "Creating…" : "Create"}
          </Button>
          <Button
            variant="outline"
            onClick={() => void createDecisionRoom()}
            disabled={creatingDecisionRoom || !adminJwt.trim()}
            title="Quorum, debate, counterfactual replay, and Truth Market preset"
          >
            {creatingDecisionRoom ? "Creating…" : "Create Decision Room"}
          </Button>
          <Button
            variant="outline"
            onClick={() => void createEnterpriseAgentRoom()}
            disabled={creatingEnterpriseRoom || !adminJwt.trim()}
            title="Multi-agent room with audit trail and cross-org flows"
          >
            {creatingEnterpriseRoom ? "Creating…" : "Enterprise Agent Room"}
          </Button>
        </div>
        <label className="mt-3 flex items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            checked={newConfidential}
            onChange={(e) => setNewConfidential(e.target.checked)}
            disabled={creating || !token}
            data-testid="confidential-room-toggle"
          />
          <Lock className="size-4" aria-hidden />
          Confidential (end-to-end encrypted)
        </label>
        {newConfidential ? (
          <p className="mt-1 text-xs text-muted-foreground">
            Messages are encrypted on this device before they are sent. Only people you trust
            with a verified fingerprint should join.
          </p>
        ) : null}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            id="import-transcript-file"
            aria-label="Import ChatGPT/Claude JSON"
            type="file"
            accept="application/json,.json"
            className="sr-only"
            disabled={importingTranscript || !token}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              void importTranscriptFile(file);
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={importingTranscript || !token}
            onClick={() => document.getElementById("import-transcript-file")?.click()}
          >
            <FileJson className="size-3.5" aria-hidden />
            {importingTranscript ? "Importing…" : "Import ChatGPT/Claude JSON"}
          </Button>
          <span className="text-xs text-muted-foreground">
            Choose an export you already downloaded.
          </span>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          <strong>Decision Room</strong> seeds templates and links{" "}
          <Link href="/agents/debate" className="text-primary underline">debate</Link> +{" "}
          <Link href="/truth-market" className="text-primary underline">Truth Market</Link>.{" "}
          <strong>Enterprise Agent Room</strong> bundles multi-agent RBAC,{" "}
          <Link href="/soc2/audit-chain" className="text-primary underline">audit chain</Link>, and{" "}
          <Link href="/agents/cross-org" className="text-primary underline">cross-org</Link> flows.
        </p>
        </Section>
      </div>

      <section className="mt-4 grid min-w-0 gap-4 lg:grid-cols-[minmax(0,280px)_minmax(0,1fr)] lg:items-start">
        <div className="rounded-xl bg-white/90 p-4 shadow-[var(--shadow-2)] backdrop-blur-sm">
          <h2 className="font-heading mb-2 text-lg font-semibold text-foreground">Your rooms</h2>
          {rooms.length === 0 ? (
            <div className="rounded-md border border-dashed border-border bg-muted/30 p-3">
              <p className="text-sm font-medium text-foreground">{roomsEmpty.title}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {roomsEmpty.description}
              </p>
              {token ? (
              <Button
                size="sm"
                variant="outline"
                className="mt-2"
                onClick={() => {
                  document
                    .getElementById("create-room-form")
                    ?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
              >
                Create a room
              </Button>
              ) : null}
            </div>
          ) : folders.length === 0 ? (
            <div className="flex flex-col gap-1.5">{rooms.map(renderRoomButton)}</div>
          ) : (
            <div className="flex flex-col gap-3">
              {folders.map((folder) => {
                const folderRooms = rooms.filter((r) => folder.roomIds.includes(r.id));
                return (
                  <div key={folder.id} data-testid={`room-folder-${folder.id}`}>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        {folder.name}
                      </span>
                      <button
                        type="button"
                        className="text-muted-foreground hover:text-destructive"
                        aria-label={`Delete folder ${folder.name}`}
                        disabled={folderBusy}
                        onClick={() => void removeFolder(folder.id)}
                      >
                        ×
                      </button>
                    </div>
                    {folderRooms.length === 0 ? (
                      <p className="text-xs text-muted-foreground">Empty</p>
                    ) : (
                      <div className="flex flex-col gap-1.5">
                        {folderRooms.map(renderRoomButton)}
                      </div>
                    )}
                  </div>
                );
              })}
              {rooms.some((r) => !folders.some((f) => f.roomIds.includes(r.id))) ? (
                <div>
                  <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    No folder
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {rooms
                      .filter((r) => !folders.some((f) => f.roomIds.includes(r.id)))
                      .map(renderRoomButton)}
                  </div>
                </div>
              ) : null}
            </div>
          )}
          {rooms.length > 0 ? (
            <div className="mt-3 flex gap-1.5">
              <Input
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="New folder"
                data-testid="new-folder-input"
              />
              <Button
                size="sm"
                variant="outline"
                disabled={folderBusy || !newFolderName.trim()}
                onClick={() => void createFolder()}
              >
                Add folder
              </Button>
            </div>
          ) : null}
        </div>

        <div className="min-w-0 overflow-hidden rounded-xl bg-white/90 p-4 shadow-[var(--shadow-2)] backdrop-blur-sm">
          {!selectedId ? (
            <p className="text-muted-foreground">Select a room.</p>
          ) : (
            <>
              <h2 className="font-heading mb-3 text-lg font-semibold text-foreground">
                Edit room
                {selected?.encryptionMode === "confidential" ? (
                  <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 align-middle text-[10px] font-semibold text-foreground">
                    <Lock className="size-3" aria-hidden />
                    Confidential
                  </span>
                ) : null}
              </h2>
              <div className="mb-3 flex flex-wrap gap-2">
                <Input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="Name"
                  style={{ flex: "1 1 200px" }}
                />
                <Button onClick={saveRoom} disabled={saving || !editName.trim()}>
                  {saving ? "Saving…" : "Save name"}
                </Button>
                <Button
                  onClick={() => setDeleteRoomOpen(true)}
                  disabled={!adminJwt.trim()}
                  variant="destructive"
                  size="sm"
                >
                  Delete room
                </Button>
              </div>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted-foreground">Folder</span>
                <select
                  className="rounded border border-border bg-background px-1.5 py-1 text-xs"
                  value={folderSelection}
                  onChange={(e) => setFolderSelection(e.target.value)}
                  data-testid="room-folder-select"
                >
                  <option value="">(no folder)</option>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={folderBusy}
                  onClick={() => void assignFolder(folderSelection)}
                >
                  Move to folder
                </Button>
              </div>
              {!adminJwt.trim() ? (
                <p className="mb-2 text-xs text-amber-500">
                  Delete / manage members requires admin JWT in Projects.
                </p>
              ) : null}

              <div className="mb-4 flex gap-1 rounded-lg border border-border p-1">
                {(["chat", "members", "advanced"] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setRoomTab(tab)}
                    className={[
                      "flex-1 rounded-md px-2 py-1.5 text-xs font-medium capitalize",
                      roomTab === tab ? "bg-primary/10 text-[var(--brand-hover)]" : "text-muted-foreground hover:bg-muted/50",
                    ].join(" ")}
                  >
                    {tab}
                  </button>
                ))}
              </div>

              {roomTab === "members" ? (
                <>
              <h3 className="mb-2 mt-2 text-sm font-semibold">Members</h3>
              <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
                <Input
                  value={memberUserId}
                  onChange={(e) => setMemberUserId(e.target.value)}
                  placeholder="userId to add"
                />
                <Button onClick={addMember} disabled={memberBusy || !memberUserId.trim()}>
                  Add
                </Button>
              </div>
              <MemberList
                key={`${selectedId}-${memberListKey}`}
                roomId={selectedId}
                adminJwt={adminJwt.trim()}
                onRemove={(uid) => setMemberToRemove(uid)}
                memberBusy={memberBusy}
              />
                </>
              ) : null}

              {roomTab === "chat" ? (
                <>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="h-8 text-xs"
                  onClick={() => {
                    const url = `${window.location.origin}/agents?room=${encodeURIComponent(selectedId)}&replay=1&replayLimit=100`;
                    void navigator.clipboard?.writeText(url);
                    setNotice("Replay deep link copied.");
                  }}
                >
                  Copy replay link
                </Button>
                {selected?.type === "public" ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={async () => {
                      const token = memberJwt.trim() || adminJwt.trim();
                      if (!token) {
                        setNotice("Sign in to mint a share token.");
                        return;
                      }
                      try {
                        const meta = await fetchWorkerJson<{
                          path: string;
                          shareToken?: string;
                        }>(`${WORKER_URL}/rooms/${encodeURIComponent(selectedId)}/share`, {
                          headers: { Authorization: `Bearer ${token}` },
                        });
                        const url = `${window.location.origin}${meta.path}`;
                        void navigator.clipboard?.writeText(url);
                        setNotice(
                          "Public share link copied (unguessable token). Add ?pk=pk_… only if guest join requires a publishable key. Never put fc_ in the URL.",
                        );
                      } catch {
                        setError("Could not mint a share link for this public room.");
                      }
                    }}
                  >
                    Copy public share link
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  className="h-8 text-xs"
                  disabled={!adminClient.isAuthenticated()}
                  title={!adminJwt.trim() ? "Admin JWT required (owner/admin/moderator role)" : undefined}
                  onClick={async () => {
                    try {
                      const pack = await adminClient.getRoomComplianceExport(selectedId);
                      const blob = new Blob([JSON.stringify(pack, null, 2)], {
                        type: "application/json",
                      });
                      const a = document.createElement("a");
                      a.href = URL.createObjectURL(blob);
                      a.download = `fluxy-compliance-${selectedId}.json`;
                      a.click();
                      setNotice("Compliance pack downloaded.");
                    } catch (e: unknown) {
                      setError(messageFromUnknown(e, "Export failed"));
                    }
                  }}
                >
                  Compliance export
                </Button>
              </div>

              {listClient.isAuthenticated() ? (
                <div className="mt-6 space-y-4">
                  <RoomHealthCard client={listClient} roomId={selectedId} />
                  <RoomScheduledCompose client={listClient} roomId={selectedId} />
                </div>
              ) : null}

              {chatClient?.isAuthenticated() ? (
                <div className="mt-6 min-w-0">
                  <h3 className="mb-2 text-sm font-semibold">Live chat</h3>
                  <div className="flex min-h-[24rem] min-w-0 flex-col overflow-hidden rounded-lg border border-border p-2 sm:p-3">
                    <FluxyChat
                      roomId={selectedId}
                      client={chatClient}
                      scrollToMessageId={messageIdFromQuery}
                      variant="minimal"
                      className="min-h-0 min-w-0"
                    />
                  </div>
                </div>
              ) : null}
                </>
              ) : null}

              {roomTab === "advanced" ? (
                memberToken ? (
                  <RoomAdvancedPanels
                    roomId={selectedId}
                    memberJwt={memberToken}
                    memberUserId={fluxyMemberUserId || undefined}
                    adminJwt={adminJwt.trim() || undefined}
                  />
                ) : (
                  <p className="mt-4 text-xs text-muted-foreground">
                    Add a member JWT in Quickstart to configure advanced room modules.
                  </p>
                )
              ) : null}
            </>
          )}
        </div>
      </section>
      <ConfirmDialog
        open={deleteRoomOpen}
        onOpenChange={setDeleteRoomOpen}
        title="Delete this room?"
        description="All messages in this room will be deleted. This cannot be undone."
        confirmLabel="Delete room"
        variant="destructive"
        onConfirm={() => void deleteRoomConfirmed()}
      />
      <ConfirmDialog
        open={memberToRemove !== null}
        onOpenChange={(open) => {
          if (!open) setMemberToRemove(null);
        }}
        title="Remove member?"
        description={
          memberToRemove
            ? `Remove ${memberToRemove} from this room?`
            : undefined
        }
        confirmLabel="Remove"
        variant="destructive"
        onConfirm={() => {
          if (memberToRemove) void removeMemberConfirmed(memberToRemove);
        }}
      />
    </ConsoleShell>
  );
}

function MemberList({
  roomId,
  adminJwt,
  onRemove,
  memberBusy,
}: {
  roomId: string;
  adminJwt: string;
  onRemove: (userId: string) => void;
  memberBusy: boolean;
}) {
  const [members, setMembers] = useState<{ userId: string; role: string }[]>([]);
  const [loading, setLoading] = useState(false);

  const adminClient = useMemo(
    () =>
      new FluxyChatClient({
        baseUrl: WORKER_URL,
        userId: "dashboard",
        token: adminJwt,
      }),
    [adminJwt],
  );

  const load = useCallback(async () => {
    if (!adminJwt) return;
    setLoading(true);
    try {
      const list = await adminClient.fetchRoomMembers(roomId);
      setMembers(list);
    } catch {
      setMembers([]);
    } finally {
      setLoading(false);
    }
  }, [adminClient, adminJwt, roomId]);

  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loader sets loading/error synchronously; data itself arrives from async callbacks
    void load();
  }, [load]);

  if (!adminJwt) {
    return (
      <p className="text-xs text-muted-foreground">
        Set admin JWT to load members.
      </p>
    );
  }
  if (loading) return <p className="text-sm text-muted-foreground">Loading members…</p>;
  if (members.length === 0) {
    return (
      <div className="rounded-md border border-dashed border-border bg-muted/30 p-3">
        <p className="text-sm font-medium text-foreground">No members yet</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Add people by their userId above. They can also join public rooms via an invite link.
        </p>
      </div>
    );
  }

  return (
    <ul className="list-none p-0 m-0">
      {members.map((m) => (
        <li
          key={m.userId}
          className="flex items-center justify-between border-b border-border py-1.5 text-sm"
        >
          <span>
            <code>{m.userId}</code> · {m.role}
          </span>
          <button
            type="button"
            disabled={memberBusy}
            onClick={() => onRemove(m.userId)}
            className="rounded border border-red-200 bg-red-50 px-2 py-0.5 text-xs text-red-800 disabled:cursor-not-allowed"
          >
            Remove
          </button>
        </li>
      ))}
    </ul>
  );
}

