"use strict";
// Owner report (Dec 2026, iPhone): after "Çıkış yap" the device kept getting that
// account's notifications. POST /auth/logout ended the session but never touched
// device_push_tokens / web_push_subscriptions, and the client's own DELETE calls were
// best effort, so one failed request (or a session revoked from another device) left
// the APNs alert, PushKit VoIP and web push rows in place forever.
//
// Now: logout deletes the tokens the client lists and every row its session registered
// (lib/pushSessionTokens.js), and any other session end drops that session's rows.
// Checked here end to end: register (real routes) -> logout / revoke -> the real
// senders (iOS alert, VoIP, web push) find no target and contact nobody.
//   node frontend/backend/test/logoutPushTokens.integration.test.cjs
process.env.NODE_ENV = "test";
process.env.PASSWORD_HIBP = "0";
process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.WEB_PUSH_SUBJECT = "mailto:test@example.test";

const assert = require("assert");
const http = require("http");
const express = require("express");
const webpush = require("web-push");
const keys = webpush.generateVAPIDKeys();
process.env.WEB_PUSH_PUBLIC_KEY = keys.publicKey;
process.env.WEB_PUSH_PRIVATE_KEY = keys.privateKey;
const webSent = [];
webpush.sendNotification = async (sub) => {
  webSent.push(sub.endpoint);
  return { statusCode: 201 };
};

const { createFakeSupabase } = require("./fakeSupabase.cjs");

const U = "11111111-1111-4111-8111-111111111111"; // signs out
const V = "22222222-2222-4222-8222-222222222222"; // someone else
const ALERT = "a".repeat(64);
const VOIP = "b".repeat(64);
const OTHER_ALERT = "c".repeat(64);
const WEB_ALERT = "d".repeat(64);
const ENDPOINT = "https://web.push.apple.com/QK-phone";
const KEYS = { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" };

function seed() {
  return {
    users: [
      { id: U, username: "demir", active_sessions: [{ id: "s-phone" }, { id: "s-phoneB" }, { id: "s-web" }] },
      { id: V, username: "ayse", active_sessions: [{ id: "s-v" }] },
    ],
    // Someone else's phone: a logout of U that lists this token must not touch it.
    device_push_tokens: [{ id: "row-v", user_id: V, token: OTHER_ALERT, platform: "ios" }],
    web_push_subscriptions: [],
  };
}

// One module export whose backing fake can be swapped (before / after the migration).
const holder = { cur: null };
const supabaseProxy = {
  from: (name) => holder.cur.from(name),
  get storage() {
    return holder.cur.storage;
  },
  get _tables() {
    return holder.cur._tables;
  },
};
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: supabaseProxy };

const { signToken } = require("../config/jwt");
const pushSessions = require("../lib/pushSessionTokens");
const fcm = require("../lib/fcm");
const { createIosAlertPusher } = require("../lib/iosAlertPush");
const { createVoipPusher } = require("../lib/voipPush");
const { sendWebPushToUsers } = require("../lib/webPush");

const cfg = { keyId: "K", teamId: "T", privateKey: "unused", bundleId: "com.descall.app" };
const apnsCalls = [];
const transport = async ({ headers }) => {
  apnsCalls.push(String(headers[":path"] || "").split("/").pop());
  return { status: 200, body: "" };
};
const quiet = { warn: () => {}, log: () => {}, error: () => {} };
const alertPusher = () =>
  createIosAlertPusher({
    getDb: () => supabaseProxy,
    transport,
    apnsConfig: () => cfg,
    getApnsJwt: () => "jwt",
    context: { isForeground: () => false, isViewing: () => false },
    log: quiet,
  });
const voipPusher = () =>
  createVoipPusher({ getDb: () => supabaseProxy, transport, fcm: { ...fcm, apnsConfig: () => cfg, getApnsJwt: () => "jwt" }, log: quiet });

async function pushEverything() {
  apnsCalls.length = 0;
  webSent.length = 0;
  await alertPusher().sendToUsers([U, V], { type: "dm", fromId: V, fromName: "Ayşe", text: "selam" });
  await voipPusher().sendIncomingCallVoip(U, { callUuid: "c-1", callerId: V, callerName: "Ayşe" });
  await sendWebPushToUsers([U], { title: "x", body: "y" });
  return { apns: [...apnsCalls], web: [...webSent] };
}

