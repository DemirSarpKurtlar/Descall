"use strict";

/**
 * Voice reliability pass (28 Nov 2026): group call offer / answer / ICE are
 * relayed in the order the sender emitted them, even when every membership
 * lookup takes a different time. Before, each relay awaited its own lookup,
 * so a candidate could overtake the (ICE restart) offer it belonged to and the
 * peer refused it: a link that never connected.
 * Also: a burst of signals for one (group, user) runs one lookup, not one each.
 * Run: node frontend/backend/test/groupSignalOrder.integration.test.cjs
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";

const assert = require("node:assert/strict");

// group_members lookups answer after a scripted delay: the first one slowest.
let lookups = 0;
const delays = [];
// Dec 2026: the database is overloaded (breaker open, 5xx): every lookup errors.
let failLookups = false;
function membersQuery() {
  const query = {
    select() { return query; },
    eq() { return query; },
    neq() { return query; },
    in() { return query; },
    order() { return query; },
    limit() { return query; },
    maybeSingle() { return query; },
    single() { return query; },
    then(resolve, reject) {
      lookups += 1;
      const ms = delays.length ? delays.shift() : 0;
      const answer = failLookups
        ? { data: null, error: { code: "DB_CIRCUIT_OPEN", message: "database circuit open" } }
        : { data: { user_id: "x" }, error: null };
      return new Promise((r) => setTimeout(r, ms)).then(() => answer).then(resolve, reject);
    },
  };
  return query;
}
const fakeSupabase = {
  from() { return membersQuery(); },
  rpc: async () => ({ data: null, error: null }),
  storage: { from: () => ({}) },
};

function stubModule(rel, exportsObj) {
  const resolved = require.resolve(rel);
  require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports: exportsObj };
}
stubModule("../db/supabase", fakeSupabase);
stubModule("../lib/webPush", new Proxy({}, { get: () => async () => ({ ok: true }) }));

const { registerGroupHandlers } = require("../socket/groupHandlers");
const { activeGroupCalls } = require("../runtime/sharedState");
const { resetGroupMemberCache, assertGroupMember } = require("../lib/groupCallMembership");
const { createSerialQueue } = require("../lib/signalSerial");

function createHarness() {
  const sockets = new Map();
  const rooms = new Map();
  const io = {
    emit() {},
    to(room) {
      return {
        emit(event, payload) {
          for (const id of rooms.get(room) || []) sockets.get(id)?.emit(event, payload);
        },
      };
    },
    sockets: { adapter: { rooms }, sockets },
  };
  function connect(user) {
    const handlers = {};
    const events = [];
    const socket = {
      id: `s-${user.id}`,
      user,
      handshake: { auth: {} },
      data: {},
      join(room) {
        if (!rooms.has(room)) rooms.set(room, new Set());
        rooms.get(room).add(socket.id);
      },
      leave(room) {
        rooms.get(room)?.delete(socket.id);
      },
      emit(name, payload) {
        events.push({ name, payload });
      },
      on(name, fn) {
        handlers[name] = fn;
      },
      to(room) {
        return io.to(room);
      },
    };
    socket.join(`user:${user.id}`);
    sockets.set(socket.id, socket);
    registerGroupHandlers(io, socket);
    return { events, emit: (name, payload) => handlers[name]?.(payload) };
  }
  return { connect };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  // The queue itself: FIFO, a throwing job does not block the next one.
  {
    const order = [];
    const errors = [];
    const run = createSerialQueue({ onError: (e) => errors.push(e.message) });
    run(async () => { await sleep(30); order.push(1); });
    run(() => { throw new Error("boom"); });
    run(async () => { await sleep(5); order.push(3); });
    await run(() => order.push(4));
    assert.deepEqual(order, [1, 3, 4]);
    assert.deepEqual(errors, ["boom"]);
    assert.equal(run.pending(), 0);
  }

  // One lookup for a burst of signals (in-flight dedupe).
  {
    resetGroupMemberCache();
    lookups = 0;
    delays.push(40);
    const all = await Promise.all([1, 2, 3, 4, 5].map(() => assertGroupMember(fakeSupabase, "gx", "alice")));
    assert.deepEqual(all, [true, true, true, true, true]);
    assert.equal(lookups, 1, "concurrent checks share one database query");
  }

  // Relay order under uneven lookup latency.
  resetGroupMemberCache();
  activeGroupCalls.clear();
  activeGroupCalls.set("g1", { participants: new Set(["alice", "bob"]), allParticipants: new Set(["alice", "bob"]) });
  const { connect } = createHarness();
  const alice = connect({ id: "alice", username: "alice" });
  const bob = connect({ id: "bob", username: "bob" });

  // Every signal misses the cache (expired between them) and the earliest
  // lookups are the slowest: without the per-socket queue the candidates
  // reached bob before the restart offer.
  const sends = [
    ["group:call:offer", { groupId: "g1", toUserId: "bob", offer: { type: "offer", sdp: "restart" }, callType: "voice" }],
    ["group:call:ice", { groupId: "g1", toUserId: "bob", candidate: { candidate: "c1" } }],
    ["group:call:ice", { groupId: "g1", toUserId: "bob", candidate: { candidate: "c2" } }],
    ["group:call:ice", { groupId: "g1", toUserId: "bob", candidate: { candidate: "c3" } }],
  ];
  delays.push(60, 40, 20, 0);
  const pending = [];
  for (const [name, payload] of sends) {
    resetGroupMemberCache();
    pending.push(alice.emit(name, payload));
  }
  await Promise.all(pending);
  await sleep(10);
  const got = bob.events.filter((e) => e.name.startsWith("group:call:")).map((e) => (e.name === "group:call:offer" ? "offer" : e.payload.candidate.candidate));
  assert.deepEqual(got, ["offer", "c1", "c2", "c3"], "relayed in the order alice sent them");

  // The answer path is serialized too, and a refused relay (not in the call) is skipped, not stuck.
  bob.events.length = 0;
  alice.events.length = 0;
  delays.push(50, 0, 0);
  resetGroupMemberCache();
  const p1 = bob.emit("group:call:answer", { groupId: "g1", toUserId: "alice", answer: { type: "answer", sdp: "a" } });
  const p2 = bob.emit("group:call:ice", { groupId: "g1", toUserId: "carol", candidate: { candidate: "nobody" } });
  const p3 = bob.emit("group:call:ice", { groupId: "g1", toUserId: "alice", candidate: { candidate: "b1" } });
  await Promise.all([p1, p2, p3]);
  const toAlice = alice.events.filter((e) => e.name.startsWith("group:call:")).map((e) => (e.name === "group:call:answer" ? "answer" : e.payload.candidate.candidate));
  assert.deepEqual(toAlice, ["answer", "b1"]);

  // Dec 2026 (no-remote-cands): the joiner's place in the call reaches this node's
  // copy after participant-joined did (PC node + replication). The offer and the
  // candidates wait for it instead of being dropped, still in order.
  bob.events.length = 0;
  activeGroupCalls.get("g1").participants.delete("bob");
  const lagged = [
    alice.emit("group:call:offer", { groupId: "g1", toUserId: "bob", offer: { type: "offer", sdp: "first" }, callType: "voice" }),
    alice.emit("group:call:ice", { groupId: "g1", toUserId: "bob", candidate: { candidate: "l1" } }),
    alice.emit("group:call:ice", { groupId: "g1", toUserId: "bob", candidate: { candidate: "l2" } }),
  ];
  await sleep(250);
  assert.equal(bob.events.filter((e) => e.name.startsWith("group:call:")).length, 0, "held while bob is not in this node's copy");
  activeGroupCalls.get("g1").participants.add("bob");
  await Promise.all(lagged);
  const late = bob.events.filter((e) => e.name.startsWith("group:call:")).map((e) => (e.name === "group:call:offer" ? "offer" : e.payload.candidate.candidate));
  assert.deepEqual(late, ["offer", "l1", "l2"], "delivered once the replicated membership lands");

  // Dec 2026 (answer-timeout / no-remote-cands during the DB incident): both
  // people hold a seat in this call, so the relay must not depend on a database
  // lookup per signal. With the breaker open every lookup failed closed and the
  // offer, the answer and every candidate were dropped without a trace.
  bob.events.length = 0;
  alice.events.length = 0;
  resetGroupMemberCache();
  failLookups = true;
  await alice.emit("group:call:offer", { groupId: "g1", toUserId: "bob", offer: { type: "offer", sdp: "db-down" }, callType: "voice" });
  await alice.emit("group:call:ice", { groupId: "g1", toUserId: "bob", candidate: { candidate: "d1" } });
  await bob.emit("group:call:answer", { groupId: "g1", toUserId: "alice", answer: { type: "answer", sdp: "db-down" } });
  await bob.emit("group:call:ice", { groupId: "g1", toUserId: "alice", candidate: { candidate: "d2" } });
  const dbDownBob = bob.events.filter((e) => e.name.startsWith("group:call:")).map((e) => (e.name === "group:call:offer" ? "offer" : e.payload.candidate.candidate));
  const dbDownAlice = alice.events.filter((e) => e.name.startsWith("group:call:")).map((e) => (e.name === "group:call:answer" ? "answer" : e.payload.candidate.candidate));
  assert.deepEqual(dbDownBob, ["offer", "d1"], "seated peers keep signaling while the database is down");
  assert.deepEqual(dbDownAlice, ["answer", "d2"]);
  failLookups = false;

  // Same call rule unchanged: no seat, no relay (database up or down).
  bob.events.length = 0;
  activeGroupCalls.get("g1").participants.delete("bob");
  const t0 = Date.now();
  await alice.emit("group:call:ice", { groupId: "g1", toUserId: "bob", candidate: { candidate: "x1" } });
  assert.ok(Date.now() - t0 >= 1500, "waited for the seat before giving up");
  assert.equal(bob.events.filter((e) => e.name.startsWith("group:call:")).length, 0, "not relayed to someone outside the call");
  activeGroupCalls.get("g1").participants.add("bob");

  // A lookup that answered "not a member" (removed from the group) still refuses.
  resetGroupMemberCache();
  activeGroupCalls.set("g2", { participants: new Set(["alice", "bob"]), allParticipants: new Set(["alice", "bob"]) });
  bob.events.length = 0;
  {
    const { markNotGroupMember } = require("../lib/groupCallMembership");
    markNotGroupMember("g2", "alice");
  }
  await alice.emit("group:call:ice", { groupId: "g2", toUserId: "bob", candidate: { candidate: "r1" } });
  assert.equal(bob.events.filter((e) => e.name.startsWith("group:call:")).length, 0, "a known non-member is never relayed");

  console.log("groupSignalOrder.integration.test: ok");
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
