import { isValidId } from "./valid-ids.js";

/** Fixed-length dummy key so unknown-project verification runs comparable crypto work (timing mitigation). */
const JWT_DUMMY_KEY_BYTES = new Uint8Array(32);

/**
 * Per-isolate cache of the project_secrets row, keyed by the DB binding then
 * project id. Short TTL so a rotated secret takes effect quickly; misses are
 * never cached (unknown project keeps the same timing path as today).
 */
const PROJECT_SECRETS_TTL_MS = 30_000;
const projectSecretsCache = new WeakMap();

function cachedProjectSecretsRow(env, projectId) {
  const entries = projectSecretsCache.get(env.DB);
  const hit = entries?.get(projectId);
  if (!hit) return undefined;
  if (hit.expiresAt <= Date.now()) {
    entries.delete(projectId);
    return undefined;
  }
  return hit.row;
}

function cacheProjectSecretsRow(env, projectId, row) {
  let entries = projectSecretsCache.get(env.DB);
  if (!entries) {
    entries = new Map();
    projectSecretsCache.set(env.DB, entries);
  }
  if (entries.size >= 1000) entries.delete(entries.keys().next().value);
  entries.set(projectId, { row, expiresAt: Date.now() + PROJECT_SECRETS_TTL_MS });
}

async function importHmacKey(secretBytes) {
  return crypto.subtle.importKey(
    "raw",
    secretBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"]
  );
}

async function verifyHs256Signature(headerB64, payloadB64, sigB64, secretBytes) {
  const data = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  let sig;
  try {
    sig = base64urlToBytes(sigB64);
  } catch {
    return false;
  }
  const key = await importHmacKey(secretBytes);
  return crypto.subtle.verify("HMAC", key, sig, data);
}

