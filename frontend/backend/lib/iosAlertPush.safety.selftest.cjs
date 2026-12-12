"use strict";
/**
 * 2.9.141: iOS alert pushes mask bad words and skip recipients who blocked the sender.
 * Run: node frontend/backend/lib/iosAlertPush.safety.selftest.cjs
 */
const assert = require("node:assert/strict");
const { createIosAlertPusher } = require("./iosAlertPush");

const TOKEN_A = "a".repeat(64);
const TOKEN_B = "b".repeat(64);

function fakeDb() {
  const tables = {
    device_push_tokens: [
      { token: TOKEN_A, user_id: "alice", platform: "ios", locale: "en" },
      { token: TOKEN_B, user_id: "bob", platform: "ios", locale: "en" },
    ],
    users: [
      { id: "alice", presence_status: "online", language: "en", blocked_users: [] },
      { id: "bob", presence_status: "online", language: "en", blocked_users: ["mallory"] },
    ],
  };
  return {
    from(table) {
      const filters = [];
      const q = {
        select() { return q; },
        eq(col, val) { filters.push((r) => r[col] === val); return q; },
        in(col, vals) { filters.push((r) => vals.includes(r[col])); return q; },
        delete() { return q; },
        then(resolve) {
          resolve({ data: (tables[table] || []).filter((r) => filters.every((f) => f(r))), error: null });
        },
      };
      return q;
    },
  };
}

(async () => {
  const sent = [];
  const pusher = createIosAlertPusher({
    getDb: fakeDb,
    transport: async (req) => {
      sent.push(req);
      return { status: 200, body: "" };
    },
    context: { isForeground: () => false, isViewing: () => false },
    apnsConfig: () => ({ keyId: "k", teamId: "t", bundleId: "com.descall.app" }),
    getApnsJwt: () => "jwt",
    log: { warn() {} },
  });

  const res = await pusher.sendToUsers(["alice", "bob"], {
    type: "group",
    groupId: "g1",
    groupName: "G",
    from: "mallory",
    fromId: "mallory",
    excludeUserId: "mallory",
    text: "you are a fucking idiot",
  });
  assert.equal(res.sent, 1, "only alice gets it; bob blocked the sender");
  const body = JSON.parse(sent[0].body);
  assert.match(body.aps.alert.body, /\*\*\*/);
  assert.doesNotMatch(body.aps.alert.body, /fuck/i);

  // Sağlık bildirimleri: with the database down, an admin alert still reaches the devices the
  // pusher read before (last good token rows), and the all-is-well report is a quiet push.
  let dbDown = false;
  const outageDb = () => {
    const db = fakeDb();
    return {
      from(table) {
        const q = db.from(table);
        if (!dbDown) return q;
        const broken = { select: () => broken, eq: () => broken, in: () => broken, delete: () => broken, then: (resolve) => resolve({ data: null, error: { message: "DB_CIRCUIT_OPEN" } }) };
        return broken;
      },
    };
  };
  const out = [];
  const pusher2 = createIosAlertPusher({
    getDb: outageDb,
    transport: async (req) => {
      out.push(req);
      return { status: 200, body: "" };
    },
    context: { isForeground: () => false, isViewing: () => false },
    apnsConfig: () => ({ keyId: "k", teamId: "t", bundleId: "com.descall.app" }),
    getApnsJwt: () => "jwt",
    log: { warn() {} },
  });
  await pusher2.usersWithAlertTokens(["alice"]); // warm while the database is up
  dbDown = true;
  const down = await pusher2.sendToUsers(["alice"], { type: "admin-notify", kind: "platformDown", severity: "critical", vars: { part: "database", minutes: 3 } });
  assert.equal(down.sent, 1, "the outage alert reaches the known device");
  const alert = JSON.parse(out[0].body);
  assert.equal(alert.aps["interruption-level"], "time-sensitive");
  assert.match(alert.aps.alert.title, /Database \(Supabase\)/);
  const cold = await pusher2.sendToUsers(["bob"], { type: "admin-notify", kind: "platformDown", severity: "critical", vars: { part: "database", minutes: 3 } });
  assert.equal(cold.sent, 0, "an unknown device cannot be reached without the database");
  dbDown = false;
  await pusher2.sendToUsers(["alice"], { type: "admin-notify", kind: "healthDigest", severity: "info", vars: { state: "ok", db: "ok", server: "ok", site: "ok", errors: 0, online: 9 } });
  assert.equal(JSON.parse(out[out.length - 1].body).aps["interruption-level"], "passive", "healthy report is silent");
  await pusher2.sendToUsers(["alice"], { type: "admin-notify", kind: "healthDigest", severity: "warning", vars: { state: "warn", db: "slow", server: "ok", site: "ok", errors: 0, online: 9 } });
  assert.notEqual(JSON.parse(out[out.length - 1].body).aps["interruption-level"], "passive", "a problem report makes a sound");

  console.log("iosAlertPush safety selftest ok");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
