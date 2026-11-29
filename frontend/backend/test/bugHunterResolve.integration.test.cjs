"use strict";

/**
 * Bug Avcısı on "resolved" (owner decision 29 Nov 2026: "ver") over real HTTP with the fake
 * Supabase (special badge RPCs emulated here):
 *  - an unconfirmed bug report marked resolved: the sender gets the EXISTING #11 through the
 *    admin grant path (source admin, the resolving admin as actor, note bughunt:resolved:<id>),
 *    a special_badge_grant audit entry (trigger resolved), level I from history, the badge
 *    popup at once when online and the generic "resolved" notification as before; no DesCoin,
 *    no confirmation row; the admin's answer carries bugHunter.badge "new"
 *  - idempotency: a second resolved report of the same person, and a reopen + resolve of the
 *    same report, grant nothing more and write no second audit entry ("owned")
 *  - offline sender: granted, the popup waits for the next connect
 *  - not granted: other categories, the admin's own report, a confirmed-then-undone report
 *  - a promo holder keeps their badge (not marked as given here)
 *  - a later confirmation of the same person: one more bug on the same badge; its undo never
 *    takes back the badge the resolve gave
 */

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";

const http = require("http");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const OWNER = id(1);
const AYSE = id(10);
const MERT = id(11);
const DENIZ = id(12);
const PROMO = id(13);
const F = (n) => id(500 + n);

const TOTP_ON = { totp_enabled_at: "2026-10-01T00:00:00.000Z", totp_secret_enc: "enc" };
const user = (uid, username, extra = {}) => ({ id: uid, username, display_name: username, is_admin: false, is_banned: false, descoin_balance: 0, active_sessions: [{ id: `s-${username}` }], created_at: "2026-01-01T00:00:00.000Z", language: "tr", ...extra });
const feedback = (n, uid, username, extra = {}) => ({
  id: F(n), user_id: uid, username, category: "bug", kind: "bug", priority: "medium", status: "in_progress", viewed: true,
  subject: `Hata ${n}`, message: `Hata ${n}: ekran donuyor`, attachments: [], platform: "web", app_version: "4.2.2",
  admin_replies: [], created_at: `2026-11-${String(10 + n).padStart(2, "0")}T10:00:00.000Z`, updated_at: "2026-11-20T10:00:00.000Z", ...extra,
});

const fake = createFakeSupabase({
  users: [
    user(OWNER, "admin", { is_admin: true, ...TOTP_ON }),
    user(AYSE, "ayse"),
    user(MERT, "mert"),
    user(DENIZ, "deniz"),
    user(PROMO, "promolu"),
  ],
  user_feedback: [
    feedback(1, AYSE, "ayse"),
    feedback(2, AYSE, "ayse"),
    feedback(3, DENIZ, "deniz"),
    feedback(4, MERT, "mert", { category: "idea", kind: null }),
    feedback(5, OWNER, "admin"),
    feedback(6, MERT, "mert"),
    feedback(7, PROMO, "promolu", { category: "security", kind: null }),
    feedback(8, AYSE, "ayse"),
  ],
  descoin_ledger: [],
  // F(6) was confirmed once, then undone: not a real bug.
  feedback_bug_reports: [{ feedback_id: F(6), user_id: MERT, severity: "low", credit: "first", duplicate_of: null, note: null, visual: false, round: 1, reward: 0, reward_state: "none", confirmed_at: "2026-11-21T10:00:00.000Z", undone_at: "2026-11-22T10:00:00.000Z", undo_reason: "bug değil" }],
  bug_hunter_levels: [],
}, { uniqueKeys: { feedback_bug_reports: ["feedback_id"] }, missingTables: ["admin_audit_views", "admin_audit_rules", "admin_audit_reviews", "admin_audit_notes"] });

