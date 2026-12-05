"use strict";

/**
 * Genel Bakış "errors in the last hour" (Dec 2026, admin gap analysis item 9).
 *
 * The overview used to count `state.serverErrorLog`: this node's in-memory list of server
 * errors, empty after every deploy and blind to the client errors that fill Hata Kayıtları.
 * Now the number comes from the same place as Hata Kayıtları: `error_logs` rows of the last
 * hour, grouped by lib/errorGroups.js, only issues that are open there (ignored ones and
 * resolved ones not seen again are left out).
 *
 * Gentle on the database: one bounded read (rows of the last hour, capped) plus the state
 * rows of the fingerprints it found, cached 30 s (single flight), stale for 10 minutes when
 * the database is slow or the breaker is open. Never throws: null when nothing is known.
 */

const eg = require("./errorGroups");
const { createCachedLoader } = require("./dbLoad/cachedLoader");

const WINDOW_MS = 60 * 60 * 1000;
const ROW_CAP = 2000;
const TIMEOUT_MS = 4000;

function timeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(Object.assign(new Error("timeout"), { code: "TIMEOUT" })), ms);
    Promise.resolve(promise).then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      }
    );
  });
}

async function loadSummary(supabase, now = Date.now()) {
  const since = new Date(now - WINDOW_MS).toISOString();
  const query = (cols) =>
    supabase.from("error_logs").select(cols).gte("timestamp", since).order("timestamp", { ascending: false }).limit(ROW_CAP);
  let res = await timeout(query("id, message, stack, timestamp, user_id, fingerprint"), TIMEOUT_MS);
  // Before 20261101_error_groups.sql there is no fingerprint column: computed here instead.
  if (res.error) res = await timeout(query("id, message, stack, timestamp, user_id"), TIMEOUT_MS);
  if (res.error) throw res.error;
  const rows = res.data || [];
  const fps = [...new Set(rows.map((r) => r.fingerprint || eg.fingerprint(r.message, r.stack)))];
  let states = new Map();
  if (fps.length) {
    const st = await timeout(
      supabase.from("error_group_state").select("fingerprint, status, resolved_at").in("fingerprint", fps.slice(0, 500)),
      TIMEOUT_MS
    ).catch(() => ({ data: null }));
    states = new Map((st?.data || []).map((r) => [r.fingerprint, r]));
  }
  return { ...eg.recentOpenSummary(rows, states, { now, windowMs: WINDOW_MS }), capped: rows.length >= ROW_CAP, at: new Date(now).toISOString() };
}

let loader = null;
function getLoader(supabase) {
  if (!loader) {
    loader = createCachedLoader({
      name: "errorPulse",
      ttlMs: process.env.NODE_ENV === "test" ? 0 : 30_000,
      staleMs: 10 * 60_000,
      max: 1,
      load: () => loadSummary(supabase),
    });
  }
  return loader;
}

/** { events, issues, users, top, capped, at } for the last hour, or null (never throws). */
async function lastHour(supabase) {
  try {
    return await getLoader(supabase).get("hour");
  } catch {
    return null;
  }
}

module.exports = { lastHour, loadSummary, WINDOW_MS, ROW_CAP, __resetForTests: () => (loader = null) };
