import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { generatePackageJson } from "./templates.js";
import type { ProjectConfig } from "./utils.js";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(packageRoot, "../..");
const templatesRoot = path.join(packageRoot, "templates");

/** Actual versions of the workspace packages, by package name. */
function workspaceVersions(): Map<string, string> {
  const versions = new Map<string, string>();
  const packagesDir = path.join(repoRoot, "packages");
  for (const entry of fs.readdirSync(packagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const pkgPath = path.join(packagesDir, entry.name, "package.json");
    if (!fs.existsSync(pkgPath)) continue;
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as {
      name?: string;
      version?: string;
    };
    if (pkg.name && pkg.version) versions.set(pkg.name, pkg.version);
  }
  return versions;
}

/** Collect every `@fluxy-chat/*` string value in a JSON tree (deps, overrides, ...). */
function fluxyEntries(
  value: unknown,
  found = new Map<string, string>(),
): Map<string, string> {
  if (Array.isArray(value)) {
    for (const item of value) fluxyEntries(item, found);
  } else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      if (key.startsWith("@fluxy-chat/") && typeof child === "string") {
        found.set(key, child);
      } else {
        fluxyEntries(child, found);
      }
    }
  }
  return found;
}

function assertVersionsMatch(
  source: string,
  entries: Map<string, string>,
  versions: Map<string, string>,
): void {
  for (const [name, range] of entries) {
    const version = versions.get(name);
    expect(version, `${source} references unknown package ${name}`).toBeDefined();
    expect(range, `${source} pins ${name} to ${range}, workspace has ${version}`).toBe(
      `^${version}`,
    );
  }
}

describe("template package versions", () => {
  it("every template package.json matches the workspace versions", () => {
    const versions = workspaceVersions();
    let checked = 0;
    for (const entry of fs.readdirSync(templatesRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const pkgPath = path.join(templatesRoot, entry.name, "package.json");
      if (!fs.existsSync(pkgPath)) continue;
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as unknown;
      const entries = fluxyEntries(pkg);
      assertVersionsMatch(`templates/${entry.name}/package.json`, entries, versions);
      checked += entries.size;
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("the generated package.json matches the workspace versions", () => {
    const versions = workspaceVersions();
    const config: ProjectConfig = {
      name: "drift-check",
      adapter: "basic",
      packageManager: "npm",
      language: "typescript",
      shouldInstall: false,
      shouldInitGit: false,
    };
    assertVersionsMatch("src/templates.ts", fluxyEntries(generatePackageJson(config)), versions);
  });
});
