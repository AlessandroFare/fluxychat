import { pickRouteDeps } from "./route-http-deps.js";
import { canAccessRoom } from "../lib/room-access.js";
import { agentRunToAgUiEvents, encodeAgUiSse } from "../lib/ag-ui-room.js";

const RUN_COLUMNS =
  "id, agent_id, room_id, status, latency_ms, estimated_cost, tool_calls_json, partial_content, updated_at, created_at";
// Pre-0263 database: no partial_content / updated_at. Reads fall back instead of 500.
const LEGACY_RUN_COLUMNS =
  "id, agent_id, room_id, status, latency_ms, estimated_cost, tool_calls_json, created_at";

async function queryRun(env, sql, args, legacySql, legacyArgs) {
  try {
    return await env.DB.prepare(sql).bind(...args).first();
  } catch (err) {
    if (!legacySql) throw err;
    return await env.DB.prepare(legacySql).bind(...legacyArgs).first();
  }
}

function latestRunInRoom(env, projectId, roomId) {
  return queryRun(
    env,
    `SELECT ${RUN_COLUMNS} FROM agent_runs
     WHERE project_id = ? AND room_id = ?
     ORDER BY created_at DESC LIMIT 1`,
    [projectId, roomId],
    `SELECT ${LEGACY_RUN_COLUMNS} FROM agent_runs
     WHERE project_id = ? AND room_id = ?
     ORDER BY created_at DESC LIMIT 1`,
    [projectId, roomId],
  );
}

function runById(env, projectId, runId) {
  return queryRun(
    env,
    `SELECT ${RUN_COLUMNS} FROM agent_runs WHERE project_id = ? AND id = ? LIMIT 1`,
    [projectId, runId],
    `SELECT ${LEGACY_RUN_COLUMNS} FROM agent_runs WHERE project_id = ? AND id = ? LIMIT 1`,
    [projectId, runId],
  );
}

function parseToolCalls(json) {
  if (!json) return [];
  try {
    return JSON.parse(json);
  } catch {
    return [];
  }
}

function rowToRun(row, roomId) {
  if (!row) return null;
  return {
    id: row.id,
    agentId: row.agent_id,
    roomId: row.room_id || roomId,
    status: row.status,
    latencyMs: row.latency_ms,
    estimatedCost: row.estimated_cost,
    toolCalls: parseToolCalls(row.tool_calls_json),
    partialContent: row.partial_content ?? null,
    updatedAt: row.updated_at ?? null,
    createdAt: row.created_at,
  };
}

function replayRun(row, roomId, stream, json, corsHeaders) {
  const run = rowToRun(row, roomId);
  const events = run ? agentRunToAgUiEvents(run) : [];
  if (stream) {
    return new Response(encodeAgUiSse(events), {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }
  return json({ ok: true, roomId: run?.roomId || roomId, run, events });
}

/**
 * AG-UI join: an external agent runtime attaches to a room and reads last-run events.
 * Live token stream still goes through the room WebSocket / Agent DO, not this replay.
 * `GET /ag-ui/runs/:runId/events` makes a single run addressable after a refresh or
 * on a second device; the durable partial (0263) is replayed as TEXT_MESSAGE events.
 */
export async function dispatchAgUiRoutes(request, url, h) {
  const path = url.pathname;
  if (!path.startsWith("/ag-ui")) return null;

  const {
    env,
    corsHeaders,
    json,
    verifyJwtAndGetContext,
  } = pickRouteDeps(h, [
    "env",
    "corsHeaders",
    "json",
    "verifyJwtAndGetContext",
  ]);

  const auth = await verifyJwtAndGetContext(request, env).catch(() => null);
  if (!auth) {
    return new Response("Unauthorized", { status: 401, headers: corsHeaders });
  }

  if (request.method === "POST" && path === "/ag-ui/join") {
    const body = await request.json().catch(() => null);
    const roomId = typeof body?.roomId === "string" ? body.roomId.trim() : "";
    if (!roomId) return json({ error: "room_id_required" }, { status: 400 });
    const allowed = await canAccessRoom(env, auth, roomId);
    if (!allowed) return json({ error: "forbidden" }, { status: 403 });
    return json({
      ok: true,
      protocol: "ag-ui",
      roomId,
      participantType: "ai",
      eventsUrl: `/ag-ui/events?roomId=${encodeURIComponent(roomId)}`,
      runEventsUrl: "/ag-ui/runs/{runId}/events",
      note: "Replay of the latest agent_runs row as AG-UI events. Live tokens use the room socket.",
    });
  }

  if (request.method === "GET" && path === "/ag-ui/events") {
    const roomId = url.searchParams.get("roomId")?.trim() || "";
    if (!roomId) return json({ error: "room_id_required" }, { status: 400 });
    const allowed = await canAccessRoom(env, auth, roomId);
    if (!allowed) return json({ error: "forbidden" }, { status: 403 });
    const row = await latestRunInRoom(env, auth.projectId, roomId);
    return replayRun(row, roomId, url.searchParams.get("stream") === "1", json, corsHeaders);
  }

  const runMatch = path.match(/^\/ag-ui\/runs\/([^/]+)\/events$/);
  if (request.method === "GET" && runMatch) {
    const runId = decodeURIComponent(runMatch[1]);
    const row = await runById(env, auth.projectId, runId);
    if (!row) return json({ error: "not_found" }, { status: 404 });
    const allowed = await canAccessRoom(env, auth, row.room_id);
    if (!allowed) return json({ error: "forbidden" }, { status: 403 });
    return replayRun(row, row.room_id, url.searchParams.get("stream") === "1", json, corsHeaders);
  }

  return json({ error: "not_found" }, { status: 404 });
}
