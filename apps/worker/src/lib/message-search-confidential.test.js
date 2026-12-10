import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { searchMessages } from "./message-search.js";

const MIGRATION_0270 = readFileSync(
  new URL("../../db/0270_confidential_fts_exclusion.sql", import.meta.url),
  "utf8",
);

// Minimal schema: rooms/messages as the FTS triggers and search see them,
// plus the original 0052 triggers so pre-0270 indexing is reproduced.
const SCHEMA = `
CREATE TABLE rooms (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'group',
  encryption_mode TEXT NOT NULL DEFAULT 'none',
  e2e_enabled INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE room_members (
  room_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member'
);
CREATE TABLE messages (
  id INTEGER PRIMARY KEY,
  project_id TEXT NOT NULL,
  room_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  content TEXT,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE VIRTUAL TABLE messages_fts USING fts5(
  content,
  content='messages',
  content_rowid='id',
  tokenize='porter unicode61'
);
CREATE TRIGGER messages_fts_ai AFTER INSERT ON messages BEGIN INSERT INTO messages_fts(rowid, content) VALUES (new.id, coalesce(new.content, '')); END;
CREATE TRIGGER messages_fts_ad AFTER DELETE ON messages BEGIN INSERT INTO messages_fts(messages_fts, rowid, content) VALUES ('delete', old.id, coalesce(old.content, '')); END;
CREATE TRIGGER messages_fts_au AFTER UPDATE OF content, deleted_at ON messages BEGIN INSERT INTO messages_fts(messages_fts, rowid, content) VALUES ('delete', old.id, coalesce(old.content, '')); INSERT INTO messages_fts(rowid, content) SELECT new.id, coalesce(new.content, '') WHERE new.deleted_at IS NULL; END;
`;

const CONFIDENTIAL_CONTENT = JSON.stringify({
  e2e: 2,
  v: 1,
  suite: "AES-256-GCM/HKDF-SHA256",
  roomId: "room-conf",
  epoch: 1,
  deviceId: "device-1",
  clientMessageId: "m1",
  iv: "AAAAAAAAAAAAAAAA",
  c: "zebra",
  sig: "c2ln",
});

function newDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(SCHEMA);
  db.prepare(
    "INSERT INTO rooms (id, project_id, type, encryption_mode) VALUES (?, 'p1', 'group', ?)",
  ).run("room-conf", "confidential");
  db.prepare(
    "INSERT INTO rooms (id, project_id, type, encryption_mode) VALUES (?, 'p1', 'group', ?)",
  ).run("room-open", "none");
  for (const roomId of ["room-conf", "room-open"]) {
    db.prepare("INSERT INTO room_members (room_id, user_id) VALUES (?, 'u1')").run(roomId);
  }
  return db;
}

function insertMessage(db, id, roomId, content) {
  db.prepare(
    "INSERT INTO messages (id, project_id, room_id, user_id, content, created_at) VALUES (?, 'p1', ?, 'u1', ?, '2026-01-01T00:00:00.000Z')",
  ).run(id, roomId, content);
}

function ftsRowids(db, term) {
  return db
    .prepare("SELECT rowid AS id FROM messages_fts WHERE messages_fts MATCH ? ORDER BY rowid")
    .all(`"${term}"`)
    .map((row) => row.id);
}

function adapt(db) {
  return {
    prepare(sql) {
      const stmt = db.prepare(sql);
      return {
        bind(...params) {
          return {
            all: async () => ({ results: stmt.all(...params) }),
            first: async () => stmt.get(...params) ?? null,
            run: async () => stmt.run(...params),
          };
        },
      };
    },
  };
}

describe("migration 0270 FTS exclusion for confidential rooms", () => {
  it("removes pre-indexed confidential rows and blocks new indexing", () => {
    const db = newDb();
    insertMessage(db, 1, "room-conf", CONFIDENTIAL_CONTENT);
    insertMessage(db, 2, "room-open", "zebra crossing");
    // Pre-0270 triggers index everything.
    expect(ftsRowids(db, "zebra")).toEqual([1, 2]);

    db.exec(MIGRATION_0270);

    // Cleanup: the pre-indexed confidential row is gone, normal rows stay.
    expect(ftsRowids(db, "zebra")).toEqual([2]);

    // New confidential inserts are not indexed; normal inserts still are.
    insertMessage(db, 3, "room-conf", CONFIDENTIAL_CONTENT.replace("zebra", "unicorn"));
    insertMessage(db, 4, "room-open", "unicorn parade");
    expect(ftsRowids(db, "unicorn")).toEqual([4]);
  });
});

describe("searchMessages confidential handling", () => {
  it("excludes confidential rooms from global search results", async () => {
    const db = newDb();
    insertMessage(db, 1, "room-conf", CONFIDENTIAL_CONTENT);
    insertMessage(db, 2, "room-open", "zebra crossing");
    db.exec(MIGRATION_0270);
    // Simulate a stale FTS row surviving in the index.
    db.prepare("INSERT INTO messages_fts(rowid, content) VALUES (1, 'zebra')").run();

    const result = await searchMessages({ DB: adapt(db) }, {
      projectId: "p1",
      userId: "u1",
      roles: ["member"],
      query: "zebra",
    });
    expect(result.ok).toBe(true);
    expect(result.results.map((row) => row.id)).toEqual([2]);
  });

  it("blanks content and snippet for a room-targeted confidential search", async () => {
    const db = newDb();
    insertMessage(db, 1, "room-conf", CONFIDENTIAL_CONTENT);
    db.exec(MIGRATION_0270);
    // Stale index row from before the migration.
    db.prepare("INSERT INTO messages_fts(rowid, content) VALUES (1, 'zebra')").run();

    const result = await searchMessages({ DB: adapt(db) }, {
      projectId: "p1",
      userId: "u1",
      roles: ["member"],
      query: "zebra",
      roomId: "room-conf",
    });
    expect(result.ok).toBe(true);
    expect(result.results).toHaveLength(1);
    expect(result.results[0]).toMatchObject({ id: 1, roomId: "room-conf", content: "", snippet: "" });
  });
});
