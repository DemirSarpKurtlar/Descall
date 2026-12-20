"use strict";
// Run: node backend/lib/callHandoff/model.selftest.cjs
const assert = require("assert");
const m = require("./model");
const { COPY, LANGS, handoffPushTexts } = require("../../i18n/callHandoff");

const S = "test-secret";
const now = 1_800_000_000_000;

// Tickets: round trip, tamper, wrong secret, expiry, junk.
{
  const hid = m.newHandoffId();
  assert.ok(m.isHandoffId(hid), "hid shape");
  const t = m.signTicket({ hid, uid: "u-a", peerId: "u-b", target: "sock1", connectedAt: now - 60_000, callType: "voice" }, S, now);
  const r = m.readTicket(t, S, now + 1000);
  assert.strictEqual(r.hid, hid);
  assert.strictEqual(r.uid, "u-a");
  assert.strictEqual(r.peerId, "u-b");
  assert.strictEqual(r.target, "sock1");
  assert.strictEqual(r.connectedAt, now - 60_000);
  assert.strictEqual(r.pull, false);
  assert.strictEqual(m.readTicket(t, "other", now), null, "wrong secret");
  assert.strictEqual(m.readTicket(t, S, now + m.TICKET_TTL_MS + 1), null, "expired");
  const [p, sig] = t.split(".");
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p.replace(/-/g, "+").replace(/_/g, "/"), "base64")), u: "u-x" })).toString("base64").replace(/=+$/, "");
  assert.strictEqual(m.readTicket(`${forged}.${sig}`, S, now), null, "tampered payload");
  for (const junk of [null, 5, "", "a.b.c", "x".repeat(2000), "abc"]) assert.strictEqual(m.readTicket(junk, S, now), null);
  assert.throws(() => m.signTicket({ hid }, "", now));
  const pull = m.readTicket(m.signTicket({ hid, uid: "u-a", peerId: "u-b", target: "s2", pull: true }, S, now), S, now);
  assert.strictEqual(pull.pull, true);
}

// Target check.
{
  const t = { target: "sockA" };
  assert.ok(m.ticketTargetsSocket(t, { socketId: "sockA" }));
  assert.ok(!m.ticketTargetsSocket(t, { socketId: "sockB" }));
  const tag = m.sessionTag("sess-1");
  assert.ok(m.ticketTargetsSocket({ target: `push:${tag}` }, { socketId: "x", sessionId: "sess-1" }));
  assert.ok(!m.ticketTargetsSocket({ target: `push:${tag}` }, { socketId: "x", sessionId: "sess-2" }));
  assert.ok(m.ticketTargetsSocket({ target: "push:any" }, { socketId: "x" }));
  assert.ok(!m.ticketTargetsSocket(null, { socketId: "x" }));
  assert.ok(!m.ticketTargetsSocket({ target: null }, { socketId: "x" }));
  assert.strictEqual(m.sessionTag(null), null);
  assert.ok(m.isSessionTarget(`push:${tag}`));
  assert.ok(!m.isSessionTarget("push:"));
}

// Devices.
{
  const iphoneUa = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
  const chromeWin = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36";
  assert.deepStrictEqual(m.describeSocketDevice({ userAgent: iphoneUa, platform: "ios" }), { os: "iphone", client: "descall", kind: "phone" });
  assert.deepStrictEqual(m.describeSocketDevice({ userAgent: chromeWin }), { os: "windows", client: "chrome", kind: "browser" });
  assert.deepStrictEqual(m.describeSocketDevice({ userAgent: chromeWin, app: "tauri" }), { os: "windows", client: "descall", kind: "desktop" });
  assert.strictEqual(m.describeSocketDevice({ userAgent: "x", app: "android" }).kind, "phone");
  const e = m.deviceEntry({ id: "s1", device: { kind: "phone", os: "iphone", client: "descall" }, lastActiveAt: now - 5000, now });
  assert.deepStrictEqual(Object.keys(e).sort(), ["appOpen", "client", "id", "kind", "lastActiveAt", "os", "sleeping"]);
  assert.strictEqual(e.appOpen, true);
  const sleeping = m.deviceEntry({ id: "push:any", device: { kind: "phone", os: "iphone", client: "descall" }, sleeping: true, now });
  assert.strictEqual(sleeping.appOpen, false);
  const web = m.deviceEntry({ id: "s2", device: { kind: "browser", os: "windows", client: "chrome" }, lastActiveAt: now - 180_000, now });
  const order = m.orderDevices([sleeping, web, e]).map((d) => d.id);
  assert.deepStrictEqual(order, ["s1", "s2", "push:any"], "app open first, sleeping last");
  assert.strictEqual(m.deviceEntry({ id: "z", device: { kind: "toaster" }, now }).kind, "browser");
}

// Misc.
{
  assert.strictEqual(m.clampConnectedAt(now - 1000, now), now - 1000);
  assert.strictEqual(m.clampConnectedAt(now + 1000, now), null);
  assert.strictEqual(m.clampConnectedAt(now - 2 * 86400_000, now), null);
  assert.strictEqual(m.clampConnectedAt("x", now), null);
  assert.strictEqual(m.endReason("declined"), "declined");
  assert.strictEqual(m.endReason("drop table"), "cancelled");
  assert.ok(m.isUserId("u-1") && !m.isUserId("../x") && !m.isUserId(""));
}

// Push copy: every key in every live language, same placeholders, no emoji.
{
  const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  for (const [key, row] of Object.entries(COPY)) {
    const ph = (s) => (String(s).match(/\{\w+\}/g) || []).sort().join(",");
    for (const l of LANGS) {
      assert.ok(row[l], `${key}.${l}`);
      assert.strictEqual(ph(row[l]), ph(row.tr), `${key}.${l} placeholders`);
      assert.ok(!emoji.test(row[l]), `${key}.${l} emoji`);
    }
  }
  const t = handoffPushTexts("tr", { name: "Elif", time: "12:05" });
  assert.strictEqual(t.title, "Bu aramayı burada sürdür");
  assert.ok(t.body.startsWith("Elif ile araman bilgisayarında sürüyor (12:05)."));
  assert.strictEqual(handoffPushTexts("xx", { name: "A" }).title, COPY.title.tr);
}

console.log("callHandoff model selftest: ok");
