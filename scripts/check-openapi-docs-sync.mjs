#!/usr/bin/env node
/**
 * OpenAPI docs ↔ worker spec drift gate.
 *
 * apps/docs/openapi.docs.yaml is generated from apps/worker/openapi.yaml by
 * apps/docs/scripts/generate-api-docs.mjs — the two must expose exactly the
 * same set of `METHOD path` operations. Regenerate with:
 *   pnpm --filter docs generate:api
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workerSpec = resolve(repoRoot, "apps/worker/openapi.yaml");
const docsSpec = resolve(repoRoot, "apps/docs/openapi.docs.yaml");

const PATH_RE = /^ {2}(\/\S*):\s*$/;
const METHOD_RE =
  /^ {4}(get|post|put|patch|delete|head|options|trace):\s*$/;

function operations(text) {
  const ops = new Set();
  let inPaths = false;
  let path = null;
  for (const line of text.split(/\r?\n/)) {
    if (line === "paths:") inPaths = true;
    if (!inPaths) continue;
    const p = line.match(PATH_RE);
    if (p) path = p[1];
    const m = line.match(METHOD_RE);
    if (m && path) ops.add(`${m[1].toUpperCase()} ${path}`);
  }
  return ops;
}

const worker = operations(readFileSync(workerSpec, "utf8"));
const docs = operations(readFileSync(docsSpec, "utf8"));

const onlyInDocs = [...docs].filter((op) => !worker.has(op)).sort();
const onlyInWorker = [...worker].filter((op) => !docs.has(op)).sort();

console.log(
  `openapi-docs-sync: worker ${worker.size} operations, docs ${docs.size} operations`,
);

if (onlyInDocs.length || onlyInWorker.length) {
  console.error("✗ openapi.docs.yaml is out of sync with apps/worker/openapi.yaml");
  console.error("  Regenerate with: pnpm --filter docs generate:api");
  if (onlyInDocs.length) {
    console.error(`  In docs spec only (${onlyInDocs.length}):`);
    for (const op of onlyInDocs) console.error(`    - ${op}`);
  }
  if (onlyInWorker.length) {
    console.error(`  In worker spec only (${onlyInWorker.length}):`);
    for (const op of onlyInWorker) console.error(`    - ${op}`);
  }
  process.exit(1);
}

console.log("✓ openapi.docs.yaml ↔ worker spec in sync");
