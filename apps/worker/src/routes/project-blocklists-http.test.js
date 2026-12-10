import { describe, it, expect, vi, beforeEach } from "vitest";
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
              });
              return { meta: { changes: 1 } };
            }
            if (norm.startsWith("UPDATE project_blocklists SET name")) {
              const row = store.find((r) => r.id === params[4] && r.project_id === params[5]);
              if (!row) return { meta: { changes: 0 } };
              row.name = params[0];
              row.entries_json = params[1];
              row.is_active = params[2];
              row.updated_at = params[3];
              return { meta: { changes: 1 } };
            }
            if (norm.startsWith("UPDATE project_blocklists SET entries_json")) {
              const row = store.find((r) => r.id === params[2] && r.project_id === params[3]);
              if (!row) return { meta: { changes: 0 } };
              row.entries_json = params[0];
              row.updated_at = params[1];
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
});
