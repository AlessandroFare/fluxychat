// Demo video recorder: renders each scene in headless Chromium, captures the
// Playwright video track, and encodes MP4 (H.264) + JPG poster with ffmpeg
// into apps/dashboard/public/demos/<slug>.{mp4,jpg} for the DemoVideo component.
//
// Usage (from apps/dashboard):
//   node scripts/demo-videos/record.mjs                 # all scenes, skip existing files
//   node scripts/demo-videos/record.mjs --force         # re-record everything
//   node scripts/demo-videos/record.mjs --only chat-core,agent-hitl --force
//
// Requires: @playwright/test (dashboard devDependency, chromium installed) and
// ffmpeg on PATH. Scenes are data in scenes.mjs; the player is template.html.

import { chromium } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SCENES } from "./scenes.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const template = readFileSync(join(here, "template.html"), "utf8");
const outDir = join(here, "..", "..", "public", "demos");
mkdirSync(outDir, { recursive: true });

const args = process.argv.slice(2);
const force = args.includes("--force");
const onlyArg = args.find((a) => a.startsWith("--only=")) || (args.includes("--only") ? args[args.indexOf("--only") + 1] : "");
const only = onlyArg ? new Set(onlyArg.replace(/^--only=/, "").split(",").map((s) => s.trim()).filter(Boolean)) : null;

const scenes = SCENES.filter((s) => !only || only.has(s.slug));
if (only && scenes.length === 0) {
  console.error(`No scenes matched --only ${[...only].join(",")}`);
  process.exit(1);
}

function run(cmd, cmdArgs) {
  const res = spawnSync(cmd, cmdArgs, { encoding: "utf8" });
  if (res.status !== 0) {
    throw new Error(`${cmd} failed (${res.status}): ${(res.stderr || "").slice(-1200)}`);
  }
}

const browser = await chromium.launch();
const workRoot = mkdtempSync(join(tmpdir(), "fluxy-demo-videos-"));
let recorded = 0;
let skipped = 0;

for (const scene of scenes) {
  const mp4 = join(outDir, `${scene.slug}.mp4`);
  const jpg = join(outDir, `${scene.slug}.jpg`);
  if (!force && existsSync(mp4) && existsSync(jpg)) {
    console.log(`skip ${scene.slug} (exists, use --force to re-record)`);
    skipped += 1;
    continue;
  }
  const htmlPath = join(workRoot, `${scene.slug}.html`);
  writeFileSync(htmlPath, template.replace("/*__SCENE__*/{}", JSON.stringify(scene)), "utf8");
  const videoDir = join(workRoot, `${scene.slug}-video`);
  mkdirSync(videoDir, { recursive: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: videoDir, size: { width: 1280, height: 720 } },
  });
  const page = await context.newPage();
  await page.goto(`file://${htmlPath.replace(/\\/g, "/")}`);
  await page.waitForFunction(() => window.__done === true, null, { timeout: 90_000 });
  await page.waitForTimeout(1300);
  const videoPathPromise = page.video().path();
  await context.close();
  const webm = await videoPathPromise;

  run("ffmpeg", [
    "-y", "-i", webm,
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "23", "-preset", "medium",
    "-movflags", "+faststart", "-an", mp4,
  ]);
  run("ffmpeg", ["-y", "-ss", "1.6", "-i", mp4, "-frames:v", "1", "-q:v", "4", jpg]);
  console.log(`ok   ${scene.slug} -> demos/${scene.slug}.mp4`);
  recorded += 1;
}

await browser.close();
console.log(`done: ${recorded} recorded, ${skipped} skipped, ${scenes.length} scenes total`);
