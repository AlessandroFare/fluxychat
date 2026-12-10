import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { dispatchProjectBlocklistsRoutes } from "./project-blocklists-http.js";
import { isUserProjectBlocklisted } from "../lib/project-blocklists.js";

vi.mock("../lib/admin-route-context.js", () => ({
  resolveAdminContext: async (request) => ({
    env: globalThis.__pblEnv,
    projectId: (request.headers.get("Authorization") || "").replace("Bearer ", "") || "proj_own",
    userId: "admin_1",
    json: (body, _h, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      }),
  }),
}));

function makeEnv() {
  const store = [];
  return {
    // Public example.com hosts pass the SSRF guard; private ones still block.
    REQUIRE_SSRF_HOST_ALLOWLIST: "false",
    DB: {
      prepare: (sql) => ({
        bind: (...params) => ({
          first: async () => {
            if (sql.includes("WHERE id = ?")) {
              return store.find((r) => r.id === params[0] && r.project_id === params[1]) || null;
            }
            if (sql.includes("AND name = ?")) {
              return store.find((r) => r.project_id === params[0] && r.name === params[1]) || null;
            }
            return null;
          },
          all: async () => {
            if (sql.includes("is_active = 1")) {
              return {
                results: store.filter((r) => r.project_id === params[0] && r.is_active === 1),
              };
            }
            return { results: store.filter((r) => r.project_id === params[0]) };
          },
          run: async () => {
            const norm = sql.replace(/\s+/g, " ").trim();
            if (norm.startsWith("INSERT INTO project_blocklists")) {
              store.push({
                id: params[0],
                project_id: params[1],
                name: params[2],
                entries_json: params[3],
                is_active: params[4],
                created_by: params[5],
                created_at: params[6],
                updated_at: params[7],
                source_url: params[8] ?? null,
                last_fetched_at: params[9] ?? null,
                last_fetch_error: params[10] ?? null,
              });
              return { meta: { changes: 1 } };
            }
            if (norm.startsWith("UPDATE project_blocklists SET name")) {
              const row = store.find((r) => r.id === params[7] && r.project_id === params[8]);
              if (!row) return { meta: { changes: 0 } };
              row.name = params[0];
              row.entries_json = params[1];
              row.is_active = params[2];
              row.source_url = params[3];
              row.last_fetched_at = params[4];
              row.last_fetch_error = params[5];
              row.updated_at = params[6];
              return { meta: { changes: 1 } };
            }
            if (norm.startsWith("UPDATE project_blocklists SET entries_json") && norm.includes("last_fetched_at")) {
              const row = store.find((r) => r.id === params[3] && r.project_id === params[4]);
              if (!row) return { meta: { changes: 0 } };
              row.entries_json = params[0];
              row.last_fetched_at = params[1];
              row.last_fetch_error = null;
              row.updated_at = params[2];
              return { meta: { changes: 1 } };
            }
            if (norm.startsWith("UPDATE project_blocklists SET entries_json")) {
              const row = store.find((r) => r.id === params[2] && r.project_id === params[3]);
              if (!row) return { meta: { changes: 0 } };
              row.entries_json = params[0];
              row.updated_at = params[1];
              return { meta: { changes: 1 } };
            }
            if (norm.startsWith("UPDATE project_blocklists SET last_fetched_at")) {
              const row = store.find((r) => r.id === params[3] && r.project_id === params[4]);
              if (!row) return { meta: { changes: 0 } };
              row.last_fetched_at = params[0];
              row.last_fetch_error = params[1];
              row.updated_at = params[2];
              return { meta: { changes: 1 } };
            }
            if (norm.startsWith("DELETE FROM project_blocklists")) {
              const idx = store.findIndex((r) => r.id === params[0] && r.project_id === params[1]);
              if (idx < 0) return { meta: { changes: 0 } };
              store.splice(idx, 1);
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          },
        }),
      }),
    },
    _store: store,
  };
}

const deps = { json: () => null };

async function call(path, { method = "GET", project = "proj_a", body } = {}) {
  const req = new Request(`https://worker.example${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${project}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const res = await dispatchProjectBlocklistsRoutes(req, new URL(`https://worker.example${path}`), deps);
  return { status: res.status, json: await res.json() };
}

describe("project blocklists routes", () => {
  beforeEach(() => {
    globalThis.__pblEnv = makeEnv();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("CRUD: create dedupes, list, update, delete", async () => {
    const created = await call("/admin/project-blocklists", {
      method: "POST",
      body: { name: "Spam ring", entries: ["u1", "u2", "u1"] },
    });
    expect(created.status).toBe(201);
    expect(created.json.blocklist.entries).toEqual(["u1", "u2"]);
    expect(created.json.blocklist.isActive).toBe(true);
    const id = created.json.blocklist.id;

    const list = await call("/admin/project-blocklists");
    expect(list.json.blocklists).toHaveLength(1);
    expect(list.json.blocklists[0].entryCount).toBe(2);

    const updated = await call(`/admin/project-blocklists/${id}`, {
      method: "PUT",
      body: { entries: ["u3"], isActive: false },
    });
    expect(updated.status).toBe(200);
    expect(updated.json.blocklist.entries).toEqual(["u3"]);
    expect(updated.json.blocklist.isActive).toBe(false);

    const deleted = await call(`/admin/project-blocklists/${id}`, { method: "DELETE" });
    expect(deleted.status).toBe(200);
    const after = await call("/admin/project-blocklists");
    expect(after.json.blocklists).toHaveLength(0);
  });

  it("validation: bad user id, too many entries, missing name, duplicate name", async () => {
    const bad = await call("/admin/project-blocklists", {
      method: "POST",
      body: { name: "X", entries: ["bad id!"] },
    });
    expect(bad.status).toBe(400);
    expect(bad.json.error).toContain("invalid_user_id");

    const many = await call("/admin/project-blocklists", {
      method: "POST",
      body: { name: "X", entries: Array.from({ length: 5001 }, (_, i) => `u${i}`) },
    });
    expect(many.status).toBe(400);
    expect(many.json.error).toContain("blocklist_too_many_entries");

    const noName = await call("/admin/project-blocklists", {
      method: "POST",
      body: { entries: [] },
    });
    expect(noName.status).toBe(400);

    await call("/admin/project-blocklists", {
      method: "POST",
      body: { name: "Dup", entries: [] },
    });
    const dup = await call("/admin/project-blocklists", {
      method: "POST",
      body: { name: "Dup", entries: [] },
    });
    expect(dup.status).toBe(409);
  });

  it("export/import roundtrip across projects, import idempotent by name", async () => {
    const created = await call("/admin/project-blocklists", {
      method: "POST",
      body: { name: "Shared", entries: ["u9", "u10"] },
    });
    const id = created.json.blocklist.id;

    const exported = await call(`/admin/project-blocklists/${id}/export`);
    expect(exported.status).toBe(200);
    expect(exported.json.format).toBe("fluxychat-blocklist/v1");
    expect(exported.json.entries).toEqual(["u9", "u10"]);
    expect(typeof exported.json.exportedAt).toBe("string");

    const imported = await call("/admin/project-blocklists/import", {
      method: "POST",
      project: "proj_b",
      body: exported.json,
    });
    expect(imported.status).toBe(201);
    expect(imported.json.created).toBe(true);
    expect(imported.json.blocklist.entries).toEqual(["u9", "u10"]);

    const reimported = await call("/admin/project-blocklists/import", {
      method: "POST",
      project: "proj_b",
      body: { ...exported.json, entries: ["u11"] },
    });
    expect(reimported.status).toBe(200);
    expect(reimported.json.created).toBe(false);
    expect(reimported.json.blocklist.entries).toEqual(["u11"]);
    const listB = await call("/admin/project-blocklists", { project: "proj_b" });
    expect(listB.json.blocklists).toHaveLength(1);

    const badFormat = await call("/admin/project-blocklists/import", {
      method: "POST",
      body: { format: "other/v1", name: "Z", entries: [] },
    });
    expect(badFormat.status).toBe(400);
    expect(badFormat.json.error).toContain("unsupported_blocklist_format");
  });

  it("cross-project access is 404", async () => {
    const created = await call("/admin/project-blocklists", {
      method: "POST",
      body: { name: "Mine", entries: ["u1"] },
    });
    const id = created.json.blocklist.id;

    expect((await call(`/admin/project-blocklists/${id}/export`, { project: "proj_b" })).status).toBe(404);
    expect(
      (await call(`/admin/project-blocklists/${id}`, { method: "PUT", project: "proj_b", body: { entries: [] } })).status,
    ).toBe(404);
    expect(
      (await call(`/admin/project-blocklists/${id}`, { method: "DELETE", project: "proj_b" })).status,
    ).toBe(404);
  });

  it("enforcement predicate: active list blocks listed user only", async () => {
    const env = globalThis.__pblEnv;
    const created = await call("/admin/project-blocklists", {
      method: "POST",
      body: { name: "Active", entries: ["u1"] },
    });
    const id = created.json.blocklist.id;

    await call("/admin/project-blocklists", {
      method: "POST",
      body: { name: "Empty", entries: [] },
    });

    expect(await isUserProjectBlocklisted(env, "proj_a", "u1")).toBe(true);
    expect(await isUserProjectBlocklisted(env, "proj_a", "u_other")).toBe(false);
    expect(await isUserProjectBlocklisted(env, "proj_b", "u1")).toBe(false);

    await call(`/admin/project-blocklists/${id}`, {
      method: "PUT",
      body: { isActive: false },
    });
    expect(await isUserProjectBlocklisted(env, "proj_a", "u1")).toBe(false);
  });

  it("source URL: create fetches immediately and replaces manual entries (JSON)", async () => {
    const fetchStub = vi.fn(async () =>
      new Response(
        JSON.stringify({ format: "fluxychat-blocklist/v1", name: "Remote", entries: ["u1", "u2", "u1"] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchStub);

    const created = await call("/admin/project-blocklists", {
      method: "POST",
      body: { name: "Sub", entries: ["manual"], sourceUrl: "https://example.com/list.json" },
    });
    expect(created.status).toBe(201);
    expect(created.json.blocklist.entries).toEqual(["u1", "u2"]);
    expect(created.json.blocklist.sourceUrl).toBe("https://example.com/list.json");
    expect(typeof created.json.blocklist.lastFetchedAt).toBe("string");
    expect(created.json.blocklist.lastFetchError).toBe(null);
    expect(created.json.sourceFetch).toEqual({ attempted: true, ok: true, error: null });
    expect(fetchStub).toHaveBeenCalledTimes(1);
  });

  it("source URL: failed fetch keeps entries, refresh endpoint replaces on text success", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 503 })));

    const created = await call("/admin/project-blocklists", {
      method: "POST",
      body: { name: "Sub2", entries: ["manual"], sourceUrl: "https://example.com/list.txt" },
    });
    expect(created.status).toBe(201);
    expect(created.json.blocklist.entries).toEqual(["manual"]);
    expect(created.json.blocklist.lastFetchError).toContain("source_http_503");
    expect(created.json.sourceFetch.ok).toBe(false);
    const id = created.json.blocklist.id;

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("u9\nu10\n# comment\n\n", { status: 200 })),
    );
    const refreshed = await call(`/admin/project-blocklists/${id}/refresh`, { method: "POST" });
    expect(refreshed.status).toBe(200);
    expect(refreshed.json.blocklist.entries).toEqual(["u9", "u10"]);
    expect(refreshed.json.blocklist.lastFetchError).toBe(null);
    expect(refreshed.json.sourceFetch.ok).toBe(true);

    const manual = await call("/admin/project-blocklists", {
      method: "POST",
      body: { name: "Plain", entries: ["u1"] },
    });
    const noSource = await call(`/admin/project-blocklists/${manual.json.blocklist.id}/refresh`, { method: "POST" });
    expect(noSource.status).toBe(400);
    expect(noSource.json.error).toBe("blocklist_no_source_url");

    expect(
      (await call(`/admin/project-blocklists/${id}/refresh`, { method: "POST", project: "proj_b" })).status,
    ).toBe(404);
  });

  it("source URL: http and private targets are rejected before any fetch", async () => {
    const fetchStub = vi.fn(async () => new Response("x", { status: 200 }));
    vi.stubGlobal("fetch", fetchStub);

    const http = await call("/admin/project-blocklists", {
      method: "POST",
      body: { name: "Http", sourceUrl: "http://example.com/list.txt" },
    });
    expect(http.status).toBe(400);
    expect(http.json.error).toBe("source_url_https_required");

    const metadata = await call("/admin/project-blocklists", {
      method: "POST",
      body: { name: "Meta", sourceUrl: "https://169.254.169.254/latest/meta-data" },
    });
    expect(metadata.status).toBe(400);
    expect(metadata.json.error).toBe("source_url_ssrf_blocked");

    const loopback = await call("/admin/project-blocklists", {
      method: "POST",
      body: { name: "Loop", sourceUrl: "https://127.0.0.1/list.txt" },
    });
    expect(loopback.status).toBe(400);
    expect(loopback.json.error).toBe("source_url_ssrf_blocked");

    expect(fetchStub).not.toHaveBeenCalled();
  });

  it("source URL: redirect to a private target keeps previous entries and records the error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ format: "fluxychat-blocklist/v1", name: "R", entries: ["u1"] }), { status: 200 }),
      ),
    );
    const created = await call("/admin/project-blocklists", {
      method: "POST",
      body: { name: "Redir", sourceUrl: "https://example.com/list.json" },
    });
    const id = created.json.blocklist.id;
    expect(created.json.blocklist.entries).toEqual(["u1"]);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(null, { status: 302, headers: { location: "http://127.0.0.1/secret" } }),
      ),
    );
    const updated = await call(`/admin/project-blocklists/${id}`, {
      method: "PUT",
      body: { sourceUrl: "https://example.com/redirect.json" },
    });
    expect(updated.status).toBe(200);
    expect(updated.json.blocklist.entries).toEqual(["u1"]);
    expect(updated.json.blocklist.sourceUrl).toBe("https://example.com/redirect.json");
    expect(updated.json.blocklist.lastFetchError).toContain("ssrf_blocked");
    expect(updated.json.sourceFetch.ok).toBe(false);
    expect(updated.json.sourceFetch.error).toContain("ssrf_blocked");
  });
});
