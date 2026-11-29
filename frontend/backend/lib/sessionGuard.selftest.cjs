"use strict";

process.env.SUPABASE_URL = process.env.SUPABASE_URL || "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "placeholder";

const { decideSession, SESSION_LESS_ACCEPT_BEFORE_MS } = require("./sessionGuard");

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const before = Math.floor((SESSION_LESS_ACCEPT_BEFORE_MS - 86_400_000) / 1000);
const after = Math.floor((SESSION_LESS_ACCEPT_BEFORE_MS + 86_400_000) / 1000);

assert(decideSession({ sub: "u", iat: before }).ok, "legacy token without sid stays valid");
const fresh = decideSession({ sub: "u", iat: after });
assert(!fresh.ok && fresh.code === "SESSION_REQUIRED", "new token without sid is rejected");

const missing = decideSession({ sub: "u", sid: "gone", iat: after }, { activeIds: new Set(["other"]) });
assert(!missing.ok && missing.code === "SESSION_REVOKED", "sid missing from active sessions is revoked");

const present = decideSession({ sub: "u", sid: "live", iat: after }, { activeIds: ["live"] });
assert(present.ok, "sid still in active sessions is allowed");

const supabase = require("../db/supabase");
const { sessionAllowed } = require("./sessionGuard");
supabase.from = () => ({
  select() { return this; },
  eq() { return this; },
  maybeSingle: async () => {
    throw new Error("db down");
  },
});

(async () => {
  const failed = await sessionAllowed({ sub: "u", sid: "sid-1", iat: after });
  assert(!failed.ok && failed.code === "SESSION_CHECK_FAILED", "lookup failure is closed");

  // DB incident 29 Nov 2026: one read per user for a whole reconnect wave, the last known
  // list while the database fails, and a re-read for a sid that is not in an older list.
  const { invalidateSessionCache } = require("./sessionGuard");
  let reads = 0;
  let mode = "ok";
  let sessions = [{ id: "sid-a" }];
  supabase.from = () => ({
    select() { return this; },
    eq() { return this; },
    maybeSingle: async () => {
      reads += 1;
      await new Promise((r) => setTimeout(r, 5));
      if (mode === "down") return { data: null, error: { code: "DB_CIRCUIT_OPEN", message: "busy" } };
      return { data: { active_sessions: sessions }, error: null };
    },
  });
  const tok = (sid) => ({ sub: "w", sid, iat: after });
  const wave = await Promise.all(Array.from({ length: 12 }, () => sessionAllowed(tok("sid-a"))));
  assert(wave.every((r) => r.ok), "every request of the wave is allowed");
  assert(reads === 1, `a wave of 12 checks reads the row once (read ${reads})`);
  assert((await sessionAllowed(tok("sid-a"))).ok && reads === 1, "cached afterwards");

  mode = "down";
  invalidateSessionCache("w");
  // An invalidated entry is gone: a failing database cannot vouch for it.
  const gone = await sessionAllowed(tok("sid-a"));
  assert(!gone.ok && gone.code === "SESSION_CHECK_FAILED", "no list known: closed");
  mode = "ok";
  await sessionAllowed(tok("sid-a"));
  // Stale on error: past the 60 s TTL but younger than 10 min, a failing re-read keeps the
  // last known list (a slow database does not sign everybody out with 503s).
  const { __setNowForTests } = require("./sessionGuard");
  let clock = Date.now();
  __setNowForTests(() => clock);
  clock += 2 * 60_000;
  mode = "down";
  const stale = await sessionAllowed(tok("sid-a"));
  assert(stale.ok, "an expired list still answers while the database fails");
  clock += 20 * 60_000;
  const tooOld = await sessionAllowed(tok("sid-a"));
  assert(!tooOld.ok && tooOld.code === "SESSION_CHECK_FAILED", "past 10 min: closed again");
  mode = "ok";
  __setNowForTests(null);
  invalidateSessionCache("w");
  await sessionAllowed(tok("sid-a"));

  // Unknown sid: one re-read (a session created a moment ago), then the answer stands.
  sessions = [{ id: "sid-a" }, { id: "sid-new" }];
  const r0 = reads;
  const { _cacheForTests } = require("./sessionGuard");
  const e = _cacheForTests.peek("w");
  e.at -= 10_000; // listed a while ago
  const fresh = await sessionAllowed(tok("sid-new"));
  assert(fresh.ok && reads === r0 + 1, "a sid missing from an older list is read once more");
  const revoked = await sessionAllowed(tok("sid-zzz"));
  assert(!revoked.ok && revoked.code === "SESSION_REVOKED" && reads === r0 + 1, "a list read just now is trusted");
  console.log("sessionGuard.selftest.cjs: ok");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
