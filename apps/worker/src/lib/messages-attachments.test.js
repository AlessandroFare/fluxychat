import { describe, it, expect } from "vitest";
import { attachAttachmentsToMessages } from "./messages-attachments.js";

const PROJECT = "proj-1";
const ROOM = "room-1";
const D1_MAX_BOUND_PARAMS = 100;

function makeMessage(i, extra = {}) {
  return {
    id: i + 1,
    room_id: ROOM,
    user_id: "user-1",
    content: `message ${i + 1}`,
    created_at: `2026-01-01T00:00:00.${String(i % 1000).padStart(3, "0")}Z`,
    metadata_json: null,
    ...extra,
  };
}

// Minimal D1 stand-in: records every bind() and answers the three queries
// attachAttachmentsToMessages issues from the fixture data.
function makeEnv({ attachments = [], reactions = [], previews = [] } = {}) {
  const calls = [];
  const env = {
    DB: {
      prepare(sql) {
        const call = { sql, params: [] };
        calls.push(call);
        return {
          bind(...params) {
            call.params = params;
            return this;
          },
          async all() {
            if (sql.includes("FROM attachments")) {
              const ids = new Set(call.params.slice(2));
              return { results: attachments.filter((a) => ids.has(a.message_id)) };
            }
            if (sql.includes("FROM message_reactions")) {
              const ids = new Set(call.params.slice(1));
              const grouped = new Map();
              for (const r of reactions) {
                if (!ids.has(r.message_id)) continue;
                const key = `${r.message_id}\u0000${r.emoji}`;
                grouped.set(key, (grouped.get(key) || 0) + 1);
              }
              return {
                results: [...grouped.entries()].map(([key, count]) => {
                  const [messageId, emoji] = key.split("\u0000");
                  return { message_id: Number(messageId), emoji, count };
                }),
              };
            }
            if (sql.includes("FROM link_previews")) {
              const urls = new Set(call.params.slice(1));
              return { results: previews.filter((p) => urls.has(p.url)) };
            }
            throw new Error(`unexpected SQL: ${sql}`);
          },
        };
      },
    },
  };
  return { env, calls };
}

function attachment(messageId, name, createdAt) {
  return {
    id: `att-${name}`,
    room_id: ROOM,
    message_id: messageId,
    kind: "file",
    url: `https://files.example/${name}`,
    name,
    size_bytes: 10,
    content_type: "text/plain",
    ai_summary: null,
    created_at: createdAt,
  };
}

describe("attachAttachmentsToMessages", () => {
  it("returns [] without querying when there are no rows", async () => {
    const { env, calls } = makeEnv();
    const out = await attachAttachmentsToMessages(env, PROJECT, ROOM, []);
    expect(out).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it("attaches a small batch exactly as before", async () => {
    const rows = [makeMessage(0), makeMessage(1)];
    const { env } = makeEnv({
      attachments: [attachment(1, "a.txt", "2026-01-01T00:00:01Z")],
      reactions: [{ message_id: 2, emoji: "👍" }],
    });
    const out = await attachAttachmentsToMessages(env, PROJECT, ROOM, rows);
    expect(out[0].attachments).toHaveLength(1);
    expect(out[0].attachments[0].name).toBe("a.txt");
    expect(out[1].attachments).toEqual([]);
    expect(out[0].reactions).toBeUndefined();
    expect(out[1].reactions).toEqual({ "👍": 1 });
  });

  it("splits 500 ids into chunks of at most 90 and keeps results in order", async () => {
    const rows = Array.from({ length: 500 }, (_, i) => makeMessage(i, i === 1 ? { og_url: "https://example.com/post" } : {}));
    const { env, calls } = makeEnv({
      attachments: [
        attachment(1, "first.txt", "2026-01-01T00:00:00Z"),
        attachment(1, "second.txt", "2026-01-01T00:00:02Z"),
        attachment(100, "mid.txt", "2026-01-01T00:00:03Z"),
        attachment(500, "last.txt", "2026-01-01T00:00:04Z"),
      ],
      reactions: [
        { message_id: 1, emoji: "👍" },
        { message_id: 1, emoji: "👍" },
        { message_id: 500, emoji: "🎉" },
      ],
      previews: [{ url: "https://example.com/post", ai_summary: "A post" }],
    });

    const out = await attachAttachmentsToMessages(env, PROJECT, ROOM, rows);

    expect(out).toHaveLength(500);
    expect(out[0].attachments.map((a) => a.name)).toEqual(["first.txt", "second.txt"]);
    expect(out[99].attachments.map((a) => a.name)).toEqual(["mid.txt"]);
    expect(out[499].attachments.map((a) => a.name)).toEqual(["last.txt"]);
    expect(out[1].attachments).toEqual([]);
    expect(out[0].reactions).toEqual({ "👍": 2 });
    expect(out[499].reactions).toEqual({ "🎉": 1 });
    expect(out[1].preview.aiSummary).toBe("A post");

    for (const call of calls) {
      expect(call.params.length).toBeLessThanOrEqual(D1_MAX_BOUND_PARAMS);
    }
    const byTable = (table) => calls.filter((c) => c.sql.includes(`FROM ${table}`));
    expect(byTable("attachments")).toHaveLength(6); // ceil(500 / 90)
    expect(byTable("message_reactions")).toHaveLength(6);
    expect(byTable("link_previews")).toHaveLength(1);
    expect(byTable("attachments")[0].params.slice(0, 2)).toEqual([PROJECT, ROOM]);
  });

  it("chunks link preview urls too", async () => {
    const rows = Array.from({ length: 120 }, (_, i) =>
      makeMessage(i, { og_url: `https://example.com/${i}` }),
    );
    const { env, calls } = makeEnv({
      previews: [{ url: "https://example.com/119", ai_summary: "last" }],
    });
    const out = await attachAttachmentsToMessages(env, PROJECT, ROOM, rows);
    expect(out[119].preview.aiSummary).toBe("last");
    expect(out[0].preview.aiSummary).toBeUndefined();
    const previewCalls = calls.filter((c) => c.sql.includes("FROM link_previews"));
    expect(previewCalls).toHaveLength(2);
    for (const call of calls) {
      expect(call.params.length).toBeLessThanOrEqual(D1_MAX_BOUND_PARAMS);
    }
  });
});
