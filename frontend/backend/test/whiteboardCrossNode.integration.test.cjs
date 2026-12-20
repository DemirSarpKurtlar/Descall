"use strict";
// Ortak beyaz tahta across two backend nodes (Render + the PC node): two whiteboard nodes
// (socket/whiteboardHandlers.js createWhiteboardNode), each with its own board store, joined
// by an in-process stand-in for cluster pub/sub (async, like Redis) and one shared "adapter"
// for io.to("user:<id>") (the Socket.IO Redis adapter crosses nodes). Call membership is the
// replicated group call state (runtime/sharedState), shared here because both nodes run in
// one process. Checks: one board for the whole call, strokes from either node, a late joiner
// on the other node gets everything, undo on the home node's history, lost socket / leave /
// call end from the other node, a home node that stops answering, single node = no traffic.
// Run from frontend/: node backend/test/whiteboardCrossNode.integration.test.cjs
const B = require("path").join(__dirname, "..");
process.env.JWT_SECRET = "x".repeat(32);
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "p";
process.env.NODE_ENV = "test";
process.env.WB_VIEWER_GRACE_MS = "150";
const assert = require("node:assert/strict");
const { EventEmitter } = require("events");
const { createFakeSupabase } = require(B + "/test/fakeSupabase.cjs");

const db = createFakeSupabase({ users: [] });
const stub = (rel, ex) => {
  const p = require.resolve(B + "/" + rel);
  require.cache[p] = { id: p, filename: p, loaded: true, exports: ex };
};
stub("db/supabase", db);

const { createWhiteboardNode, groupKey } = require(B + "/socket/whiteboardHandlers");
const { createStore } = require(B + "/lib/whiteboard");
const { activeGroupCalls } = require(B + "/runtime/sharedState");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---- cluster pub/sub stand-in: every node gets every message (its own too), async */
function makeBus() {
  const subs = new Map(); // nodeId -> cb
  const down = new Set(); // node ids that receive nothing (a dead node)
  let sent = 0;
  return {
    down,
    sent: () => sent,
    link(nodeId, { enabled = true } = {}) {
      return {
        enabled: () => enabled,
        nodeId,
        publish(msg) {
          sent += 1;
          const copy = JSON.parse(JSON.stringify(msg));
          setTimeout(() => {
            for (const [id, cb] of subs) if (!down.has(id)) cb(JSON.parse(JSON.stringify(copy)), { from: nodeId });
          }, 2);
        },
        subscribe(cb) {
          subs.set(nodeId, cb);
        },
      };
    },
  };
}

/* ---- one adapter for both nodes: user rooms + except(socketId) + volatile */
function makeAdapter() {
  const sockets = new Map(); // socketId -> fake socket
  const room = (target, exceptIds) => ({
    except: (id) => room(target, [...exceptIds, id]),
    get volatile() {
      return this;
    },
    emit(event, payload) {
      for (const s of sockets.values()) {
        if (`user:${s.user.id}` !== target || exceptIds.includes(s.id) || !s.connected) continue;
        s.seen.push([event, JSON.parse(JSON.stringify(payload))]);
      }
    },
  });
  const io = { to: (target) => room(target, []) };
  let n = 0;
  return {
    io,
    connect(wb, user) {
      const s = new EventEmitter();
      n += 1;
      s.id = `sock-${n}`;
      s.user = user;
      s.seen = [];
      s.connected = true;
      sockets.set(s.id, s);
      wb.registerWhiteboardHandlers(io, s);
      s.ask = (event, payload) => new Promise((r) => s.emit(event, payload, r));
      s.drop = () => {
        s.connected = false;
        s.emit("disconnect");
        sockets.delete(s.id);
      };
      return s;
    },
  };
}

const GROUP = { kind: "group", groupId: "g-x" };
const KEY = groupKey("g-x");
const pen = (id, pts = [10, 10, 0.5]) => ({ t: "begin", id, tool: "pen", color: "#7C97FF", pts });
const ALICE = { id: "u-alice", username: "alice" };
const BOB = { id: "u-bob", username: "bob" };
const CAROL = { id: "u-carol", username: "carol" };
const ERIN = { id: "u-erin", username: "erin" };

