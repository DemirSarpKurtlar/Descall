import assert from "node:assert/strict";
import * as m from "./inviteStrip.js";

const mem = () => {
  const s = new Map();
  return { getItem: (k) => (s.has(k) ? s.get(k) : null), setItem: (k, v) => s.set(k, String(v)) };
};

// dismiss lasts until the local day changes
{
  const st = mem();
  const t0 = new Date(2026, 11, 16, 21, 0).getTime();
  assert.equal(m.isDismissed(st, "voice_alone", { now: t0 }), false);
  m.rememberDismiss(st, "voice_alone", { now: t0 });
  assert.equal(m.isDismissed(st, "voice_alone", { now: t0 + 3600_000 }), true);
  assert.equal(m.isDismissed(st, "voice_alone", { now: new Date(2026, 11, 17, 0, 1).getTime() }), false);
  assert.equal(m.isDismissed(st, "new_server", { now: t0 }), false, "moments are separate");
  m.rememberDismiss(st, "new_server", { scope: "s1", now: t0 });
  assert.equal(m.isDismissed(st, "new_server", { scope: "s1", now: t0 }), true);
  assert.equal(m.isDismissed(st, "new_server", { scope: "s2", now: t0 }), false, "per server");
  assert.equal(m.isDismissed(null, "voice_alone"), false);
  assert.doesNotThrow(() => m.rememberDismiss({ setItem() { throw new Error("quota"); } }, "voice_alone"));
}

// voice moment: 20 s alone in a voice room
{
  const base = { inThis: true, othersCount: 0, isStage: false, sharing: false, worldOpen: false, hasUsername: true, dismissed: false };
  const now = 1_000_000;
  assert.deepEqual(m.voiceStripState({ ...base, aloneSince: now - 5_000, now }), { show: false, waitMs: 15_000 });
  assert.deepEqual(m.voiceStripState({ ...base, aloneSince: now - 20_000, now }), { show: true, waitMs: 0 });
  for (const off of [{ inThis: false }, { othersCount: 1 }, { isStage: true }, { sharing: true }, { worldOpen: true }, { hasUsername: false }, { dismissed: true }, { aloneSince: null }]) {
    assert.equal(m.voiceStripState({ ...base, aloneSince: now - 60_000, now, ...off }).show, false, JSON.stringify(off));
  }
}

// new-server moment
{
  const owner = { id: "s", isOwner: true, memberCount: 1 };
  assert.equal(m.serverStripVisible({ server: owner, dismissed: false }), true);
  assert.equal(m.serverStripVisible({ server: { ...owner, memberCount: 2 } }), true);
  assert.equal(m.serverStripVisible({ server: { ...owner, memberCount: 3 } }), false);
  assert.equal(m.serverStripVisible({ server: { ...owner, memberCount: undefined } }), false, "unknown count stays quiet");
  assert.equal(m.serverStripVisible({ server: owner, dismissed: true }), false);
  assert.equal(m.serverStripVisible({ server: { id: "s", memberCount: 1 } }), false, "no invite permission");
  assert.equal(m.serverStripVisible({ server: { id: "s", memberCount: 1, myPermissions: { flags: { CREATE_INSTANT_INVITE: true } } } }), true);
}

// reusable server invite
{
  const now = Date.parse("2026-12-16T19:00:00Z");
  assert.equal(m.usableInvite([], now), null);
  const list = [
    { url: "https://descall.com/servers/join/a", expiresAt: "2026-12-16T19:30:00Z" },
    { url: "https://descall.com/servers/join/b", maxUses: 1, uses: 1 },
    { url: "https://descall.com/servers/join/c", temporary: true },
    { url: "https://descall.com/servers/join/d", expiresAt: "2026-12-20T00:00:00Z", maxUses: null, uses: 4 },
  ];
  assert.equal(m.usableInvite(list, now).url.endsWith("/d"), true);
  assert.equal(m.displayLink("https://descall.com/r/deniz"), "descall.com/r/deniz");
}

console.log("inviteStrip selftest ok");
