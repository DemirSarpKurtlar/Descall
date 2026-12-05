"use strict";

/**
 * Yönetici Paneli › Operasyon: background job registry (Dec 2026, admin gap analysis item 9).
 *
 * Every setInterval loop the backend runs (sweepers, schedulers, tickers; the full list is
 * lib/cluster/jobs.md) reports here, so an operator can see on each node: when a job last
 * started and finished, how long it took, whether it failed (and with what), and how often it
 * was skipped because this node is not the leader or the database breaker was open.
 *
 *   const job = require("./opsJobs").job("scheduledMessages", { everyMs: 15_000, where: "leader" });
 *   setInterval(() => {
 *     if (!job.gate({ leader: true, breaker: true })) return;   // records the skip
 *     job.run(() => tick(), { onError: (e) => console.warn(...) });
 *   }, 15_000);
 *
 *   job.fail(err)   inside a run whose code catches its own errors (marks that run failed)
 *   job.skip(why)   "not_leader" | "breaker_open" | "busy" | "disabled" | "not_ready"
 *
 * Memory only, per process: a few numbers per job, never a payload. The node report
 * (lib/opsReport.js) adds the node id and shares it with the other nodes.
 * jobStatus() is pure (tested in opsJobs.selftest.cjs).
 */

const WHERE = Object.freeze(["leader", "every", "primary"]);
const SKIP_REASONS = Object.freeze(["not_leader", "breaker_open", "busy", "disabled", "not_ready"]);
const NAME_RE = /^[A-Za-z][A-Za-z0-9]{1,47}$/;
const DURATIONS_KEPT = 20;
const ERROR_MAX = 240;

/** One-line, bounded error text; never a stack, never a payload. */
function cleanError(err) {
  const raw = err && typeof err === "object" ? err.message || err.code || String(err) : String(err ?? "error");
  const message = String(raw || "error")
    .replace(/\s+/g, " ")
    // Bearer / JWT-looking strings never reach the admin screen.
    .replace(/\b(?:Bearer\s+)?eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, "<token>")
    .trim()
    .slice(0, ERROR_MAX);
  const code = err && typeof err === "object" && err.code != null ? String(err.code).slice(0, 40) : null;
  return { message: message || "error", code };
}

