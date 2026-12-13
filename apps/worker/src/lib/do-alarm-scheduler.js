/**
 * Durable Object alarm queue.
 *
 * Cloudflare exposes a single `storage.setAlarm()` slot per DO. Competing
 * callers that each call setAlarm() clobber earlier deadlines (expiry vs
 * scheduled messages vs ephemeral cleanup). This module keeps a named job
 * map in DO storage and always arms the slot at the earliest due time.
 */

export const ALARM_JOBS_KEY = "do:alarm-jobs:v1";
export const ALARM_BUDGET_KEY = "do:alarm-budget:v1";
export const ALARM_BUDGET_WINDOW_MS = 3_600_000;

/**
 * Opt-in per-object alarm firing budget (env DO_ALARM_BUDGET_PER_HOUR).
 * Unset, invalid, or zero means no budget, matching the hourly invoke
 * kill-switch semantics: existing deployments do not change behavior.
 *
 * @param {{ DO_ALARM_BUDGET_PER_HOUR?: unknown } | null | undefined} env
 * @returns {number} firings allowed per rolling clock hour, 0 = uncapped
 */
export function alarmBudgetPerHour(env) {
  const n = Number(env?.DO_ALARM_BUDGET_PER_HOUR);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** @typedef {{ dueAt: number, kind: string }} AlarmJob */

/**
 * @param {Map<string, AlarmJob> | Record<string, AlarmJob> | null | undefined} raw
 * @returns {Map<string, AlarmJob>}
 */
export function parseAlarmJobs(raw) {
  const map = new Map();
  if (!raw) return map;
  const entries = raw instanceof Map ? raw.entries() : Object.entries(raw);
  for (const [id, job] of entries) {
    const dueAt = Number(job?.dueAt);
    const kind = typeof job?.kind === "string" ? job.kind : String(id);
    if (!id || !Number.isFinite(dueAt)) continue;
    map.set(String(id), { dueAt, kind });
  }
  return map;
}

/**
 * @param {Map<string, AlarmJob>} jobs
 * @returns {number | null}
 */
export function earliestDueAt(jobs) {
  let min = null;
  for (const job of jobs.values()) {
    if (min == null || job.dueAt < min) min = job.dueAt;
  }
  return min;
}

/**
 * @param {Map<string, AlarmJob>} jobs
 * @param {number} now
 * @returns {{ due: Array<{ id: string } & AlarmJob>, remaining: Map<string, AlarmJob> }}
 */
export function splitDueAlarmJobs(jobs, now = Date.now()) {
  const remaining = new Map();
  const due = [];
  for (const [id, job] of jobs) {
    if (job.dueAt <= now) due.push({ id, ...job });
    else remaining.set(id, job);
  }
  due.sort((a, b) => a.dueAt - b.dueAt);
  return { due, remaining };
}

function jobsToRecord(jobs) {
  /** @type {Record<string, AlarmJob>} */
  const rec = {};
  for (const [id, job] of jobs) rec[id] = job;
  return rec;
}

/**
 * Upsert a named job and arm the DO alarm at the earliest remaining deadline.
 *
 * @param {{ get: Function, put: Function, setAlarm?: Function, deleteAlarm?: Function, getAlarm?: Function }} storage
 * @param {string} jobId
 * @param {number} dueAt
 * @param {string} [kind]
 */
export async function scheduleDoAlarmJob(storage, jobId, dueAt, kind = jobId) {
  if (!storage || typeof storage.setAlarm !== "function") return;
  const id = String(jobId || "").trim();
  const when = Number(dueAt);
  if (!id || !Number.isFinite(when)) return;

  const jobs = parseAlarmJobs(await storage.get(ALARM_JOBS_KEY));
  jobs.set(id, { dueAt: when, kind: String(kind || id) });
  await persistAndArm(storage, jobs);
}

/**
 * Drop a named job (e.g. nothing left to expire) and re-arm or clear.
 *
 * @param {{ get: Function, put: Function, setAlarm?: Function, deleteAlarm?: Function }} storage
 * @param {string} jobId
 */
export async function cancelDoAlarmJob(storage, jobId) {
  if (!storage) return;
  const jobs = parseAlarmJobs(await storage.get(ALARM_JOBS_KEY));
  if (!jobs.delete(String(jobId))) return;
  await persistAndArm(storage, jobs);
}

/**
 * Pop every job whose dueAt has arrived. Remaining jobs re-arm the slot.
 *
 * With budgetPerHour > 0, each take counts one firing in the current clock
 * hour. Once the count passes the budget, due jobs are deferred to the end
 * of the window instead of running: an alarm loop then costs at most the
 * budget plus one deferred wake per hour, while legit jobs still run at the
 * top of the next hour. The counter is a storage write per firing, only on
 * deployments that opt in.
 *
 * @param {{ get: Function, put: Function, setAlarm?: Function, deleteAlarm?: Function }} storage
 * @param {number} [now]
 * @param {number} [budgetPerHour]
 * @returns {Promise<Array<{ id: string } & AlarmJob>>}
 */
export async function takeDueDoAlarmJobs(storage, now = Date.now(), budgetPerHour = 0) {
  if (!storage) return [];
  const jobs = parseAlarmJobs(await storage.get(ALARM_JOBS_KEY));
  const { due, remaining } = splitDueAlarmJobs(jobs, now);
  const budget = Number.isFinite(budgetPerHour) && budgetPerHour > 0 ? Math.floor(budgetPerHour) : 0;
  if (budget > 0) {
    const windowStart = Math.floor(now / ALARM_BUDGET_WINDOW_MS) * ALARM_BUDGET_WINDOW_MS;
    const raw = await storage.get(ALARM_BUDGET_KEY);
    const sameWindow = raw && Number(raw.windowStart) === windowStart;
    const count = (sameWindow ? Number(raw.count) || 0 : 0) + 1;
    await storage.put(ALARM_BUDGET_KEY, { windowStart, count });
    if (count > budget && due.length > 0) {
      const deferredAt = windowStart + ALARM_BUDGET_WINDOW_MS;
      for (const job of due) remaining.set(job.id, { dueAt: deferredAt, kind: job.kind });
      await persistAndArm(storage, remaining);
      return [];
    }
  }
  await persistAndArm(storage, remaining);
  return due;
}

/**
 * @param {{ put: Function, setAlarm?: Function, deleteAlarm?: Function, getAlarm?: Function }} storage
 * @param {Map<string, AlarmJob>} jobs
 */
async function persistAndArm(storage, jobs) {
  await storage.put(ALARM_JOBS_KEY, jobsToRecord(jobs));
  const next = earliestDueAt(jobs);
  if (next == null) {
    if (typeof storage.deleteAlarm === "function") await storage.deleteAlarm();
    return;
  }
  if (typeof storage.setAlarm !== "function") return;
  // G1 anti-runaway: arm the slot only when it is empty or fires later than
  // the earliest due job. Re-setting an alarm that is already armed at or
  // before `next` only churns the alarm subsystem; the armed alarm still
  // wakes the object, pops due jobs, and re-arms the remainder. Storages
  // without getAlarm (older test fakes) keep the previous always-set behavior.
  if (typeof storage.getAlarm === "function") {
    const current = await storage.getAlarm();
    const currentMs = current == null ? NaN : Number(current);
    if (Number.isFinite(currentMs) && currentMs <= next) return;
  }
  await storage.setAlarm(next);
}
