import { browserOgPreview, isBrowserRunConfigured } from "./browser-run.js";
import { logInfo } from "./worker-log.js";
import { isPrivateUrl } from "./url-ssrf.js";

export function quotaResetInfo(now = new Date()) {
  const next = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)
  );
  const resetTs = Math.floor(next.getTime() / 1000);
  const currentTs = Math.floor(now.getTime() / 1000);
  return {
    resetsAt: next.toISOString(),
    retryAfterSeconds: Math.max(0, resetTs - currentTs),
  };
}

export function extractMentions(content) {
  // Boundary: `@` must start a token (string start or non-word/`@` before it),
  // so email and URL userinfo (`nome@handle.it`, `user@host`) never mention.
  // Colon stays in the charset for `@role:*` / `@group:*` tokens.
  const regex = /(?<![A-Za-z0-9_@])@([A-Za-z0-9_:-]+)/g;
  const mentions = new Set();
  let m;
  while ((m = regex.exec(content))) {
    mentions.add(m[1]);
  }
  return Array.from(mentions);
}

export function extractFirstUrl(content) {
  const regex = /(https?:\/\/[^\s]+)/i;
  const m = content.match(regex);
  return m ? m[1] : null;
}

function parseHtmlOgPreview(html, url) {
  const get = (re) => {
    const match = html.match(re);
    return match ? match[1].trim() : null;
  };
  const title =
    get(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i) ||
    get(/<title[^>]*>([^<]+)<\/title>/i);
  const description = get(
    /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)/i,
  );
  const image = get(
    /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)/i,
  );
  return { title, description, imageUrl: image, url, source: "html_fetch" };
}

/** Cap on the HTML read for an OG preview: metadata lives in <head>. */
export const OG_PREVIEW_MAX_BYTES = 256 * 1024;
export const OG_PREVIEW_TIMEOUT_MS = 3_000;

/**
 * Read at most `maxBytes` of a response body instead of buffering all of it.
 * @param {Response} response
 * @param {number} maxBytes
 */
export async function readCappedText(response, maxBytes) {
  const body = response.body;
  if (!body || typeof body.getReader !== "function") {
    return (await response.text()).slice(0, maxBytes);
  }
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let received = 0;
  try {
    while (received < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      const remaining = maxBytes - received;
      const chunk = value.byteLength > remaining ? value.subarray(0, remaining) : value;
      text += decoder.decode(chunk, { stream: true });
      received += chunk.byteLength;
      if (chunk.byteLength < value.byteLength) break;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  return text + decoder.decode();
}

export async function fetchOgPreview(url, env, options = {}) {
  const projectId = options.projectId;
  const feature = options.feature || "og_preview";

  try {
    const { validateUrl, fetchUrlWithAudit, recordUrlFetchAudit } = await import("./url-fetch-audit.js");
    const validation = validateUrl(url, env);
    if (!validation.ok) {
      await recordUrlFetchAudit(env, {
        projectId,
        feature,
        url,
        outcome: "blocked",
        blockedReason: validation.reason,
      });
      logInfo("og_preview.blocked_ssrf", { url, reason: validation.reason });
      return null;
    }

    if (isBrowserRunConfigured(env)) {
      const browserPreview = await browserOgPreview(env, url);
      if (browserPreview?.title || browserPreview?.description || browserPreview?.imageUrl) {
        await recordUrlFetchAudit(env, {
          projectId,
          feature: "og_preview_browser",
          url,
          outcome: "success",
        });
        return browserPreview;
      }
    }

    const fetched = await fetchUrlWithAudit(env, {
      url,
      projectId,
      feature,
      init: {
        signal: AbortSignal.timeout(
          Number(env?.OG_PREVIEW_TIMEOUT_MS) || OG_PREVIEW_TIMEOUT_MS,
        ),
      },
    });
    if (!fetched.ok || !fetched.response) return null;

    const html = await readCappedText(fetched.response, OG_PREVIEW_MAX_BYTES);
    const htmlPreview = parseHtmlOgPreview(html, url);
    if (htmlPreview.title || htmlPreview.description || htmlPreview.imageUrl) {
      return htmlPreview;
    }

    if (isBrowserRunConfigured(env)) {
      return (await browserOgPreview(env, url)) || null;
    }

    return htmlPreview;
  } catch {
    return null;
  }
}
