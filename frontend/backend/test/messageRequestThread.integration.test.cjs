"use strict";

/**
 * Owner report (Dec 2026, "biri mesaj isteği gönderince gönderdiği mesajlar gelmiyor
 * kabul edince"): a DM from someone who is not a friend becomes a message request.
 * Only a 140-character preview was kept; the messages themselves were never stored,
 * so accepting the request opened an empty conversation (and a reload too).
 *
 * Now (real Socket.IO + real handlers against the fake Supabase):
 *   - every request message is stored in dm_messages, the sender gets its id;
 *   - nothing shows to the recipient before the accept (history is friends only);
 *   - accepting hands both sides the thread, the recipient gets the unread badge,
 *     and a later dm:history (reload) still has the messages;
 *   - declining (or blocking) deletes the stored messages of that request only.
 * Run: node test/messageRequestThread.integration.test.cjs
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
  dave: { id: "u-dave", username: "dave" },
};

const OLD_MESSAGE = {
  id: "m-old",
  from_user_id: USERS.dave.id,
  to_user_id: USERS.bob.id,
  content: "from an earlier friendship",
  created_at: "2026-01-01T00:00:00.000Z",
  read_at: "2026-01-01T00:01:00.000Z",
};

const fakeSupabase = createFakeSupabase({
  users: Object.values(USERS).map((u) => ({ ...u, blocked_users: [], created_at: "2025-01-01T00:00:00Z" })),
  friendships: [],
  dm_message_requests: [],
  dm_messages: [OLD_MESSAGE],
});
{
  const probe = fakeSupabase.from("__probe__");
  const proto = Object.getPrototypeOf(probe);
  for (const m of ["lt", "lte", "range", "contains", "filter", "match", "returns", "abortSignal", "like", "overlaps", "textSearch"]) {
    if (!proto[m]) proto[m] = function () { return this; };
  }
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
const asyncNoop = new Proxy({}, { get: () => async () => ({ ok: true }) });
stubModule("../lib/webPush", asyncNoop);
stubModule("../lib/voipPush", asyncNoop);

const { Server } = require("socket.io");
const { io: ioClient } = require(path.join(__dirname, "../../node_modules/socket.io-client"));
const { registerSocketHandlers } = require("../socket/handlers");
const { blockUser } = require("../lib/blocking");
const state = require("../runtime/sharedState");

function assert(cond, msg) {
  if (!cond) throw new Error("FAIL: " + msg);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let port;
async function start() {
  const server = http.createServer();
  const io = new Server(server, { cors: { origin: "*" } });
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
async function connect(as) {
  const s = ioClient(`http://127.0.0.1:${port}`, { auth: { as }, transports: ["websocket"], reconnection: false, forceNew: true });
  openSockets.add(s);
  s.__events = [];
  s.onAny((event, payload) => s.__events.push({ event, payload }));
  await new Promise((resolve, reject) => {
    s.once("connect", resolve);
    s.once("connect_error", reject);
  });
  await sleep(40);
  return s;
}

async function waitFor(sock, event, pred = () => true, ms = 2000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const hit = sock.__events.find((e) => e.event === event && pred(e.payload || {}));
    if (hit) return hit.payload;
    await sleep(15);
  }
  throw new Error(`timeout waiting for ${event}`);
}

async function ask(sock, event, payload, answer, pred) {
  sock.__events = [];
  sock.emit(event, payload);
  return waitFor(sock, answer, pred);
}

const dmRows = (from, to) => fakeSupabase._tables.dm_messages.rows.filter((r) => r.from_user_id === from && r.to_user_id === to);

async function sendAsRequest(sock, toUserId, text, tempId) {
  sock.__events = sock.__events.filter((e) => e.event !== "dm:request:sent");
  sock.emit("dm:send", { toUserId, text, tempId });
  const sent = await waitFor(sock, "dm:request:sent", (p) => p.tempId === tempId);
  await sleep(Number(state.systemConfig?.dmRateLimitMs || 0) + 20);
  return sent;
}

async function main() {
  const { server, io } = await start();
  try {
    const alice = await connect("alice");
    const bob = await connect("bob");
    const carol = await connect("carol");

    // 1) alice is not bob's friend: two messages become a request, both are stored.
    const s1 = await sendAsRequest(alice, USERS.bob.id, "selam bob", "temp-a1");
    const s2 = await sendAsRequest(alice, USERS.bob.id, "ben alice, okulundan", "temp-a2");
    assert(s1.messageId && s2.messageId && s1.messageId !== s2.messageId, "the sender gets the stored ids: " + JSON.stringify([s1, s2]));
    assert(s1.timestamp, "and the server time");
    const stored = dmRows(USERS.alice.id, USERS.bob.id);
    assert(stored.length === 2, "both request messages are stored, not only the preview: " + stored.length);
    assert(stored.map((r) => r.content).join("|") === "selam bob|ben alice, okulundan", "with their text");
    assert(!bob.__events.some((e) => e.event === "dm:new" || e.event === "dm:message"), "nothing is delivered as a DM before the accept");

    // Before the accept bob's history stays empty (friends only).
    const before = await ask(bob, "dm:history", { withUserId: USERS.alice.id }, "dm:history", (p) => p.withUserId === USERS.alice.id);
    assert(Array.isArray(before.messages) && before.messages.length === 0, "no thread before the accept");

    // 2) bob accepts: both sides get the thread right away, bob gets the badge.
    bob.__events = [];
    alice.__events = [];
    bob.emit("dm:request:accept", { fromUserId: USERS.alice.id });
    const bobThread = await waitFor(bob, "dm:history", (p) => p.withUserId === USERS.alice.id && p.messages?.length);
    const texts = bobThread.messages.map((m) => m.text);
    assert(texts.includes("selam bob") && texts.includes("ben alice, okulundan"), "the accepted thread carries the request messages: " + JSON.stringify(texts));
    const unread = await waitFor(bob, "dm:unread:sync", (p) => p.peerId === USERS.alice.id);
    assert(unread.count === 2, "bob sees 2 unread from alice: " + JSON.stringify(unread));
    const aliceThread = await waitFor(alice, "dm:history", (p) => p.withUserId === USERS.bob.id && p.messages?.length);
    assert(aliceThread.messages.some((m) => m.id === s1.messageId), "alice gets the same ids she was told (her rows merge, no duplicates)");
    await waitFor(alice, "dm:request:accepted", (p) => p.byUserId === USERS.bob.id);
    const sync = await waitFor(bob, "sync:state", (p) => p.dmPreviewsByPeer?.[USERS.alice.id]);
    assert(sync.dmUnreadByPeer?.[USERS.alice.id] === 2, "the DM list badge says 2: " + JSON.stringify(sync.dmUnreadByPeer));
    assert(sync.dmLastActivityByPeer?.[USERS.alice.id], "and alice's chat moves up the list");

    // 3) A reload (fresh history request) still has them.
    const reload = await ask(bob, "dm:history", { withUserId: USERS.alice.id }, "dm:history", (p) => p.withUserId === USERS.alice.id);
    assert(reload.messages.length === 2, "history after the accept has the request messages: " + reload.messages.length);

    // 4) dave had an old (unfriended) thread with bob; a new request from carol is declined:
    //    carol's stored request messages go, nothing else does.
    const c1 = await sendAsRequest(carol, USERS.bob.id, "spam spam", "temp-c1");
    assert(c1.messageId && dmRows(USERS.carol.id, USERS.bob.id).length === 1, "carol's request message is stored");
    bob.__events = [];
    bob.emit("dm:request:decline", { fromUserId: USERS.carol.id });
    await waitFor(bob, "dm:requests", () => true);
    await sleep(50);
    assert(dmRows(USERS.carol.id, USERS.bob.id).length === 0, "a declined request takes its messages with it");
    assert(dmRows(USERS.alice.id, USERS.bob.id).length === 2, "the accepted thread is untouched");
    assert(fakeSupabase._tables.dm_messages.rows.some((r) => r.id === OLD_MESSAGE.id), "older history outside the request window is untouched");

    // 5) A request dropped by a block loses its messages too.
    await sendAsRequest(carol, USERS.bob.id, "again", "temp-c2");
    assert(dmRows(USERS.carol.id, USERS.bob.id).length === 1, "stored again");
    const blocked = await blockUser(USERS.bob.id, USERS.carol.id);
    assert(blocked.ok, "bob blocks carol");
    assert(dmRows(USERS.carol.id, USERS.bob.id).length === 0, "the block removes the pending request messages");
    assert(dmRows(USERS.alice.id, USERS.bob.id).length === 2, "and nothing else");

    console.log("messageRequestThread integration: ok");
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
