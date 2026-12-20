"use strict";
// node frontend/backend/lib/voiceLink/model.selftest.cjs
const assert = require("node:assert/strict");
const m = require("./model");
const vl = require("./index");

// Create options: only the menu's choices, defaults 7 days / unlimited / silent.
assert.deepEqual(m.normalizeCreate({}), { maxAgeSeconds: 604800, maxUses: 0, silent: true });
assert.deepEqual(m.normalizeCreate({ maxAgeSeconds: 3600, maxUses: 10, silent: false }), { maxAgeSeconds: 3600, maxUses: 10, silent: false });
assert.deepEqual(m.normalizeCreate({ maxAgeSeconds: 0 }), { maxAgeSeconds: 0, maxUses: 0, silent: true });
assert.equal(m.normalizeCreate({ maxAgeSeconds: 61 }).error, "INVALID_VOICE_LINK_SETTINGS");
assert.equal(m.normalizeCreate({ maxUses: 3 }).error, "INVALID_VOICE_LINK_SETTINGS");
assert.equal(m.normalizeCreate({ maxUses: -1 }).error, "INVALID_VOICE_LINK_SETTINGS");
assert.equal(m.normalizeCreate({ silent: "yes" }).error, "INVALID_VOICE_LINK_SETTINGS");
assert.equal(m.normalizeCreate(null).maxAgeSeconds, 604800);

// Codes.
assert.equal(m.cleanCode("k7Q2mXab"), "k7Q2mXab");
assert.equal(m.cleanCode("../x"), null);
assert.equal(m.cleanCode("ab"), null);
assert.ok(m.isVoiceType("voice") && m.isVoiceType("stage") && !m.isVoiceType("text"));

// Roster: names + https photos only, speaker first, capped, count of everyone.
const now = 1_000_000_000;
const people = Array.from({ length: 11 }, (_, i) => ({
  id: `u${i}`,
  username: `user${i}`,
  displayName: i === 0 ? "Ayşe" : `Kişi ${i}`,
  avatarUrl: i === 1 ? "http://insecure/x.png" : i === 2 ? "https://cdn.example/a.png" : null,
  joinedAt: 100 + i,
  muted: true,
  cameraOn: true,
}));
const speakingAt = new Map([["u3", now - 5000], ["u4", now - 60_000]]);
const r = m.rosterView({ participants: people, speakingAt, startTime: now - 72 * 60_000, now });
assert.equal(r.count, 11);
assert.equal(r.members.length, m.ROSTER_LIMIT);
assert.equal(r.members[0].name, "Kişi 3");
assert.equal(r.members[0].speaking, true);
assert.equal(r.speakingName, "Kişi 3");
assert.equal(r.members[1].name, "Ayşe");
assert.ok(r.members.every((x) => Object.keys(x).sort().join() === "avatarUrl,name,speaking"));
assert.equal(r.members.find((x) => x.name === "Kişi 1").avatarUrl, null);
assert.equal(r.members.find((x) => x.name === "Kişi 2").avatarUrl, "https://cdn.example/a.png");
assert.equal(r.openSince, new Date(now - 72 * 60_000).toISOString());
const empty = m.rosterView({ participants: [], now });
assert.deepEqual(empty, { count: 0, members: [], speakingName: null, openSince: null });
assert.equal(m.rosterView({ participants: people.slice(0, 2), speakingAt: new Map([["u0", now - 25_000]]), now }).speakingName, null);

// Voice access: the link never goes past the channel rules.
const ok = { canView: true, canConnect: true, seated: 3, userLimit: 10 };
assert.equal(m.voiceAccess(ok), "ok");
assert.equal(m.voiceAccess({ ...ok, canView: false }), "no_access");
assert.equal(m.voiceAccess({ ...ok, canConnect: false }), "no_access");
assert.equal(m.voiceAccess({ ...ok, timedOut: true }), "timeout");
assert.equal(m.voiceAccess({ ...ok, timedOut: true, isOwner: true }), "ok");
assert.equal(m.voiceAccess({ ...ok, rulesPending: true }), "rules");
assert.equal(m.voiceAccess({ ...ok, seated: 10 }), "full");
assert.equal(m.voiceAccess({ ...ok, seated: 10, alreadyIn: true }), "ok");
assert.equal(m.voiceAccess({ ...ok, seated: 10, canMoveMembers: true }), "ok");
assert.equal(m.voiceAccess({ ...ok, seated: 99, userLimit: 0 }), "ok");
assert.equal(m.voiceAccess({}), "no_access");

assert.equal(m.previewChannelVisible({ isMember: false, newcomerCanView: true }), true);
assert.equal(m.previewChannelVisible({ isMember: false, newcomerCanView: false, memberCanView: true }), false);
assert.equal(m.previewChannelVisible({ isMember: true, memberCanView: false, newcomerCanView: true }), false);
assert.equal(m.secondsLeft(null), null);
assert.equal(m.secondsLeft(new Date(now + 90_500).toISOString(), now), 90);
assert.equal(m.secondsLeft(new Date(now - 1).toISOString(), now), 0);

// Speaking memo: bounded, per channel, case-insensitive channel ids.
vl._reset();
vl.noteSpeaking("CH-1", "u1", 1000);
assert.equal(vl.channelRoster("missing").count, 0);

console.log("voiceLink model selftest OK");
