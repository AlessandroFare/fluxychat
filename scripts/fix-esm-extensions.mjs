#!/usr/bin/env node
/**
 * Post-build: add explicit ".js" extensions to relative imports in ESM output.
 *
 * tsc with moduleResolution "bundler" keeps `from "./errors"`; Node ESM needs
 * `from "./errors.js"`. Walks the given directory and rewrites static imports,
 * re-exports, dynamic `import("./x")` and bare `import "./x"` specifiers.
 *
 * Usage: node scripts/fix-esm-extensions.mjs [dir]   (default: ./dist)
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";

const targetDir = resolve(process.argv[2] ?? "dist");

const RE =
  /(?<pre>\bfrom\s*["']|\bimport\s*\(\s*["']|(?:^|\n)\s*import\s*["'])(?<spec>\.{1,2}\/[^"']+)(?<post>["'])/g;

/** Return the runtime specifier for `spec`, or null when it already has an extension. */
function resolveSpec(file, spec) {
  if (extname(spec)) return null;
  const base = resolve(dirname(file), spec);
  if (existsSync(`${base}.js`)) return `${spec}.js`;
  if (existsSync(join(base, "index.js"))) return `${spec}/index.js`;
  return null;
}

let rewritten = 0;
let changedFiles = 0;

function fixFile(file) {
  const source = readFileSync(file, "utf8");
  const next = source.replace(RE, (match, pre, spec, post) => {
    const resolved = resolveSpec(file, spec);
    if (!resolved) return match;
    rewritten += 1;
    return `${pre}${resolved}${post}`;
  });
  if (next !== source) {
    writeFileSync(file, next);
    changedFiles += 1;
  }
}

function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith(".js") || entry.name.endsWith(".d.ts")) fixFile(full);
  }
}

walk(targetDir);
console.log(
  `fix-esm-extensions: ${rewritten} import(s) rewritten in ${changedFiles} file(s) under ${targetDir}`,
);
