/**
 * Server mute on the account (owner, 18 Dec 2026: "susturma bütün cihazlarda ortak olsun"):
 * the device cache follows /servers/my and the socket, device-only mutes are handed over once,
 * old backends keep the device mute.
 * Run: node src/components/servers/hub/serverMuteSync.selftest.mjs
 */
import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const events = [];
globalThis.window = {
  dispatchEvent: (e) => events.push(e.type),
  addEventListener() {},
  removeEventListener() {},
  setTimeout,
  clearTimeout,
};
globalThis.CustomEvent = class { constructor(type) { this.type = type; } };

const MU = await import("./serverMute.js");
const now = Date.parse("2026-12-18T10:00:00Z");
const H = 3600_000;

// Wire values.
assert.equal(MU.untilFromAccount(null, now), undefined, "null = not muted");
assert.equal(MU.untilFromAccount("forever", now), null, "forever = until turned back on");
assert.equal(MU.untilFromAccount("infinity", now), null);
assert.equal(MU.untilFromAccount("2026-12-18T11:00:00.000Z", now), now + H);
assert.equal(MU.untilFromAccount("2026-12-18T09:00:00.000Z", now), undefined, "expired = not muted");
assert.equal(MU.untilToAccount(null), "forever");
assert.equal(MU.untilToAccount(now + H), "2026-12-18T11:00:00.000Z");
assert.equal(MU.accountMuteSupported({ id: 1, mutedUntil: null }), true);
assert.equal(MU.accountMuteSupported({ id: 1 }), false, "old backend: no key");

// Plan: the account wins; device-only mutes go up once; old-backend servers keep theirs.
const servers = [
  { id: "a", mutedUntil: "forever" }, // muted on the phone
  { id: "b", mutedUntil: null }, // device-only mute here, account has none → hand over
  { id: "c", mutedUntil: null }, // was account-muted here, unmuted elsewhere → cleared
  { id: "d" }, // old backend: untouched
  { id: "e", mutedUntil: null }, // expired device mute → dropped, not handed over
  { id: "f", mutedUntil: "2026-12-18T12:00:00.000Z" }, // timed account mute
];
const cache = {
  b: { until: now + 8 * H, prevLevel: "all", account: false },
  c: { until: null, prevLevel: "all", account: true },
  d: { until: null, prevLevel: "mentions", account: false },
  e: { until: now - 1, prevLevel: "all", account: false },
};
const { next, migrate } = MU.planAccountMutes(servers, cache, now);
assert.deepEqual(next.a, { until: null, prevLevel: "all", account: true });
assert.deepEqual(next.b, cache.b, "kept until the hand-over answers");
assert.equal(next.c, undefined, "unmuted on another device");
assert.deepEqual(next.d, cache.d, "old backend keeps the device mute");
assert.equal(next.e, undefined);
assert.deepEqual(next.f, { until: now + 2 * H, prevLevel: "all", account: true });
assert.deepEqual(migrate, [{ serverId: "b", until: now + 8 * H, prevLevel: "all" }]);
assert.deepEqual(MU.planAccountMutes([], {}, now), { next: {}, migrate: [] });

// The cache follows the plan and tells subscribers.
store.clear();
events.length = 0;
localStorage.setItem(MU.__test.KEY, JSON.stringify(cache));
const handed = MU.syncServerMutesFromList(servers, now);
assert.deepEqual(handed.map((m) => m.serverId), ["b"]);
assert.ok(events.includes("descall:server-mutes"));
assert.equal(MU.isServerMuted("a", now), true);
assert.equal(MU.isServerMuted("c", now), false);
// Unchanged list: no write, no event.
events.length = 0;
MU.syncServerMutesFromList(servers, now);
assert.equal(events.length, 0, "nothing changed");

// Socket / PATCH answer.
MU.setAccountMute("b", "forever", now);
assert.deepEqual(MU.getServerMute("b", now), { until: null, prevLevel: "all", account: true });
MU.setAccountMute("b", null, now);
assert.equal(MU.getServerMute("b", now), null, "unmuted on another device");
MU.setAccountMute("z", null, now);
assert.equal(MU.getServerMute("z", now), null);

// Next timed expiry (one timer, only while a timed mute is pending).
assert.equal(MU.nextMuteExpiry(now, { x: { until: now + 5 * H }, y: { until: now + H }, z: { until: null } }), now + H);
assert.equal(MU.nextMuteExpiry(now, { z: { until: null } }), null);

console.log("serverMuteSync.selftest: ok");
