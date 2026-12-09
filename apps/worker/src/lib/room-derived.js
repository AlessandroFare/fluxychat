/** Late-joiner JSON bag on the room Durable Object (Portal-style snapshot, not a CRDT). */

export const DERIVED_MAX_BYTES = 16_384;
export const DERIVED_SET_MAX_PER_MINUTE = 30;

/**
 * @param {unknown} raw
 * @returns {{ ok: true, state: Record<string, unknown> } | { ok: false, error: string }}
 */
export function sanitizeDerivedState(raw) {
  if (raw == null) return { ok: true, state: {} };
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "derived_must_be_object" };
  }
  let encoded;
  try {
    encoded = JSON.stringify(raw);
  } catch {
    return { ok: false, error: "derived_not_json" };
  }
  if (encoded.length > DERIVED_MAX_BYTES) {
    return { ok: false, error: "derived_too_large" };
  }
  try {
    const parsed = JSON.parse(encoded);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, error: "derived_must_be_object" };
    }
    return { ok: true, state: parsed };
  } catch {
    return { ok: false, error: "derived_not_json" };
  }
}

const MERGE_PATCH_MAX_DEPTH = 32;

function isPlainObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/**
 * RFC 7386 JSON Merge Patch: objects merge recursively, `null` removes a key,
 * anything else replaces. Depth-capped so a hostile deep payload cannot
 * overflow the stack; past the cap the patch value wins.
 */
export function mergeJsonPatch(target, patch, depth = 0) {
  if (!isPlainObject(patch) || depth >= MERGE_PATCH_MAX_DEPTH) return patch;
  const base = isPlainObject(target) ? { ...target } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) {
      delete base[key];
    } else {
      base[key] = mergeJsonPatch(base[key], value, depth + 1);
    }
  }
  return base;
}
