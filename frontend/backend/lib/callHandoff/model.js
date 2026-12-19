"use strict";

/**
 * Aramayı devret (draft A "Cihaz değiştir"): pure rules. A live DM call moves from one device
 * of an account to another device of the SAME account. The server keeps no shared state for it
 * (the account's sockets can sit on different nodes): every step carries a signed ticket that any
 * node can check, and the clients run the 30 s ask / 20 s link timers.
 *
 *   signTicket(fields, secret, now)   -> "payload.sig"
 *   readTicket(ticket, secret, now)   -> fields | null (bad signature, expired, malformed)
 *   describeSocketDevice(input)       -> { os, client, kind }   from UA + handshake app / platform
 *   deviceEntry(...)                  -> one row of the "Cihaz değiştir" list (no ids of others)
 *   orderDevices(list)                -> app open first, then phones, then most recent
 *   clampConnectedAt(value, now)      -> ms the call connected (timer start), or null
 */

const crypto = require("crypto");

const ASK_MS = 30_000; // the target has 30 s to say "Burada sürdür"
const LINK_MS = 20_000; // then 20 s to connect, else the call stays where it was
const TICKET_TTL_MS = ASK_MS + LINK_MS + 10_000;
const MAX_TICKET_LEN = 1200;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const SOCKET_RE = /^[A-Za-z0-9_-]{1,40}$/;
const HID_RE = /^h[A-Za-z0-9_-]{8,40}$/;
const SESSION_TARGET_RE = /^push:[A-Za-z0-9_-]{1,64}$/;

