/**
 * BEFORE — a minimal PartyKit Server (the shape thousands of apps ran on
 * hosted *.partykit.dev before the October 2026 shutdown).
 *
 * PartyKit's hosted platform is gone, but this exact code still runs when
 * you self-deploy it to your own Cloudflare account:
 *
 *   npx partykit dev server.ts   # local
 *   npx partykit deploy          # your Cloudflare account
 *
 * Keep it if it works for you. Migrate when you want the productized room
 * (tenant JWTs, D1 history + replay, presence, agents) instead of building
 * each piece on raw sockets. See README.md in this folder.
 */
import type * as Party from "partykit/server";

export default class ChatRoom implements Party.Server {
  constructor(readonly room: Party.Room) {}

  async onStart() {
    // Load room state from per-room key-value storage.
    const count = await this.room.storage.get<number>("messageCount");
    if (typeof count !== "number") {
      await this.room.storage.put("messageCount", 0);
    }
  }

  onConnect(connection: Party.Connection) {
    connection.send(
      JSON.stringify({ type: "welcome", roomId: this.room.id }),
    );
    this.room.broadcast(
      JSON.stringify({ type: "joined", count: this.room.getConnections().length }),
    );
  }

  async onMessage(message: string, sender: Party.Connection) {
    const text = String(message).slice(0, 2000);
    const count = ((await this.room.storage.get<number>("messageCount")) ?? 0) + 1;
    await this.room.storage.put("messageCount", count);
    this.room.broadcast(
      JSON.stringify({ type: "msg", from: sender.id, text, count }),
      [sender.id],
    );
  }

  onRequest(request: Request): Response {
    const url = new URL(request.url);
    if (url.pathname.endsWith("/health")) {
      return Response.json({ ok: true, roomId: this.room.id, name: this.room.name });
    }
    return new Response(`Party ${this.room.name}/${this.room.id} — use the WebSocket client.`);
  }
}