function createRegistry({ now = () => Date.now() } = {}) {
  const jobs = new Map();

  function record(name, opts = {}) {
    let r = jobs.get(name);
    if (!r) {
      r = {
        name,
        everyMs: null,
        where: "every",
        definedAt: now(),
        runs: 0,
        failures: 0,
        consecutiveFailures: 0,
        skips: {},
        running: 0,
        lastStartAt: null,
        lastEndAt: null,
        lastDurationMs: null,
        maxDurationMs: null,
        durations: [],
        lastOutcome: null, // "ok" | "error" | "skip"
        lastError: null,
        lastSkip: null,
        current: null,
      };
      jobs.set(name, r);
    }
    const every = Number(opts.everyMs);
    if (Number.isFinite(every) && every > 0) r.everyMs = Math.round(every);
    if (WHERE.includes(opts.where)) r.where = opts.where;
    return r;
  }

  function finish(r, ctx, err) {
    const end = now();
    r.running = Math.max(0, r.running - 1);
    if (r.current === ctx) r.current = null;
    const failed = err || ctx.error;
    const ms = Math.max(0, end - ctx.startedAt);
    r.runs += 1;
    r.lastEndAt = end;
    r.lastDurationMs = ms;
    r.maxDurationMs = Math.max(r.maxDurationMs || 0, ms);
    r.durations.push(ms);
    if (r.durations.length > DURATIONS_KEPT) r.durations.shift();
    if (failed) {
      r.failures += 1;
      r.consecutiveFailures += 1;
      r.lastOutcome = "error";
      r.lastError = { ...cleanError(failed), at: end };
    } else {
      r.consecutiveFailures = 0;
      r.lastOutcome = "ok";
    }
  }

  function handle(name) {
    const r = jobs.get(name);
    return {
      name,
      /**
       * Run one tick. Sync or async; the result (or promise) is passed through. A thrown
       * error is recorded, then given to onError when there is one, else thrown again (so
       * callers that already `.catch` keep their behaviour).
       */
      run(fn, { onError } = {}) {
        const ctx = { startedAt: now(), error: null };
        r.running += 1;
        r.current = ctx;
        r.lastStartAt = ctx.startedAt;
        const failed = (err) => {
          finish(r, ctx, err || new Error("error"));
          if (onError) {
            try {
              onError(err);
            } catch {
              /* logging only */
            }
            return undefined;
          }
          throw err;
        };
        let out;
        try {
          out = fn();
        } catch (err) {
          return failed(err);
        }
        if (out && typeof out.then === "function") {
          return out.then(
            (v) => {
              finish(r, ctx, null);
              return v;
            },
            (err) => failed(err)
          );
        }
        finish(r, ctx, null);
        return out;
      },
      /** The tick did not run here; why (SKIP_REASONS, anything else counts as "disabled"). */
      skip(reason) {
        const why = SKIP_REASONS.includes(reason) ? reason : "disabled";
        r.skips[why] = (r.skips[why] || 0) + 1;
        r.lastSkip = { reason: why, at: now() };
        r.lastOutcome = r.running ? r.lastOutcome : "skip";
        return false;
      },
      /** A run that caught its own error: mark it failed (or record a failure between runs). */
      fail(err) {
        if (r.current) {
          r.current.error = err || new Error("error");
          return;
        }
        r.failures += 1;
        r.consecutiveFailures += 1;
        r.lastOutcome = "error";
        r.lastError = { ...cleanError(err), at: now() };
      },
      /**
       * Common guards, in order: leader (cluster leader), breaker (database breaker open).
       * Returns true when the tick may run; otherwise records the skip and returns false.
       */
      gate({ leader = false, breaker = false } = {}) {
        if (leader) {
          let lead = true;
          try {
            const cluster = require("./cluster");
            lead = typeof cluster.isLeader === "function" ? cluster.isLeader() !== false : true;
          } catch {
            lead = true; // single node
          }
          if (!lead) return this.skip("not_leader");
        }
        if (breaker) {
          let open = false;
          try {
            open = require("./dbLoad/dbBreaker").breaker.isOpen();
          } catch {
            open = false;
          }
          if (open) return this.skip("breaker_open");
        }
        return true;
      },
    };
  }

  /** Register (idempotent; later calls may fill in everyMs / where) and get the handle. */
  function job(name, opts = {}) {
    const n = String(name || "");
    if (!NAME_RE.test(n)) throw new Error(`opsJobs: bad job name "${n}"`);
    record(n, opts);
    return handle(n);
  }

  function list({ at = now() } = {}) {
    return [...jobs.values()]
      .map((r) => {
        const avg = r.durations.length ? Math.round(r.durations.reduce((a, b) => a + b, 0) / r.durations.length) : null;
        const row = {
          name: r.name,
          everyMs: r.everyMs,
          where: r.where,
          runs: r.runs,
          failures: r.failures,
          consecutiveFailures: r.consecutiveFailures,
          skips: { ...r.skips },
          running: r.running > 0,
          runningForMs: r.current ? Math.max(0, at - r.current.startedAt) : null,
          lastStartAt: r.lastStartAt,
          lastEndAt: r.lastEndAt,
          lastDurationMs: r.lastDurationMs,
          avgDurationMs: avg,
          maxDurationMs: r.maxDurationMs,
          lastOutcome: r.lastOutcome,
          lastError: r.lastError,
          lastSkip: r.lastSkip,
          definedAt: r.definedAt,
        };
        row.status = jobStatus(row, at);
        return row;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  function reset() {
    jobs.clear();
  }

  return { job, list, reset };
}

/** A run that takes this long is called stuck (at least 5 minutes, or 3 intervals). */
function stuckAfterMs(everyMs) {
  return Math.max(5 * 60_000, 3 * (Number(everyMs) || 0));
}

/** No start for this long (3 intervals + 1 minute of slack) is called late. */
function lateAfterMs(everyMs) {
  return 3 * (Number(everyMs) || 0) + 60_000;
}

/**
 * One word per job for the screen (pure):
 *   running | stuck | failing | standby (not the leader) | paused (breaker open) |
 *   skipped (other skip) | late | waiting (never ran yet) | ok
 */
function jobStatus(row, at = Date.now()) {
  if (!row) return "waiting";
  if (row.running) return row.runningForMs != null && row.runningForMs > stuckAfterMs(row.everyMs) ? "stuck" : "running";
  const lastAct = Math.max(row.lastStartAt || 0, row.lastEndAt || 0, row.lastSkip?.at || 0);
  const skippedLast = row.lastSkip && (row.lastSkip.at || 0) >= (row.lastStartAt || 0);
  if (skippedLast && row.lastOutcome === "skip") {
    if (row.lastSkip.reason === "not_leader") return "standby";
    if (row.lastSkip.reason === "breaker_open") return "paused";
    return "skipped";
  }
  if (row.lastOutcome === "error") return "failing";
  if (!lastAct) {
    return row.everyMs && row.definedAt && at - row.definedAt > lateAfterMs(row.everyMs) ? "late" : "waiting";
  }
  if (row.everyMs && at - lastAct > lateAfterMs(row.everyMs)) return "late";
  return "ok";
}

/** Worst first, for the summary line and sorting. */
const STATUS_RANK = Object.freeze({ stuck: 0, failing: 1, late: 2, paused: 3, running: 4, skipped: 5, waiting: 6, standby: 7, ok: 8 });

const shared = createRegistry();

module.exports = {
  WHERE,
  SKIP_REASONS,
  STATUS_RANK,
  cleanError,
  createRegistry,
  jobStatus,
  stuckAfterMs,
  lateAfterMs,
  job: shared.job,
  list: shared.list,
  __resetForTests: shared.reset,
};
