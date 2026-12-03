"use strict";
// Ayarlar › Gizlilik (Settings v4, draft B): the server side of every switch.
//   /api/privacy (typing indicator, error reports), /api/activity/settings (audience incl.
//   "servers", never-share list), GET /api/activity/user/:id/glance (hover card: friends,
//   server members, others, blocks, invisible, usage time), the activity socket handlers
//   (never-share list and switched-off kinds never stored or sent, settings changes clear
//   what friends see), /api/errors (opted-out accounts not stored) and the behaviour before
//   the migration (not_ready, the rest keeps working).
// Run: node backend/test/privacyControls.integration.test.cjs
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
const assert = require("assert");
const http = require("http");
const fs = require("fs");
const path = require("path");
const express = require("express");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const ME = "11111111-1111-4111-8111-111111111111"; // the person
const FR = "22222222-2222-4222-8222-222222222222"; // friend
const SV = "33333333-3333-4333-8333-333333333333"; // shares a server
const OT = "44444444-4444-4444-8444-444444444444"; // anyone else
const BL = "55555555-5555-4555-8555-555555555555"; // friend who is blocked

const today = new Date();
today.setUTCHours(0, 0, 0, 0);
const at = (h) => new Date(today.getTime() + h * 3600000).toISOString();

function seed() {
  return {
    users: [
      { id: ME, username: "me", active_sessions: [{ id: "s-me" }], blocked_users: [BL], presence_status: "online" },
      { id: FR, username: "fr", active_sessions: [{ id: "s-fr" }], blocked_users: [] },
      { id: SV, username: "sv", active_sessions: [{ id: "s-sv" }], blocked_users: [] },
      { id: OT, username: "ot", active_sessions: [{ id: "s-ot" }], blocked_users: [] },
      { id: BL, username: "bl", active_sessions: [{ id: "s-bl" }], blocked_users: [] },
    ],
    friendships: [
      { id: "f1", user_id: ME, friend_id: FR, status: "accepted" },
      { id: "f2", user_id: BL, friend_id: ME, status: "accepted" },
    ],
    server_members: [
      { server_id: "srv-1", user_id: ME, temporary: false },
      { server_id: "srv-1", user_id: SV, temporary: false },
      { server_id: "srv-2", user_id: OT, temporary: true },
      { server_id: "srv-2", user_id: ME, temporary: false },
    ],
    user_activity_settings: [],
    user_presence: [{ user_id: ME, app_name: "VS Code", app_type: "dev", display_name: "Coding in VS Code", started_at: at(0), is_manual: false, updated_at: at(0) }],
    user_activity_log: [
      { id: "l1", user_id: ME, app_name: "Descall", app_type: "app", display_name: "Using Descall", started_at: at(0.1), ended_at: at(1.1), duration_sec: 3600, is_manual: false },
      { id: "l2", user_id: ME, app_name: "Descall", app_type: "app", display_name: "Using Descall", started_at: at(2), ended_at: at(3.24), duration_sec: 4440, is_manual: false },
      { id: "l3", user_id: ME, app_name: "Valheim", app_type: "game", display_name: "Playing Valheim", started_at: at(0.2), ended_at: at(0.7), duration_sec: 1800, is_manual: false },
    ],
    error_logs: [],
  };
}

// The database the routes see; swapped for the "before the migration" part.
let current = createFakeSupabase(seed());
const dbProxy = new Proxy({}, { get: (_t, k) => (typeof current[k] === "function" ? current[k].bind(current) : current[k]) });
const sp = require.resolve("../db/supabase");
require.cache[sp] = { id: sp, filename: sp, loaded: true, exports: dbProxy };

const { signToken } = require("../config/jwt");
const { presence } = require("../runtime/sharedState");
const privacy = require("../lib/privacySettings");

const app = express();
app.use(express.json());
app.use("/api/activity", require("../routes/activity"));
app.use("/api/privacy", require("../routes/privacy"));
app.use("/api/errors", require("../routes/errors"));
const emitted = [];
app.set("io", { to: (rooms) => ({ emit: (ev, p) => emitted.push({ rooms: [].concat(rooms), ev, p }) }), sockets: { sockets: new Map() } });

