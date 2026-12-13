/**
 * Agent Durable Object (CF-A-014).
 *
 * One instance per (project, agent, user) copilot. Conversation turns and
 * per-session schedules live here so Think-sized 1:1 state never sits on the
 * multi-user Room DO hot path. Room DO stays the chat kernel; this object is
 * optional and only reached via AGENT binding + internal RPC.
 */

import { logError } from "../lib/worker-log.js";
import {
  AGENT_SCHEDULE_ALARM_JOB,
  cancelAgentSchedule,
  claimDueAgentSchedules,
  completeAgentScheduleFire,
  earliestAgentScheduleDueAt,
  fireAgentSchedule,
  serializeSchedule,
  upsertAgentSchedule,
  withAgentScheduleRows,
} from "../lib/agent-schedules.js";
import {
  cancelDoAlarmJob,
  scheduleDoAlarmJob,
  takeDueDoAlarmJobs,
  alarmBudgetPerHour,
} from "../lib/do-alarm-scheduler.js";
import { backoffMsForFailure, classifyDoFailure, runDoAlarmStep } from "../lib/do-retry-taxonomy.js";
import {
  appendCopilotTurn,
  callRoomDo,
  copilotThreadId,
  loadCopilotState,
  saveCopilotState,
  serializeCopilotState,
} from "../lib/agent-do-session.js";
import { AGENT_RPC_METHODS, parseRpcRequest } from "../lib/do-rpc.js";
import { executeAgentRun } from "../lib/agent-runtime.js";
import { createAgentStreamHooks } from "../lib/room-stream.js";
import { injectRoomAgentSteer, requestRoomAgentStop } from "../lib/room-agent-steer.js";

import { withRuntimeConfig } from "../lib/with-runtime-config.js";

/** Turns waiting behind the active one before RPC callers get 429 `turn_queue_full`. */
export const AGENT_DO_MAX_TURN_QUEUE = 8;

export class AgentDurableObject {
  constructor(state, env) {
    this.state = state;
    this.env = withRuntimeConfig(env);
    this.projectId = null;
    this.agentId = null;
    this.userId = null;

    // CF-A-014 TurnQueue (Cloudflare Agents `queue()`): one model turn at a time
    // per instance, FIFO — room runs share the `room-run:<project>:<room>` instance.
    this.activeTurn = null;
    this.turnQueue = [];

    if (typeof state?.blockConcurrencyWhile === "function" && state.storage) {
      this._hydrated = state.blockConcurrencyWhile(async () => {
        const [projectId, agentId, userId] = await Promise.all([
          state.storage.get("projectId"),
          state.storage.get("agentId"),
          state.storage.get("userId"),
        ]);
        if (typeof projectId === "string" && projectId) this.projectId = projectId;
        if (typeof agentId === "string" && agentId) this.agentId = agentId;
        if (typeof userId === "string" && userId) this.userId = userId;
      });
    } else {
      this._hydrated = Promise.resolve();
    }
  }

  async ensureHydrated() {
    await this._hydrated;
  }

  async persistIdentity({ projectId, agentId, userId }) {
    const next = { projectId, agentId, userId };
    const changed = [];
    for (const [key, raw] of Object.entries(next)) {
      if (!raw) continue;
      const value = String(raw);
      // Audit F-56: the DO instance is addressed by its identity — later RPC
      // params must match the hydrated identity instead of silently
      // re-pointing the instance at another project/agent/user.
      if (this[key] && this[key] !== value) return false;
      if (this[key] !== value) {
        this[key] = value;
        changed.push(key);
      }
    }
    if (!this.state?.storage) return true;
    // Only write identity values that actually changed; every turn used to
    // rewrite all three keys.
    for (const key of changed) await this.state.storage.put(key, this[key]);
    return true;
  }

  identityMismatchResponse() {
    return Response.json({ ok: false, reason: "identity_mismatch" }, { status: 403 });
  }

  /**
   * TurnQueue: queue `task` behind the active turn; extra callers resolve with
   * `overflow` (each caller answers 429 / retryable) instead of racing.
   */
  enqueueTurn(task, overflow) {
    return new Promise((resolve) => {
      const entry = { task, resolve };
      if (!this.activeTurn) {
        this.activeTurn = entry;
        void this.runQueuedTurn(entry);
        return;
      }
      if (this.turnQueue.length >= AGENT_DO_MAX_TURN_QUEUE) {
        resolve(overflow);
        return;
      }
      this.turnQueue.push(entry);
    });
  }

  async runQueuedTurn(entry) {
    let response;
    try {
      response = await entry.task();
    } catch (err) {
      logError("agent_do.turn_failed", err, { agentId: this.agentId });
      response = Response.json({ ok: false, reason: "turn_failed" }, { status: 500 });
    }
    entry.resolve(response);
    const next = this.turnQueue.shift() || null;
    this.activeTurn = next;
    if (next) void this.runQueuedTurn(next);
  }

