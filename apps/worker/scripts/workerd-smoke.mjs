#!/usr/bin/env node
/**
 * Smoke test: run the existing FluxyChat Worker under a *direct* `workerd`
 * binary (not `wrangler dev`, not Miniflare) with Durable Object storage on a
 * local directory, then exercise one room cycle end to end:
 *
 *   GET  /health
 *   POST /dev/provision          (dev-only; NODE_ENV=development local boot)
 *   POST /auth/token             (mint a member JWT with the fc_ key)
 *   POST /rooms                  (create a room)
 *   WS   /ws/room/:id            (handshake, send {type:"message"})
 *   WS   reconnect               (replay=connect must return the message)
 *   GET  /api/messages           (history contains the message)
 *
 * What this does NOT prove: multi-machine clustering. Clustering needs
 * `--experimental`, a cluster key (>= 32 bytes) and an S3/GCS/Azure object
 * store with conditional writes (`WORKERD_CLUSTER_BUCKET=s3://bucket/prefix`
 * plus AWS_* credentials). A local directory is rejected by workerd itself
 * ("expected s3://<bucket>[/<prefix>], gs://... or az://..."). Pass
 * `--cluster-bucket s3://...` (and AWS_* in the environment) to attempt a
 * real cluster boot; the script reports the exact startup error and exits 3
 * if the bucket cannot be loaded, after still running the local cycle.
 *
 * Verified against workerd 1.20261209.1 (2026-12-09) on Windows. The binary
 * bundled with this repo's wrangler (1.20261012.1, 2026-10-12) predates the
 * 2026-12-03 clustering announcement and has no `--cluster-addr`, so by
 * default this script installs workerd + esbuild into a temp harness dir
 * under os.tmpdir() (nothing is written into the repo):
 *
 *   node scripts/workerd-smoke.mjs [--keep-data] [--port 8797]
 *        [--workerd <path-to-workerd-binary>] [--cluster-bucket s3://b/p]
 *
 * Exit codes: 0 = local cycle passed (and no cluster was requested, or a
 * requested cluster booted), 1 = local cycle failed, 3 = a cluster boot was
 * requested but blocked (exact workerd error printed), 2 = setup failed
 * (binary/esbuild unavailable).
 *
 * Known vendor behaviours this harness works around, all observed locally:
 * - workerd reads wrangler.json/jsonc only, never wrangler.toml. The
 *   generated config keeps only workerd-supported fields: `ai`/`browser`
 *   bindings are hard errors ("unknown field `ai`"), while `routes` and
 *   `observability` are ignored with a warning in 1.20261209.1.
 * - workerd applies no D1 migrations ("workerd ignores migrations_dir").
 *   Boot 1 therefore fails /dev/provision with "no such table: projects";
 *   the harness then applies apps/worker/db/*.sql directly to the local
 *   D1 sqlite file under --data-dir/d1/, exactly like
 *   scripts/apply-d1-migrations-local.mjs does for Miniflare state.
 * - KV/Queues do not join a cluster yet (vendor docs): a cluster config
 *   must omit kv_namespaces. Rate limiting then needs
 *   RATE_LIMIT_FALLBACK_ALLOW=true (in-process fallback, local smoke only).
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const WORKERD_VERSION = "1.20261209.1";
const ESBUILD_VERSION = "0.28.1";
const MIN_CLUSTER_VERSION = "2026-12-03"; // clustering announcement date

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const workerRoot = path.resolve(scriptDir, "..");
const harnessDir = path.join(os.tmpdir(), "fluxychat-workerd-smoke");
const appDir = path.join(harnessDir, "app");
const dataDir = path.join(harnessDir, "data");

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const PORT = Number(opt("--port", "8797"));
const CLUSTER_PORT = 7001;
const CLUSTER_BUCKET = opt("--cluster-bucket", process.env.WORKERD_CLUSTER_BUCKET || "");
const KEEP_DATA = args.includes("--keep-data");
const BASE = `http://127.0.0.1:${PORT}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const summary = { cluster: { requested: Boolean(CLUSTER_BUCKET), status: "not_requested" } };

function logStep(step, detail) {
  console.log(`[workerd-smoke] ${step}${detail ? ` ${detail}` : ""}`);
}

// ---------------------------------------------------------------------------
// workerd / esbuild resolution (temp harness only, never the repo)
// ---------------------------------------------------------------------------
function versionOf(bin) {
  const out = spawnSync(bin, ["--version"], { encoding: "utf8" });
  const m = `${out.stdout || ""}${out.stderr || ""}`.match(/workerd\s+(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

function directWorkerdExe(harness) {
  const pkg =
    process.platform === "win32"
      ? "@cloudflare/workerd-windows-64"
      : process.platform === "darwin"
        ? process.arch === "arm64"
          ? "@cloudflare/workerd-darwin-arm64"
          : "@cloudflare/workerd-darwin-64"
        : process.arch === "arm64"
          ? "@cloudflare/workerd-linux-arm64"
          : "@cloudflare/workerd-linux-64";
  const exe = path.join(harness, "node_modules", ...pkg.split("/"), "bin", process.platform === "win32" ? "workerd.exe" : "workerd");
  return fs.existsSync(exe) ? exe : null;
}

function esbuildExe(harness) {
  const pkg =
    process.platform === "win32"
      ? `@esbuild/win32-${process.arch === "arm64" ? "arm64" : "x64"}`
      : process.platform === "darwin"
        ? `@esbuild/darwin-${process.arch === "arm64" ? "arm64" : "x64"}`
        : `@esbuild/linux-${process.arch === "arm64" ? "arm64" : "x64"}`;
  // win32 package ships esbuild.exe at its root; posix packages use bin/esbuild.
  const exe =
    process.platform === "win32"
      ? path.join(harness, "node_modules", ...pkg.split("/"), "esbuild.exe")
      : path.join(harness, "node_modules", ...pkg.split("/"), "bin", "esbuild");
  return fs.existsSync(exe) ? exe : null;
}

function ensureHarnessBinaries() {
  const explicit = opt("--workerd", process.env.WORKERD_BIN || "");
  if (explicit) {
    const v = versionOf(explicit);
    if (!v) throw new Error(`--workerd ${explicit}: could not read version`);
    if (v < MIN_CLUSTER_VERSION) {
      throw new Error(`workerd ${v} predates clustering (${MIN_CLUSTER_VERSION}); upgrade it or drop --workerd`);
    }
    return { workerd: explicit, esbuild: process.env.WORKERD_ESBUILD || esbuildExe(harnessDir) };
  }
  const existing = directWorkerdExe(harnessDir);
  if (existing && versionOf(existing) >= MIN_CLUSTER_VERSION && esbuildExe(harnessDir)) {
    return { workerd: existing, esbuild: esbuildExe(harnessDir) };
  }
  logStep("install", `workerd@${WORKERD_VERSION} + esbuild@${ESBUILD_VERSION} into ${harnessDir}`);
  fs.mkdirSync(harnessDir, { recursive: true });
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  const install = spawnSync(npm, ["install", "--prefix", harnessDir, `workerd@${WORKERD_VERSION}`, `esbuild@${ESBUILD_VERSION}`], {
    encoding: "utf8",
    timeout: 300_000,
    // Node >= 20 refuses to spawn .cmd shims directly on Windows (EINVAL).
    shell: process.platform === "win32",
  });
  if (install.status !== 0) {
    throw new Error(
      `npm install failed (status=${install.status} error=${install.error?.message || "none"}):\n${install.stdout || ""}\n${install.stderr || ""}`,
    );
  }
  const workerd = directWorkerdExe(harnessDir);
  const esbuild = esbuildExe(harnessDir);
  if (!workerd || !esbuild) throw new Error(`harness install incomplete: workerd=${workerd} esbuild=${esbuild}`);
  return { workerd, esbuild };
}

// ---------------------------------------------------------------------------
// Generated wrangler.json (workerd-supported fields only)
// ---------------------------------------------------------------------------
function writeConfig({ forCluster }) {
  const config = {
    name: "fluxychat-workerd-smoke",
    main: path.join(workerRoot, "src", "worker.js").replace(/\\/g, "/"),
    compatibility_date: "2026-05-22",
    compatibility_flags: ["nodejs_compat"],
    vars: {
      NODE_ENV: "development",
      ALLOW_DEV_PROVISION: "true",
      RATE_LIMIT_FALLBACK_ALLOW: "true",
      PUBLIC_GUEST_ENABLED: "true",
      PUBLIC_GUEST_READ_ONLY: "false",
      WORKFLOW_SCHEDULES_ENABLED: "false",
      BROWSER_ENABLED: "false",
      QUOTAS_ENABLED: "false",
      ALLOWED_ORIGINS: `${BASE}`,
    },
    durable_objects: {
      bindings: [
        { name: "ROOM", class_name: "RoomDurableObject" },
        { name: "USER", class_name: "UserDurableObject" },
        { name: "IP_RATE_LIMITER", class_name: "IpRateLimiterDurableObject" },
        { name: "SUPERGROUP_ROUTER", class_name: "SupergroupRouterDurableObject" },
        { name: "AGENT", class_name: "AgentDurableObject" },
        { name: "STREAM", class_name: "StreamDurableObject" },
      ],
    },
    migrations: [
      {
        tag: "v1",
        new_sqlite_classes: [
          "RoomDurableObject",
          "UserDurableObject",
          "IpRateLimiterDurableObject",
          "SupergroupRouterDurableObject",
          "AgentDurableObject",
          "StreamDurableObject",
        ],
      },
    ],
    d1_databases: [{ binding: "DB", database_name: "fluxychat-smoke", database_id: "00000000-0000-4000-8000-000000000001" }],
    r2_buckets: [{ binding: "ATTACHMENTS", bucket_name: "dev-attachments" }],
  };
  // Vendor docs: KV does not join a cluster yet; including kv_namespaces
  // keeps a cluster config from starting. Omit it only for cluster boots.
  if (!forCluster) config.kv_namespaces = [{ binding: "RATE_LIMIT_KV", id: "dev-kv-smoke" }];
  fs.mkdirSync(appDir, { recursive: true });
  const file = path.join(appDir, forCluster ? "wrangler.cluster.json" : "wrangler.json");
  fs.writeFileSync(file, JSON.stringify(config, null, 2));
  return file;
}

// ---------------------------------------------------------------------------
// Process helpers
// ---------------------------------------------------------------------------
function spawnWorkerd({ bin, esbuild, config, port, cluster = false, logFile }) {
  const out = fs.openSync(logFile, "w");
  const argv = ["serve", "--experimental", config, "-s", `http=127.0.0.1:${port}`, "--data-dir", dataDir];
  if (cluster) argv.push("--cluster-addr", `127.0.0.1:${CLUSTER_PORT}`, "--cluster-advertise", `127.0.0.1:${CLUSTER_PORT}`);
  const child = spawn(bin, argv, {
    cwd: workerRoot,
    env: { ...process.env, WORKERD_ESBUILD: esbuild || process.env.WORKERD_ESBUILD || "" },
    stdio: ["ignore", out, out],
  });
  return child;
}

async function stopWorkerd(child, label) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === "win32") {
    // SIGTERM does not reach a detached workerd.exe reliably from a Node
    // parent on Windows; taskkill /T takes the whole tree down.
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { encoding: "utf8", timeout: 30_000 });
  } else {
    child.kill("SIGTERM");
    await Promise.race([new Promise((r) => child.once("exit", r)), sleep(10_000)]);
    if (child.exitCode === null) child.kill("SIGKILL");
  }
  await Promise.race([new Promise((r) => child.once("exit", r)), sleep(10_000)]);
  logStep("stop", `${label} pid=${child.pid} exit=${child.exitCode}`);
}

async function fetchJson(url, options = {}, timeoutMs = 15_000) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json };
}

async function waitForHealth(label, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = "";
  while (Date.now() < deadline) {
    try {
      const { status, json } = await fetchJson(`${BASE}/health`, {}, 5_000);
      if (status === 200 && json?.ok === true) return json;
      lastErr = `HTTP ${status}`;
    } catch (err) {
      lastErr = err.message;
    }
    await sleep(2_000);
  }
  throw new Error(`${label}: /health never ok (${lastErr})`);
}

function tailLog(file, lines = 15) {
  try {
    return fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).slice(-lines).join("\n");
  } catch {
    return "(no log)";
  }
}

// ---------------------------------------------------------------------------
// D1 migration application (workerd applies none itself)
// ---------------------------------------------------------------------------
function findD1Sqlite() {
  const dir = path.join(dataDir, "d1", "D1Database");
  const files = fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((n) => n.endsWith(".sqlite") && n !== "metadata.sqlite")
    : [];
  if (files.length !== 1) throw new Error(`expected 1 D1 sqlite under ${dir}, found: ${files.join(", ") || "none"}`);
  return path.join(dir, files[0]);
}

// Mirrors scripts/apply-d1-migrations-local.mjs (split + ignorable dupes).
const IGNORABLE = ["duplicate column name", "already exists", "duplicate index", "index already exists"];
function splitSql(source) {
  const withoutBlock = source.replace(/\/\*[\s\S]*?\*\//g, "\n");
  const statements = [];
  let buf = "";
  for (const rawLine of withoutBlock.split("\n")) {
    const line = rawLine.replace(/--.*$/, "");
    buf += `${line}\n`;
    if (buf.trim().endsWith(";")) {
      const sql = buf.trim();
      buf = "";
      if (sql && sql !== ";") statements.push(sql);
    }
  }
  const tail = buf.trim();
  if (tail) statements.push(tail.endsWith(";") ? tail : `${tail};`);
  return statements;
}

function applyMigrations(sqlitePath) {
  const dbDir = path.join(workerRoot, "db");
  const files = fs
    .readdirSync(dbDir)
    .filter((n) => /^\d+.+\.sql$/i.test(n))
    .sort((a, b) => a.localeCompare(b));
  const db = new DatabaseSync(sqlitePath);
  let applied = 0;
  for (const name of files) {
    const sql = fs.readFileSync(path.join(dbDir, name), "utf8");
    try {
      db.exec("BEGIN");
      for (const statement of splitSql(sql)) {
        try {
          db.exec(statement);
        } catch (err) {
          if (!IGNORABLE.some((needle) => String(err?.message || err).toLowerCase().includes(needle))) throw err;
        }
      }
      db.exec("COMMIT");
      applied += 1;
    } catch (err) {
      try {
        db.exec("ROLLBACK");
      } catch {
        /* ignore */
      }
      db.close();
      throw new Error(`migration ${name} failed: ${err.message}`);
    }
  }
  const tables = db.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table'").get().n;
  db.close();
  return { files: files.length, applied, tables };
}