const tokens = { [ME]: signToken({ id: ME, username: "me", sid: "s-me" }), [FR]: signToken({ id: FR, username: "fr", sid: "s-fr" }), [SV]: signToken({ id: SV, username: "sv", sid: "s-sv" }), [OT]: signToken({ id: OT, username: "ot", sid: "s-ot" }), [BL]: signToken({ id: BL, username: "bl", sid: "s-bl" }) };

(async () => {
  const srv = http.createServer(app);
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (who, method, p, body) => {
    const res = await fetch(base + p, {
      method,
      headers: { "content-type": "application/json", ...(who ? { authorization: `Bearer ${tokens[who]}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const glance = (who) => call(who, "GET", `/api/activity/user/${ME}/glance?day=${encodeURIComponent(today.toISOString())}&week=${encodeURIComponent(new Date(today.getTime() - 86400000).toISOString())}`);
  const settingsRow = () => current._tables.user_activity_settings.rows.find((r) => r.user_id === ME);

  // ── /api/privacy ──────────────────────────────────────────────────────────
  assert.strictEqual((await call(null, "GET", "/api/privacy")).status, 401, "needs a session");
  let r = await call(ME, "GET", "/api/privacy");
  assert.deepStrictEqual(r.body, { typingIndicator: true, errorReports: true, ready: true }, "defaults on");
  assert.strictEqual((await call(ME, "PUT", "/api/privacy", { typingIndicator: "no" })).status, 400, "booleans only");
  assert.strictEqual((await call(ME, "PUT", "/api/privacy", {})).status, 400, "nothing to save");
  r = await call(ME, "PUT", "/api/privacy", { typingIndicator: false });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.typingIndicator, false);
  assert.strictEqual(current._tables.users.rows.find((u) => u.id === ME).typing_indicator, false, "stored on the account");
  assert.strictEqual(await privacy.typingEnabled(ME), false, "typing relay gate reads it");
  assert.strictEqual(await privacy.typingEnabled(FR), true, "others unchanged");
  await call(ME, "PUT", "/api/privacy", { typingIndicator: true });

  // ── Glance: friends audience (default) ────────────────────────────────────
  r = await glance(FR);
  assert.strictEqual(r.body.presence.app_name, "VS Code", "friend sees the live app");
  assert.deepStrictEqual(r.body.usage, { todaySec: 8040, weekSec: 8040 }, "friend sees today's Descall time (2 sa 14 dk)");
  assert.deepStrictEqual((await glance(SV)).body, { presence: null, usage: null }, "server member sees nothing with the friends audience");
  assert.deepStrictEqual((await glance(OT)).body, { presence: null, usage: null }, "others see nothing");
  assert.deepStrictEqual((await glance(BL)).body, { presence: null, usage: null }, "a blocked friend sees nothing");

  // ── Audience "servers" ────────────────────────────────────────────────────
  assert.strictEqual((await call(ME, "POST", "/api/activity/settings", { privacy: "everyone" })).status, 400, "unknown audience refused");
  r = await call(ME, "POST", "/api/activity/settings", { privacy: "servers" });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(settingsRow().privacy, "servers");
  assert.strictEqual((await glance(SV)).body.presence.app_name, "VS Code", "server member sees it now");
  assert.ok((await glance(SV)).body.usage, "and the Descall time");
  assert.deepStrictEqual((await glance(OT)).body, { presence: null, usage: null }, "a temporary guest seat is not a shared server");
  assert.strictEqual((await call(SV, "GET", `/api/activity/friend/${ME}/presence`)).body.presence.app_name, "VS Code", "presence route follows the same rule");
  assert.ok((await call(SV, "GET", `/api/activity/friend/${ME}/history`)).body.history.length > 0, "history too");

  // ── Never-share list + switches ───────────────────────────────────────────
  r = await call(ME, "POST", "/api/activity/settings", { hidden_apps: ["  vs code ", "VS CODE", "Figma", "Descall", 7] });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(settingsRow().hidden_apps, ["vs code", "Figma"], "normalized: trimmed, deduped, no Descall, strings only");
  assert.strictEqual((await glance(FR)).body.presence, null, "an app on the list is never shown");
  assert.strictEqual((await call(FR, "GET", `/api/activity/friend/${ME}/presence`)).body.presence, null);
  const cleared = emitted.filter((e) => e.ev === "activity:friend:clear" && e.rooms.includes(`user:${FR}`));
  assert.ok(cleared.length, "saving the list takes the activity off friends' screens at once");
  assert.ok(!current._tables.user_presence.rows.some((row) => row.user_id === ME), "and the stored row is dropped");
  assert.strictEqual((await call(ME, "POST", "/api/activity/settings", { hidden_apps: "Figma" })).status, 400, "an array only");
  await call(ME, "POST", "/api/activity/settings", { show_descall_time: false });
  assert.strictEqual((await glance(FR)).body.usage, null, "Descall time off: no usage");
  const hist = (await call(FR, "GET", `/api/activity/friend/${ME}/history`)).body.history;
  assert.ok(hist.every((h) => h.app_name !== "Descall") && hist.some((h) => h.app_name === "Valheim"), "history drops only the Descall rows");
  await call(ME, "POST", "/api/activity/settings", { show_descall_time: true, privacy: "hidden" });
  assert.deepStrictEqual((await glance(FR)).body, { presence: null, usage: null }, "nobody");
  r = await call(ME, "GET", "/api/activity/settings");
  assert.strictEqual(r.body.settings.privacy, "hidden");
  assert.deepStrictEqual(r.body.ready, { hiddenApps: true, audienceServers: true });
  await call(ME, "POST", "/api/activity/settings", { privacy: "friends", hidden_apps: [] });

  // Invisible: no live presence, the day's time still follows the audience.
  current._tables.user_presence.rows.push({ user_id: ME, app_name: "Valheim", app_type: "game", display_name: "Playing Valheim", started_at: at(1), is_manual: false });
  presence.set(ME, { status: "invisible" });
  r = await glance(FR);
  assert.strictEqual(r.body.presence, null, "invisible: no presence");
  assert.ok(r.body.usage, "usage is not live presence");
  presence.delete(ME);
  assert.strictEqual((await glance(FR)).body.presence.app_name, "Valheim");
  await call(ME, "POST", "/api/activity/settings", { show_game_activity: false });
  assert.strictEqual((await glance(FR)).body.presence, null, "games off");
  await call(ME, "POST", "/api/activity/settings", { show_game_activity: true });

  // ── Socket handlers: what never leaves ────────────────────────────────────
  {
    const { registerActivityHandlers } = require("../socket/activityHandlers");
    const got = [];
    const handlers = {};
    const sock = { id: "sx", user: { id: ME, username: "me" }, emit() {}, on: (ev, fn) => { handlers[ev] = fn; } };
    const io = { sockets: { sockets: new Map([["sx", sock]]) }, to: (rooms) => ({ emit: (ev, p) => got.push({ rooms: [].concat(rooms), ev, p }) }) };
    registerActivityHandlers(io, sock);
    await call(ME, "POST", "/api/activity/settings", { hidden_apps: ["Figma"] });
    current._tables.user_presence.rows.length = 0;
    got.length = 0;
    await handlers["activity:update"]({ appName: "Figma", appType: "dev", displayName: "Coding in Figma" });
    await new Promise((res) => setTimeout(res, 20));
    assert.ok(!got.some((e) => e.ev === "activity:friend:update"), "a listed app is never sent");
    assert.ok(!current._tables.user_presence.rows.some((row) => row.app_name === "Figma"), "nor stored");
    await handlers["activity:update"]({ appName: "VS Code", appType: "dev", displayName: "Coding in VS Code" });
    await new Promise((res) => setTimeout(res, 20));
    const upd = got.find((e) => e.ev === "activity:friend:update");
    assert.ok(upd && upd.rooms.includes(`user:${FR}`) && !upd.rooms.includes(`user:${SV}`), "others go to friends only");
    await call(ME, "POST", "/api/activity/settings", { show_browser: false });
    got.length = 0;
    await handlers["activity:update"]({ appName: "Google Chrome", appType: "browser" });
    await new Promise((res) => setTimeout(res, 20));
    assert.ok(!got.some((e) => e.ev === "activity:friend:update"), "browser off: not sent");
    assert.ok(got.some((e) => e.ev === "activity:friend:clear"), "and what was shared is cleared");
    await call(ME, "POST", "/api/activity/settings", { hidden_apps: [] });
  }

  // ── /api/errors ───────────────────────────────────────────────────────────
  const report = (who) => fetch(`${base}/api/errors`, { method: "POST", headers: { "content-type": "application/json", ...(who ? { authorization: `Bearer ${tokens[who]}` } : {}) }, body: JSON.stringify({ message: `boom from ${who || "anon"}`, stack: "Error: boom" }) });
  assert.strictEqual((await report(FR)).status, 200, "reports stored by default");
  await call(ME, "PUT", "/api/privacy", { errorReports: false });
  const off = await report(ME);
  assert.strictEqual(off.status, 202, "opted out: accepted, not kept");
  assert.ok(!current._tables.error_logs.rows.some((row) => String(row.message || "").includes(ME)), "nothing stored for the opted-out account");
  assert.ok(current._tables.error_logs.rows.some((row) => String(row.message || "").includes(FR)), `other accounts unchanged ${JSON.stringify(current._tables.error_logs.rows.map((x) => x.message))}`);

  // ── Before the migration ──────────────────────────────────────────────────
  current = createFakeSupabase(seed(), { missingColumns: { user_activity_settings: ["hidden_apps"], users: ["typing_indicator", "error_reports"] } });
  privacy._resetForTests();
  r = await call(ME, "GET", "/api/privacy");
  assert.deepStrictEqual(r.body, { typingIndicator: true, errorReports: true, ready: false }, "switches read as on, not ready");
  r = await call(ME, "PUT", "/api/privacy", { typingIndicator: false });
  assert.strictEqual(r.status, 503);
  assert.strictEqual(r.body.error, "not_ready");
  assert.strictEqual(await privacy.typingEnabled(ME), true, "typing still relayed");
  r = await call(ME, "GET", "/api/activity/settings");
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.body.ready, { hiddenApps: false, audienceServers: false });
  assert.deepStrictEqual(r.body.settings.hidden_apps, []);
  assert.strictEqual((await call(ME, "POST", "/api/activity/settings", { hidden_apps: ["Figma"] })).status, 503, "list: not_ready");
  assert.strictEqual((await call(ME, "POST", "/api/activity/settings", { privacy: "servers" })).status, 503, "servers: not_ready");
  assert.strictEqual((await call(ME, "POST", "/api/activity/settings", { show_game_activity: false })).status, 200, "old switches still save");
  assert.strictEqual((await glance(FR)).body.presence.app_name, "VS Code", "glance works without the new columns");
  assert.strictEqual((await report(ME)).status, 200, "error reports stored (switch not there yet)");

  // The migration adds exactly what the code reads.
  const sql = fs.readFileSync(path.join(__dirname, "../../../supabase/migrations/20261130g_privacy_controls.sql"), "utf8");
  for (const want of ["hidden_apps text[]", "typing_indicator boolean not null default true", "error_reports boolean not null default true", "'servers'"]) {
    assert.ok(sql.includes(want), `migration: ${want}`);
  }
  // The typing relay asks the switch (socket/handlers.js).
  const handlersSrc = fs.readFileSync(path.join(__dirname, "../socket/handlers.js"), "utf8");
  assert.match(handlersSrc, /socket\.on\("typing:start", async[\s\S]{0,600}typingEnabled\(myId\)/, "typing:start gated");

  srv.close();
  console.log("privacyControls integration test ok");
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