  async fetch(request) {
    await this.ensureHydrated();
    const url = new URL(request.url);
    if (url.pathname === "/rpc" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const parsed = parseRpcRequest(body, AGENT_RPC_METHODS);
      if (!parsed.ok) {
        return Response.json(parsed, { status: 400 });
      }
      return this.handleRpc(parsed.method, parsed.params);
    }
    if (url.pathname === "/state" && request.method === "GET") {
      return this.handleRpc("state", {});
    }
    if (url.pathname === "/turn" && request.method === "POST") {
      const params = await request.json().catch(() => ({}));
      return this.handleRpc("turn", params);
    }
    return new Response("Unsupported agent DO request", { status: 400 });
  }

  async handleRpc(method, params) {
    if (method === "ping") {
      return Response.json({ ok: true, method: "ping", agentId: this.agentId });
    }
    if (method === "state") {
      const loaded = await loadCopilotState(this.state.storage);
      return Response.json({ ok: true, ...serializeCopilotState(loaded) });
    }
    if (method === "turn") {
      return this.handleTurn(params);
    }
    if (method === "schedule") {
      return this.handleSchedule(params);
    }
    if (method === "cancel_schedule") {
      return this.handleCancelSchedule(params);
    }
    if (method === "list_schedules") {
      if (!this.state?.storage) return Response.json({ ok: true, schedules: [] });
      const listed = await withAgentScheduleRows(this.state.storage, (rows) => ({
        rows,
        schedules: rows.filter((r) => r.status !== "cancelled").map(serializeSchedule),
      }));
      return Response.json({ ok: true, schedules: listed.schedules || [] });
    }
    if (method === "room_event") {
      return this.handleRoomEvent(params);
    }
    if (method === "room_invoke") {
      return this.handleRoomInvoke(params);
    }
    if (method === "inject") {
      return this.handleInject(params);
    }
    if (method === "stop_run") {
      return this.handleStopRun(params);
    }
    return Response.json({ ok: false, reason: "unknown_method" }, { status: 400 });
  }

  async handleTurn(params) {
    const content = String(params.content || "").trim();
    if (!content) return Response.json({ ok: false, reason: "content_required" }, { status: 400 });
    return this.enqueueTurn(
      () => this.runCopilotTurn(params),
      Response.json(
        { ok: false, reason: "turn_queue_full", queueDepth: AGENT_DO_MAX_TURN_QUEUE, retryAfterSeconds: 5 },
        { status: 429 },
      ),
    );
  }

  async runCopilotTurn(params) {
    const content = String(params.content || "").trim();
    const persisted = await this.persistIdentity({
      projectId: params.projectId || this.projectId,
      agentId: params.agentId || this.agentId,
      userId: params.userId || this.userId,
    });
    if (!persisted) return this.identityMismatchResponse();
    if (!this.projectId || !this.agentId || !this.userId) {
      return Response.json({ ok: false, reason: "identity_required" }, { status: 400 });
    }
    const threadId = copilotThreadId(this.agentId, this.userId);
    const loaded = await loadCopilotState(this.state.storage);
    const now = Date.now();
    const turns = appendCopilotTurn(loaded.turns, { role: "user", content, at: now }, now);

    const agentRow = await this.env.DB.prepare(
      `SELECT id, name, handle, provider, model, config, system_prompt, context_fetch_url, tool_execute_url, tools_schema, rate_limit_rpm, allowed_tools
       FROM bots WHERE project_id = ? AND id = ?`,
    )
      .bind(this.projectId, this.agentId)
      .first();
    if (!agentRow) {
      await saveCopilotState(this.state.storage, {
        meta: { ...loaded.meta, projectId: this.projectId, agentId: this.agentId, userId: this.userId, threadId, updatedAt: now },
        turns,
      });
      return Response.json({ ok: false, reason: "agent_not_found", ...serializeCopilotState({ meta: loaded.meta, turns }) }, { status: 404 });
    }

    const history = turns
      .slice(-12)
      .map((t) => `${t.role}: ${t.content}`)
      .join("\n");
    const result = await executeAgentRun(this.env, {
      agentRow,
      projectId: this.projectId,
      roomId: threadId,
      userMessage: history,
      userId: this.userId,
      traceId: params.traceId || threadId,
      streamHooks: null,
      skipRoomAnnounce: true,
    });
    if (result.content) {
      appendCopilotTurn(turns, {
        role: "assistant",
        content: result.content,
        runId: result.runId,
        at: Date.now(),
      });
    }
    const meta = {
      ...loaded.meta,
      projectId: this.projectId,
      agentId: this.agentId,
      userId: this.userId,
      threadId,
      lastRunId: result.runId,
      updatedAt: Date.now(),
    };
    await saveCopilotState(this.state.storage, { meta, turns });
    const notifyRoomId = String(params.roomId || "").trim();
    if (notifyRoomId && !notifyRoomId.startsWith("copilot:")) {
      // Audit F-58: the copilot announce is a side notification — a failure is
      // logged, not silently promoted to a failed turn.
      try {
        await callRoomDo(this.env, notifyRoomId, "announce", {
          type: "copilot_turn",
          roomId: notifyRoomId,
          agentId: this.agentId,
          userId: this.userId,
          runId: result.runId,
          content: result.content,
          status: result.status,
        });
      } catch (err) {
        logError("agent_do.copilot_announce_failed", err, { roomId: notifyRoomId });
      }
    }
    return Response.json({
      ok: result.status !== "failed",
      run: {
        runId: result.runId,
        status: result.status,
        content: result.content,
        error: result.error,
        retryCode: result.retryCode,
        retryable: result.retryable,
      },
      ...serializeCopilotState({ meta, turns }),
    });
  }

