"use strict";

/**
 * Automatic special badges (lib/autoBadges): switches (default off, everything off before the
 * migration), idempotent grants, max_holders, a taken-back badge is never given again, the
 * `via: "auto"` + reason payload through the usual deferred delivery, the hooks, the sweeper
 * guards and the admin routes (list / toggle / run, audited, 409 / 503).
 *
 * The database side (special_badge_auto_grant, special_badge_grant, special_badge_pending) is
 * modelled here in JS with the same rules as 20261205_auto_badges.sql; autoBadges.db.test.cjs
 * runs the real SQL when a Postgres is available.
 */

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";

const http = require("http");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const U = (n) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ADMIN = U(1);
const USER = U(2); // active on 29 Ekim, online
const U3 = U(3); // active on 29 Ekim, offline
const U4 = U(4); // 29 Ekim badge was taken back
const U5 = U(5); // already holds it
const U6 = U(6); // banned
const U7 = U(7); // active on the 28th only
const ist = (local) => Date.parse(`${local}:00+03:00`);
const EKIM29_NOON = ist("2026-10-29T12:00");
const TODAY = ist("2026-12-05T12:00");

const supabasePath = require.resolve("../db/supabase");
const fake = createFakeSupabase({
  users: [
    { id: ADMIN, username: "demir", is_admin: true, active_sessions: [{ id: "s-a" }], created_at: "2026-04-01T10:00:00Z" },
    { id: USER, username: "ayse", is_admin: false, active_sessions: [{ id: "s-u" }], created_at: "2026-04-02T10:00:00Z" },
    { id: U3, username: "mert", created_at: "2026-04-03T10:00:00Z" },
    { id: U4, username: "can", created_at: "2026-04-04T10:00:00Z" },
    { id: U5, username: "ece", created_at: "2026-04-05T10:00:00Z" },
    { id: U6, username: "spam", is_banned: true, created_at: "2026-04-06T10:00:00Z" },
    { id: U7, username: "zeyno", created_at: "2026-04-07T10:00:00Z" },
  ],
  special_badges: [
    { id: "ekim29", max_holders: null, active: true },
    { id: "ilk100", max_holders: 2, active: true }, // scaled down: 2 seats
    { id: "ilkarama", max_holders: null, active: true },
    { id: "hergun", max_holders: null, active: true },
    { id: "gece", max_holders: null, active: true },
  ],
  user_active_days: [
    { user_id: USER, day: "2026-10-29" },
    { user_id: U3, day: "2026-10-29" },
    { user_id: U4, day: "2026-10-29" },
    { user_id: U5, day: "2026-10-29" },
    { user_id: U6, day: "2026-10-29" },
    { user_id: U7, day: "2026-10-28" },
  ],
  user_special_badges: [
    { id: "row-u4", user_id: U4, badge_id: "ekim29", serial: 1, source: "admin", revoked_at: "2026-11-01T10:00:00Z", notified_at: "2026-11-01T10:00:00Z" },
    { id: "row-u5", user_id: U5, badge_id: "ekim29", serial: 2, source: "promo", revoked_at: null, notified_at: "2026-11-01T10:00:00Z" },
  ],
  auto_badge_rules: [
    { badge_id: "ekim29", enabled: false, last_granted: 0, total_granted: 0 },
    { badge_id: "ilk100", enabled: false, last_granted: 0, total_granted: 0 },
  ],
  shop_items: [],
  user_inventory: [],
});
const T = fake._tables;
const rowsOf = (name) => (T[name] = T[name] || { rows: [] }).rows;

