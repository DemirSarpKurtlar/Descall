'use strict';

/**
 * Main-process error reporting (polish pass). Before, an exception that escaped in main showed
 * Electron's raw "A JavaScript error occurred in the main process" dialog and was never
 * reported; GPU / utility crashes and a hung renderer left no trace. Pure helpers, tested by
 * mainErrors.selftest.mjs.
 */

const MAX_MESSAGE = 300;
const MAX_STACK_LINES = 8;

/** Drop user names and absolute paths (C:\Users\x\..., /Users/x/..., /home/x/...) from text. */
function scrubPaths(text) {
  return String(text || '')
    .replace(/[A-Za-z]:\\(?:[^\\\s:]+\\)*/g, '~\\')
    .replace(/\/(?:Users|home)\/[^/\s]+/g, '~')
    .replace(/file:\/\/\/?[^\s)]*\/(?=[^/\s)]+\))/g, '');
}

/** { name, message, stack } safe to log and to forward to the renderer's error reporting. */
function summarizeError(err, kind = 'error') {
  const e = err instanceof Error ? err : new Error(typeof err === 'string' ? err : JSON.stringify(err ?? null));
  const stack = String(e.stack || '')
    .split('\n')
    .slice(1, 1 + MAX_STACK_LINES)
    .map((l) => scrubPaths(l.trim()))
    .join('\n');
  return {
    kind: String(kind),
    name: String(e.name || 'Error').slice(0, 60),
    message: scrubPaths(String(e.message || '')).slice(0, MAX_MESSAGE),
    stack,
  };
}

/**
 * Small queue for errors raised before the main window can receive them. send(summary)
 * returns true once delivered; at most `max` are kept.
 */
/**
 * The same summary (kind + name + message) is passed on at most once per `repeatMs` (a GPU
 * driver that keeps crashing sent the same `child-process-gone: GPU: crashed (exit 34)` several
 * times a session; main.log keeps every one). Same rule as the Rust shell
 * (descall_shell::main_errors::ReportThrottle).
 */
const REPORT_REPEAT_MS = 30 * 60 * 1000;

function createErrorRelay({ max = 10, repeatMs = REPORT_REPEAT_MS, now = () => Date.now() } = {}) {
  const pending = [];
  const lastSent = new Map();
  let sender = null;
  const flush = () => {
    while (sender && pending.length) {
      if (!sender(pending[0])) return;
      pending.shift();
    }
  };
  const repeated = (summary) => {
    if (!summary || typeof summary.message !== 'string') return false;
    const key = `${summary.kind}\u001f${summary.name}\u001f${summary.message}`;
    const t = now();
    const last = lastSent.get(key);
    if (last !== undefined && last <= t && t - last < repeatMs) return true;
    lastSent.delete(key);
    lastSent.set(key, t);
    if (lastSent.size > 32) lastSent.delete(lastSent.keys().next().value);
    return false;
  };
  return {
    push(summary) {
      if (repeated(summary)) return;
      pending.push(summary);
      if (pending.length > max) pending.shift();
      flush();
    },
    attach(fn) { sender = typeof fn === 'function' ? fn : null; flush(); },
    size: () => pending.length,
  };
}

module.exports = { scrubPaths, summarizeError, createErrorRelay, REPORT_REPEAT_MS };
