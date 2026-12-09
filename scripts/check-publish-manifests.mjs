#!/usr/bin/env node
/** CI helper — verify publish manifests for all public packages. */
import { execFileSync } from "node:child_process";
import { join } from "node:path";

import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const pnpmCmd = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const packages = [
  "packages/protocol",
  "packages/config",
  "packages/core",
  "packages/sdk",
  "packages/react",
  "packages/agent",
  "packages/ui",
  "packages/ui-kit",
  "packages/react-native-sdk",
  "packages/create-fluxy-chat",
  "packages/vue",
  "packages/svelte",
  "packages/auth",
  "packages/cloudflare-agents",
  "packages/chat-adapter-fluxychat",
];

for (const rel of packages) {
  const cwd = join(root, rel);
  console.log(`\n→ building ${rel}`);
  execFileSync(pnpmCmd, ["run", "build"], {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  console.log(`→ checking ${rel}`);
  execFileSync("node", ["../../scripts/verify-publish-manifest.mjs", "--dry-run"], {
    cwd,
    stdio: "inherit",
    env: { ...process.env, FLUXY_PUBLISH_GUARD_DRY: "1" },
  });
}

console.log("\nAll publish manifests OK.");