// ---- JS model of the SQL ------------------------------------------------------------------------
const calls = [];
let rowSeq = 0;
function modelGrant(userId, badgeId) {
  const badge = rowsOf("special_badges").find((b) => b.id === badgeId);
  if (!badge) return { ok: false, error: "badge_not_found" };
  if (!badge.active) return { ok: false, error: "badge_inactive" };
  const live = rowsOf("user_special_badges").filter((r) => r.badge_id === badgeId && r.revoked_at == null);
  if (live.some((r) => r.user_id === userId)) return { ok: true, granted: false, error: "owned" };
  let serial;
  if (badge.max_holders != null) {
    if (live.length >= badge.max_holders) return { ok: false, error: "taken" };
    const used = new Set(live.map((r) => r.serial));
    for (serial = 1; used.has(serial); serial += 1);
  } else {
    serial = Math.max(0, ...rowsOf("user_special_badges").filter((r) => r.badge_id === badgeId).map((r) => r.serial)) + 1;
  }
  rowSeq += 1;
  const id = `bbbbbbbb-0000-4000-8000-${String(rowSeq).padStart(12, "0")}`;
  rowsOf("user_special_badges").push({ id, user_id: userId, badge_id: badgeId, serial, source: "auto", revoked_at: null, notified_at: null, granted_at: new Date().toISOString(), auto_reason: null });
  return { ok: true, granted: true, serial, id };
}
const RPC = {
  special_badge_auto_grant({ p_badge_id: badgeId, p_items: items }) {
    const sw = rowsOf("auto_badge_rules").find((r) => r.badge_id === badgeId);
    if (!sw?.enabled) return { ok: false, error: "rule_disabled", granted: 0, results: [] };
    const results = [];
    let granted = 0;
    for (const it of items.slice(0, 200)) {
      const user = rowsOf("users").find((u) => u.id === it.u && !u.deleted_at && !u.is_banned);
      if (!user) { results.push({ u: it.u, granted: false, error: "user_not_found" }); continue; }
      if (rowsOf("user_special_badges").some((r) => r.user_id === it.u && r.badge_id === badgeId && r.revoked_at != null)) {
        results.push({ u: it.u, granted: false, error: "revoked" });
        continue;
      }
      const res = modelGrant(it.u, badgeId);
      if (res.granted) {
        rowsOf("user_special_badges").find((r) => r.id === res.id).auto_reason = it.r && typeof it.r === "object" ? it.r : null;
        granted += 1;
        results.push({ u: it.u, granted: true, serial: res.serial, rowId: res.id });
      } else {
        results.push({ u: it.u, granted: false, error: res.error || "unknown" });
        if (["taken", "badge_inactive", "badge_not_found"].includes(res.error)) break;
      }
    }
    if (granted) sw.total_granted = (sw.total_granted || 0) + granted;
    return { ok: true, granted, results };
  },
  special_badge_pending({ p_user_id: userId }) {
    const mine = rowsOf("user_special_badges").filter((r) => r.user_id === userId && r.notified_at == null && r.revoked_at == null);
    return {
      granted: mine.map((r) => ({ rowId: r.id, id: r.badge_id, serial: r.serial, via: r.source, from: null, autoReason: r.auto_reason || null, at: r.granted_at })),
      revoked: [],
    };
  },
  special_badge_mark_notified({ p_user_id: userId, p_row_ids: ids }) {
    let n = 0;
    for (const r of rowsOf("user_special_badges")) if (r.user_id === userId && ids.includes(r.id) && !r.notified_at) { r.notified_at = new Date().toISOString(); n += 1; }
    return n;
  },
};
fake.rpc = async (name, args) => {
  calls.push({ name, args });
  if (!RPC[name]) return { data: null, error: null };
  return { data: RPC[name](args), error: null };
};
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const { signToken } = require("../config/jwt");
const state = require("../runtime/sharedState");
const auto = require("../lib/autoBadges");
const adminRouter = require("../routes/admin");
const publicBadgeRouter = require("../routes/specialBadges");

const emitted = [];
const rooms = new Map([[`user:${USER}`, new Set(["sock-u"])]]);
const io = {
  emit: (event, payload) => emitted.push({ room: "*", event, payload }),
  to: (room) => ({ emit: (event, payload) => emitted.push({ room, event, payload }) }),
  sockets: { adapter: { rooms }, sockets: new Map() },
};

let now = TODAY;
let breaker = false;
let leader = true;
const quiet = { warn() {}, error() {}, log() {} };
const useDeps = (over = {}) => auto._setDeps({ now: () => now, breakerOpen: () => breaker, isLeader: () => leader, log: quiet, ...over });