export function base64urlToBytes(b64url) {
  const pad = "=".repeat((4 - (b64url.length % 4)) % 4);
  const b64 = (b64url + pad).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function base64urlEncode(input) {
  const bytes =
    typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

/**
 * Verify HS256 project JWT. Always runs signature verification (with a dummy key when the project
 * has no stored secret) so "unknown project" is not a fast path vs "bad signature" (P1-2 timing).
 * Failures after cryptographic checks use a generic 401 body.
 */
export async function verifyJwtAndGetContext(request, env, opts = {}) {
  const logInfo = typeof opts.logInfo === "function" ? opts.logInfo : () => {};

  const authHeader = request.headers.get("Authorization");
  const url = new URL(request.url);
  const token =
    (authHeader && authHeader.startsWith("Bearer ") && authHeader.slice(7)) ||
    url.searchParams.get("token");

  if (!token) return null;

  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new Response("Invalid token", { status: 401 });
  }

  const [headerB64, payloadB64, sigB64] = parts;
  let payloadJson;
  try {
    payloadJson = JSON.parse(
      new TextDecoder().decode(base64urlToBytes(payloadB64))
    );
  } catch {
    throw new Response("Invalid token", { status: 401 });
  }

  // Audit fix M-3: reject tokens without an `exp` claim (infinite lifetime).
  // All legitimate minting paths (/auth/token, API key flow) set exp; a token
  // without exp is either misconfigured or adversarial.
  if (!payloadJson.exp) {
    throw new Response("Token missing exp claim", { status: 401 });
  }
  if (Date.now() / 1000 > payloadJson.exp) {
    throw new Response("Token expired", { status: 401 });
  }

  const { sub: userId, tid: projectId, roles = [] } = payloadJson;
  if (!userId || !projectId || !isValidId(userId) || !isValidId(projectId)) {
    throw new Response("Unauthorized", { status: 401 });
  }

  if (opts.expectedProjectId && projectId !== opts.expectedProjectId) {
    throw new Response("Unauthorized", { status: 401 });
  }

  // Constant-time crypto before DB lookup (P1-2): unknown vs known project both verify once.
  await verifyHs256Signature(headerB64, payloadB64, sigB64, JWT_DUMMY_KEY_BYTES);

  // Audit F-04: a token without `jti` cannot be revoked. Minting always adds
  // one (worker signJwtHs256); tokens in flight from older deploys are
  // rejected rather than accepted unrevocable.
  if (!payloadJson.jti) {
    throw new Response("Token missing jti claim", { status: 401 });
  }

  // R7 token revocation: after signature work, before trusting the token. Only
  // tokens minted with a `jti` are revocable; older ones skip the KV lookup.
  if (payloadJson.jti) {
    const { isJtiRevoked } = await import("./token-revocation.js");
    const revoked = await isJtiRevoked(env, payloadJson.jti).catch(() => false);
    if (revoked) {
      throw new Response("Token revoked", { status: 401 });
    }
  }

  let row = cachedProjectSecretsRow(env, projectId);
  if (row === undefined) {
    row = await env.DB.prepare(
      "SELECT jwt_secret, jwt_secret_previous, jwt_secret_previous_expires_at FROM project_secrets WHERE project_id = ?"
    )
      .bind(projectId)
      .first();
    if (row) cacheProjectSecretsRow(env, projectId, row);
  }

  const hasStoredSecret =
    row &&
    typeof row.jwt_secret === "string" &&
    row.jwt_secret.length > 0;

  if (!hasStoredSecret) {
    throw new Response("Unauthorized", { status: 401 });
  }

  let ok = await verifyHs256Signature(
    headerB64,
    payloadB64,
    sigB64,
    new TextEncoder().encode(row.jwt_secret)
  );

  if (!ok && row.jwt_secret_previous) {
    try {
      // Audit S-31: enforce a max age for the previous secret. Without
      // this, a leaked old key remains usable forever. Operators should
      // set jwt_secret_previous_expires_at on the project_secrets row
      // (ISO timestamp); after that point the previous secret is no
      // longer accepted.
      const retireAt = row.jwt_secret_previous_expires_at;
      const ts = retireAt ? Date.parse(String(retireAt)) : NaN;
      const expired = Number.isFinite(ts) && Date.now() > ts;
      // Audit F-03: without a stored retirement date, an old key must not stay
      // usable forever — accept it only for a bounded grace window measured
      // from the token's own `iat`.
      const iatSeconds = Number(payloadJson.iat);
      const withinGrace =
        Number.isFinite(iatSeconds) && Date.now() / 1000 - iatSeconds <= 72 * 3600;
      if (retireAt && expired) {
        logInfo("jwt.previous_secret_expired", { userId, projectId, retireAt });
        // fall through to generic rejection below
      } else if (!retireAt && !withinGrace) {
        logInfo("jwt.previous_secret_rejected_no_expire_at", { userId, projectId });
        // fall through to generic rejection below
      } else {
        const prevOk = await verifyHs256Signature(
          headerB64,
          payloadB64,
          sigB64,
          new TextEncoder().encode(row.jwt_secret_previous),
        );
        if (prevOk) {
          if (retireAt && !expired) {
            logInfo("jwt.previous_secret_used", { userId, projectId, retireAt });
          } else {
            logInfo("jwt.previous_secret_used_no_expire_at", { userId, projectId });
          }
          return authContextFromPayload(payloadJson, userId, projectId, roles);
        }
      }
    } catch {
      // fall through to generic rejection
    }
  }

  if (!ok) {
    throw new Response("Unauthorized", { status: 401 });
  }

  return authContextFromPayload(payloadJson, userId, projectId, roles);
}

/**
 * True for a verified auth context (or raw JWT payload) carrying the
 * read-only claim. `ro` is the minted spelling (demo-session.js);
 * `readOnly` is accepted as an alias so either form enforces identically.
 * Routes gate writes with this + `{ error: "readonly_connection" }` 403.
 * @param {*} auth
 * @returns {boolean}
 */
export function isReadOnlyAuth(auth) {
  return auth?.readOnly === true || auth?.ro === true;
}

function authContextFromPayload(payloadJson, userId, projectId, roles) {
  const readOnly = isReadOnlyAuth(payloadJson);
  return {
    userId,
    projectId,
    roles,
    ...(readOnly ? { readOnly: true } : {}),
    ...(payloadJson.roomId ? { roomId: payloadJson.roomId } : {}),
    ...(payloadJson.shareSafe === true ? { shareSafe: true } : {}),
  };
}
