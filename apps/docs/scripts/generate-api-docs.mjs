#!/usr/bin/env node
/**
 * Generate apps/docs/openapi.docs.yaml from apps/worker/openapi.yaml (source of truth).
 *
 * Keeps components/security/paths verbatim, rewrites info+servers for the public
 * docs (production server https://api.fluxychat.com for try-it), and injects
 * fumadocs `tags` (groupBy: "tag"): the tag from the previous docs spec when the
 * operation already existed, else derived from the first path segment.
 * Run: pnpm --filter docs generate:api (then `pnpm --filter docs build`).
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)); // apps/docs/scripts
const docsDir = resolve(here, "..");
const workerSpecPath = resolve(docsDir, "../worker/openapi.yaml");
const docsSpecPath = resolve(docsDir, "openapi.docs.yaml");

const PATH_RE = /^ {2}(\/\S*):\s*$/;
const METHOD_RE =
  /^ {4}(get|post|put|patch|delete|head|options|trace):\s*$/;
const TAGS_RE = /^ {6}tags:\s*$/;
const TAG_ITEM_RE = /^ {8}- (.+?)\s*$/;

function existingTags(text) {
  const map = new Map();
  let path = null;
  let method = null;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const p = lines[i].match(PATH_RE);
    if (p) {
      path = p[1];
      method = null;
      continue;
    }
    const m = lines[i].match(METHOD_RE);
    if (m && path) {
      method = m[1];
      continue;
    }
    if (method && path && TAGS_RE.test(lines[i])) {
      const item = (lines[i + 1] || "").match(TAG_ITEM_RE);
      if (item) map.set(`${method} ${path}`, item[1].trim());
      method = null;
    }
  }
  return map;
}

function existingTagDefs(text) {
  const map = new Map();
  const lines = text.split(/\r?\n/);
  let inTags = false;
  let current = null;
  for (const line of lines) {
    if (/^tags:\s*$/.test(line)) { inTags = true; continue; }
    if (!inTags) continue;
    const name = line.match(/^ {2}- name:\s*(.+?)\s*$/);
    if (name) {
      current = name[1].replace(/^["']|["']$/g, "");
      map.set(current, undefined);
      continue;
    }
    const desc = line.match(/^ {4}description:\s*(.+?)\s*$/);
    if (desc && current) map.set(current, desc[1].replace(/^["']|["']$/g, ""));
  }
  return map;
}

function humanTag(path) {
  const seg = (path.split("/").filter(Boolean)[0] || "root")
    .replace(/[{}]/g, "")
    .replace(/^[._-]+/, "");
  if (seg === "ag-ui") return "AG-UI";
  const words = seg
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1));
  return words.join(" ") || "Root";
}

function blockHasTags(lines, start) {
  for (let i = start; i < lines.length; i += 1) {
    if (PATH_RE.test(lines[i]) || METHOD_RE.test(lines[i])) return false;
    if (TAGS_RE.test(lines[i])) return true;
  }
  return false;
}

function main() {
  const workerText = readFileSync(workerSpecPath, "utf8").replace(
    /\r\n/g,
    "\n",
  );
  const prevText = existsSync(docsSpecPath)
    ? readFileSync(docsSpecPath, "utf8")
    : "";
  const prevTags = existingTags(prevText);
  const prevTagDefs = existingTagDefs(prevText);

  const cut = workerText.indexOf("\ncomponents:");
  if (cut < 0) throw new Error("worker spec has no top-level components:");
  const body = workerText.slice(cut + 1);
  const version =
    workerText.match(/^ {2}version:\s*"?([^"\n]+)"?\s*$/m)?.[1]?.trim() ||
    "1.0.0";

  const header = [
    "openapi: 3.1.0",
    "info:",
    "  title: HTTP API",
    `  version: ${version}`,
    "  summary: REST endpoints on your FluxyChat Worker.",
    "  description: |",
    "    Generated from `apps/worker/openapi.yaml` by",
    "    `apps/docs/scripts/generate-api-docs.mjs` — do not edit by hand.",
    "    Regenerate with `pnpm --filter docs generate:api`.",
    "",
    "    ## Authentication at a glance",
    "",
    "    * **Project API key** — `X-Fluxy-Api-Key: fc_…`. Server-only; mint JWTs and",
    "      create rooms. Never ship this key to browsers.",
    "    * **Member JWT** — `Authorization: Bearer eyJ…`. Short-lived token from",
    "      `POST /auth/token` or `POST /auth/signin`. Used for messages, agents, inbox,",
    "      and most member-scoped routes.",
    "",
    "    ## Base URL",
    "",
    "    * Production: `https://api.fluxychat.com`",
    "    * Local: `http://127.0.0.1:8787`",
    "",
    "    WebSocket endpoints (room sockets, user channel, SSE) are documented in",
    "    [Wire protocol](/docs/core/wire-protocol), not OpenAPI.",
    "servers:",
    "  - url: https://api.fluxychat.com",
    "    description: Production",
    "  - url: http://127.0.0.1:8787",
    "    description: Local development",
    "",
  ].join("\n");

  const lines = body.split("\n");
  const out = [];
  const seenPaths = new Set();
  let inPaths = false;
  let currentPath = null;
  let skipping = false;
  let pathCount = 0;
  let opCount = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line === "paths:") inPaths = true;
    if (!inPaths) {
      out.push(line);
      continue;
    }
    const p = line.match(PATH_RE);
    if (p) {
      currentPath = p[1];
      if (seenPaths.has(currentPath)) {
        skipping = true; // duplicate path block in worker spec: keep first
        continue;
      }
      seenPaths.add(currentPath);
      skipping = false;
      pathCount += 1;
      out.push(line);
      continue;
    }
    if (skipping) continue;
    out.push(line);
    const m = line.match(METHOD_RE);
    if (m && currentPath) {
      opCount += 1;
      if (!blockHasTags(lines, i + 1)) {
        const rawTag =
          prevTags.get(`${m[1]} ${currentPath}`) || humanTag(currentPath);
        const tag = rawTag === ".well Known" ? "Well-Known" : rawTag.replace(/^\.+/, "");
        out.push("      tags:", `        - ${tag}`);
      }
    }
  }

  // fumadocs-openapi groupBy:"tag" generates no pages without a top-level
  // tags section — emit the used tags (previous order/descriptions first).
  const usedTags = [...existingTags(out.join("\n")).values()];
  const orderedNames = [];
  for (const name of prevTagDefs.keys()) {
    if (usedTags.includes(name) && !orderedNames.includes(name)) orderedNames.push(name);
  }
  for (const name of usedTags) {
    if (!orderedNames.includes(name)) orderedNames.push(name);
  }
  const yamlScalar = (v) => (/^[A-Za-z0-9 ._-]+$/.test(v) ? v : JSON.stringify(v));
  const tagsSection = orderedNames.length
    ? `\ntags:\n${orderedNames
        .map((n) => {
          const d = prevTagDefs.get(n);
          return `  - name: ${yamlScalar(n)}${d ? `\n    description: ${yamlScalar(d)}` : ""}`;
        })
        .join("\n")}\n`
    : "";

  const generated = `${header}${out.join("\n")}${tagsSection}`.replace(/\n*$/, "\n");
  writeFileSync(docsSpecPath, generated, "utf8");
  console.log(
    `openapi.docs.yaml regenerated from worker spec: ${pathCount} paths, ${opCount} operations`,
  );
}

main();
