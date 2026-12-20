"use strict";

/**
 * Aramayı devret (lib/callHandoff): the handoff state machine over real sockets. alice is in a
 * DM call with bob on her desktop; she moves it to her phone and back. Checked: device list,
 * decline, ask expiry, accept -> request -> offer / answer / ICE -> linked -> done, bob never
 * sees an end / ring, another account and a wrong device are refused, pull back, remote hang up.
 * Harness copied from callSignalGate.integration.test.cjs (bob and carol are not friends).
 * Run: node test/callHandoff.integration.test.cjs
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.NODE_ENV = "test";

const path = require("path");
const http = require("http");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const USERS = {
  alice: { id: "u-alice", username: "alice" },
  bob: { id: "u-bob", username: "bob" },
  carol: { id: "u-carol", username: "carol" },
};
const GROUP_ID = "g-1";

const fakeSupabase = createFakeSupabase({
  users: Object.values(USERS).map((u) => ({ ...u, blocked_users: [] })),
  friendships: [
    { id: "f1", user_id: USERS.alice.id, friend_id: USERS.bob.id, status: "accepted" },
    { id: "f2", user_id: USERS.alice.id, friend_id: USERS.carol.id, status: "accepted" },
  ],
  groups: [{ id: GROUP_ID, name: "Squad", avatar_url: null }],
  group_members: Object.values(USERS).map((u, i) => ({ id: `gm-${i}`, group_id: GROUP_ID, user_id: u.id })),
});
// Builder methods some boot paths use that the shared fake lacks: no-op filters.
{
  const probe = fakeSupabase.from("__probe__");
  const proto = Object.getPrototypeOf(probe);
  for (const m of ["lt", "lte", "range", "contains", "filter", "match", "returns", "abortSignal", "like", "overlaps", "textSearch"]) {
    if (!proto[m]) proto[m] = function () { return this; };
  }
  // Real supabase-js resolves asynchronously; the shared fake resolves inside
  // .then() synchronously, which would run "after insert" callbacks before
  // the handler's next line (e.g. before activeGroupCalls.set).
  const syncThen = proto.then;
  proto.then = function (resolve, reject) {
    return Promise.resolve().then(() => new Promise((res, rej) => syncThen.call(this, res, rej))).then(resolve, reject);
  };
}
fakeSupabase.rpc = async () => ({ data: null, error: null });
fakeSupabase.storage = { from: () => ({ upload: async () => ({ data: null, error: null }), getPublicUrl: () => ({ data: { publicUrl: "" } }) }) };

function stubModule(rel, exportsObj) {
  const p = require.resolve(rel);
  require.cache[p] = { id: p, filename: p, loaded: true, exports: exportsObj };
}
stubModule("../db/supabase", fakeSupabase);
// No real pushes from a test.
const asyncNoop = new Proxy({}, { get: () => async () => ({ ok: true }) });
stubModule("../lib/webPush", asyncNoop);
stubModule("../lib/voipPush", asyncNoop);

const express = require("express");
const { Server } = require("socket.io");
const { io: ioClient } = require(path.join(__dirname, "../../node_modules/socket.io-client"));
const clock = require("../lib/callClock");
const { registerSocketHandlers } = require("../socket/handlers");
const dmCallLog = require("../lib/dmCallLog");
const callsRouter = require("../routes/calls");

let offsetMs = 0;
const realNow = Date.now;
clock.now = () => realNow() + offsetMs;
function advance(seconds) {
  offsetMs += seconds * 1000;
}

function assert(cond, msg) {
  if (!cond) throw new Error("FAIL: " + msg);
}
function assertEq(actual, expected, msg) {
  if (actual !== expected) throw new Error(`FAIL: ${msg} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
}

let port;
const OFFER = { type: "offer", sdp: "v=0 fake-offer" };
const ANSWER = { type: "answer", sdp: "v=0 fake-answer" };

async function start() {
  const app = express();
  app.use(express.json());
  app.use("/api/calls", callsRouter);
  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin: "*" } });
  app.set("io", io);
  io.use((socket, next) => {
    const u = USERS[socket.handshake.auth?.as];
    if (!u) return next(new Error("unknown test user"));
    socket.user = { ...u };
    next();
  });
  registerSocketHandlers(io);
  await new Promise((resolve) => server.listen(0, resolve));
  port = server.address().port;
  return { server, io };
}

const openSockets = new Set();
async function connect(as, extraAuth = {}, ua = "") {
  const s = ioClient(`http://127.0.0.1:${port}`, {
    auth: { as, ...extraAuth },
    ...(ua ? { extraHeaders: { "user-agent": ua } } : {}),
    transports: ["websocket"],
    reconnection: false,
    forceNew: true,
  });
  openSockets.add(s);
  await new Promise((resolve, reject) => {
    s.once("connect", resolve);
    s.once("connect_error", reject);
  });
  await sleep(30); // let the server finish room joins
  return s;
}
async function disconnect(s) {
  s.disconnect();
  openSockets.delete(s);
  await sleep(30);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function waitFor(s, event, pred = () => true, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      s.off(event, handler);
      reject(new Error(`timeout waiting for ${event}`));
    }, timeoutMs);
    function handler(payload) {
      if (!pred(payload)) return;
      clearTimeout(t);
      s.off(event, handler);
      resolve(payload);
    }
    s.on(event, handler);
  });
}

function emitAck(s, event, payload, timeoutMs = 1500) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`no ack for ${event}`)), timeoutMs);
    s.emit(event, payload, (res) => {
      clearTimeout(t);
      resolve(res);
    });
  });
}


async function noEvent(s, event, ms = 300) {
  try {
    await waitFor(s, event, () => true, ms);
    return false;
  } catch {
    return true;
  }
}


const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const CHROME_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36";

async function main() {
  const { server, io } = await start();
  try {
    const desk = await connect("alice", { app: "tauri" }, CHROME_UA);
    const phone = await connect("alice", { platform: "ios" }, IPHONE_UA);
    const web = await connect("alice", {}, CHROME_UA);
    const bob = await connect("bob");
    const carol = await connect("carol");

    // A connected DM call alice -> bob.
    desk.emit("call:offer", { toUserId: USERS.bob.id, offer: OFFER, callType: "voice" }, () => {});
    await waitFor(bob, "call:offer");
    bob.emit("call:answer", { toUserId: USERS.alice.id, answer: ANSWER }, () => {});
    await waitFor(desk, "call:answer");
    assert(dmCallLog.isActiveDmCall(USERS.alice.id, USERS.bob.id), "call active");

    // Device list: the other two sockets of alice, the app on the phone first, never this one.
    const list = await emitAck(desk, "call:handoff:devices", { peerId: USERS.bob.id });
    assert(list.ok, "devices ok");
    const ids = list.devices.map((d) => d.id);
    assert(!ids.includes(desk.id), "own socket not listed");
    assertEq(ids[0], phone.id, "phone with the app first");
    assert(ids.includes(web.id), "browser listed");
    assertEq(list.devices[0].kind, "phone", "phone kind");
    assertEq(list.devices[0].appOpen, true, "app open");
    const stranger = await emitAck(carol, "call:handoff:devices", { peerId: USERS.bob.id });
    assertEq(stranger.ok, false, "no list without a call / friendship");

    // Bob must never see the move as an end or a new ring.
    const bobSeen = [];
    for (const ev of ["call:ended", "call:offer", "call:cancelled", "call:declined", "call:ring-ended"]) {
      bob.on(ev, () => bobSeen.push(ev));
    }

    // 1) Decline: the call stays on the desktop.
    let incoming = waitFor(phone, "call:handoff:incoming");
    const webQuiet = noEvent(web, "call:handoff:incoming");
    let start1 = await emitAck(desk, "call:handoff:start", { peerId: USERS.bob.id, target: phone.id, connectedAt: Date.now() - 5000 });
    assert(start1.ok && start1.ticket, "start ok");
    let inc = await incoming;
    assertEq(inc.hid, start1.hid, "incoming hid");
    assertEq(inc.peer.id, USERS.bob.id, "incoming peer");
    assert(await webQuiet, "only the picked device is asked");
    const ended = waitFor(desk, "call:handoff:ended", (p) => p.hid === start1.hid);
    phone.emit("call:handoff:decline", { ticket: inc.ticket });
    assertEq((await ended).reason, "declined", "decline reaches the holder");

    // 2) Wrong device / other account / expired ticket are refused.
    incoming = waitFor(phone, "call:handoff:incoming");
    const start2 = await emitAck(desk, "call:handoff:start", { peerId: USERS.bob.id, target: phone.id });
    assertEq((await incoming).hid, start2.hid, "second ask");
    const wrong = await emitAck(web, "call:handoff:accept", { ticket: start2.ticket });
    assertEq(wrong.code, "not_target", "another device of the account cannot take it");
    const other = await emitAck(carol, "call:handoff:accept", { ticket: start2.ticket });
    assertEq(other.code, "expired", "another account cannot use the ticket");
    const forged = await emitAck(phone, "call:handoff:accept", { ticket: start2.ticket.slice(0, -2) + "xx" });
    assertEq(forged.code, "expired", "forged ticket refused");
    advance(70);
    const late = await emitAck(phone, "call:handoff:accept", { ticket: start2.ticket });
    assertEq(late.code, "expired", "ticket expires");
    advance(-70);
    const badTarget = await emitAck(desk, "call:handoff:start", { peerId: USERS.bob.id, target: desk.id });
    assertEq(badTarget.code, "bad_target", "own socket is not a target");
    const gone = await emitAck(desk, "call:handoff:start", { peerId: USERS.bob.id, target: "nosuchsocket123" });
    assertEq(gone.code, "device_gone", "unknown socket");

    // 3) Accept, link, done.
    incoming = waitFor(phone, "call:handoff:incoming");
    const start3 = await emitAck(desk, "call:handoff:start", { peerId: USERS.bob.id, target: phone.id });
    inc = await incoming;
    assertEq(inc.hid, start3.hid, "third ask");
    const accepted = waitFor(desk, "call:handoff:state", (p) => p.hid === start3.hid);
    const request = waitFor(bob, "call:handoff:request", (p) => p.hid === start3.hid);
    const acc = await emitAck(phone, "call:handoff:accept", { ticket: inc.ticket });
    assert(acc.ok, "accept ok");
    assertEq((await accepted).targetSocketId, phone.id, "holder learns the target");
    assertEq((await request).fromUserId, USERS.alice.id, "peer asked for a new link");

    const offerAtPhone = waitFor(phone, "call:handoff:offer", (p) => p.hid === start3.hid);
    bob.emit("call:handoff:offer", { hid: start3.hid, toUserId: USERS.alice.id, offer: OFFER });
    assertEq((await offerAtPhone).fromUserId, USERS.bob.id, "offer to the target");
    const answerAtBob = waitFor(bob, "call:handoff:answer", (p) => p.hid === start3.hid);
    phone.emit("call:handoff:answer", { hid: start3.hid, toUserId: USERS.bob.id, answer: ANSWER });
    await answerAtBob;
    const iceAtBob = waitFor(bob, "call:handoff:ice");
    phone.emit("call:handoff:ice", { hid: start3.hid, toUserId: USERS.bob.id, candidate: { candidate: "candidate:1 1 udp 1 1.2.3.4 5 typ host" } });
    await iceAtBob;
    const bigIce = noEvent(bob, "call:handoff:ice");
    phone.emit("call:handoff:ice", { hid: start3.hid, toUserId: USERS.bob.id, candidate: { candidate: "x".repeat(20000) } });
    assert(await bigIce, "oversized ICE dropped");
    // A stranger cannot inject a handoff offer.
    const noInject = noEvent(bob, "call:handoff:offer");
    carol.emit("call:handoff:offer", { hid: start3.hid, toUserId: USERS.bob.id, offer: OFFER });
    assert(await noInject, "stranger offer dropped");

    const doneDesk = waitFor(desk, "call:handoff:done", (p) => p.hid === start3.hid);
    const doneBob = waitFor(bob, "call:handoff:done", (p) => p.hid === start3.hid);
    const fakeLinked = await emitAck(web, "call:handoff:linked", { ticket: inc.ticket });
    assertEq(fakeLinked.code, "not_target", "only the target reports the link");
    const linked = await emitAck(phone, "call:handoff:linked", { ticket: inc.ticket });
    assert(linked.ok, "linked ok");
    const d = await doneDesk;
    assertEq(d.targetSocketId, phone.id, "done names the new holder");
    assertEq(d.device.kind, "phone", "done carries the device");
    assertEq(d.peer && String(d.peer.id), String(USERS.bob.id), "done names the peer for the away strip");
    const db = await doneBob;
    assertEq(db.deviceKind, "phone", "the peer learns only the device kind");
    assert(!db.device && !db.targetSocketId, "the peer gets no socket ids");
    assert(dmCallLog.isActiveDmCall(USERS.alice.id, USERS.bob.id), "the call is still the same call");

    // 4) Remote hang-up from the away device reaches the holder only.
    const hang = waitFor(phone, "call:handoff:hangup");
    const bobNoHang = noEvent(bob, "call:handoff:hangup");
    desk.emit("call:handoff:hangup", { peerId: USERS.bob.id });
    assertEq((await hang).peerId, USERS.bob.id, "holder asked to hang up");
    assert(await bobNoHang, "peer not told");

    // 5) Pull back ("Buraya geri al"): no ask, the requester is the target.
    const pull = await emitAck(desk, "call:handoff:start", { peerId: USERS.bob.id, pull: true });
    assert(pull.ok && pull.ticket, "pull ok");
    const pullRequest = waitFor(bob, "call:handoff:request", (p) => p.hid === pull.hid);
    const pullAcc = await emitAck(desk, "call:handoff:accept", { ticket: pull.ticket });
    assert(pullAcc.ok, "pull accept ok");
    await pullRequest;
    const stolen = await emitAck(phone, "call:handoff:linked", { ticket: pull.ticket });
    assertEq(stolen.code, "not_target", "a pull ticket belongs to its socket");
    const pullDone = waitFor(phone, "call:handoff:done", (p) => p.hid === pull.hid);
    await emitAck(desk, "call:handoff:linked", { ticket: pull.ticket });
    assertEq((await pullDone).targetSocketId, desk.id, "the phone lets go");

    // 6) Cancel reaches account + peer.
    const start6 = await emitAck(desk, "call:handoff:start", { peerId: USERS.bob.id, target: web.id });
    const cancelBob = waitFor(bob, "call:handoff:ended", (p) => p.hid === start6.hid);
    const cancelWeb = waitFor(web, "call:handoff:ended", (p) => p.hid === start6.hid);
    desk.emit("call:handoff:cancel", { hid: start6.hid, peerId: USERS.bob.id, reason: "timeout" });
    assertEq((await cancelWeb).reason, "timeout", "target told");
    assertEq((await cancelBob).reason, "timeout", "peer told");

    await sleep(100);
    assertEq(bobSeen.length, 0, "peer never saw an end or ring: " + bobSeen.join(","));

    // 7) The call ends on the holder: the other devices drop their "away" strip.
    const awayEnded = waitFor(phone, "call:handoff:away-ended");
    desk.emit("call:end", { toUserId: USERS.bob.id }, () => {});
    assertEq((await awayEnded).peerId, USERS.bob.id, "away strip cleared");
    console.log("callHandoff integration: ok");
  } finally {
    for (const s of openSockets) s.disconnect();
    io.close();
    server.close();
  }
}

main().then(() => process.exit(0)).catch((err) => {
  console.error(err);
  process.exit(1);
});