function b64url(buf) {
  return Buffer.from(buf).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function fromB64url(s) {
  return Buffer.from(String(s).replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

function newHandoffId(rand = crypto.randomBytes) {
  return `h${b64url(rand(12))}`;
}

function sign(payload, secret) {
  return b64url(crypto.createHmac("sha256", `call-handoff:${secret}`).update(payload).digest());
}

/** fields: { hid, uid, peerId, target (socket id | "push:<session>" | null), connectedAt, callType, pull } */
function signTicket(fields, secret, now = Date.now()) {
  if (!secret) throw new Error("handoff secret missing");
  const body = {
    h: String(fields.hid || ""),
    u: String(fields.uid || ""),
    p: String(fields.peerId || ""),
    t: fields.target ? String(fields.target) : null,
    c: Number.isFinite(fields.connectedAt) ? Math.floor(fields.connectedAt) : null,
    k: fields.callType === "video" ? "video" : "voice",
    l: fields.pull ? 1 : 0,
    e: Math.floor(now + TICKET_TTL_MS),
  };
  const payload = b64url(JSON.stringify(body));
  return `${payload}.${sign(payload, secret)}`;
}

function readTicket(ticket, secret, now = Date.now()) {
  if (!secret || typeof ticket !== "string" || ticket.length > MAX_TICKET_LEN) return null;
  const dot = ticket.indexOf(".");
  if (dot <= 0 || dot !== ticket.lastIndexOf(".")) return null;
  const payload = ticket.slice(0, dot);
  const sig = ticket.slice(dot + 1);
  const want = sign(payload, secret);
  const a = Buffer.from(sig);
  const b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let body;
  try {
    body = JSON.parse(fromB64url(payload).toString("utf8"));
  } catch {
    return null;
  }
  if (!body || typeof body !== "object") return null;
  if (!HID_RE.test(String(body.h || "")) || !ID_RE.test(String(body.u || "")) || !ID_RE.test(String(body.p || ""))) return null;
  if (!Number.isFinite(body.e) || body.e < now) return null;
  return {
    hid: body.h,
    uid: body.u,
    peerId: body.p,
    target: typeof body.t === "string" ? body.t : null,
    connectedAt: Number.isFinite(body.c) ? body.c : null,
    callType: body.k === "video" ? "video" : "voice",
    pull: body.l === 1,
    expiresAt: body.e,
  };
}

/** Same rules as lib/accountSecurity/model.js parseAgent, plus the handshake app name. */
function describeSocketDevice({ userAgent = "", app = "", platform = "" } = {}) {
  const { parseAgent } = require("../accountSecurity/model");
  const parsed = parseAgent(userAgent);
  let { os, client } = parsed;
  const a = String(app || "").toLowerCase();
  const p = String(platform || "").toLowerCase();
  if (a === "electron" || a === "tauri") {
    client = "descall";
    if (os === "other" || os === "linux") os = os === "other" ? "windows" : os;
  } else if (a === "android") {
    client = "descall";
    os = "android";
  } else if (a === "ios" || p === "ios") {
    client = "descall";
    if (os !== "ipad") os = "iphone";
  }
  let kind = "browser";
  if (client === "descall") kind = os === "iphone" || os === "android" ? "phone" : os === "ipad" ? "tablet" : "desktop";
  else if (os === "iphone" || os === "android") kind = "phone";
  else if (os === "ipad") kind = "tablet";
  return { os, client, kind };
}

const KINDS = new Set(["phone", "tablet", "desktop", "browser"]);

/**
 * One list row. `id` is the socket id (online) or "push:<session>" (an iPhone / iPad that is
 * asleep: woken by a time-sensitive notification). Nothing about other accounts, no IP, no UA.
 */
function deviceEntry({ id, device, lastActiveAt = null, sleeping = false, now = Date.now() }) {
  const d = device && typeof device === "object" ? device : {};
  const kind = KINDS.has(d.kind) ? d.kind : "browser";
  const last = Number.isFinite(lastActiveAt) ? Math.min(lastActiveAt, now) : null;
  return {
    id: String(id),
    kind,
    os: typeof d.os === "string" ? d.os : "other",
    client: typeof d.client === "string" ? d.client : "browser",
    appOpen: !sleeping && d.client === "descall",
    sleeping: Boolean(sleeping),
    lastActiveAt: last ? new Date(last).toISOString() : null,
  };
}

function orderDevices(list = []) {
  const rank = (d) => (d.sleeping ? 2 : d.appOpen ? 0 : 1);
  const kindRank = (d) => (d.kind === "phone" ? 0 : d.kind === "tablet" ? 1 : 2);
  const t = (d) => Date.parse(d.lastActiveAt || "") || 0;
  return [...list].sort((a, b) => rank(a) - rank(b) || kindRank(a) - kindRank(b) || t(b) - t(a));
}

/** The timer start the holder reports, kept only when it is in the past day. */
function clampConnectedAt(value, now = Date.now()) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  if (n > now || n < now - 24 * 60 * 60 * 1000) return null;
  return Math.floor(n);
}

function isUserId(v) {
  return typeof v === "string" && ID_RE.test(v);
}
function isSocketTarget(v) {
  return typeof v === "string" && SOCKET_RE.test(v);
}
function isSessionTarget(v) {
  return typeof v === "string" && SESSION_TARGET_RE.test(v);
}
function isHandoffId(v) {
  return typeof v === "string" && HID_RE.test(v);
}

const END_REASONS = new Set(["declined", "timeout", "cancelled", "failed", "busy"]);
function endReason(v) {
  return END_REASONS.has(v) ? v : "cancelled";
}

/**
 * May this socket take the call with this ticket? The target was named when the handoff
 * started: a socket id must be this socket, "push:<session>" must be this socket's session
 * ("push:any" when the token rows carry no session yet), a pull ticket only its own socket.
 */
function ticketTargetsSocket(t, { socketId, sessionId }) {
  if (!t) return false;
  if (!t.target) return false;
  if (t.target === socketId) return true;
  if (t.target === "push:any") return true;
  if (t.target.startsWith("push:") && sessionId && t.target === `push:${sessionTag(sessionId)}`) return true;
  return false;
}

/** Short opaque tag of a session id (the list never carries the session id itself). */
function sessionTag(sessionId) {
  if (!sessionId) return null;
  return crypto.createHash("sha256").update(`handoff-session:${sessionId}`).digest("hex").slice(0, 20);
}

module.exports = {
  ASK_MS,
  LINK_MS,
  TICKET_TTL_MS,
  newHandoffId,
  signTicket,
  readTicket,
  describeSocketDevice,
  deviceEntry,
  orderDevices,
  clampConnectedAt,
  isUserId,
  isSocketTarget,
  isSessionTarget,
  isHandoffId,
  endReason,
  ticketTargetsSocket,
  sessionTag,
};