// ---------------------------------------------------------------------------
// WebSocket room cycle
// ---------------------------------------------------------------------------
function wsSession(roomId, token, expectText, sendText) {
  return new Promise((resolve) => {
    const frames = [];
    const url = `ws://127.0.0.1:${PORT}/ws/room/${roomId}?token=${encodeURIComponent(token)}&replay=connect&historyLimit=50`;
    const ws = new WebSocket(url);
    let done = false;
    const finish = (extra = {}) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {
        /* ignore */
      }
      resolve({ frames, sawText: frames.some((f) => f.includes(expectText)), ...extra });
    };
    const timer = setTimeout(() => finish({ timeout: true }), sendText ? 20_000 : 10_000);
    ws.onopen = () => {
      logStep("ws", `open ${url.replace(token, "<jwt>")}`);
      if (sendText) ws.send(JSON.stringify({ type: "message", content: sendText, clientMessageId: `workerd-smoke-${Date.now()}` }));
    };
    ws.onmessage = (ev) => {
      frames.push(String(ev.data));
      if (sendText && frames.some((f) => f.includes(expectText))) finish({ echoedLive: true });
      if (!sendText && frames.some((f) => f.includes(expectText))) finish({ replayed: true });
    };
    ws.onerror = () => finish({ error: true });
    ws.onclose = () => {
      if (!done) finish({ closedEarly: true });
    };
  });
}