const CATALOG = [{ id: "bughunter", no: 11, name: "Bug Hunter", tier: "epik", grantMode: "promo" }, { id: "glitch", no: 32, name: "Glitch", tier: "nadir", grantMode: "promo" }];
const badges = [];
let rowSeq = 0;
const live = (u, b) => badges.find((r) => r.user_id === u && r.badge_id === b && !r.revoked_at);
fake.rpc = async (name, a) => {
  switch (name) {
    case "special_badge_catalog":
      return { data: CATALOG.map((c) => ({ ...c, active: true, holders: badges.filter((r) => r.badge_id === c.id && !r.revoked_at).length })), error: null };
    case "special_badge_grant": {
      if (!CATALOG.some((c) => c.id === a.p_badge_id)) return { data: { ok: false, error: "badge_not_found" }, error: null };
      if (live(a.p_user_id, a.p_badge_id)) return { data: { ok: true, granted: false, error: "owned" }, error: null };
      const serial = badges.filter((r) => r.badge_id === a.p_badge_id).length + 1;
      const row = { id: id(9000 + ++rowSeq), user_id: a.p_user_id, badge_id: a.p_badge_id, serial, source: a.p_source, note: a.p_note, granted_by: a.p_actor_id, equipped: false, notified_at: null, revoked_at: null };
      badges.push(row);
      return { data: { ok: true, granted: true, serial, id: row.id }, error: null };
    }
    case "special_badge_revoke": {
      const row = live(a.p_user_id, a.p_badge_id);
      if (!row) return { data: { ok: false, error: "not_owned" }, error: null };
      Object.assign(row, { revoked_at: new Date().toISOString(), revoke_reason: a.p_reason, equipped: false, revoke_notified_at: null });
      return { data: { ok: true, serial: row.serial, wasEquipped: false }, error: null };
    }
    case "special_badge_pending":
      return { data: {
        granted: badges.filter((r) => r.user_id === a.p_user_id && !r.notified_at && !r.revoked_at).map((r) => ({ rowId: r.id, id: r.badge_id, serial: r.serial, via: r.source })),
        revoked: badges.filter((r) => r.user_id === a.p_user_id && r.revoked_at && !r.revoke_notified_at).map((r) => ({ rowId: r.id, id: r.badge_id, serial: r.serial, reason: r.revoke_reason })),
      }, error: null };
    case "special_badge_mark_notified": {
      let n = 0;
      for (const r of badges) {
        if (r.user_id !== a.p_user_id || !a.p_row_ids.includes(r.id)) continue;
        if (!r.revoked_at && !r.notified_at) { r.notified_at = new Date().toISOString(); n += 1; }
        if (r.revoked_at && !r.revoke_notified_at) { r.revoke_notified_at = new Date().toISOString(); n += 1; }
      }
      return { data: n, error: null };
    }
    case "special_badge_equipped_for":
      return { data: [], error: null };
    case "special_badge_user_badges":
      return { data: badges.filter((r) => r.user_id === a.p_user_id && !r.revoked_at).map((r) => ({ id: r.badge_id, serial: r.serial, grantedAt: "2026-11-29T10:00:00Z", via: r.source, equipped: r.equipped, grantedBy: null })), error: null };
    default:
      return { data: null, error: { message: `rpc ${name} not emulated` } };
  }
};
// "promolu" already holds #11 from a promo code.
badges.push({ id: id(8999), user_id: PROMO, badge_id: "bughunter", serial: 1, source: "promo", note: null, equipped: false, notified_at: "2026-11-01T00:00:00Z", revoked_at: null });

const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const { signToken, signStepUpToken } = require("../config/jwt");
const adminRouter = require("../routes/admin");
const state = require("../runtime/sharedState");
const specialBadges = require("../lib/specialBadges");

function assert(c, msg) {
  if (!c) throw new Error("FAIL: " + msg);
}

const emitted = [];
// ayse and mert are online; deniz is not.
const rooms = new Map([[`user:${AYSE}`, new Set(["sock-ayse"])], [`user:${MERT}`, new Set(["sock-mert"])]]);
const io = {
  to(room) {
    return { emit: (event, payload) => emitted.push({ room, event, payload }), to: () => ({ emit: () => {} }) };
  },
  in() {
    return { fetchSockets: async () => [] };
  },
  emit() {},
  sockets: { sockets: new Map(), adapter: { rooms } },
};

