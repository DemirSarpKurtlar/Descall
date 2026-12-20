"use strict";

/**
 * Aramayı devret (draft A "Cihaz değiştir", docs/design/call-handoff/): moves a live DM call to
 * another device of the same account without the other side seeing a leave / join.
 *
 * Roles: holder (the device in the call now), target (the device that takes it), peer (the
 * other person). Steps, all over the account's own sockets:
 *
 *   holder  call:handoff:devices {peerId}                   -> ack { devices }
 *   holder  call:handoff:start {peerId, target, connectedAt} -> ack { hid, ticket }
 *           target socket gets call:handoff:incoming (full-screen ask); an iPhone / iPad that
 *           sleeps or is locked gets the time-sensitive CALL_HANDOFF notice instead
 *   target  call:handoff:accept {ticket}  -> account: call:handoff:state accepted,
 *                                            peer:    call:handoff:request {hid, fromUserId}
 *   peer    call:handoff:offer  {hid, toUserId, offer}   -> account (the target picks its hid)
 *   target  call:handoff:answer {hid, toUserId, answer}  -> peer
 *   both    call:handoff:ice    {hid, toUserId, candidate}
 *   target  call:handoff:linked {ticket}  -> account + peer: call:handoff:done
 *           (the peer swaps to the new link, the old holder drops its media quietly)
 *   any     call:handoff:decline {ticket} / call:handoff:cancel {hid, peerId, reason}
 *           -> call:handoff:ended {hid, reason}; the call stays where it was
 *   pull    call:handoff:start {peerId, pull: true}: "Buraya geri al", no ask, the requester
 *           is the target.
 *   away    call:handoff:hangup {peerId}: "Bitir" on a device that is not in the call; the
 *           holder hangs up the normal way.
 *
 * Nothing is stored: the ticket (HMAC, 60 s) carries the handoff, so any cluster node can
 * check a step. DM call records, DesCoin call sessions and the summary card are keyed by the
 * user pair, so they keep running across the move.
 */

const model = require("./model");
const clock = require("../callClock");

const RELAY_JSON_MAX = 64 * 1024;
const ICE_JSON_MAX = 8 * 1024;
const PER_MIN = 30;

function secret() {
  return process.env.CALL_HANDOFF_SECRET || process.env.JWT_SECRET || "";
}

function jsonSize(v) {
  try {
    return JSON.stringify(v).length;
  } catch {
    return Infinity;
  }
}

function formatClock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** The device each socket is, kept on socket.data so fetchSockets() on another node has it. */
function noteSocketDevice(socket) {
  try {
    const hs = socket.handshake || {};
    const auth = hs.auth || {};
    const app = require("../edgeRealtime").clientPlatform(socket);
    socket.data.handoffDevice = model.describeSocketDevice({
      userAgent: hs.headers?.["user-agent"] || "",
      app,
      platform: auth.platform || "",
    });
    socket.data.handoffSession = model.sessionTag(socket.user?.sid || null);
    socket.data.lastActiveAt = Date.now();
    // Native iOS call engine sockets (DescallSignalSocket) are not a device of their own.
    socket.data.handoffHidden = String(auth.client || "") === "ios-native-call";
    if (typeof socket.use === "function") {
      socket.use((_packet, next) => {
        socket.data.lastActiveAt = Date.now();
        next();
      });
    }
  } catch {
    /* a device we cannot describe is listed as a browser */
  }
}

async function socketsOf(io, userId) {
  try {
    if (typeof io?.in === "function") return await io.in(`user:${userId}`).fetchSockets();
  } catch {
    /* adapter without fetchSockets: this node only */
  }
  const out = [];
  for (const [, s] of io?.sockets?.sockets || []) {
    if (String(s?.user?.id || "") === String(userId)) out.push(s);
  }
  return out;
}

/** iOS alert token rows of the account: { token, session } (session tag or null). */
async function iosTokenRows(userId) {
  try {
    const db = require("../../db/supabase");
    let res = await db.from("device_push_tokens").select("token, session_id").eq("user_id", userId).eq("platform", "ios");
    if (res.error && /session_id/i.test(String(res.error.message || ""))) {
      res = await db.from("device_push_tokens").select("token").eq("user_id", userId).eq("platform", "ios");
    }
    if (res.error) return [];
    return (res.data || [])
      .filter((r) => typeof r?.token === "string" && r.token)
      .map((r) => ({ token: r.token, session: r.session_id ? model.sessionTag(r.session_id) : null }));
  } catch {
    return [];
  }
}