async function runLocalCycle({ workerd, esbuild }) {
  const config = writeConfig({ forCluster: false });
  if (!KEEP_DATA) fs.rmSync(dataDir, { recursive: true, force: true });

  // Boot 1: creates the local D1 sqlite (and DO dirs). /dev/provision must
  // fail here: workerd applies no migrations, so `projects` is missing.
  logStep("boot1", "single-node workerd, local --data-dir");
  let proc = spawnWorkerd({ bin: workerd, esbuild, config, port: PORT, logFile: path.join(appDir, "boot1.log") });
  try {
    await waitForHealth("boot1");
    const prov1 = await fetchJson(`${BASE}/dev/provision`, { method: "POST" }, 30_000).catch((e) => ({ status: 0, json: e.message }));
    summary.provisionBeforeMigrations = `HTTP ${prov1.status} (expected: workerd applies no D1 migrations)`;
    logStep("boot1", summary.provisionBeforeMigrations);
  } finally {
    await stopWorkerd(proc, "boot1");
  }

  const sqlite = findD1Sqlite();
  const mig = applyMigrations(sqlite);
  logStep("migrations", `${mig.applied}/${mig.files} files -> ${mig.tables} tables (${path.basename(sqlite)})`);
  summary.migrations = mig;

  // Boot 2: the real cycle.
  logStep("boot2", "single-node workerd, local --data-dir (persisted)");
  proc = spawnWorkerd({ bin: workerd, esbuild, config, port: PORT, logFile: path.join(appDir, "boot2.log") });
  try {
    const health = await waitForHealth("boot2");
    summary.health = { ok: health.ok, bindings: health.bindings };
    logStep("health", `200 ok=${health.ok} bindings=${JSON.stringify(health.bindings)}`);

    const prov = await fetchJson(`${BASE}/dev/provision`, { method: "POST" }, 30_000);
    if (prov.status !== 200 || !prov.json?.apiKey) {
      throw new Error(`POST /dev/provision -> ${prov.status}: ${JSON.stringify(prov.json).slice(0, 300)}`);
    }
    logStep("provision", `200 project=${prov.json.projectId} keyPrefix=${prov.json.apiKey.slice(0, 8)}… (ephemeral local key, not printed in full)`);

    const mint = await fetchJson(
      `${BASE}/auth/token`,
      {
        method: "POST",
        headers: { "X-Fluxy-Api-Key": prov.json.apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({ userId: "smoke-user-1", roles: ["member"], ttlSeconds: 3600 }),
      },
      30_000,
    );
    if (mint.status !== 200 || !mint.json?.token) {
      throw new Error(`POST /auth/token -> ${mint.status}: ${JSON.stringify(mint.json).slice(0, 300)}`);
    }
    const token = mint.json.token;
    logStep("mint", `200 jwt length=${token.length}`);

    const roomId = "workerd-smoke-room";
    const created = await fetchJson(
      `${BASE}/rooms`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ id: roomId, name: "Workerd Smoke", type: "public", members: [{ userId: "smoke-user-1", role: "member" }] }),
      },
      30_000,
    );
    if (![200, 201].includes(created.status)) {
      throw new Error(`POST /rooms -> ${created.status}: ${JSON.stringify(created.json).slice(0, 300)}`);
    }
    summary.roomId = created.json?.room?.id || roomId;
    logStep("room", `${created.status} roomId=${summary.roomId}`);

    if (typeof WebSocket === "undefined") throw new Error("global WebSocket unavailable (Node >= 22 required)");
    const text = `workerd-smoke-hello-${Date.now()}`;
    const ws1 = await wsSession(summary.roomId, token, text, text);
    logStep("ws1", `frames=${ws1.frames.length} echoedLive=${Boolean(ws1.echoedLive)} timeout=${Boolean(ws1.timeout)}`);
    summary.ws1 = { frames: ws1.frames.length, echoedLive: Boolean(ws1.echoedLive) };
    await sleep(1_500); // disconnect + WAL flush window

    const ws2 = await wsSession(summary.roomId, token, text, null);
    logStep("ws2-replay", `frames=${ws2.frames.length} replayed=${Boolean(ws2.replayed || ws2.sawText)}`);
    summary.ws2Replay = { frames: ws2.frames.length, replayed: Boolean(ws2.sawText) };

    const hist = await fetchJson(`${BASE}/api/messages?roomId=${encodeURIComponent(summary.roomId)}&limit=20`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    summary.historyHasText = JSON.stringify(hist.json).includes(text);
    logStep("history", `GET /api/messages -> ${hist.status} hasText=${summary.historyHasText}`);

    summary.localCyclePassed = Boolean(ws1.sawText || ws1.echoedLive) && summary.ws2Replay.replayed && summary.historyHasText;
  } finally {
    await stopWorkerd(proc, "boot2");
  }
}