async function call(base, method, path, { body, token, stepUp } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(stepUp ? { "X-Admin-Step-Up": stepUp } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const raw = await res.text();
  let json = {};
  try { json = JSON.parse(raw); } catch { json = {}; }
  return { status: res.status, body: json, raw };
}

const T = fake._tables;
const level = (uid) => T.bug_hunter_levels.rows.find((r) => r.user_id === uid);
const audits = (action) => state.auditLog.filter((e) => e.action === action);
const bhRows = (uid) => badges.filter((r) => r.user_id === uid && r.badge_id === "bughunter");
const tick = () => new Promise((r) => setTimeout(r, 40));

async function run() {
  const app = express();
  app.use(express.json());
  app.set("io", io);
  app.use("/api/admin", adminRouter);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const tok = signToken({ id: OWNER, username: "admin", sid: "s-admin" });
  const step = signStepUpToken({ id: OWNER, sid: "s-admin" });
  const A = { token: tok, stepUp: step };
  const setStatus = (n, status) => call(base, "PATCH", `/api/admin/feedback/${F(n)}`, { ...A, body: { status } });
  try {
    /* ---- an unconfirmed bug report marked resolved ---- */
    let r = await setStatus(1, "resolved");
    assert(r.status === 200 && r.body.feedback && r.body.feedback.status === "resolved", "resolve " + r.raw);
    assert(r.body.bugHunter && r.body.bugHunter.badge === "new" && r.body.bugHunter.username === "ayse", "admin answer says the badge was given " + r.raw);
    await tick();
    const b = live(AYSE, "bughunter");
    assert(b && b.source === "admin" && b.granted_by === OWNER && b.note === `bughunt:resolved:${F(1)}`, "#11 through the admin grant path " + JSON.stringify(b));
    let g = audits("special_badge_grant");
    assert(g.length === 1 && g[0].target === AYSE && g[0].meta.badgeId === "bughunter" && g[0].meta.via === "bug_hunter" && g[0].meta.trigger === "resolved" && g[0].meta.feedbackId === F(1), "grant audited " + JSON.stringify(g));
    const lv = level(AYSE);
    assert(lv && lv.level === 1 && lv.legacy_count === 1 && !lv.first_count && lv.badge_granted_at && lv.legacy_since === "2026-11-11T10:00:00.000Z", "level I from history " + JSON.stringify(lv));
    assert(emitted.some((e) => e.room === `user:${AYSE}` && e.event === "special-badge:granted" && e.payload.id === "bughunter"), "online sender sees the badge popup now");
    assert(b.notified_at, "popup delivered");
    assert(emitted.some((e) => e.room === `user:${AYSE}` && e.event === "feedback:update" && e.payload.status === "resolved"), "generic resolved notification as before");
    assert(T.descoin_ledger.rows.length === 0 && T.feedback_bug_reports.rows.length === 1, "no DesCoin, no confirmation row");
    const st = (await specialBadges.badgesForUser(AYSE)).find((x) => x.id === "bughunter");
    assert(st && st.level === 1 && st.bugs === 1, "profile shows Bug Hunter I " + JSON.stringify(st));

    /* ---- idempotency ---- */
    r = await setStatus(2, "resolved");
    assert(r.status === 200 && r.body.bugHunter && r.body.bugHunter.badge === "owned", "second report: already held " + r.raw);
    r = await setStatus(1, "in_progress");
    assert(r.status === 200 && !r.body.bugHunter, "reopen does nothing");
    r = await setStatus(1, "resolved");
    assert(r.status === 200 && r.body.bugHunter.badge === "owned", "resolve again: already held");
    assert(bhRows(AYSE).length === 1 && audits("special_badge_grant").length === 1, "one badge, one audit entry");
    assert(level(AYSE).legacy_count === 1 && level(AYSE).level === 1, "history not doubled " + JSON.stringify(level(AYSE)));

    /* ---- offline sender ---- */
    emitted.length = 0;
    r = await setStatus(3, "resolved");
    assert(r.body.bugHunter.badge === "new", "offline sender gets it too");
    await tick();
    assert(live(DENIZ, "bughunter") && !live(DENIZ, "bughunter").notified_at, "popup waits for the next connect");
    assert(!emitted.some((e) => e.event === "special-badge:granted"), "nothing sent to an offline sender");

    /* ---- not granted ---- */
    r = await setStatus(4, "resolved");
    assert(r.status === 200 && !r.body.bugHunter && !live(MERT, "bughunter"), "an idea is not a bug report");
    r = await setStatus(5, "resolved");
    assert(r.status === 200 && !r.body.bugHunter && !live(OWNER, "bughunter"), "nobody earns it from their own report");
    r = await setStatus(6, "resolved");
    assert(r.status === 200 && !r.body.bugHunter && !live(MERT, "bughunter"), "a confirmed-then-undone report is not a real bug");

    /* ---- promo holder ---- */
    r = await setStatus(7, "resolved");
    assert(r.body.bugHunter.badge === "owned" && bhRows(PROMO).length === 1 && bhRows(PROMO)[0].source === "promo", "promo badge kept");
    assert(level(PROMO).legacy_count === 1 && !level(PROMO).badge_granted_at, "not marked as given here");

    /* ---- a later confirmation of the same person, and its undo ---- */
    r = await call(base, "POST", `/api/admin/feedback/${F(8)}/bug-confirm`, { ...A, body: { severity: "medium" } });
    assert(r.status === 201 && r.body.badge === "more" && r.body.level === 1, "confirmation adds a bug to the same badge " + r.raw);
    assert(bhRows(AYSE).length === 1 && level(AYSE).first_count === 1 && level(AYSE).legacy_count === 1, "one badge, two counted bugs");
    r = await call(base, "POST", `/api/admin/feedback/${F(8)}/bug-undo`, { ...A, body: { reason: "Aslında bilinen bir sorun" } });
    assert(r.status === 200 && r.body.badgeRevoked === false && live(AYSE, "bughunter"), "the undo keeps the badge the resolve gave " + r.raw);
    assert(level(AYSE).level === 1, "still level I");
    console.log("bugHunterResolve.integration.test: ok");
  } finally {
    server.close();
  }
}

run().then(() => process.exit(0)).catch((err) => {
  console.error(err);
  process.exit(1);
});
