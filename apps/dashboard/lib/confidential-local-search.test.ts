import { describe, expect, it } from "vitest";
import { searchLoadedMessagesLocally } from "./confidential-local-search";

const loaded = [
  { id: 1, content: "Deploy at noon tomorrow", userId: "alice", createdAt: "2026-12-10T10:00:00Z" },
  { id: 2, content: "Lunch menu is ready", userId: "bob", createdAt: "2026-12-10T11:00:00Z" },
  { id: 3, content: "Another DEPLOY note", userId: "carol", createdAt: "2026-12-10T12:00:00Z" },
  { id: 4, content: "deploy then delete me", userId: "dan", createdAt: "2026-12-10T13:00:00Z", deletedAt: "2026-12-10T14:00:00Z" },
];

describe("searchLoadedMessagesLocally", () => {
  it("filters loaded plaintext case-insensitively, in loaded order", () => {
    const results = searchLoadedMessagesLocally(loaded, "deploy");
    expect(results.map((r) => r.id)).toEqual([1, 3]);
    expect(results[0]?.userId).toBe("alice");
    expect(results[0]?.snippet).toContain("Deploy");
  });

  it("skips deleted messages and respects the limit", () => {
    expect(searchLoadedMessagesLocally(loaded, "delete")).toEqual([]);
    expect(searchLoadedMessagesLocally(loaded, "deploy", 1).map((r) => r.id)).toEqual([1]);
  });

  it("returns no results for an empty query or no match", () => {
    expect(searchLoadedMessagesLocally(loaded, "   ")).toEqual([]);
    expect(searchLoadedMessagesLocally(loaded, "")).toEqual([]);
    expect(searchLoadedMessagesLocally(loaded, "absent")).toEqual([]);
  });

  it("trims long matches into a snippet excerpt", () => {
    const long = [{ id: 9, content: `${"a".repeat(100)}needle${"b".repeat(100)}` }];
    const [result] = searchLoadedMessagesLocally(long, "needle");
    expect(result?.snippet.startsWith("...")).toBe(true);
    expect(result?.snippet).toContain("needle");
    expect(result?.snippet.length).toBeLessThan(long[0]!.content.length);
  });
});