// ---------------------------------------------------------------------------
// Optional real-cluster attempt (needs an S3/GCS/Azure bucket + credentials)
// ---------------------------------------------------------------------------
async function tryClusterBoot({ workerd, esbuild }) {
  const config = writeConfig({ forCluster: true });
  const clusterData = path.join(harnessDir, "cluster-data");
  fs.rmSync(clusterData, { recursive: true, force: true });
  const logFile = path.join(appDir, "cluster.log");
  const out = fs.openSync(logFile, "w");
  const child = spawn(workerd, [
    "serve",
    "--experimental",
    config,
    "-s",
    `http=127.0.0.1:${PORT}`,
    "--data-dir",
    clusterData,
    "--cluster-addr",
    `127.0.0.1:${CLUSTER_PORT}`,
    "--cluster-advertise",
    `127.0.0.1:${CLUSTER_PORT}`,
  ], {
    cwd: workerRoot,
    env: {
      ...process.env,
      WORKERD_ESBUILD: esbuild || "",
      WORKERD_CLUSTER_BUCKET: CLUSTER_BUCKET,
      WORKERD_CLUSTER_KEY: process.env.WORKERD_CLUSTER_KEY || "smoke-ephemeral-cluster-key-change-me-0123456789abcdef",
    },
    stdio: ["ignore", out, out],
  });
  logStep("cluster", `attempting boot bucket=${CLUSTER_BUCKET} addr=127.0.0.1:${CLUSTER_PORT} (single instance; a second instance with the same bucket+key would be needed to prove leader movement)`);
  const deadline = Date.now() + 60_000;
  let ready = false;
  while (Date.now() < deadline && child.exitCode === null) {
    try {
      const res = await fetch(`http://127.0.0.1:${CLUSTER_PORT}/ready`, { signal: AbortSignal.timeout(3_000) });
      if (res.status === 200) {
        ready = true;
        break;
      }
    } catch {
      /* not up yet */
    }
    await sleep(2_000);
  }
  if (ready) {
    summary.cluster.status = "booted_single_instance";
    logStep("cluster", `GET /ready on :${CLUSTER_PORT} -> 200 (booted; WS cycle not re-run against cluster port in this harness)`);
    await stopWorkerd(child, "cluster");
  } else {
    summary.cluster.status = "blocked";
    summary.cluster.detail = tailLog(logFile, 5);
    logStep("cluster", `BLOCKED (exit=${child.exitCode}):\n${summary.cluster.detail}`);
    await stopWorkerd(child, "cluster");
  }
}

