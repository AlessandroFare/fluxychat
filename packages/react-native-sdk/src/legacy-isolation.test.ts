/**
 * Legacy isolation guard: in 1.x the old RN client, ApiClient and
 * WebSocketClient live under `src/legacy/` and may only be re-exported from
 * `index.ts` (deprecated). Hooks and the provider must use the core client.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const srcDir = fileURLToPath(new URL(".", import.meta.url));

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "legacy" || entry.name === "node_modules" || entry.name === "dist") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) sourceFiles(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name)) out.push(full);
  }
  return out;
}

describe("react-native-sdk legacy isolation", () => {
  it("only index.ts re-exports the legacy modules", () => {
    const offenders = sourceFiles(srcDir)
      .filter((file) => !file.endsWith("index.ts"))
      .filter((file) => /from\s+["'][^"']*legacy\//.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("no test imports the legacy modules", () => {
    const testFiles = readdirSync(srcDir)
      .filter((name) => /\.test\.(ts|tsx)$/.test(name))
      .map((name) => join(srcDir, name));
    const offenders = testFiles.filter((file) =>
      /from\s+["'][^"']*legacy\//.test(readFileSync(file, "utf8")),
    );
    expect(offenders).toEqual([]);
  });
});
