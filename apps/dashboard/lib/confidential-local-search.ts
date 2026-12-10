/**
 * Client-side text search over already-loaded (already-decrypted) messages.
 *
 * Confidential rooms never hit the server search endpoints: the server only
 * holds ciphertext, so its snippets come back empty. The room UI therefore
 * filters the plaintext already in memory with this pure helper. No network
 * call is made here.
 */

export interface LoadedMessageForLocalSearch {
  id: number;
  content?: string | null;
  userId?: string | null;
  createdAt?: string | null;
  deletedAt?: string | null;
}

export interface LocalSearchResult {
  id: number;
  content: string;
  userId: string;
  createdAt: string;
  snippet: string;
}

const SNIPPET_BEFORE = 40;
const SNIPPET_AFTER = 80;

/**
 * Case-insensitive substring filter over loaded message plaintext, in loaded
 * order. Empty query or non-positive limit yields no results. Deleted
 * messages are skipped. The snippet is a short excerpt around the first
 * match, shaped like the server search result the room panel already renders.
 */
export function searchLoadedMessagesLocally(
  messages: readonly LoadedMessageForLocalSearch[],
  query: string,
  limit = 20,
): LocalSearchResult[] {
  const needle = query.trim().toLowerCase();
  if (!needle || limit <= 0) return [];
  const results: LocalSearchResult[] = [];
  for (const message of messages) {
    if (results.length >= limit) break;
    if (typeof message.id !== "number" || message.deletedAt) continue;
    const content = message.content ?? "";
    const index = content.toLowerCase().indexOf(needle);
    if (index < 0) continue;
    const start = Math.max(0, index - SNIPPET_BEFORE);
    const end = Math.min(content.length, index + needle.length + SNIPPET_AFTER);
    results.push({
      id: message.id,
      content,
      userId: message.userId ?? "",
      createdAt: message.createdAt ?? "",
      snippet: `${start > 0 ? "..." : ""}${content.slice(start, end)}${end < content.length ? "..." : ""}`,
    });
  }
  return results;
}