async function startServer() {
  const app = express();
  app.use(express.json());
  app.set("io", { sockets: { sockets: new Map() }, to: () => ({ emit() {} }), in: () => ({ fetchSockets: async () => [], disconnectSockets() {} }) });
  app.use("/api/auth", require("../routes/auth"));
  app.use("/api/web-push", require("../routes/webPush"));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

function client(base, sid) {
  const tok = signToken({ id: U, username: "demir", sid });
  const call = (method, path, body) =>
    fetch(base + path, {
      method,
      headers: { "content-type": "application/json", authorization: "Bearer " + tok },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  return {
    registerAll: async () => {
      assert.strictEqual((await call("POST", "/api/web-push/fcm-token", { token: ALERT, platform: "ios", locale: "tr" })).status, 204, "alert token saved");
      assert.strictEqual((await call("POST", "/api/web-push/fcm-token", { token: VOIP, platform: "ios_voip" })).status, 204, "VoIP token saved");
      assert.strictEqual((await call("POST", "/api/web-push/subscription", { endpoint: ENDPOINT, keys: KEYS })).status, 204, "web push saved");
    },
    call,
  };
}

const rowsOf = (table, userId) => supabaseProxy._tables[table].rows.filter((r) => r.user_id === userId);
const tick = () => new Promise((r) => setImmediate(() => setImmediate(r)));

(async () => {
  const { server, base } = await startServer();
  try {
    // ── 1. Before migration 20261206g: no session_id column anywhere. ──
    holder.cur = createFakeSupabase(seed(), {
      missingColumns: { device_push_tokens: ["session_id"], web_push_subscriptions: ["session_id"] },
    });
    pushSessions._resetForTests();
    const phone = client(base, "s-phone");
    await phone.registerAll();
    assert.strictEqual(rowsOf("device_push_tokens", U).length, 2, "both iPhone tokens stored without the column");
    assert.ok(rowsOf("device_push_tokens", U).every((r) => !("session_id" in r)), "no session_id written before the migration");
    let out = await pushEverything();
    assert.ok(out.apns.includes(ALERT) && out.apns.includes(VOIP), "signed in: alert + VoIP go out");
    assert.deepStrictEqual(out.web, [ENDPOINT], "signed in: web push goes out");

    // Logout lists this device's tokens (and, by mistake or malice, another account's).
    const res = await phone.call("POST", "/api/auth/logout", { push: { tokens: [ALERT, VOIP, OTHER_ALERT], endpoints: [ENDPOINT] } });
    assert.strictEqual(res.status, 200, "logout ok");
    assert.strictEqual(rowsOf("device_push_tokens", U).length, 0, "logout removed this device's APNs alert + VoIP tokens");
    assert.strictEqual(rowsOf("web_push_subscriptions", U).length, 0, "logout removed the web push subscription");
    assert.strictEqual(rowsOf("device_push_tokens", V).length, 1, "another account's token is never removed");
    assert.ok(!holder.cur._tables.users.rows.find((r) => r.id === U).active_sessions.some((s) => s.id === "s-phone"), "session ended");
    out = await pushEverything();
    assert.ok(!out.apns.includes(ALERT) && !out.apns.includes(VOIP), "after logout: no APNs push to this device");
    assert.deepStrictEqual(out.web, [], "after logout: no web push");
    assert.ok(out.apns.includes(OTHER_ALERT), "the other account still gets its push");

    // ── 2. After the migration: rows carry the session, so logout works even with no list. ──
    holder.cur = createFakeSupabase(seed());
    pushSessions._resetForTests();
    // (s-phone is in the revoked set now, as in production: the iPhone signs in again.)
    const phoneB = client(base, "s-phoneB");
    await phoneB.registerAll();
    assert.ok(rowsOf("device_push_tokens", U).every((r) => r.session_id === "s-phoneB"), "tokens tagged with the session");
    assert.strictEqual(rowsOf("web_push_subscriptions", U)[0].session_id, "s-phoneB", "subscription tagged with the session");
    // The browser of the same account (other session) keeps its own token.
    const web = client(base, "s-web");
    assert.strictEqual((await web.call("POST", "/api/web-push/fcm-token", { token: WEB_ALERT, platform: "ios" })).status, 204);

    // An old client / a failed unregister: logout with an empty body.
    assert.strictEqual((await phoneB.call("POST", "/api/auth/logout")).status, 200);
    assert.deepStrictEqual(rowsOf("device_push_tokens", U).map((r) => r.token), [WEB_ALERT], "only the signed-out session's tokens went");
    assert.strictEqual(rowsOf("web_push_subscriptions", U).length, 0, "its web push went too");
    out = await pushEverything();
    assert.ok(!out.apns.includes(ALERT) && !out.apns.includes(VOIP), "no APNs push to the signed-out iPhone");
    assert.ok(out.apns.includes(WEB_ALERT), "the session still signed in keeps getting pushes");

    // ── 3. A session revoked from elsewhere drops its tokens too (no client call at all). ──
    holder.cur._tables.users.rows.find((r) => r.id === U).active_sessions.push({ id: "s-phone2" });
    const phone2 = client(base, "s-phone2");
    await phone2.registerAll();
    assert.strictEqual((await web.call("POST", "/api/auth/sessions/s-phone2/revoke")).status, 200, "revoked from the browser");
    await tick();
    assert.deepStrictEqual(rowsOf("device_push_tokens", U).map((r) => r.token), [WEB_ALERT], "revoked session's tokens dropped");
    assert.strictEqual(rowsOf("web_push_subscriptions", U).length, 0);
    out = await pushEverything();
    assert.ok(!out.apns.includes(ALERT) && !out.apns.includes(VOIP), "no push to the revoked iPhone");

    // ── 4. Signing in again on the iPhone registers again (new session). ──
    holder.cur._tables.users.rows.find((r) => r.id === U).active_sessions.push({ id: "s-phone3" });
    await client(base, "s-phone3").registerAll();
    assert.ok(rowsOf("device_push_tokens", U).filter((r) => r.session_id === "s-phone3").length === 2, "re-login re-registers alert + VoIP");
    out = await pushEverything();
    assert.ok(out.apns.includes(ALERT) && out.apns.includes(VOIP), "signed in again: pushes reach the iPhone");
    assert.deepStrictEqual(out.web, [ENDPOINT]);

    // ── 5. Pure helpers. ──
    assert.deepStrictEqual(pushSessions.cleanLogoutPush({ push: { tokens: [" x ", "x", 5, ""], endpoints: "https://e" } }), { tokens: ["x"], endpoints: ["https://e"] });
    assert.deepStrictEqual(pushSessions.cleanLogoutPush(null), { tokens: [], endpoints: [] });
    assert.ok(pushSessions.isMissingColumnError({ code: "PGRST204", message: "Could not find the 'session_id' column of 'device_push_tokens' in the schema cache" }));
    assert.ok(!pushSessions.isMissingColumnError({ code: "23505", message: "duplicate key" }));

    console.log("logoutPushTokens integration test: OK");
  } finally {
    server.close();
  }
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
