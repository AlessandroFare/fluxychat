/**
 * REST parity guard: every endpoint the shared client calls must be served by
 * the worker, and the worker route table must keep matching the client's.
 *
 * The RN legacy client talked to `/api/rooms` endpoints that no longer exist
 * on the worker; this table makes that class of drift fail here instead of in
 * production. Paths use `:id` for dynamic segments.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const repoRoot = new URL("../../../", import.meta.url);
const read = (relative: string): string => readFileSync(new URL(relative, repoRoot), "utf8");

const clientSource = read("packages/core/src/client.ts");

interface RestContract {
  method: string;
  path: string;
  /** How the client builds the URL. */
  client: RegExp;
  workerFile: string;
  /** How the worker dispatches it. */
  worker: RegExp;
}

const CONTRACTS: RestContract[] = [
  {
    method: "GET",
    path: "/api/messages",
    client: /new URL\("\/api\/messages", this\.baseUrl\)/,
    workerFile: "apps/worker/src/routes/realtime-stats-http.js",
    worker: /url\.pathname === "\/api\/messages" && request\.method === "GET"/,
  },
  {
    method: "POST",
    path: "/messages",
    client: /new URL\("\/messages", this\.baseUrl\)/,
    workerFile: "apps/worker/src/routes/messages-http.js",
    worker: /url\.pathname === "\/messages" && request\.method === "POST"/,
  },
  {
    method: "GET",
    path: "/rooms/:id/members",
    client: /new URL\(`\/rooms\/\$\{encodeURIComponent\(trimmedRoomId\)\}\/members`, this\.baseUrl\)/,
    workerFile: "apps/worker/src/routes/rooms-mutations-http.js",
    worker: /url\.pathname\.startsWith\("\/rooms\/"\) &&\s*url\.pathname\.endsWith\("\/members"\) &&\s*request\.method === "GET"/,
  },
  {
    method: "POST",
    path: "/rooms/:id/members",
    client: /new URL\(`\/rooms\/\$\{encodeURIComponent\(roomId\)\}\/members`, this\.baseUrl\)/,
    workerFile: "apps/worker/src/routes/rooms-mutations-http.js",
    worker: /url\.pathname\.match\(\/\^\\\/rooms\\\/\[\^\/\]\+\\\/members\$\//,
  },
  {
    method: "WS",
    path: "/ws/room/:id",
    client: /`\/ws\/room\/\$\{encodeURIComponent\(roomId\)\}`/,
    workerFile: "apps/worker/src/routes/realtime-stats-http.js",
    worker: /url\.pathname\.startsWith\("\/ws\/room\/"\)/,
  },
];

describe("client/worker REST parity", () => {
  for (const contract of CONTRACTS) {
    it(`${contract.method} ${contract.path} is used by the client and served by the worker`, () => {
      expect(clientSource).toMatch(contract.client);
      expect(read(contract.workerFile)).toMatch(contract.worker);
    });
  }

  it("the core client only uses /api/rooms for the documented crdt-snapshot path", () => {
    // Known drift, kept visible: the worker does not serve /api/rooms today.
    // If the client gains another /api/rooms call (or the worker starts
    // serving it), update this test and the contract table above.
    const apiRoomPaths = [...clientSource.matchAll(/["'`](\/api\/rooms[^"'`]*)/g)].map(
      (match) => match[1],
    );
    expect(apiRoomPaths.length).toBeGreaterThan(0);
    expect(apiRoomPaths.every((path) => path.includes("/messages/crdt-snapshot"))).toBe(true);
    const workerSources = [
      "apps/worker/src/routes/realtime-stats-http.js",
      "apps/worker/src/routes/messages-http.js",
      "apps/worker/src/routes/rooms-mutations-http.js",
    ]
      .map(read)
      .join("\n");
    expect(workerSources).not.toContain("/api/rooms");
  });
});