  async handleSchedule(params) {
    if (!this.state?.storage) {
      return Response.json({ ok: false, reason: "storage_unavailable" }, { status: 503 });
    }
    const persisted = await this.persistIdentity({
      projectId: params.projectId || this.projectId,
      agentId: params.agentId || this.agentId,
      userId: params.userId || this.userId,
    });
    if (!persisted) return this.identityMismatchResponse();
    const result = await withAgentScheduleRows(this.state.storage, (rows) =>
      upsertAgentSchedule(rows, {
        ...params,
        projectId: this.projectId,
        roomId: copilotThreadId(this.agentId, this.userId),
        agentId: this.agentId || params.agentId,
      }),
    );
    if (!result.ok) return Response.json({ ok: false, reason: result.reason }, { status: 400 });
    await this.armScheduleAlarm();
    return Response.json({
      ok: true,
      created: result.created,
      schedule: serializeSchedule(result.schedule),
    });
  }

  async handleCancelSchedule(params) {
    const scheduleId = String(params.scheduleId || params.id || "").trim();
    if (!scheduleId) return Response.json({ ok: false, reason: "schedule_id_required" }, { status: 400 });
    const result = await withAgentScheduleRows(this.state.storage, (rows) => cancelAgentSchedule(rows, scheduleId));
    if (!result.ok) return Response.json({ ok: false, reason: result.reason }, { status: 404 });
    await this.armScheduleAlarm();
    return Response.json({ ok: true, schedule: serializeSchedule(result.schedule) });
  }

  async handleRoomEvent(params) {
    const summary = String(params.summary || params.content || "").trim();
    if (!summary) return Response.json({ ok: false, reason: "content_required" }, { status: 400 });
    const persisted = await this.persistIdentity({
      projectId: params.projectId || this.projectId,
      agentId: params.agentId || this.agentId,
      userId: params.userId || this.userId,
    });
    if (!persisted) return this.identityMismatchResponse();
    const loaded = await loadCopilotState(this.state.storage);
    const now = Date.now();
    const roomId = String(params.roomId || "").trim();
    const turns = appendCopilotTurn(loaded.turns, {
      role: "user",
      content: roomId ? `[room ${roomId}] ${summary}` : summary,
      at: now,
    }, now);
    const meta = {
      ...loaded.meta,
      projectId: this.projectId,
      agentId: this.agentId,
      userId: this.userId,
      threadId: copilotThreadId(this.agentId, this.userId),
      updatedAt: now,
    };
    await saveCopilotState(this.state.storage, { meta, turns });
    return Response.json({ ok: true, ...serializeCopilotState({ meta, turns }) });
  }

  async handleRoomInvoke(params) {
    const content = String(params.content || "").trim();
    const roomId = String(params.roomId || "").trim();
    const agentId = String(params.agentId || this.agentId || "").trim();
    const projectId = String(params.projectId || this.projectId || "").trim();
    const userId = String(params.userId || this.userId || "").trim();
    if (!content || !roomId || !agentId || !projectId || !userId) {
      return Response.json({ ok: false, reason: "identity_required" }, { status: 400 });
    }
    return this.enqueueTurn(
      () => this.runRoomInvoke({ content, roomId, agentId, projectId, userId, params }),
      Response.json(
        { ok: false, reason: "turn_queue_full", queueDepth: AGENT_DO_MAX_TURN_QUEUE, retryAfterSeconds: 5 },
        { status: 429 },
      ),
    );
  }

