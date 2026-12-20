"use strict";
// node backend/lib/yearRecap/persona.selftest.cjs
const assert = require("node:assert/strict");
const { KEYS, personaFor, hourShare, weekendShare } = require("./persona");

const hours = (map) => Array.from({ length: 24 }, (_, i) => map[i] || 0);
const base = { activeDays: 100, msg: { total: 200 }, voice: { minutes: 100 }, hours: hours({ 14: 10 }), week: [1, 1, 1, 1, 1, 1, 1] };

// helpers
assert.equal(hourShare(hours({ 23: 41, 12: 59 }), 22, 4), 41);
assert.equal(hourShare(hours({ 2: 10, 12: 10 }), 22, 4), 50);
assert.equal(hourShare([], 22, 4), 0);
assert.equal(weekendShare([0, 0, 0, 0, 0, 1, 1]), 100);
assert.equal(weekendShare([1, 1, 1, 1, 1, 0, 0]), 0);

// fallback
const plain = personaFor(base);
assert.equal(plain.key, "explorer");
assert.equal(plain.runnerUp, null);
assert.equal(personaFor(null).key, "explorer");

// night owl: draft example %41 after 22:00
const night = personaFor({ ...base, hours: hours({ 23: 41, 14: 59 }) });
assert.equal(night.key, "night");
assert.deepEqual(night.vars, { pct: 41 });

// morning
assert.equal(personaFor({ ...base, hours: hours({ 7: 40, 15: 60 }) }).key, "morning");

// talker beats nothing else; runner-up is reported
const talk = personaFor({ ...base, msg: { total: 20000 }, hours: hours({ 23: 41, 14: 59 }) });
assert.ok(["night", "talker"].includes(talk.key));
assert.ok(["night", "talker"].includes(talk.runnerUp));
assert.notEqual(talk.key, talk.runnerUp);

// voice
assert.equal(personaFor({ ...base, voice: { minutes: 18432 } }).key, "voice");
// loyal
assert.equal(personaFor({ ...base, streak: { days: 120 } }).key, "loyal");
// community
assert.equal(personaFor({ ...base, servers: { joined: 12 } }).key, "community");
// reactor
assert.equal(personaFor({ ...base, reactions: [{ e: "x", n: 2000 }, { e: "y", n: 400 }] }).key, "reactor");
// weekend
assert.equal(personaFor({ ...base, week: [1, 1, 1, 1, 1, 5, 5] }).key, "weekend");

// deterministic
const a = personaFor({ ...base, voice: { minutes: 18432 }, servers: { joined: 12 } });
const b = personaFor({ ...base, voice: { minutes: 18432 }, servers: { joined: 12 } });
assert.deepEqual(a, b);
// every key that can come out is a known key
for (const r of [plain, night, talk, a]) assert.ok(KEYS.includes(r.key));

console.log("yearRecap persona selftest ok");