(async () => {
  // The routing timers are unref'd (a server keeps the loop alive); so does this.
  const keepAlive = setInterval(() => {}, 1000);
  let checks = 0;
  const pass = (m) => {
    checks += 1;
    console.log(`PASS ${m}`);
  };
  activeGroupCalls.set("g-x", { groupId: "g-x", participants: new Set([ALICE.id, BOB.id, CAROL.id]) });

  const bus = makeBus();
  const storeA = createStore();
  const storeB = createStore();
  const wbA = createWhiteboardNode({ store: storeA, link: bus.link("render"), forwardTimeoutMs: 300, whoWaitMs: 60 });
  const wbB = createWhiteboardNode({ store: storeB, link: bus.link("pc"), forwardTimeoutMs: 300, whoWaitMs: 60 });
  const net = makeAdapter();
  const alice = net.connect(wbA, ALICE); // on Render
  const bob = net.connect(wbB, BOB); // on the PC node

  // 1) Alice opens on node A; Bob on node B sees the same board.
  const opened = await alice.ask("wb:open", { scope: GROUP });
  assert.equal(opened.ok, true);
  assert.equal(opened.created, true);
  await sleep(20);
  assert.ok(bob.seen.some(([ev, p]) => ev === "wb:opened" && p.key === KEY), "bob (other node) is invited");
  assert.equal(wbB.remoteHomes().get(KEY), "render", "node B learned where the board lives");
  const st = await bob.ask("wb:state", { scope: GROUP });
  assert.equal(st.ok, true);
  assert.equal(st.open, true, "node B answers from the home board");
  pass("a board opened on one node is open for a member on the other node");

  // 2) Strokes from either node land on one board.
  const a1 = await alice.ask("wb:ops", { scope: GROUP, ops: [pen("a-0001"), { t: "end", id: "a-0001" }] });
  assert.equal(a1.ok, true);
  assert.equal(a1.z["a-0001"], 1);
  await sleep(20);
  assert.deepEqual(bob.seen.filter(([ev]) => ev === "wb:ops").flatMap(([, p]) => p.ops.map((o) => o.t)), ["begin", "end"]);
  const joined = await bob.ask("wb:open", { scope: GROUP });
  assert.equal(joined.created, false, "bob joins the home board, no second board");
  assert.equal(joined.board.items.length, 1);
  const b1 = await bob.ask("wb:ops", { scope: GROUP, ops: [pen("b-0001", [50, 50, 0.5]), { t: "add", id: "b-0001", pts: [60, 60, 0.5] }, { t: "end", id: "b-0001" }] });
  assert.equal(b1.ok, true);
  assert.equal(b1.z["b-0001"], 2, "z from the one board");
  assert.deepEqual(b1.hist, { u: 1, r: 0 });
  await sleep(20);
  assert.ok(alice.seen.some(([ev, p]) => ev === "wb:ops" && p.by === BOB.id && p.ops[0].t === "begin"), "alice gets bob's stroke");
  assert.equal(storeB.get(KEY), null, "node B keeps no board of its own");
  assert.equal(storeA.get(KEY).board.items.size, 2);
  assert.deepEqual(storeA.viewerIds(storeA.get(KEY)).sort(), [ALICE.id, BOB.id]);
  pass("strokes from both nodes are applied to the home board and fanned out");

  // 3) Undo / redo from node B use the home board's history.
  alice.seen.length = 0;
  const undo = await bob.ask("wb:ops", { scope: GROUP, ops: [{ t: "undo" }] });
  assert.equal(undo.ok, true);
  assert.deepEqual(undo.applied, [{ t: "remove", ids: ["b-0001"] }]);
  assert.deepEqual(undo.hist, { u: 0, r: 1 });
  const redo = await bob.ask("wb:ops", { scope: GROUP, ops: [{ t: "redo" }] });
  assert.equal(redo.applied[0].t, "restore");
  await sleep(20);
  assert.ok(alice.seen.some(([ev, p]) => ev === "wb:ops" && p.ops[0].t === "remove"), "the undo reaches node A's members");
  pass("undo / redo of a member on the other node");

  // 4) Late joiner on node B gets the whole board.
  const carol = net.connect(wbB, CAROL);
  const late = await carol.ask("wb:open", { scope: GROUP });
  assert.equal(late.ok, true);
  assert.equal(late.created, false);
  assert.deepEqual(late.board.items.map((i) => i.id), ["a-0001", "b-0001"]);
  assert.deepEqual(late.board.items[1].pts, [50, 50, 0.5, 60, 60, 0.5]);
  assert.deepEqual(late.meta.viewers.sort(), [ALICE.id, BOB.id, CAROL.id]);
  pass("a late joiner on the other node gets every stroke");

  // 5) Cursors cross nodes once the home is known; outsiders stay out.
  alice.seen.length = 0;
  bob.emit("wb:cursor", { scope: GROUP, x: 120, y: 80 });
  await sleep(20);
  assert.ok(alice.seen.some(([ev, p]) => ev === "wb:cursor" && p.by === BOB.id && p.x === 120), "bob's cursor reaches alice");
  const erin = net.connect(wbB, ERIN);
  assert.equal((await erin.ask("wb:ops", { scope: GROUP, ops: [pen("e-0001")] })).code, "NOT_IN_CALL");
  assert.equal((await erin.ask("wb:state", { scope: GROUP })).code, "NOT_IN_CALL");
  pass("cursor relay and the membership check run on the home node");

  // 6) A socket lost on node B is dropped from the home board.
  alice.seen.length = 0;
  carol.drop();
  await sleep(20);
  assert.deepEqual(storeA.viewerIds(storeA.get(KEY)).sort(), [ALICE.id, BOB.id]);
  assert.ok(alice.seen.some(([ev, p]) => ev === "wb:viewers" && !p.viewers.includes(CAROL.id)));
  // Leaving the call on node B (group seat hook there) closes bob's open strokes on A.
  await bob.ask("wb:ops", { scope: GROUP, ops: [pen("b-0002")] });
  alice.seen.length = 0;
  wbB.leftCall(net.io, KEY, BOB.id);
  await sleep(20);
  assert.ok(alice.seen.some(([ev, p]) => ev === "wb:ops" && p.by === BOB.id && p.ops[0].t === "end"), "bob's open stroke ends");
  assert.deepEqual(storeA.viewerIds(storeA.get(KEY)), [ALICE.id]);
  pass("a lost socket and a call leave on the other node reach the home board");

  // 7) The call ends on node B: the home board on A closes for everyone.
  alice.seen.length = 0;
  bob.seen.length = 0;
  wbB.endForKey(net.io, KEY, "call_ended");
  await sleep(20);
  assert.equal(storeA.get(KEY), null, "home board dropped");
  assert.ok(alice.seen.some(([ev, p]) => ev === "wb:closed" && p.reason === "call_ended"));
  assert.ok(!bob.seen.some(([ev]) => ev === "wb:closed"), "bob left the call before: not told");
  await sleep(10);
  assert.equal(wbB.remoteHomes().has(KEY), false, "node B forgot the home");
  pass("the call ending on the other node closes the board");

  // 8) A home node that stops answering: node B serves the board itself.
  const opened2 = await alice.ask("wb:open", { scope: GROUP });
  assert.equal(opened2.created, true);
  await sleep(20);
  assert.equal(wbB.remoteHomes().get(KEY), "render");
  bus.down.add("render");
  const fallback = await bob.ask("wb:open", { scope: GROUP });
  assert.equal(fallback.ok, true);
  assert.equal(fallback.created, true, "after the timeout node B opens its own board");
  assert.ok(storeB.get(KEY));
  assert.equal(wbB.remoteHomes().has(KEY), false);
  bus.down.delete("render");
  wbA.endForKey(net.io, KEY);
  wbB.endForKey(net.io, KEY);
  pass("a silent home node is forgotten after the forward timeout");

  // 9) Single node: nothing is published.
  const solo = makeBus();
  const wbS = createWhiteboardNode({ store: createStore(), link: solo.link("solo", { enabled: false }) });
  const net2 = makeAdapter();
  const s1 = net2.connect(wbS, ALICE);
  const s2 = net2.connect(wbS, BOB);
  assert.equal((await s1.ask("wb:open", { scope: GROUP })).created, true);
  assert.equal((await s2.ask("wb:open", { scope: GROUP })).created, false);
  assert.equal((await s2.ask("wb:ops", { scope: GROUP, ops: [pen("s-0001")] })).ok, true);
  s2.drop();
  wbS.endForKey(net2.io, KEY);
  assert.equal(solo.sent(), 0, "no cluster traffic on a single node");
  pass("single node: no cross-node messages");

  activeGroupCalls.delete("g-x");
  clearInterval(keepAlive);
  console.log(`whiteboardCrossNode.integration: ${checks} checks passed`);
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