// ---------------------------------------------------------------------------
async function main() {
  fs.mkdirSync(appDir, { recursive: true });
  let binaries;
  try {
    binaries = ensureHarnessBinaries();
  } catch (err) {
    console.error(`[workerd-smoke] setup failed: ${err.message}`);
    console.log(JSON.stringify({ ...summary, setupFailed: err.message }, null, 2));
    process.exit(2);
  }
  summary.workerdVersion = versionOf(binaries.workerd);
  logStep("workerd", `${binaries.workerd} (${summary.workerdVersion})`);

  await runLocalCycle(binaries);

  let clusterBlocked = false;
  if (summary.cluster.requested) {
    await tryClusterBoot(binaries);
    clusterBlocked = summary.cluster.status === "blocked";
  } else {
    summary.cluster.detail =
      "not attempted: no --cluster-bucket given. A local directory cannot be a cluster bucket (workerd: expected s3://, gs:// or az://); multi-machine behaviour is therefore NOT verified by this script.";
    logStep("cluster", "SKIPPED (pass --cluster-bucket s3://bucket/prefix + AWS_* to attempt)");
  }

  summary.logs = { boot1: path.join(appDir, "boot1.log"), boot2: path.join(appDir, "boot2.log"), cluster: path.join(appDir, "cluster.log") };
  console.log(JSON.stringify(summary, null, 2));
  if (clusterBlocked) process.exit(3);
  process.exit(summary.localCyclePassed ? 0 : 1);
}

main().catch(async (err) => {
  console.error(`[workerd-smoke] FAILED: ${err.message}`);
  console.log(JSON.stringify({ ...summary, failed: err.message }, null, 2));
  process.exit(1);
});