  async runRoomInvoke({ content, roomId, agentId, projectId, userId, params }) {
    // Audit fix A2-28: this DO is addressed as room-run:<project>:<room> and is
    // shared by every caller (and agent) in the room — only the project is an
    // invariant identity here. Persisting userId/agentId made every caller
    // after the first fail with 403 identity_mismatch.
    const persisted = await this.persistIdentity({ projectId });
    if (!persisted) return this.identityMismatchResponse();
    if (this.state?.storage) {
      await this.state.storage.put("checkpoint", {
        roomId,
        agentId,
        userId,
        content,
        status: "running",
        at: Date.now(),
      });
    }
    const agentRow = await this.env.DB.prepare(
      `SELECT id, name, handle, provider, model, config, system_prompt, context_fetch_url, tool_execute_url, tools_schema, rate_limit_rpm, allowed_tools
       FROM bots WHERE project_id = ? AND id = ?`,
    )
      .bind(projectId, agentId)
      .first();
    if (!agentRow) {
      return Response.json({ ok: false, reason: "agent_not_found" }, { status: 404 });
    }
    const streamHooks =
      params.stream === false
        ? null
        : createAgentStreamHooks(this.env, {
            projectId,
            roomId,
            userId: agentId,
            parentId: params.replyTo || null,
          });
    const result = await executeAgentRun(this.env, {
      agentRow,
      projectId,
      roomId,
      userMessage: content,
      userId,
      invokerRoles: params.invokerRoles,
      traceId: params.traceId || roomId,
      streamHooks,
      attachments: Array.isArray(params.attachments) ? params.attachments : [],
      runId: params.runId ?? null,
      agUi: params.agUi && typeof params.agUi === "object" ? params.agUi : null,
    });
    if (this.state?.storage) {
      await this.state.storage.put("checkpoint", {
        roomId,
        runId: result.runId,
        status: result.status,
        content: result.content || "",
        at: Date.now(),
      });
    }
    return Response.json({
      ok: result.status !== "failed",
      run: result,
      messageId: streamHooks ? streamHooks.getMessageId() ?? null : null,
    });
  }

  async handleInject(params) {
    return Response.json(
      await injectRoomAgentSteer(this.env, {
        projectId: params.projectId || this.projectId,
        roomId: params.roomId,
        userId: params.userId || this.userId,
        content: params.content,
      }),
    );
  }

  async handleStopRun(params) {
    return Response.json(
      await requestRoomAgentStop(this.env, {
        projectId: params.projectId || this.projectId,
        roomId: params.roomId,
        userId: params.userId || this.userId,
      }),
    );
  }

  async armScheduleAlarm() {
    if (!this.state?.storage) return;
    const dueAt = await withAgentScheduleRows(this.state.storage, (rows) => ({
      rows,
      dueAt: earliestAgentScheduleDueAt(rows),
    }));
    const when = dueAt?.dueAt;
    if (when == null) {
      await cancelDoAlarmJob(this.state.storage, AGENT_SCHEDULE_ALARM_JOB);
      return;
    }
    await scheduleDoAlarmJob(this.state.storage, AGENT_SCHEDULE_ALARM_JOB, when, AGENT_SCHEDULE_ALARM_JOB);
  }

  async alarm() {
    const step = await runDoAlarmStep(this.state, async () => {
      await takeDueDoAlarmJobs(this.state.storage, Date.now(), alarmBudgetPerHour(this.env));
      await this.processDueSchedules();
    }, { reason: "agent-do-alarm" });
    if (!step.ok && step.retry && this.state?.storage?.setAlarm) {
      await scheduleDoAlarmJob(
        this.state.storage,
        "alarm-retry",
        Date.now() + backoffMsForFailure(step, 0),
        "alarm-retry",
      );
    }
  }

  async processDueSchedules() {
    if (!this.state?.storage) return;
    const claimed = [];
    await withAgentScheduleRows(this.state.storage, (rows) => {
      claimed.push(...claimDueAgentSchedules(rows, Date.now()));
      return { rows };
    });
    for (const schedule of claimed) {
      let fire;
      try {
        fire = await this.enqueueTurn(
          () => fireAgentSchedule(this.env, schedule, { skipRoomAnnounce: true }),
          { ok: false, error: "turn_queue_full", retry: true },
        );
      } catch (err) {
        const classified = classifyDoFailure(err);
        fire = { ok: false, error: classified.message, retry: classified.retry };
        logError("agent_do.schedule_fire_failed", err, { scheduleId: schedule.id });
      }
      await withAgentScheduleRows(this.state.storage, (rows) => {
        const row = rows.find((r) => r.id === schedule.id);
        if (row) {
          completeAgentScheduleFire(row, {
            ok: Boolean(fire?.ok),
            runId: fire?.runId || null,
            error: fire?.error || null,
            retry: fire?.retry !== false,
            delayMs: fire?.delayMs,
          });
        }
        return { rows };
      });
    }
    // Audit fix A2-29: re-arm even when nothing was claimable — a due row
    // stuck inside its claim window must wake the DO when the window expires.
    await this.armScheduleAlarm();
  }
}