async function listDevices(io, socket, userId, { now = Date.now() } = {}) {
  const live = await socketsOf(io, userId);
  const online = [];
  const onlineSessions = new Set();
  for (const s of live) {
    if (!s || s.id === socket.id || s.data?.handoffHidden) continue;
    if (s.data?.handoffSession) onlineSessions.add(s.data.handoffSession);
    online.push(
      model.deviceEntry({ id: s.id, device: s.data?.handoffDevice, lastActiveAt: s.data?.lastActiveAt || null, now })
    );
  }
  if (socket.data?.handoffSession) onlineSessions.add(socket.data.handoffSession);
  // iPhones / iPads with a push token but no live socket: asleep, woken by the notice.
  const rows = await iosTokenRows(userId);
  const sleeping = new Map();
  for (const r of rows) {
    if (r.session && onlineSessions.has(r.session)) continue;
    const key = r.session ? `push:${r.session}` : "push:any";
    if (!sleeping.has(key)) sleeping.set(key, r);
  }
  // Without the session column we cannot tell the phone in the hand from another one: one row.
  const anyOnlineIos = online.some((d) => d.os === "iphone" || d.os === "ipad");
  for (const [key] of sleeping) {
    if (key === "push:any" && anyOnlineIos) continue;
    online.push(model.deviceEntry({ id: key, device: { kind: "phone", os: "iphone", client: "descall" }, sleeping: true, now }));
  }
  return model.orderDevices(online).slice(0, 12);
}

async function pushToSleeping(userId, target, payload) {
  try {
    const rows = await iosTokenRows(userId);
    const tag = target.slice("push:".length);
    const tokens = new Set(rows.filter((r) => (tag === "any" ? true : r.session === tag)).map((r) => r.token));
    if (!tokens.size) return { sent: 0 };
    return await require("../iosAlertPush").sendIosAlertToUsers([userId], { ...payload, onlyTokens: tokens });
  } catch (err) {
    console.warn("[Handoff] push failed:", err?.message || err);
    return { sent: 0 };
  }
}

/** Push copy for every live language, the same way server event reminders do. */
function pushTexts(peerName, connectedAt, fromComputer, now = Date.now()) {
  const { handoffPushTexts, LANGS } = require("../../i18n/callHandoff");
  const time = connectedAt ? formatClock(now - connectedAt) : "";
  const out = {};
  for (const l of LANGS) out[l] = handoffPushTexts(l, { name: peerName, time, fromComputer });
  return out;
}

/**
 * Register the handoff events on one socket. ctx: { io, myId, emitToUser, mayCallSignal,
 * publicUser(id), getPendingCall }
 */
