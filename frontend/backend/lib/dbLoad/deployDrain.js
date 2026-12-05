"use strict";

/**
 * Deploy drain (DB incident 29 Nov 2026).
 *
 * Render deploys on every merge: the new instance starts, the old one gets SIGTERM and
 * exits. Every socket of the old instance dropped in the same second and every client
 * reconnected (and re-read its lists) 0.5-1.5 s later, all at once: two deploys took
 * PostgREST from ~2k to 16.5k requests per 5 minutes and the Micro database fell over.
 *
 * On SIGTERM the old instance now hands its sockets over in small batches spread over
 * DRAIN_MS (default 10 s, DEPLOY_DRAIN_MS, 0 = off). It closes them on purpose
 * ("io server disconnect"), so the app's revive (src/lib/serverDisconnectRevive.js) adds its
 * own 1.5-5 s jitter: the reconnect wave is spread over ~15 s instead of one second.
 * Then it writes the queued last_seen batch and a last boot heartbeat and exits (or hands
 * over to the cluster shutdown). Edge-hub sockets are left alone (the hub reconnects its
 * bridge itself). Render waits up to 30 s after SIGTERM, so DRAIN_MS stays well inside it.
 */

const DEFAULT_DRAIN_MS = 10_000;
const TICK_MS = 250;

function drainMs(env = process.env) {
  const raw = env.DEPLOY_DRAIN_MS;
  if (raw == null || raw === "") return DEFAULT_DRAIN_MS;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.min(25_000, n) : DEFAULT_DRAIN_MS;
}

/**
 * Batches for `count` sockets over `totalMs`: [{ atMs, size }], one per tick, sizes add up
 * to count. Pure, tested.
 */
function drainPlan(count, totalMs, tickMs = TICK_MS) {
  const n = Math.max(0, Math.floor(count) || 0);
  if (!n) return [];
  if (!(totalMs > 0)) return [{ atMs: 0, size: n }];
  const ticks = Math.max(1, Math.min(n, Math.floor(totalMs / tickMs)));
  const plan = [];
  let given = 0;
  for (let i = 0; i < ticks; i += 1) {
    const upTo = Math.round(((i + 1) * n) / ticks);
    const size = upTo - given;
    given = upTo;
    if (size > 0) plan.push({ atMs: Math.round((i * totalMs) / ticks), size });
  }
  return plan;
}

function shuffle(list, rand = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Close the sockets of `io` (except edge sockets) spread over `totalMs`.
 * Resolves with the number closed. `wait` is injectable for tests.
 */
async function drainSockets(io, { totalMs = drainMs(), isEdgeSocket = null, wait = (ms) => new Promise((r) => setTimeout(r, ms)), rand = Math.random } = {}) {
  let sockets = [];
  try {
    sockets = [...io.of("/").sockets.values()].filter((s) => !(isEdgeSocket && isEdgeSocket(s)));
  } catch {
    return 0;
  }
  const list = shuffle(sockets, rand);
  const plan = drainPlan(list.length, totalMs);
  let at = 0;
  let i = 0;
  let closed = 0;
  for (const step of plan) {
    if (step.atMs > at) {
      await wait(step.atMs - at);
      at = step.atMs;
    }
    for (const socket of list.slice(i, i + step.size)) {
      try {
        if (socket.connected) {
          socket.disconnect(true);
          closed += 1;
        }
      } catch {
        /* already gone */
      }
    }
    i += step.size;
  }
  return closed;
}

let installed = false;

/**
 * SIGTERM / SIGINT: drain, flush, then `after()` (cluster hand-over) or exit.
 * Returns the shutdown function (tests call it directly).
 */
function installDeployDrain({ io, after = null, exit = (code) => process.exit(code), log = console } = {}) {
  let running = null;
  const shutdown = (signal) => {
    if (running) return running;
    const started = Date.now();
    const total = signal === "SIGINT" ? 0 : drainMs();
    // Never past Render's 30 s grace, whatever happens below.
    const hard = setTimeout(() => exit(signal === "SIGINT" ? 130 : 0), total + 12_000);
    hard.unref?.();
    running = (async () => {
      let closed = 0;
      // A handshake that still reaches this instance is turned away (the client retries
      // with its backoff and lands on the new instance).
      try {
        io?.use?.((_socket, next) => next(new Error("server_draining")));
      } catch {
        /* no io */
      }
      try {
        let isEdgeSocket = null;
        try {
          isEdgeSocket = require("../../runtime/edgeRuntime").isEdgeSocket;
        } catch {
          isEdgeSocket = null;
        }
        closed = await drainSockets(io, { totalMs: total, isEdgeSocket });
      } catch (err) {
        log.warn?.("[deploy-drain] drain failed:", err?.message || err);
      }
      try {
        await require("../presenceTouch").flushLastSeen();
      } catch {
        /* still exit */
      }
      try {
        await require("../callQuality").store().flush();
      } catch {
        /* still exit */
      }
      try {
        await require("../systemBoot").finalBeat();
      } catch {
        /* still exit */
      }
      log.log?.(`[deploy-drain] ${signal}: ${closed} sockets handed over in ${Date.now() - started} ms`);
      if (after) {
        try {
          await after(signal);
          return;
        } catch {
          /* fall through to exit */
        }
      }
      exit(signal === "SIGINT" ? 130 : 0);
    })();
    return running;
  };
  if (!installed) {
    installed = true;
    process.once("SIGTERM", () => shutdown("SIGTERM"));
    process.once("SIGINT", () => shutdown("SIGINT"));
  }
  return shutdown;
}

module.exports = { DEFAULT_DRAIN_MS, drainMs, drainPlan, drainSockets, installDeployDrain };
