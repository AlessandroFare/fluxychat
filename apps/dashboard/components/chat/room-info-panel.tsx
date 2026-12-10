"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Copy, Info, Loader2, Lock, Pin, Shield, Users, X } from "lucide-react";
import {
  ConfidentialRoomClient,
  FluxyChatClient,
  exportSeedBackupCode,
  loadOrCreateConfidentialSeed,
} from "@fluxy-chat/sdk";
import { Badge } from "~/components/ui/badge";
import { formatDateTime } from "@/lib/format-datetime";
import { messageFromUnknown } from "@/lib/error-message";
import { readJwtSub } from "@/lib/jwt-claims";
import { fetchRoomInfoPanel, type RoomInfoPanelData } from "@/lib/room-info-client";
import { getPublicWorkerUrl } from "@/lib/worker-url-client";
import { RoomBookmarksSection } from "~/components/chat/room-bookmarks-section";
import { cn } from "@/lib/utils";

interface RoomInfoPanelProps {
  roomId: string;
  token: string;
  open: boolean;
  onClose: () => void;
  onJumpToMessage?: (messageId: number) => void;
  className?: string;
}

export function RoomInfoPanel({
  roomId,
  token,
  open,
  onClose,
  onJumpToMessage,
  className,
}: RoomInfoPanelProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<RoomInfoPanelData | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupCode, setBackupCode] = useState<string | null>(null);
  const [pairingBusy, setPairingBusy] = useState(false);
  const [pairingPayload, setPairingPayload] = useState<string | null>(null);
  const [confidentialNotice, setConfidentialNotice] = useState<string | null>(null);
  const [confidentialError, setConfidentialError] = useState<string | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset per-room confidential assistance when the room changes
    setBackupCode(null);
    setPairingPayload(null);
    setConfidentialNotice(null);
    setConfidentialError(null);
  }, [roomId]);

  const load = useCallback(async () => {
    if (!token.trim() || !roomId.trim()) return;
    setLoading(true);
    setError(null);
    try {
      setData(await fetchRoomInfoPanel(token, roomId));
    } catch (err) {
      setError(messageFromUnknown(err, "Failed to load room info"));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [roomId, token]);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loader sets loading/error synchronously; data itself arrives from async callbacks
    void load();
  }, [open, load]);

  const copyText = async (text: string, okMessage: string) => {
    if (!navigator.clipboard?.writeText) throw new Error("Clipboard is not available here.");
    await navigator.clipboard.writeText(text);
    setConfidentialNotice(okMessage);
  };

  const onCopyBackupCode = async () => {
    setBackupBusy(true);
    setConfidentialError(null);
    setConfidentialNotice(null);
    try {
      const seed = await loadOrCreateConfidentialSeed();
      const code = await exportSeedBackupCode(seed);
      setBackupCode(code);
      await copyText(code, "Backup code copied. Store it offline, not in chat.");
    } catch (err) {
      setConfidentialError(messageFromUnknown(err, "Failed to create the backup code"));
    } finally {
      setBackupBusy(false);
    }
  };

  const onAddThisDevice = async () => {
    setPairingBusy(true);
    setConfidentialError(null);
    setConfidentialNotice(null);
    try {
      const userId = readJwtSub(token) ?? "dashboard-user";
      const http = new FluxyChatClient({ baseUrl: getPublicWorkerUrl(), userId, token });
      const client = new ConfidentialRoomClient({ http, roomId });
      const payload = await client.createPairingPayload();
      const text = JSON.stringify(payload);
      setPairingPayload(text);
      await copyText(text, "Pairing payload copied. Forward it to a member already in this room.");
    } catch (err) {
      setConfidentialError(messageFromUnknown(err, "Failed to create the pairing payload"));
    } finally {
      setPairingBusy(false);
    }
  };

  if (!open) return null;

  const isConfidential =
    (data?.room.encryptionMode ?? data?.room.encryption_mode) === "confidential";

  const liveWatching =
    data?.live != null
      ? data.live.watching ?? Math.max(0, data.live.online - data.live.userCount)
      : 0;

  return (
    <aside
      className={cn(
        "absolute inset-y-0 right-0 z-40 flex w-full max-w-sm flex-col border-l border-border bg-background shadow-xl",
        className,
      )}
      aria-label="Room information"
    >
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Info className="size-4" />
          Room info
        </div>
        <button
          type="button"
          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={onClose}
          aria-label="Close room info"
        >
          <X className="size-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 text-sm">
        {loading ? (
          <p className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Loading…
          </p>
        ) : null}
        {error ? <p className="text-destructive">{error}</p> : null}
        {data?.room ? (
          <div className="space-y-4">
            <section>
              <h3 className="font-semibold">{data.room.name || data.room.id}</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                {data.room.type} · {data.messageCount} messages · created {formatDateTime(data.room.createdAt)}
              </p>
              {data.room.description ? (
                <p className="mt-2 text-xs text-foreground/80">{data.room.description}</p>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-1.5">
                {data.room.e2eEnabled ? (
                  <Badge variant="secondary" className="gap-1">
                    <Shield className="size-3" /> E2E
                  </Badge>
                ) : null}
                {isConfidential ? (
                  <Badge variant="secondary" className="gap-1">
                    <Lock className="size-3" /> Confidential
                  </Badge>
                ) : null}
                {data.live ? (
                  <Badge variant="outline">
                    {data.live.userCount} in chat
                    {liveWatching > 0 ? ` · ${liveWatching} watching` : ""}
                  </Badge>
                ) : null}
              </div>
            </section>

            <section>
              <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <Users className="size-3.5" />
                Members ({data.memberCount})
              </h4>
              <ul className="space-y-1">
                {data.members.slice(0, 20).map((m) => (
                  <li key={m.userId} className="flex items-center justify-between rounded-md bg-muted/40 px-2 py-1 text-xs">
                    <span className="truncate font-medium">{m.userId}</span>
                    <span className="text-muted-foreground">{m.role}</span>
                  </li>
                ))}
              </ul>
            </section>

            {data.retention ? (
              <section>
                <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Retention</h4>
                <p className="text-xs">
                  {data.retention.mode}
                  {data.retention.ttlSeconds ? ` · TTL ${data.retention.ttlSeconds}s` : ""}
                </p>
                <Link href="/settings/ephemeral" className="mt-1 inline-block text-xs text-brand underline underline-offset-2">
                  Retention settings
                </Link>
              </section>
            ) : null}

            {data.pins.length ? (
              <section>
                <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <Pin className="size-3.5" />
                  Pinned ({data.pins.length})
                </h4>
                <ul className="space-y-1">
                  {data.pins.map((p) => (
                    <li key={p.messageId}>
                      <button
                        type="button"
                        className="text-xs text-brand underline underline-offset-2"
                        onClick={() => onJumpToMessage?.(p.messageId)}
                      >
                        Message #{p.messageId}
                      </button>
                      <span className="ml-1 text-muted-foreground">· {formatDateTime(p.pinnedAt)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <RoomBookmarksSection roomId={roomId} token={token} />

            <details className="border-t border-border pt-3">
              <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Confidential backup
              </summary>
              <div className="mt-2 space-y-2 text-xs">
                <p className="text-muted-foreground">
                  The seed for confidential rooms stays on this device. The backup code is that
                  seed with a checksum, grouped for readability. It is not a BIP39 phrase. Anyone
                  who has the code can use your identity on a new device.
                </p>
                <p className="text-muted-foreground">
                  Losing this device and the backup code means losing access to confidential
                  rooms. The server never stores the seed or the code.
                </p>
                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={() => void onCopyBackupCode()}
                  className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 hover:bg-muted disabled:opacity-60"
                >
                  {backupBusy ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    <Copy className="size-3" />
                  )}
                  Copy backup code
                </button>
                {backupCode ? (
                  <code className="block select-all break-all rounded bg-muted/40 p-2 font-mono">
                    {backupCode}
                  </code>
                ) : null}
                {isConfidential ? (
                  <>
                    <p className="text-muted-foreground">
                      Add this device: this device registers its public keys and shows a pairing
                      payload. Forward it to a member already in this room. That member wraps the
                      current room key for this device. Until then, joining fails closed and this
                      device sees no history. This MVP pairing wraps only the current epoch.
                    </p>
                    <button
                      type="button"
                      disabled={pairingBusy}
                      onClick={() => void onAddThisDevice()}
                      className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 hover:bg-muted disabled:opacity-60"
                    >
                      {pairingBusy ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : (
                        <Copy className="size-3" />
                      )}
                      Add this device
                    </button>
                    {pairingPayload ? (
                      <code className="block select-all break-all rounded bg-muted/40 p-2 font-mono">
                        {pairingPayload}
                      </code>
                    ) : null}
                  </>
                ) : null}
                {confidentialNotice ? <p>{confidentialNotice}</p> : null}
                {confidentialError ? (
                  <p className="text-destructive">{confidentialError}</p>
                ) : null}
              </div>
            </details>

            <section className="border-t border-border pt-3 text-xs text-muted-foreground">
              <Link href={`/settings/e2e?room=${encodeURIComponent(roomId)}`} className="text-brand underline underline-offset-2">
                E2E settings
              </Link>
              {" · "}
              <Link href={`/settings/translation?room=${encodeURIComponent(roomId)}`} className="text-brand underline underline-offset-2">
                Translation
              </Link>
            </section>
          </div>
        ) : null}
      </div>
    </aside>
  );
}

export function RoomInfoToggle({
  onClick,
  className,
  inChat,
  watching,
}: {
  onClick: () => void;
  className?: string;
  inChat?: number;
  watching?: number;
}) {
  const occupancy =
    inChat != null
      ? `${inChat} in chat${watching != null && watching > 0 ? ` · ${watching} watching` : ""}`
      : "Info";
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground",
        className,
      )}
      aria-label="Open room info"
      data-testid="chat-room-info-toggle"
    >
      <Info className="size-3.5" />
      {occupancy}
    </button>
  );
}