function assert(c, msg) {
  if (!c) throw new Error("FAIL: " + msg);
}
const grantCalls = () => calls.filter((c) => c.name === "special_badge_auto_grant");
const liveRows = (badgeId) => rowsOf("user_special_badges").filter((r) => r.badge_id === badgeId && r.revoked_at == null);
const setSwitch = (id, enabled) => {
  const row = rowsOf("auto_badge_rules").find((r) => r.badge_id === id);
  if (row) row.enabled = enabled;
  else rowsOf("auto_badge_rules").push({ badge_id: id, enabled, last_granted: 0, total_granted: 0 });
};

async function call(base, method, path, { body, token } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

async function run() {
  useDeps();
  auto._reset();

  // ---- 1) before the migration: everything off, nothing queried or granted -----------------------
  const premig = createFakeSupabase({ users: [] }, { missingTables: ["auto_badge_rules"] });
  let premigRpc = 0;
  premig.rpc = async () => { premigRpc += 1; return { data: null, error: { code: "PGRST202", message: "Could not find the function" } }; };
  useDeps({ db: () => premig });
  auto._reset();
  let list = await auto.listRules({ counts: true });
  assert(list.ready === false && list.rules.length === require("../lib/autoBadges/rules").RULES.length && list.rules.every((r) => r.enabled === false && r.eligible === null), "pre-migration: ready false, all off, no counts");
  assert((await auto.noteActive(USER, { now: EKIM29_NOON })).every((r) => r === null), "pre-migration hook grants nothing");
  assert((await auto.runRule("ekim29")).error === "not_ready", "pre-migration run = not_ready");
  let threw = null;
  try { await auto.setEnabled("ekim29", true, ADMIN); } catch (e) { threw = e.code; }
  assert(threw === "not_ready", "pre-migration toggle = not_ready");
  assert((await auto.tick({ io, now: EKIM29_NOON })).online === 0, "pre-migration tick is a no-op");
  assert(premigRpc === 0, "no grant call before the migration");

  // ---- 2) switch off: no grant call at all -------------------------------------------------------
  useDeps();
  auto._reset();
  assert((await auto.noteActive(USER, { io, now: EKIM29_NOON })).every((r) => r === null), "off: hook grants nothing");
  assert((await auto.noteCallAnswered([USER, U3], { io })).every((r) => r === null), "off: call hook grants nothing");
  assert((await auto.runRule("ekim29", { io })).error === "rule_disabled", "off: run refused");
  assert(grantCalls().length === 0, "off: special_badge_auto_grant never called");
  const dry = await auto.runRule("ekim29", { dryRun: true });
  assert(dry.ok && dry.eligible === 3 && dry.holding === 1 && dry.revoked === 1, `dry run counts: ${JSON.stringify(dry)}`);
  // The database refuses too (a stale switch cache cannot grant).
  const direct = await auto.grantFor("ekim29", [{ userId: USER, facts: { activeDay: "2026-10-29" } }], { io });
  assert(direct.stopped === "rule_disabled" && direct.granted.length === 0 && liveRows("ekim29").length === 1, "off in the DB = nothing granted");

  // ---- 3) on: hook grants once, payload carries via auto + reason ---------------------------------
  setSwitch("ekim29", true);
  auto._reset();
  calls.length = 0;
  emitted.length = 0;
  const hook = await auto.noteActive(USER, { io, now: EKIM29_NOON });
  const got = hook.find(Boolean);
  assert(got && got.granted.length === 1 && got.granted[0].userId === USER, "on: hook grants the active person");
  const ev = emitted.find((e) => e.room === `user:${USER}` && e.event === "special-badge:granted");
  assert(ev && ev.payload.id === "ekim29" && ev.payload.via === "auto", "online person gets special-badge:granted via auto");
  assert(ev.payload.reason?.key === "badges.auto.ekim29" && ev.payload.reason.vars.year === 2026, `reason in the payload: ${JSON.stringify(ev.payload.reason)}`);
  assert(typeof ev.payload.grantedAt === "string" && Number.isFinite(Date.parse(ev.payload.grantedAt)), "payload carries grantedAt (closed card when it came while away)");
  assert(liveRows("ekim29").find((r) => r.user_id === USER).notified_at, "delivered row is marked notified");
  // idempotent: the same hook again costs no grant call, a direct retry is refused by the DB
  calls.length = 0;
  await auto.noteActive(USER, { io, now: EKIM29_NOON });
  assert(grantCalls().length === 0, "a second hook is remembered (no query)");
  const again = await auto.grantFor("ekim29", [{ userId: USER, facts: { activeDay: "2026-10-29" } }], { io });
  assert(again.granted.length === 0 && again.skipped.owned === 1, "a second grant is refused (owned)");
  assert(liveRows("ekim29").filter((r) => r.user_id === USER).length === 1, "still one row");
  // outside the window: no grant call
  calls.length = 0;
  await auto.noteActive(U7, { io, now: ist("2026-10-30T12:00") });
  assert(grantCalls().length === 0, "closed window: pure check, no query");

  // ---- 4) admin routes ---------------------------------------------------------------------------
  const app = express();
  app.set("io", io);
  app.use(express.json());
  app.use("/api/admin", adminRouter);
  app.use("/api/special-badges", publicBadgeRouter);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const admin = signToken({ id: ADMIN, username: "demir", sid: "s-a" });
  const user = signToken({ id: USER, username: "ayse", sid: "s-u" });
  try {
    for (const [m, p, body] of [["GET", "/api/admin/special-badges/auto"], ["PUT", "/api/admin/special-badges/auto/ilk100", { enabled: true }], ["POST", "/api/admin/special-badges/auto/ilk100/run", {}]]) {
      assert((await call(base, m, p, { body })).status === 401, `anonymous refused: ${m} ${p}`);
      assert((await call(base, m, p, { body, token: user })).status === 403, `non-admin refused: ${m} ${p}`);
    }
    // public list of the rules that are on ("Sıradaki" card): signed-in only, ids only
    assert((await call(base, "GET", "/api/special-badges/auto")).status === 401, "public auto list needs a session");
    let r = await call(base, "GET", "/api/special-badges/auto", { token: user });
    assert(r.status === 200 && Array.isArray(r.body.enabled) && r.body.enabled.includes("ekim29") && !r.body.enabled.includes("ilk100"), `public auto list: ${JSON.stringify(r.body)}`);
    r = await call(base, "GET", "/api/admin/special-badges/auto?counts=1&fresh=1", { token: admin });
    assert(r.status === 200 && r.body.ready === true && r.body.rules.length === require("../lib/autoBadges/rules").RULES.length, "list");
    const ek = r.body.rules.find((x) => x.id === "ekim29");
    assert(ek.enabled === true && ek.eligible === 2 && ek.holding === 2 && ek.revoked === 1, `ekim29 counts: ${JSON.stringify(ek)}`);
    assert(r.body.skipped.some((s) => s.id === "og" && s.why === "no_data_2025"), "skipped list with reasons");

    r = await call(base, "POST", "/api/admin/special-badges/auto/ilk100/run", { token: admin, body: {} });
    assert(r.status === 409 && r.body.error === "rule_disabled", "run of an off rule = 409");
    r = await call(base, "PUT", "/api/admin/special-badges/auto/nope", { token: admin, body: { enabled: true } });
    assert(r.status === 404, "unknown rule = 404");
    r = await call(base, "PUT", "/api/admin/special-badges/auto/ilk100", { token: admin, body: { enabled: "yes" } });
    assert(r.status === 400, "enabled must be a boolean");

    const auditBefore = state.auditLog.length;
    r = await call(base, "PUT", "/api/admin/special-badges/auto/ilk100", { token: admin, body: { enabled: true } });
    assert(r.status === 200 && r.body.enabled === true && rowsOf("auto_badge_rules").find((x) => x.badge_id === "ilk100").enabled === true, "toggle on");
    assert(state.auditLog[0].action === "special_badge_auto_toggle" && state.auditLog.length === auditBefore + 1, "toggle audited");

    // max_holders: ilk100 has 2 seats; the first 100 accounts are 7 here (U6 banned)
    emitted.length = 0;
    r = await call(base, "POST", "/api/admin/special-badges/auto/ilk100/run", { token: admin, body: {} });
    assert(r.status === 200 && r.body.granted === 2 && r.body.stopped === "taken", `run stops at max_holders: ${JSON.stringify(r.body)}`);
    assert(liveRows("ilk100").length === 2, "never more than max_holders");
    assert(state.auditLog[0].action === "special_badge_auto_run" && state.auditLog[0].meta?.granted === 2, "run audited with the count");
    assert(liveRows("ilk100").every((row) => row.source === "auto" && row.auto_reason?.key === "badges.auto.ilk100"), "rows are source auto with the reason");
    const sw = rowsOf("auto_badge_rules").find((x) => x.badge_id === "ilk100");
    assert(sw.last_run_at && sw.last_granted === 2 && sw.total_granted === 2, "run recorded on the switch row");
    const ilkEv = emitted.find((e) => e.event === "special-badge:granted" && e.payload.id === "ilk100");
    assert(!ilkEv || (ilkEv.room === `user:${USER}` && ilkEv.payload.reason.vars.rank >= 1), "only online holders are told now");
    r = await call(base, "POST", "/api/admin/special-badges/auto/ilk100/run", { token: admin, body: {} });
    assert(r.status === 200 && r.body.granted === 0 && liveRows("ilk100").length === 2, "full badge: nothing more");

    // ---- 5) run ekim29: the rest of the active people; revoked and banned stay out ---------------
    r = await call(base, "POST", "/api/admin/special-badges/auto/ekim29/run", { token: admin, body: {} });
    assert(r.status === 200 && r.body.granted === 1 && r.body.skipped.user_not_found === 1, `ekim29 run: ${JSON.stringify(r.body)}`);
    assert(liveRows("ekim29").some((x) => x.user_id === U3) && !liveRows("ekim29").some((x) => x.user_id === U6), "U3 got it, banned U6 did not");
    assert(!liveRows("ekim29").some((x) => x.user_id === U4), "taken back: never given again (run)");
    const rev = await auto.grantFor("ekim29", [{ userId: U4, facts: { activeDay: "2026-10-29" } }], { io });
    assert(rev.granted.length === 0 && rev.skipped.revoked === 1, "taken back: never given again (direct)");
    assert(!liveRows("ekim29").some((x) => x.user_id === U7), "the 28th does not count");

    // U3 was offline: the row waits unnotified and the next connect delivers it with the reason
    const u3row = liveRows("ekim29").find((x) => x.user_id === U3);
    assert(u3row.notified_at == null, "offline: row stays unnotified");
    const sockEmits = [];
    const sock = { emit: (event, payload) => sockEmits.push({ event, payload }) };
    await require("../lib/specialBadgeNotify").deliverPending(io, U3, { socket: sock });
    const u3ev = sockEmits.find((e) => e.event === "special-badge:granted" && e.payload.id === "ekim29");
    assert(u3ev && u3ev.payload.via === "auto" && u3ev.payload.reason.key === "badges.auto.ekim29" && u3ev.payload.reason.vars.year === 2026, "deferred delivery carries via auto + reason");

    // ---- 6) off again: nothing more ----------------------------------------------------------------
    r = await call(base, "PUT", "/api/admin/special-badges/auto/ekim29", { token: admin, body: { enabled: false } });
    assert(r.status === 200 && r.body.enabled === false, "toggle off");
    auto._reset();
    calls.length = 0;
    await auto.noteActive(U7, { io, now: EKIM29_NOON });
    assert(grantCalls().length === 0, "off again: no grant call");
    r = await call(base, "POST", "/api/admin/special-badges/auto/ekim29/run", { token: admin, body: {} });
    assert(r.status === 409, "off again: run refused");

    // ---- 7) pre-migration through the routes -------------------------------------------------------
    useDeps({ db: () => premig });
    auto._reset();
    r = await call(base, "GET", "/api/admin/special-badges/auto?counts=1", { token: admin });
    assert(r.status === 200 && r.body.ready === false && r.body.rules.every((x) => !x.enabled), "route list before the migration");
    r = await call(base, "PUT", "/api/admin/special-badges/auto/ekim29", { token: admin, body: { enabled: true } });
    assert(r.status === 503 && r.body.error === "not_ready", "route toggle before the migration = 503");
    r = await call(base, "POST", "/api/admin/special-badges/auto/ekim29/run", { token: admin, body: {} });
    assert(r.status === 503, "route run before the migration = 503");
  } finally {
    server.close();
  }

  // ---- 8) the other hooks: pure checks first ---------------------------------------------------------
  useDeps();
  auto._reset();
  setSwitch("hergun", true);
  setSwitch("gece", true);
  setSwitch("ilkarama", true);
  calls.length = 0;
  assert((await auto.noteDailyClaim(USER, 99)) === null && grantCalls().length === 0, "99-day streak: no query");
  const her = await auto.noteDailyClaim(USER, 100, { io });
  assert(her?.granted.length === 1, "100-day streak grants hergun");
  calls.length = 0;
  assert((await auto.noteVoiceBeat(USER, { io, now: ist("2026-11-02T04:00") })) === null && grantCalls().length === 0, "04:00: no query");
  const night = await auto.noteVoiceBeat(USER, { io, now: ist("2026-11-02T03:20") });
  assert(night?.granted.length === 1, "03:20 voice grants gece");
  const calls2 = await auto.noteCallAnswered([USER, U3], { io });
  assert(calls2.filter((x) => x?.granted.length === 1).length === 2, "answered call grants ilkarama to both");
  // breaker open: hooks stand down
  breaker = true;
  setSwitch("ekim29", true);
  auto._reset();
  calls.length = 0;
  await auto.noteActive(U7, { io, now: EKIM29_NOON });
  assert(grantCalls().length === 0, "breaker open: hooks grant nothing");

  // ---- 9) sweeper ---------------------------------------------------------------------------------------
  assert(JSON.stringify(await auto.tick({ io, now: EKIM29_NOON })) === JSON.stringify({ online: 0, rules: {} }), "breaker open: tick does nothing");
  breaker = false;
  leader = false;
  rooms.set(`user:${U7}`, new Set(["sock-7"]));
  auto._reset();
  calls.length = 0;
  emitted.length = 0;
  const t1 = await auto.tick({ io, now: EKIM29_NOON });
  assert(t1.online === 1 && Object.keys(t1.rules).length === 0, `follower: online sweep only: ${JSON.stringify(t1)}`);
  assert(liveRows("ekim29").some((x) => x.user_id === U7), "online on 29 Ekim = granted by the sweep");
  assert(emitted.some((e) => e.room === `user:${U7}` && e.payload?.reason?.key === "badges.auto.ekim29"), "sweep grant delivered live");
  leader = true;
  auto._reset();
  const t2 = await auto.tick({ io, now: TODAY });
  assert(t2.online === 0 && t2.rules.hergun === 0 && t2.rules.gece === 0 && t2.rules.ilkarama === 0, `leader runs due backfills: ${JSON.stringify(t2)}`);
  assert(!("ekim29" in t2.rules) && !("ilk100" in t2.rules), "rules an admin ran today (stored last_run_at) are not due");
  const t3 = await auto.tick({ io, now: TODAY + 60_000 });
  assert(Object.keys(t3.rules).length === 0, `nothing due again a minute later: ${JSON.stringify(t3)}`);
  const t4 = await auto.tick({ io, now: TODAY + 7 * 3600_000 });
  assert("ekim29" in t4.rules && "hergun" in t4.rules && !("gece" in t4.rules), `due again after everyMs: ${JSON.stringify(t4)}`);
  const start = auto.start;
  assert(typeof start === "function", "start exported");
  auto.start(io); // NODE_ENV=test: no timer, must not keep the process alive

  console.log("autoBadges.integration.test.cjs: ok");
}

run().then(() => process.exit(0)).catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
