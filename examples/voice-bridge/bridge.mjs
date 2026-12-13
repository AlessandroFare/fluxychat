#!/usr/bin/env node
/**
 * Voice bridge simulator: publishes voice-agent events into a FluxyChat room
 * over POST /rooms/:roomId/voice-bridge. No audio, no SFU, no dependencies.
 *
 * A real LiveKit Agents or Pipecat process does the same thing from its own
 * callbacks: every transcript line, tool call, approval request, coach
 * whisper, and human handoff becomes one bridge event on the room timeline.
 * This script is that translation layer with the media stripped out, so you
 * can verify the room side (auth, visibility, HITL records) without a
 * microphone, an SFU, or a model key.
 *
 * Usage:
 *   FLUXY_ROOM_ID=general FLUXY_JWT=... node bridge.mjs --demo
 *   FLUXY_ROOM_ID=general FLUXY_API_KEY=fc_... node bridge.mjs --source pipecat
 *   (then type lines; prefix "ai:" for agent lines, "handoff" alone requests
 *    a human handoff, Ctrl-D exits)
 */
import { createInterface } from "node:readline";

const SOURCES = ["livekit-agents", "pipecat", "openai-realtime"];
const KINDS = ["transcript", "tool_call", "approval_request", "coach_whisper", "handoff"];

const workerUrl = (process.env.FLUXY_WORKER_URL || "http://127.0.0.1:8787").replace(/\/$/, "");
const roomId = String(process.env.FLUXY_ROOM_ID || "").trim();
const args = process.argv.slice(2);
const demo = args.includes("--demo");
const sourceIdx = args.indexOf("--source");
const source = sourceIdx >= 0 && args[sourceIdx + 1] ? String(args[sourceIdx + 1]).trim() : "pipecat";

if (!roomId) {
  console.error("FLUXY_ROOM_ID is required (the room this bridge publishes into).");
  process.exit(1);
}
if (!SOURCES.includes(source)) {
  console.error(`Unknown --source "${source}". Use one of: ${SOURCES.join(", ")}`);
  process.exit(1);
}

async function mintToken() {
  const apiKey = String(process.env.FLUXY_API_KEY || "").trim();
  if (!apiKey) return String(process.env.FLUXY_JWT || "").trim();
  const userId = String(process.env.FLUXY_USER_ID || "voice-bridge").trim() || "voice-bridge";
  const res = await fetch(`${workerUrl}/auth/token`, {
    method: "POST",
    headers: { "X-Fluxy-Api-Key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ userId, roomId }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.token) {
    throw new Error(`token mint failed (HTTP ${res.status}): ${body?.error || "no token in response"}`);
  }
  return String(body.token);
}

let token = "";
async function sendEvent(kind, text, extra = {}) {
  if (!KINDS.includes(kind)) throw new Error(`unknown kind ${kind}`);
  const res = await fetch(`${workerUrl}/rooms/${encodeURIComponent(roomId)}/voice-bridge`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ source, kind, text, callId: "bridge-demo-call", ...extra }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(`voice-bridge ${kind} failed (HTTP ${res.status}): ${body?.error || "unknown error"}`);
  }
  console.log(`  -> ${kind} ok (source=${source})`);
  return body;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runDemo() {
  console.log("Demo sequence: transcript (human), transcript (agent), tool call, approval, whisper, handoff.");
  await sendEvent("transcript", "Hi, where is my invoice export?", { participantType: "human" });
  await sleep(500);
  await sendEvent("transcript", "I checked your workspace. The PDF export is under Settings, Billing.", { participantType: "ai" });
  await sleep(500);
  await sendEvent("tool_call", "lookup_invoice(order_9918)", { participantType: "ai", toolName: "lookup_invoice" });
  await sleep(500);
  await sendEvent("approval_request", "Refund requires human approval before it runs.", {
    participantType: "ai",
    toolName: "refund",
    approvalId: "bridge-demo-approval",
  });
  const whisperTo = String(process.env.FLUXY_WHISPER_TO || "").trim();
  await sleep(500);
  await sendEvent("coach_whisper", "Customer sounds stuck on the export step; offer the direct link.", {
    participantType: "ai",
    ...(whisperTo ? { visibleToUserId: whisperTo } : {}),
  });
  await sleep(500);
  await sendEvent("handoff", "Customer asked for a human. Handing off with full transcript attached.", { participantType: "ai" });
  console.log("Demo sequence complete. Open the room to see every event on the timeline.");
}

async function runStdin() {
  console.log("Type lines to publish as transcripts. Prefix with 'ai:' for agent lines; a lone 'handoff' requests a human.");
  const rl = createInterface({ input: process.stdin, terminal: false });
  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed === "handoff") {
      await sendEvent("handoff", "Requested a human from the voice bridge.", { participantType: "ai" });
    } else if (trimmed.startsWith("ai:")) {
      await sendEvent("transcript", trimmed.slice(3).trim(), { participantType: "ai" });
    } else {
      await sendEvent("transcript", trimmed, { participantType: "human" });
    }
  }
}

try {
  token = await mintToken();
  if (!token) {
    console.error("No credential: set FLUXY_JWT (member JWT for the room) or FLUXY_API_KEY (fc_ secret, minted server-side).");
    process.exit(1);
  }
  if (demo) await runDemo();
  else await runStdin();
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
