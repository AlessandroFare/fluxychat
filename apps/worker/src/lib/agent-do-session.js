import { AGENT_RPC_METHODS, ROOM_RPC_METHODS, callDurableRpc } from "./do-rpc.js";

export const AGENT_DO_TURNS_KEY = "agent-do:turns:v1";
export const AGENT_DO_TURN_PREFIX = "agent-do:turn:v2:";
export const AGENT_DO_TURN_SEQ_KEY = "agent-do:turn-seq:v2";
export const AGENT_DO_META_KEY = "agent-do:meta:v1";
export const MAX_COPILOT_TURNS = 200;

export function agentDoName(projectId, agentId, userId) {
  return `${String(projectId || "").trim()}__${String(agentId || "").trim()}__${String(userId || "").trim()}`;
}

export function copilotThreadId(agentId, userId) {
  return `copilot:${String(agentId || "").trim()}:${String(userId || "").trim()}`;
}

export function getAgentStub(env, { projectId, agentId, userId }) {
  if (!env?.AGENT || typeof env.AGENT.idFromName !== "function") return null;
  const name = agentDoName(projectId, agentId, userId);
  if (name.includes("____") || name.startsWith("__") || name.endsWith("__")) return null;
  return env.AGENT.get(env.AGENT.idFromName(name));
}

/**
 * Internal callable-style RPC over DO fetch. Not a public SDK surface.
 */
export async function callAgentDo(env, ids, method, params = {}) {
  if (!Object.prototype.hasOwnProperty.call(AGENT_RPC_METHODS, method)) {
    return { ok: false, reason: "rpc_method_forbidden" };
  }
  const stub = getAgentStub(env, ids);
  if (!stub) return { ok: false, reason: "agent_do_unbound" };
  return callDurableRpc(stub, method, params);
}

export function getCanonicalRoomStub(env, roomId) {
  if (!env?.ROOM || typeof env.ROOM.idFromName !== "function") return null;
  const id = String(roomId || "").trim();
  if (!id) return null;
  return env.ROOM.get(env.ROOM.idFromName(id));
}

/**
 * Room-scoped agent instance (`room-run:<project>:<room>`) shared by
 * `POST /agents/:id/invoke` and @mentions, so room turns queue FIFO (CF-A-014).
 */
export function getRoomRunAgentStub(env, projectId, roomId) {
  if (!env?.AGENT || typeof env.AGENT.idFromName !== "function") return null;
  const project = String(projectId || "").trim();
  const room = String(roomId || "").trim();
  if (!project || !room) return null;
  return env.AGENT.get(env.AGENT.idFromName(`room-run:${project}:${room}`));
}

export async function invokeRoomRunAgent(env, params) {
  const stub = getRoomRunAgentStub(env, params?.projectId, params?.roomId);
  if (!stub) return { ok: false, reason: "agent_do_unbound" };
  return callDurableRpc(stub, AGENT_RPC_METHODS.room_invoke, params);
}

export async function callRoomDo(env, roomId, method, params = {}) {
  if (!Object.prototype.hasOwnProperty.call(ROOM_RPC_METHODS, method)) {
    return { ok: false, reason: "rpc_method_forbidden" };
  }
  const stub = getCanonicalRoomStub(env, roomId);
  if (!stub) return { ok: false, reason: "room_do_unbound" };
  return callDurableRpc(stub, method, params);
}

export function appendCopilotTurn(turns, turn, now = Date.now()) {
  const list = Array.isArray(turns) ? turns : [];
  list.push({
    id: turn.id || `turn_${now}_${list.length}`,
    role: turn.role === "assistant" ? "assistant" : "user",
    content: String(turn.content || "").slice(0, 8000),
    runId: turn.runId || null,
    at: Number(turn.at) || now,
  });
  if (list.length > MAX_COPILOT_TURNS) list.splice(0, list.length - MAX_COPILOT_TURNS);
  return list;
}

export function serializeCopilotState({ meta, turns }) {
  return {
    projectId: meta?.projectId || null,
    agentId: meta?.agentId || null,
    userId: meta?.userId || null,
    threadId: meta?.threadId || null,
    turnCount: Array.isArray(turns) ? turns.length : 0,
    turns: Array.isArray(turns) ? turns : [],
    lastRunId: meta?.lastRunId || null,
    updatedAt: meta?.updatedAt || null,
  };
}

export async function loadCopilotState(storage) {
  if (!storage?.get) return { meta: {}, turns: [] };
  const meta = await storage.get(AGENT_DO_META_KEY);
  let turns = [];
  // Turns are stored one key per turn (append-only); the legacy v1 blob is
  // read only when no per-turn keys exist yet.
  if (typeof storage.list === "function") {
    const stored = await storage.list({ prefix: AGENT_DO_TURN_PREFIX });
    if (stored?.size) {
      turns = [...stored.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([, turn]) => turn)
        .filter(Boolean);
    }
  }
  if (!turns.length) {
    const legacy = await storage.get(AGENT_DO_TURNS_KEY);
    if (Array.isArray(legacy)) turns = legacy;
  }
  return {
    meta: meta && typeof meta === "object" ? meta : {},
    turns,
  };
}

export async function saveCopilotState(storage, { meta, turns }) {
  if (!storage?.put) return;
  await storage.put(AGENT_DO_META_KEY, meta || {});
  const list = Array.isArray(turns) ? turns : [];
  if (typeof storage.list !== "function") {
    // Test doubles / minimal storage: keep the v1 blob behavior.
    await storage.put(AGENT_DO_TURNS_KEY, list);
    return;
  }

  // Diff against what is stored: append only new turns, drop pruned ones.
  const stored = (await storage.list({ prefix: AGENT_DO_TURN_PREFIX })) || new Map();
  const storedIds = new Set();
  const keyById = new Map();
  for (const [key, turn] of stored) {
    if (!turn?.id) continue;
    storedIds.add(turn.id);
    keyById.set(turn.id, key);
  }
  let seq = Number(await storage.get(AGENT_DO_TURN_SEQ_KEY)) || 0;
  let advanced = false;
  for (const turn of list) {
    if (!turn?.id || storedIds.has(turn.id)) continue;
    seq += 1;
    await storage.put(`${AGENT_DO_TURN_PREFIX}${String(seq).padStart(8, "0")}`, turn);
    storedIds.add(turn.id);
    advanced = true;
  }
  const currentIds = new Set(list.map((turn) => turn?.id).filter(Boolean));
  if (typeof storage.delete === "function") {
    for (const [id, key] of keyById) {
      if (!currentIds.has(id)) await storage.delete(key);
    }
    await storage.delete(AGENT_DO_TURNS_KEY);
  }
  if (advanced) await storage.put(AGENT_DO_TURN_SEQ_KEY, seq);
}
