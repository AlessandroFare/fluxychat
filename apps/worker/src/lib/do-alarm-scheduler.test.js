import { describe, expect, it } from "vitest";
import {
  ALARM_JOBS_KEY,
  ALARM_BUDGET_WINDOW_MS,
  alarmBudgetPerHour,
  parseAlarmJobs,
  earliestDueAt,
  splitDueAlarmJobs,
  scheduleDoAlarmJob,
  cancelDoAlarmJob,
  takeDueDoAlarmJobs,
} from "./do-alarm-scheduler.js";

function makeStorage() {
  const store = new Map();
  const alarms = { when: null, setCalls: [] };
  return {
    alarms,
    async get(k) {
      return store.get(k);
    },
    async put(k, v) {
      store.set(k, v);
    },
    async getAlarm() {
      return alarms.when;
    },
    async setAlarm(when) {
      alarms.when = when;
      alarms.setCalls.push(when);
    },
    async deleteAlarm() {
      alarms.when = null;
    },
  };
}

describe("do-alarm-scheduler", () => {
  it("earliestDueAt is the min of named jobs", () => {
    const jobs = parseAlarmJobs({
      expiry: { dueAt: 200, kind: "expiry" },
      cleanup: { dueAt: 50, kind: "cleanup" },
    });
    expect(earliestDueAt(jobs)).toBe(50);
  });

  it("a later job does not clobber an earlier alarm slot", async () => {
    const storage = makeStorage();
    await scheduleDoAlarmJob(storage, "expiry", 1_000, "expiry");
    await scheduleDoAlarmJob(storage, "cleanup", 5_000, "cleanup");
    expect(storage.alarms.when).toBe(1_000);

    const jobs = parseAlarmJobs(await storage.get(ALARM_JOBS_KEY));
    expect(jobs.size).toBe(2);
  });

  it("re-scheduling at or after the armed alarm does not call setAlarm again (G1)", async () => {
    const storage = makeStorage();
    await scheduleDoAlarmJob(storage, "expiry", 1_000, "expiry");
    expect(storage.alarms.setCalls).toEqual([1_000]);

    // Same job, same deadline (idempotent re-schedule): no duplicate arm.
    await scheduleDoAlarmJob(storage, "expiry", 1_000, "expiry");
    // Later job: the slot is already armed earlier, so no re-arm either.
    await scheduleDoAlarmJob(storage, "cleanup", 5_000, "cleanup");

    expect(storage.alarms.setCalls).toEqual([1_000]);
    expect(storage.alarms.when).toBe(1_000);
    // The job map still records every job; arming is the only skipped step.
    const jobs = parseAlarmJobs(await storage.get(ALARM_JOBS_KEY));
    expect(jobs.size).toBe(2);
  });

  it("an earlier deadline re-arms the slot (G1)", async () => {
    const storage = makeStorage();
    await scheduleDoAlarmJob(storage, "cleanup", 5_000, "cleanup");
    await scheduleDoAlarmJob(storage, "expiry", 1_000, "expiry");
    expect(storage.alarms.setCalls).toEqual([5_000, 1_000]);
    expect(storage.alarms.when).toBe(1_000);
  });

  it("takeDue pops only ready jobs and re-arms the rest", async () => {
    const storage = makeStorage();
    await scheduleDoAlarmJob(storage, "a", 10, "a");
    await scheduleDoAlarmJob(storage, "b", 90, "b");
    // Simulate the alarm firing: Cloudflare consumes the slot, so getAlarm()
    // reads null inside the handler and the remainder must re-arm.
    storage.alarms.when = null;
    const due = await takeDueDoAlarmJobs(storage, 20);
    expect(due.map((j) => j.id)).toEqual(["a"]);
    expect(storage.alarms.when).toBe(90);
  });

  it("cancel clears the slot when the queue is empty", async () => {
    const storage = makeStorage();
    await scheduleDoAlarmJob(storage, "only", 10, "only");
    await cancelDoAlarmJob(storage, "only");
    expect(storage.alarms.when).toBeNull();
  });

  it("alarmBudgetPerHour parses the env opt-in, zero otherwise", () => {
    expect(alarmBudgetPerHour({ DO_ALARM_BUDGET_PER_HOUR: "600" })).toBe(600);
    expect(alarmBudgetPerHour({ DO_ALARM_BUDGET_PER_HOUR: "0" })).toBe(0);
    expect(alarmBudgetPerHour({ DO_ALARM_BUDGET_PER_HOUR: "nope" })).toBe(0);
    expect(alarmBudgetPerHour({})).toBe(0);
    expect(alarmBudgetPerHour(undefined)).toBe(0);
  });

  it("over-budget firings defer due jobs to the next hour window", async () => {
    const storage = makeStorage();
    await scheduleDoAlarmJob(storage, "a", 10, "a");
    storage.alarms.when = null;
    // Budget 1: first take runs the job, second firing in the same window
    // finds a fresh due job and defers it instead of running it.
    const now = ALARM_BUDGET_WINDOW_MS + 5_000;
    const first = await takeDueDoAlarmJobs(storage, now, 1);
    expect(first.map((j) => j.id)).toEqual(["a"]);

    await scheduleDoAlarmJob(storage, "b", now + 1_000, "b");
    storage.alarms.when = null;
    const deferred = await takeDueDoAlarmJobs(storage, now + 2_000, 1);
    expect(deferred).toEqual([]);
    const jobs = parseAlarmJobs(await storage.get(ALARM_JOBS_KEY));
    expect(jobs.get("b")?.dueAt).toBe(ALARM_BUDGET_WINDOW_MS * 2);
    expect(storage.alarms.when).toBe(ALARM_BUDGET_WINDOW_MS * 2);

    // Next window: the budget resets and the deferred job runs.
    storage.alarms.when = null;
    const nextWindow = await takeDueDoAlarmJobs(storage, ALARM_BUDGET_WINDOW_MS * 2 + 1, 1);
    expect(nextWindow.map((j) => j.id)).toEqual(["b"]);
  });

  it("splitDueAlarmJobs sorts due jobs by time", () => {
    const jobs = parseAlarmJobs({
      late: { dueAt: 30, kind: "late" },
      early: { dueAt: 10, kind: "early" },
    });
    const { due } = splitDueAlarmJobs(jobs, 40);
    expect(due.map((j) => j.id)).toEqual(["early", "late"]);
  });
});
