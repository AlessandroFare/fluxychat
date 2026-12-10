import { describe, it, expect, vi } from "vitest";
import {
  createProjectBlocklist,
  parseBlocklistSourceText,
  refreshDueProjectBlocklists,
  refreshProjectBlocklist,
  updateProjectBlocklist,
  validateBlocklistSourceUrl,
} from "./project-blocklists.js";

function makeEnv(extra = {}) {
  const store = [];
  return {
    REQUIRE_SSRF_HOST_ALLOWLIST: "false",
    ...extra,
    _store: store,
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
            const norm = sql.replace(/\s+/g, " ");
            if (norm.includes("source_url IS NOT NULL")) {
              const [cutoff, limit] = params;
              return {
                results: store
                  .filter((r) => r.source_url && (!r.last_fetched_at || r.last_fetched_at < cutoff))
                  .sort((a, b) => String(a.last_fetched_at || "").localeCompare(String(b.last_fetched_at || "")))
                  .slice(0, limit),
              };
            }
            if (norm.includes("is_active = 1")) {
              return { results: store.filter((r) => r.project_id === params[0] && r.is_active === 1) };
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
  };
}

const jsonFetch = (entries) => async () =>
  new Response(JSON.stringify({ format: "fluxychat-blocklist/v1", name: "Remote", entries }), { status: 200 });

describe("blocklist source parsing and validation", () => {
  it("parses fluxychat-blocklist/v1 JSON and dedupes", () => {
    const parsed = parseBlocklistSourceText(
      JSON.stringify({ format: "fluxychat-blocklist/v1", name: "X", entries: ["u1", "u2", "u1"] }),
    );
    expect(parsed.entries).toEqual(["u1", "u2"]);
  });

  it("parses a one-per-line text list, ignoring blanks and comments", () => {
    const parsed = parseBlocklistSourceText("u1\n\n# shared bad actors\nu2\r\n");
    expect(parsed.entries).toEqual(["u1", "u2"]);
  });

  it("rejects other formats, arrays, bad ids and empty bodies", () => {
    expect(parseBlocklistSourceText(JSON.stringify({ format: "other/v1", entries: ["u1"] })).error).toContain(
      "unsupported_blocklist_format",
    );
    expect(parseBlocklistSourceText(JSON.stringify(["u1"])).error).toContain("unsupported_blocklist_format");
    expect(parseBlocklistSourceText("bad id!\n").error).toContain("invalid_user_id");
    expect(parseBlocklistSourceText("   \n# only comments\n").error).toBe("source_empty");
    expect(parseBlocklistSourceText("{not json").error).toBe("invalid_blocklist_source_json");
  });

  it("enforces https, with loopback http only in an explicit dev env", () => {
    expect(validateBlocklistSourceUrl("http://example.com/list.txt", {})).toEqual({
      error: "source_url_https_required",
    });
    expect(validateBlocklistSourceUrl("http://localhost/list.txt", {})).toEqual({
      error: "source_url_https_required",
    });
    const devEnv = { NODE_ENV: "development", ALLOWED_SSRF_HOSTS: "localhost" };
    expect(validateBlocklistSourceUrl("http://localhost:8787/list.txt", devEnv).error).toBeUndefined();
    expect(validateBlocklistSourceUrl("http://example.com/list.txt", devEnv)).toEqual({
      error: "source_url_https_required",
    });
  });

  it("blocks private and metadata targets through the SSRF guard", () => {
    const env = { REQUIRE_SSRF_HOST_ALLOWLIST: "false" };
    expect(validateBlocklistSourceUrl("https://169.254.169.254/latest", env)).toEqual({
      error: "source_url_ssrf_blocked",
    });
    expect(validateBlocklistSourceUrl("https://10.0.0.5/list.txt", env)).toEqual({
      error: "source_url_ssrf_blocked",
    });
    expect(validateBlocklistSourceUrl("https://user:pass@example.com/list.txt", env).error).toBe(
      "source_url_credentials_not_allowed",
    );
  });
});

describe("blocklist source subscription behaviour", () => {
  it("fetch down on create keeps manual entries and records a truncated error", async () => {
    const env = makeEnv();
    const fetchImpl = vi.fn(async () => {
      throw new Error("network_down_" + "x".repeat(1000));
    });
    const result = await createProjectBlocklist(env, {
      projectId: "p1",
      name: "Sub",
      entries: ["manual"],
      sourceUrl: "https://example.com/list.txt",
      fetchImpl,
    });
    expect(result.error).toBeUndefined();
    expect(result.blocklist.entries).toEqual(["manual"]);
    expect(result.blocklist.lastFetchError).toContain("network_down_");
    expect(result.blocklist.lastFetchError.length).toBeLessThanOrEqual(512);
    expect(typeof result.blocklist.lastFetchedAt).toBe("string");
    expect(result.sourceFetch.ok).toBe(false);
  });

  it("oversized source is rejected without touching entries", async () => {
    const env = makeEnv();
    const fetchImpl = async () => ({
      ok: true,
      status: 200,
      headers: { get: (name) => (name === "content-length" ? "999999999" : null) },
      text: async () => "u1\n",
    });
    const result = await createProjectBlocklist(env, {
      projectId: "p1",
      name: "Big",
      entries: ["manual"],
      sourceUrl: "https://example.com/big.txt",
      fetchImpl,
    });
    expect(result.blocklist.entries).toEqual(["manual"]);
    expect(result.blocklist.lastFetchError).toContain("source_too_large");
  });

  it("invalid remote format on refresh leaves entries untouched", async () => {
    const env = makeEnv();
    const created = await createProjectBlocklist(env, {
      projectId: "p1",
      name: "Sub",
      entries: ["keep"],
      sourceUrl: "https://example.com/list.json",
      fetchImpl: jsonFetch(["u1"]),
    });
    const id = created.blocklist.id;
    const badFetch = async () =>
      new Response(JSON.stringify({ format: "other/v1", entries: ["evil"] }), { status: 200 });
    const refreshed = await refreshProjectBlocklist(env, { projectId: "p1", id, fetchImpl: badFetch });
    expect(refreshed.blocklist.entries).toEqual(["u1"]);
    expect(refreshed.blocklist.lastFetchError).toContain("unsupported_blocklist_format");
    expect(refreshed.sourceFetch.ok).toBe(false);
  });

  it("update with the same source URL does not refetch; clearing unsubscribes", async () => {
    const env = makeEnv();
    const fetchImpl = vi.fn(jsonFetch(["u1"]));
    const created = await createProjectBlocklist(env, {
      projectId: "p1",
      name: "Sub",
      sourceUrl: "https://example.com/list.json",
      fetchImpl,
    });
    const id = created.blocklist.id;
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const same = await updateProjectBlocklist(env, {
      projectId: "p1",
      id,
      entries: ["manual2"],
      sourceUrl: "https://example.com/list.json",
      fetchImpl,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(same.blocklist.entries).toEqual(["manual2"]);
    expect(same.sourceFetch).toBe(null);

    const cleared = await updateProjectBlocklist(env, {
      projectId: "p1",
      id,
      sourceUrl: null,
      fetchImpl,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(cleared.blocklist.sourceUrl).toBe(null);
    expect(cleared.blocklist.lastFetchedAt).toBe(null);
    expect(cleared.blocklist.lastFetchError).toBe(null);
    expect(cleared.blocklist.entries).toEqual(["manual2"]);
  });

  it("refresh without a source URL is an explicit error", async () => {
    const env = makeEnv();
    const created = await createProjectBlocklist(env, { projectId: "p1", name: "Plain", entries: ["u1"] });
    const refreshed = await refreshProjectBlocklist(env, { projectId: "p1", id: created.blocklist.id });
    expect(refreshed.error).toBe("blocklist_no_source_url");
    expect(refreshed.blocklist.entries).toEqual(["u1"]);
  });

  it("scheduled refresh skips lists fetched less than 1 hour ago and fails open per list", async () => {
    const env = makeEnv();
    const now = Date.now();
    const iso = (msAgo) => new Date(now - msAgo).toISOString();
    env._store.push(
      {
        id: "recent", project_id: "p1", name: "Recent", entries_json: JSON.stringify(["keep"]),
        is_active: 1, created_by: null, created_at: iso(5000), updated_at: iso(5000),
        source_url: "https://example.com/recent.txt", last_fetched_at: iso(10 * 60 * 1000), last_fetch_error: null,
      },
      {
        id: "due", project_id: "p1", name: "Due", entries_json: JSON.stringify(["old"]),
        is_active: 1, created_by: null, created_at: iso(5000), updated_at: iso(5000),
        source_url: "https://example.com/due.txt", last_fetched_at: iso(2 * 60 * 60 * 1000), last_fetch_error: null,
      },
      {
        id: "never", project_id: "p1", name: "Never", entries_json: JSON.stringify(["neverkeep"]),
        is_active: 1, created_by: null, created_at: iso(5000), updated_at: iso(5000),
        source_url: "https://example.com/never.txt", last_fetched_at: null, last_fetch_error: null,
      },
      {
        id: "manual", project_id: "p1", name: "Manual", entries_json: JSON.stringify(["m"]),
        is_active: 1, created_by: null, created_at: iso(5000), updated_at: iso(5000),
        source_url: null, last_fetched_at: null, last_fetch_error: null,
      },
    );

    const fetchedUrls = [];
    const fetchImpl = async (url) => {
      fetchedUrls.push(url);
      if (url.includes("due")) return new Response("u_new\n", { status: 200 });
      throw new Error("source_down");
    };

    const summary = await refreshDueProjectBlocklists(env, { now: new Date(now), fetchImpl });
    expect(summary).toMatchObject({ attempted: 2, updated: 1, failed: 1 });
    expect(summary.errors).toEqual([{ id: "never", error: "source_down" }]);
    expect(fetchedUrls.some((u) => u.includes("recent"))).toBe(false);
    expect(fetchedUrls.some((u) => u.includes("manual"))).toBe(false);

    const byId = Object.fromEntries(env._store.map((r) => [r.id, r]));
    expect(JSON.parse(byId.due.entries_json)).toEqual(["u_new"]);
    expect(byId.due.last_fetch_error).toBe(null);
    expect(JSON.parse(byId.never.entries_json)).toEqual(["neverkeep"]);
    expect(byId.never.last_fetch_error).toBe("source_down");
    expect(JSON.parse(byId.recent.entries_json)).toEqual(["keep"]);
  });
});