function registerCallHandoff(socket, ctx) {
  const { io, myId, emitToUser, mayCallSignal, publicUser, getPendingCall } = ctx;
  noteSocketDevice(socket);
  let budget = PER_MIN;
  let windowStart = Date.now();
  const allow = () => {
    const now = Date.now();
    if (now - windowStart > 60_000) {
      windowStart = now;
      budget = PER_MIN;
    }
    budget -= 1;
    return budget >= 0;
  };
  const reply = (ack, body) => {
    if (typeof ack === "function") {
      try {
        ack(body);
      } catch {
        /* client gone */
      }
    }
  };
  const toAccount = (event, payload) => emitToUser(io, myId, event, payload);
  const myTicket = (raw) => {
    const t = model.readTicket(raw, secret(), clock.now());
    return t && t.uid === String(myId) ? t : null;
  };

  socket.on("call:handoff:devices", async (payload = {}, ack) => {
    if (!allow()) return reply(ack, { ok: false, code: "rate_limited" });
    const peerId = payload?.peerId;
    if (!model.isUserId(peerId) || !mayCallSignal(peerId)) return reply(ack, { ok: false, code: "no_call" });
    const devices = await listDevices(io, socket, myId);
    reply(ack, { ok: true, devices });
  });

  socket.on("call:handoff:start", async (payload = {}, ack) => {
    if (!allow()) return reply(ack, { ok: false, code: "rate_limited" });
    const { peerId, target, pull } = payload || {};
    if (!model.isUserId(peerId) || !mayCallSignal(peerId)) return reply(ack, { ok: false, code: "no_call" });
    const now = clock.now();
    const pending = getPendingCall(myId, peerId);
    const startedMs = pending?.startedAt ? Date.parse(pending.startedAt) : NaN;
    const connectedAt = model.clampConnectedAt(Number.isFinite(startedMs) ? startedMs : payload?.connectedAt, now);
    const callType = payload?.callType === "video" ? "video" : "voice";
    const hid = model.newHandoffId();
    if (pull === true) {
      const ticket = model.signTicket({ hid, uid: myId, peerId, target: socket.id, connectedAt, callType, pull: true }, secret(), now);
      reply(ack, { ok: true, hid, ticket, connectedAt });
      return;
    }
    const isSocket = model.isSocketTarget(target) && target !== socket.id;
    const isSleeping = model.isSessionTarget(target);
    if (!isSocket && !isSleeping) return reply(ack, { ok: false, code: "bad_target" });
    let targetSocket = null;
    if (isSocket) {
      const live = await socketsOf(io, myId);
      targetSocket = live.find((s) => s.id === target && !s.data?.handoffHidden) || null;
      if (!targetSocket) return reply(ack, { ok: false, code: "device_gone" });
    }
    const ticket = model.signTicket({ hid, uid: myId, peerId, target, connectedAt, callType }, secret(), now);
    const peer = publicUser(peerId) || { id: peerId };
    const from = socket.data?.handoffDevice || { kind: "browser", os: "other", client: "browser" };
    if (targetSocket) {
      io.to(targetSocket.id).emit("call:handoff:incoming", { hid, ticket, peer, callType, connectedAt, from });
    }
    // iPhone / iPad: the lock-screen notice too (dropped by the push layer while the app is in
    // front, where the in-app sheet asks).
    const targetDevice = targetSocket ? targetSocket.data?.handoffDevice : { os: "iphone" };
    if (targetDevice && (targetDevice.os === "iphone" || targetDevice.os === "ipad") && targetDevice.client !== "browser") {
      const pushTarget = isSleeping ? target : targetSocket?.data?.handoffSession ? `push:${targetSocket.data.handoffSession}` : null;
      if (pushTarget) {
        const peerName = peer.displayName || peer.display_name || peer.username || "";
        void pushToSleeping(myId, pushTarget, {
          type: "call-handoff",
          hid,
          ticket,
          peerId,
          peerName,
          connectedAt,
          callType,
          fromKind: from.kind,
          texts: pushTexts(peerName, connectedAt, from.kind === "desktop" || from.kind === "browser", now),
        });
      }
    }
    reply(ack, { ok: true, hid, ticket, connectedAt });
  });

  socket.on("call:handoff:accept", (payload = {}, ack) => {
    const t = myTicket(payload?.ticket);
    if (!t) return reply(ack, { ok: false, code: "expired" });
    if (!t.pull && !model.ticketTargetsSocket(t, { socketId: socket.id, sessionId: socket.user?.sid || null })) {
      return reply(ack, { ok: false, code: "not_target" });
    }
    if (!mayCallSignal(t.peerId)) return reply(ack, { ok: false, code: "no_call" });
    toAccount("call:handoff:state", { hid: t.hid, peerId: t.peerId, state: "accepted", targetSocketId: socket.id });
    emitToUser(io, t.peerId, "call:handoff:request", { hid: t.hid, fromUserId: myId, callType: t.callType });
    reply(ack, { ok: true, hid: t.hid, connectedAt: t.connectedAt, peer: publicUser(t.peerId) || { id: t.peerId } });
  });

  socket.on("call:handoff:decline", (payload = {}) => {
    const t = myTicket(payload?.ticket);
    if (!t) return;
    toAccount("call:handoff:ended", { hid: t.hid, peerId: t.peerId, reason: "declined" });
  });

  socket.on("call:handoff:cancel", (payload = {}) => {
    const { hid, peerId } = payload || {};
    if (!model.isHandoffId(hid) || !model.isUserId(peerId)) return;
    const reason = model.endReason(payload?.reason);
    toAccount("call:handoff:ended", { hid, peerId, reason });
    if (mayCallSignal(peerId)) emitToUser(io, peerId, "call:handoff:ended", { hid, fromUserId: myId, reason });
  });

  // Media signalling of the new link, peer <-> target. Same gate as the call itself.
  const relay = (event, field, max) => (payload = {}) => {
    const { hid, toUserId } = payload || {};
    const value = payload?.[field];
    if (!model.isHandoffId(hid) || !model.isUserId(toUserId) || !value) return;
    if (jsonSize(value) > max || !mayCallSignal(toUserId)) return;
    emitToUser(io, toUserId, event, { hid, fromUserId: myId, [field]: value });
  };
  socket.on("call:handoff:offer", relay("call:handoff:offer", "offer", RELAY_JSON_MAX));
  socket.on("call:handoff:answer", relay("call:handoff:answer", "answer", RELAY_JSON_MAX));
  socket.on("call:handoff:ice", relay("call:handoff:ice", "candidate", ICE_JSON_MAX));

  socket.on("call:handoff:linked", (payload = {}, ack) => {
    const t = myTicket(payload?.ticket);
    if (!t) return reply(ack, { ok: false, code: "expired" });
    if (!t.pull && !model.ticketTargetsSocket(t, { socketId: socket.id, sessionId: socket.user?.sid || null })) {
      return reply(ack, { ok: false, code: "not_target" });
    }
    if (t.pull && t.target !== socket.id) return reply(ack, { ok: false, code: "not_target" });
    const device = socket.data?.handoffDevice || { kind: "browser", os: "other", client: "browser" };
    const peer = publicUser(t.peerId) || { id: t.peerId };
    toAccount("call:handoff:done", { hid: t.hid, peerId: t.peerId, peer, targetSocketId: socket.id, device, connectedAt: t.connectedAt });
    // The other side only learns which kind of device it is now (the small phone mark by the name).
    emitToUser(io, t.peerId, "call:handoff:done", { hid: t.hid, fromUserId: myId, deviceKind: device.kind || "browser" });
    reply(ack, { ok: true });
  });

  socket.on("call:handoff:hangup", (payload = {}) => {
    const peerId = payload?.peerId;
    if (!model.isUserId(peerId) || !allow()) return;
    socket.to(`user:${myId}`).emit("call:handoff:hangup", { peerId });
  });
}

module.exports = { registerCallHandoff, listDevices, noteSocketDevice, formatClock };
