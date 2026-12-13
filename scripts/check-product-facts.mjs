#!/usr/bin/env node
/**
 * Fails if public copy drifts from docs/product-facts.json.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const facts = JSON.parse(readFileSync(resolve(root, "docs/product-facts.json"), "utf8"));
const errors = [];

function read(rel) {
  return readFileSync(resolve(root, rel), "utf8");
}

const ts = read("apps/dashboard/lib/product-facts.ts");
for (const [label, value] of [
  ["supportEmail", facts.supportEmail],
  ["founderEmail", facts.founderEmail],
  ["githubRepo", facts.githubRepo],
  ["betaBanner", facts.betaBanner],
]) {
  if (!ts.includes(value)) errors.push(`product-facts.ts missing ${label}: ${value}`);
}

const publicFiles = [
  "README.md",
  "SECURITY.md",
  "apps/dashboard/lib/plan-catalog.ts",
  "apps/dashboard/lib/marketing-landing.ts",
  "apps/dashboard/app/landing/landing-footer.tsx",
  "apps/dashboard/app/pricing/page.tsx",
  "apps/dashboard/app/privacy/page.tsx",
  "apps/dashboard/app/terms/page.tsx",
  "apps/dashboard/app/dpa/page.tsx",
  "apps/dashboard/app/trust/page.tsx",
  "apps/dashboard/app/report/page.tsx",
  "apps/worker/src/lib/dsa-notice.js",
];

for (const rel of publicFiles) {
  const text = read(rel);
  if (text.includes("fluxychat@outlook.com")) {
    errors.push(`${rel} still has fluxychat@outlook.com`);
  }
}

const readme = read("README.md");
if (!readme.includes(facts.supportEmail) && !readme.includes(facts.founderEmail)) {
  errors.push("README.md has neither support nor founder @fluxychat.com");
}
if (readme.includes("QUOTA_MESSAGES_PER_MONTH` (50000)")) {
  errors.push("README.md still documents 50000 monthly messages; worker default is 200000");
}
if (readme.includes("github.com/fluxychat/fluxychat")) {
  errors.push("README.md clone URL must be AlessandroFare/fluxychat");
}
if (!readme.includes(String(facts.freeQuota.messagesPerMonth)) && !readme.includes("200k") && !readme.includes("200,000")) {
  errors.push("README.md should mention the 200000 free-tier message quota");
}
if (readme.includes("## Publish to npm")) {
  errors.push("README.md still has Publish to npm; that belongs in RELEASING.md");
}
if (/14 channel adapters/i.test(readme) || /14 finished adapters/i.test(readme)) {
  errors.push("README.md must not sell 14 channel adapters");
}

const sdkReadme = read("packages/sdk/README.md");
const sdkDocs = read("apps/docs/content/docs/packages/sdk.mdx");
for (const [rel, text] of [
  ["packages/sdk/README.md", sdkReadme],
  ["apps/docs/content/docs/packages/sdk.mdx", sdkDocs],
]) {
  if (text.includes("@fluxy-chat/sdk@0.5.0")) {
    errors.push(`${rel} still pins smoke comment to sdk@0.5.0`);
  }
}

// npm pins in product-facts.json must match the packages they point at.
const npmPinPackages = {
  sdk: "packages/sdk",
  react: "packages/react",
  ui: "packages/ui",
  uiKit: "packages/ui-kit",
  createFluxyChat: "packages/create-fluxy-chat",
  agent: "packages/agent",
};
for (const [key, rel] of Object.entries(npmPinPackages)) {
  const { version } = JSON.parse(read(`${rel}/package.json`));
  const pinned = facts.npm?.[key];
  if (pinned !== version) {
    errors.push(`docs/product-facts.json npm.${key} is ${pinned}, ${rel}/package.json is ${version}`);
  }
}

// Version pins quoted on public onboarding surfaces must match the packages
// they name, in both `@fluxy-chat/sdk@0.8.0` and "`@fluxy-chat/sdk` 0.8.0" forms.
const pinVersions = {};
for (const rel of [...Object.values(npmPinPackages), "packages/protocol", "packages/core", "packages/ui-kit"]) {
  const pkg = JSON.parse(read(`${rel}/package.json`));
  pinVersions[pkg.name] = pkg.version;
}
const pinSurfaces = [
  "README.md",
  "SKILL.md",
  "skills/fluxychat/SKILL.md",
  "apps/dashboard/public/SKILL.md",
  "packages/create-fluxy-chat/templates/react/README.md",
];
const pinPatterns = [/@fluxy-chat\/([a-z-]+)@(\d+\.\d+\.\d+)/g, /`@fluxy-chat\/([a-z-]+)`\s+(\d+\.\d+\.\d+)/g, /@fluxy-chat\/([a-z-]+)\s+\^(\d+\.\d+\.\d+)/g];
const pinSurfacesExtra = ["apps/dashboard/app/for-teams/page.tsx"];
for (const rel of [...pinSurfaces, ...pinSurfacesExtra]) {
  const text = read(rel);
  for (const pattern of pinPatterns) {
    for (const match of text.matchAll(pattern)) {
      const name = `@fluxy-chat/${match[1]}`;
      const want = pinVersions[name];
      if (want && want !== match[2]) {
        errors.push(`${rel} pins ${name}@${match[2]}, ${name}/package.json is ${want}`);
      }
    }
  }
}

// The three SKILL.md copies are one document: edit once, copy to both others.
const skillCopies = ["SKILL.md", "skills/fluxychat/SKILL.md", "apps/dashboard/public/SKILL.md"].map((rel) => read(rel));
if (!skillCopies.every((copy) => copy === skillCopies[0])) {
  errors.push("SKILL.md copies diverged: root, skills/fluxychat and dashboard public must be identical");
}

if (errors.length) {
  console.error(errors.map((e) => `- ${e}`).join("\n"));
  process.exit(1);
}
console.log("product-facts ok");
