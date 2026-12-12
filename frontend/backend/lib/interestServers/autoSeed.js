"use strict";

/**
 * Creates the official interest servers (content/interestServers.js) that do not exist yet,
 * through the same code as `node backend/scripts/seedInterestServers.cjs --apply`, so nobody
 * has to run the script by hand with the service key.
 *
 * Leader only, 90 s after start. One read of public.interest_servers per attempt; when every
 * content key already has a server nothing is written (existing servers are never refreshed
 * here: run the script for that). A missing table (migration 20261212f not applied) waits for
 * the next attempt; attempts stop after the first full success. A key whose row exists but is
 * switched off (active = false) counts as seeded and is left alone.
 *
 * INTEREST_SERVERS_AUTOSEED=off disables it; never under NODE_ENV=test.
 */

const FIRST_DELAY_MS = 90 * 1000;
const RETRY_MS = 60 * 60 * 1000;
const MAX_ATTEMPTS = 24;

/** Content keys that have no catalog row with a server yet. */
function missingKeys(contentKeys, rows) {
  const seeded = new Set((rows || []).filter((r) => r && r.server_id).map((r) => r.key));
  return contentKeys.filter((k) => !seeded.has(k));
}

let timer = null;

async function attempt() {
  const supabase = require("../../db/supabase");
  const { INTEREST_SERVERS } = require("../../content/interestServers");
  const { data, error } = await supabase.from("interest_servers").select("key, server_id");
  if (error) return { done: false, reason: "not_ready" };
  const missing = missingKeys(INTEREST_SERVERS.map((e) => e.key), data);
  if (!missing.length) return { done: true, created: 0 };
  const { main } = require("../../scripts/seedInterestServers.cjs");
  const summary = await main({ apply: true, only: new Set(missing) });
  return { done: true, created: summary.filter((s) => s.action === "create").length };
}

function start() {
  if (process.env.NODE_ENV === "test") return;
  if (String(process.env.INTEREST_SERVERS_AUTOSEED || "").toLowerCase() === "off") return;
  if (timer) return;
  let cluster = null;
  try {
    cluster = require("../cluster");
  } catch {
    cluster = null;
  }
  let attempts = 0;
  const tick = async () => {
    timer = null;
    attempts += 1;
    let again = true;
    try {
      if (cluster && typeof cluster.isLeader === "function" && !cluster.isLeader()) {
        again = true;
      } else {
        const res = await attempt();
        if (res.done) {
          again = false;
          if (res.created) console.log(`[interestServers] created ${res.created} interest server(s)`);
        }
      }
    } catch (err) {
      console.warn("[interestServers] auto seed failed:", err?.message || err);
    }
    if (again && attempts < MAX_ATTEMPTS) {
      timer = setTimeout(tick, RETRY_MS);
      timer.unref?.();
    }
  };
  timer = setTimeout(tick, FIRST_DELAY_MS);
  timer.unref?.();
}

module.exports = { start, missingKeys, _attempt: attempt };
