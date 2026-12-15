"use strict";

/**
 * Medya güvenliği (Dec 2026): every uploaded image and video is checked by an AI classifier
 * (classifier.js, Claude Haiku 5.5) before it is published.
 *
 *   const ticket = await mediaSafety.screen(buffer, { mime, userId, purpose });
 *   if (ticket.status === "block") return mediaSafety.sendBlocked(res);
 *   ...store the object...
 *   mediaSafety.noteStored(ticket, { bucket, path, url });
 *
 * screen() waits at most MEDIA_SAFETY_TIMEOUT_MS (default 6 s). Its status is
 *   allow    clean (or not a scannable type / undecodable)
 *   queue    published, a person looks at it (moderation desk, Medya queue)
 *   block    refused: the route answers 422 errorKey media.blocked; sexual_minors also keeps
 *            the bytes in the private quarantine folder as evidence and alerts the owner
 *   pending  the check did not finish (timeout, API error, no key): published now and
 *            scanned again in the background (bounded queue, retries); a later block takes
 *            the object down (quarantine), deletes the messages that use it, clears the
 *            profile / server / group pictures pointing at it and fails pending scheduled
 *            messages with it.
 * Verdicts are cached by sha256 of the bytes (LRU), so the same file is never paid twice.
 * MEDIA_SAFETY=off turns the whole thing off. Nothing about the image or its URL is logged.
 */

const model = require("./model");
const frames = require("./frames");
const classifier = require("./classifier");
const store = require("./store");

const PRIVATE_BUCKET = "media-private";
const PUBLIC_BUCKET = "media";
const TICK_MS = 15_000;

const S = {
  io: null,
  supabase: null,
  timer: null,
  cache: model.createLru({ max: 5000, ttlMs: 24 * 60 * 60 * 1000 }),
  queue: model.createRescanQueue({ max: 500 }),
  warnedNoKey: false,
  ticking: false,
  deps: {},
};

function db() {
  if (S.supabase) return S.supabase;
  return require("../../db/supabase");
}

function enabled() {
  return String(process.env.MEDIA_SAFETY || "").toLowerCase() !== "off";
}

function timeoutMs() {
  const n = Number(process.env.MEDIA_SAFETY_TIMEOUT_MS);
  return Number.isFinite(n) && n >= 500 && n <= 30_000 ? n : 6000;
}

function blockedBody() {
  // English `error` for old clients (api.<locale>.js translates it); new clients read errorKey.
  const { apiError } = require("../apiError");
  return apiError("This file cannot be shared because it breaks the content rules.", null, { errorKey: "media.blocked", code: "MEDIA_BLOCKED" });
}

/** 422 answer for a blocked upload (client: toast `media.blocked`). */
function sendBlocked(res) {
  return res.status(422).json(blockedBody());
}

function withTimeout(promise, ms, ctrl) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => {
        try { ctrl?.abort(); } catch { /* ignore */ }
        const e = new Error("media safety check timed out");
        e.code = "TIMEOUT";
        reject(e);
      }, ms);
      timer.unref?.();
    }),
  ]).finally(() => clearTimeout(timer));
}

/** Frames + classifier + decision. Throws on timeout / API error / missing key. */
async function runCheck(buffer, mime, { budgetMs = timeoutMs() } = {}) {
  const kind = model.kindOf(mime);
  const ctrl = new AbortController();
  const work = (async () => {
    const list = await (S.deps.extractFrames || frames.extractFrames)(buffer, mime);
    if (!list.length) return { decision: null, categories: [], frames: [] };
    const out = await classifier.classify(list, { kind, signal: ctrl.signal, timeoutMs: budgetMs });
    const categories = model.normalizeVerdict(out?.categories || []);
    let decision = model.decide(categories);
    if (out?.refused) {
      decision = { action: "queue", quarantine: false, urgent: false, critical: false, top: "none", confidence: 0, reasons: ["refused"] };
    }
    return { decision, categories, frames: list };
  })();
  return withTimeout(work, budgetMs, ctrl);
}

async function blurPreview(frame) {
  try {
    const sharp = require("sharp");
    const buf = await sharp(frame).resize({ width: 64, height: 64, fit: "inside" }).blur(6).jpeg({ quality: 50 }).toBuffer();
    return `data:image/jpeg;base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

/**
 * Check an upload before it is stored.
 * @returns {Promise<{ status: "allow"|"queue"|"block"|"pending", sha256?: string, decision?: object, ... }>}
 */
async function screen(buffer, { mime, userId = null, purpose = "public" } = {}) {
  const kind = model.kindOf(mime);
  if (!enabled() || !kind || !Buffer.isBuffer(buffer) || !buffer.length) return { status: "allow", skipped: true };
  const sha256 = model.sha256(buffer);
  const base = { sha256, mime: String(mime), kind, userId: userId ? String(userId) : null, purpose: model.cleanPurpose(purpose) };
  const cached = S.cache.get(sha256);
  if (cached) {
    const ticket = { ...base, status: cached.decision ? cached.decision.action : "allow", decision: cached.decision, categories: cached.categories, preview: cached.preview, cached: true };
    if (ticket.status === "block") await onBlockedUpload(ticket, buffer);
    return ticket;
  }
  if (!classifier.available()) {
    if (!S.warnedNoKey) {
      S.warnedNoKey = true;
      console.warn("[mediaSafety] ANTHROPIC_API_KEY is not set: uploads are published unchecked and queued for a later scan");
    }
    return { ...base, status: "pending", reason: "no_key" };
  }
  let result;
  try {
    result = await runCheck(buffer, mime);
  } catch (err) {
    return { ...base, status: "pending", reason: err?.code === "TIMEOUT" ? "timeout" : "error" };
  }
  if (!result.decision) {
    // Nothing decodable (a broken file shows nothing to anyone).
    S.cache.set(sha256, { decision: null, categories: [] });
    return { ...base, status: "allow", undecodable: true };
  }
  const preview = result.decision.action !== "allow" && !result.decision.quarantine ? await blurPreview(result.frames[0]) : null;
  S.cache.set(sha256, { decision: result.decision, categories: result.categories, preview });
  const ticket = { ...base, status: result.decision.action, decision: result.decision, categories: result.categories, preview };
  if (ticket.status === "block") await onBlockedUpload(ticket, buffer);
  return ticket;
}

/** A refused upload: keep evidence for sexual_minors, store the verdict, alert. */
async function onBlockedUpload(ticket, buffer) {
  const d = ticket.decision || {};
  let objectPath = null;
  if (d.quarantine) {
    const ext = ticket.kind === "video" ? (ticket.mime.includes("webm") ? "webm" : "mp4") : ticket.mime.includes("png") ? "png" : ticket.mime.includes("gif") ? "gif" : ticket.mime.includes("webp") ? "webp" : "jpg";
    const path = model.quarantinePath(`${Date.now()}-${ticket.sha256.slice(0, 16)}.${ext}`, ticket.mime);
    try {
      const { error } = await db().storage.from(PRIVATE_BUCKET).upload(path, buffer, { contentType: ticket.mime, upsert: true });
      if (!error) objectPath = path;
    } catch {
      /* evidence copy is best effort; the upload is refused either way */
    }
  }
  const row = await store.insert({
    sha256: ticket.sha256,
    user_id: ticket.userId,
    purpose: ticket.purpose,
    mime: ticket.mime,
    kind: ticket.kind,
    verdict: d.top || "none",
    categories: ticket.categories || [],
    action: "block",
    bucket: objectPath ? PRIVATE_BUCKET : null,
    object_path: objectPath,
    quarantined: Boolean(objectPath),
    preview: d.quarantine ? null : ticket.preview || null,
    urgent: Boolean(d.urgent),
    source: ticket.cached ? "cache" : "upload",
  });
  alert(d, row, ticket.userId);
}

function alert(decision, row, userId) {
  const notify = S.deps.notify || ((kind, payload) => require("../adminNotify").emit(kind, payload));
  try {
    if (decision?.critical) notify("mediaBlockedCsam", { dedupeKey: String(userId || row?.id || ""), ref: row?.id || null, severity: "critical" });
    else notify("mediaFlagged", { dedupeKey: "media", ref: row?.id || null });
  } catch {
    /* never blocks an upload */
  }
  try {
    require("../../socket/adminHandlers").notifyAdminRoom?.(S.io, { type: "media_scan", id: row?.id || null });
  } catch {
    /* no io in tests */
  }
}

/**
 * After the object is stored: a queued verdict becomes a review row, a pending check goes on
 * the background queue with the object's location (never the bytes).
 */
async function noteStored(ticket, { bucket, path, url = null } = {}) {
  if (!ticket || !path) return;
  try {
    if (ticket.status === "queue") {
      const d = ticket.decision || {};
      const row = await store.insert({
        sha256: ticket.sha256,
        user_id: ticket.userId,
        purpose: ticket.purpose,
        mime: ticket.mime,
        kind: ticket.kind,
        verdict: d.top || "none",
        categories: ticket.categories || [],
        action: "queue",
        bucket,
        object_path: path,
        origin_bucket: bucket,
        origin_path: path,
        origin_url: url && !/[?&]token=/.test(url) ? url : null,
        quarantined: false,
        preview: ticket.preview || null,
        urgent: Boolean(d.urgent),
        source: ticket.cached ? "cache" : "upload",
      });
      alert(d, row, ticket.userId);
    } else if (ticket.status === "pending") {
      const { dropped } = S.queue.add({ sha256: ticket.sha256, mime: ticket.mime, kind: ticket.kind, userId: ticket.userId, purpose: ticket.purpose, bucket, path, url });
      if (dropped) console.warn("[mediaSafety] re-scan queue full: dropped the oldest item");
    }
  } catch (err) {
    console.warn("[mediaSafety] noteStored failed:", err?.message || err);
  }
}

/* ------------------------------------------------------------------ */
/* take down / restore                                                 */
/* ------------------------------------------------------------------ */

async function download(bucket, path) {
  const { data, error } = await db().storage.from(bucket).download(path);
  if (error || !data) return null;
  return Buffer.from(await data.arrayBuffer());
}

function siblingOf(path) {
  try {
    return require("../imageVariants").avifSiblingPath(path);
  } catch {
    return null;
  }
}

/** Move one stored object into the private quarantine folder. */
async function quarantineObject(bucket, path, mime) {
  const target = model.quarantinePath(path, mime);
  const store_ = db().storage;
  const { error } = await store_.from(bucket).copy(path, target, bucket === PRIVATE_BUCKET ? {} : { destinationBucket: PRIVATE_BUCKET });
  if (error) {
    // Some storage versions refuse a cross-bucket copy: fall back to download + upload.
    const buf = await download(bucket, path);
    if (!buf) throw new Error("quarantine copy failed");
    const up = await store_.from(PRIVATE_BUCKET).upload(target, buf, { contentType: mime, upsert: true });
    if (up.error) throw new Error("quarantine upload failed");
  }
  const gone = [path];
  const sib = siblingOf(path);
  if (sib) gone.push(sib);
  await store_.from(bucket).remove(gone);
  return target;
}

async function restoreObject(scan) {
  if (!scan?.quarantined || !scan.object_path || !scan.origin_path || !scan.origin_bucket) return false;
  const storage = db().storage;
  const back = await storage.from(PRIVATE_BUCKET).copy(scan.object_path, scan.origin_path, scan.origin_bucket === PRIVATE_BUCKET ? {} : { destinationBucket: scan.origin_bucket });
  if (back.error) {
    const buf = await download(PRIVATE_BUCKET, scan.object_path);
    if (!buf) return false;
    const up = await storage.from(scan.origin_bucket).upload(scan.origin_path, buf, { contentType: scan.mime || undefined, upsert: true });
    if (up.error) return false;
  }
  await storage.from(PRIVATE_BUCKET).remove([scan.object_path]);
  return true;
}

async function messagesUsing(bucket, path, url) {
  const supabase = db();
  const pm = require("../privateMedia");
  const out = [];
  const add = (conv, rows) => rows.forEach((r) => out.push({ conv_type: conv, ...r }));
  if (bucket === PRIVATE_BUCKET) {
    add("dm", await pm.rowsReferencing(supabase, "dm_messages", "id, from_user_id, to_user_id", path));
    add("group", await pm.rowsReferencing(supabase, "group_messages", "id, group_id", path));
    add("server", await pm.rowsReferencing(supabase, "server_messages", "id, server_id, channel_id", path));
  } else if (url) {
    const q = (t, cols) => supabase.from(t).select(cols).eq("media_url", url).limit(50).then((r) => r?.data || []);
    add("dm", await q("dm_messages", "id, from_user_id, to_user_id"));
    add("group", await q("group_messages", "id, group_id"));
    add("server", await q("server_messages", "id, server_id, channel_id"));
  }
  const seen = new Set();
  return out.filter((r) => {
    const k = `${r.conv_type}:${r.id}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

async function deleteMessages(rows) {
  const { deleteFlaggedMessage } = require("../moderationDesk");
  let n = 0;
  for (const m of rows) {
    try {
      await deleteFlaggedMessage(S.io, {
        conv_type: m.conv_type,
        message_id: m.id,
        channel_id: m.channel_id,
        server_id: m.server_id,
        group_id: m.group_id,
        author_id: m.from_user_id,
        peer_id: m.to_user_id,
      });
      n += 1;
    } catch (err) {
      console.warn("[mediaSafety] message delete failed:", err?.message || err);
    }
  }
  return n;
}

/** Profile / server / group pictures that point at this public URL are cleared. */
async function clearPictures(url) {
  if (!url) return 0;
  const supabase = db();
  const targets = [
    ["users", ["avatar_url", "banner_url"]],
    ["servers", ["icon_url", "banner_url", "splash_url"]],
    ["groups", ["avatar_url"]],
  ];
  let n = 0;
  for (const [table, cols] of targets) {
    for (const col of cols) {
      try {
        const { data } = await supabase.from(table).update({ [col]: null }).eq(col, url).select("id");
        n += Array.isArray(data) ? data.length : 0;
      } catch {
        /* column may not exist on an older schema */
      }
    }
  }
  return n;
}

async function failScheduled(bucket, path) {
  if (bucket !== PRIVATE_BUCKET) return 0;
  try {
    const ref = require("../privateMedia").refForPath(path);
    const { data } = await db()
      .from("scheduled_messages")
      .update({ status: "failed" })
      .eq("media_ref", ref)
      .eq("status", "pending")
      .select("id");
    return Array.isArray(data) ? data.length : 0;
  } catch {
    return 0;
  }
}

/** In-app stories using this object are deleted like an owner delete (lib/stories). */
async function takeDownStories(bucket, path) {
  if (bucket !== PRIVATE_BUCKET || !String(path || "").startsWith("stories/")) return 0;
  try {
    return await require("../stories").takeDownMedia(path);
  } catch {
    return 0;
  }
}

/**
 * Take a published object down: quarantine it, delete messages that use it, clear pictures
 * and pending scheduled messages. Used by the async block and the admin "remove".
 */
async function takeDown({ bucket, path, url = null, mime = "" }) {
  const result = { quarantinePath: null, messages: 0, pictures: 0, scheduled: 0 };
  if (!bucket || !path) return result;
  const msgs = await messagesUsing(bucket, path, url).catch(() => []);
  try {
    result.quarantinePath = await quarantineObject(bucket, path, mime);
  } catch (err) {
    console.warn("[mediaSafety] quarantine failed:", err?.message || err);
  }
  result.messages = await deleteMessages(msgs);
  result.pictures = await clearPictures(url);
  result.scheduled = await failScheduled(bucket, path);
  result.stories = await takeDownStories(bucket, path);
  return result;
}

/* ------------------------------------------------------------------ */
/* background re-scan                                                  */
/* ------------------------------------------------------------------ */

async function rescanItem(item) {
  const buffer = await download(item.bucket, item.path);
  if (!buffer) return "gone";
  const sha = model.sha256(buffer);
  let decision;
  let categories;
  let preview = null;
  const cached = S.cache.get(sha);
  if (cached) {
    decision = cached.decision;
    categories = cached.categories;
    preview = cached.preview || null;
  } else {
    const r = await runCheck(buffer, item.mime, { budgetMs: 25_000 });
    decision = r.decision;
    categories = r.categories;
    if (decision && decision.action !== "allow" && !decision.quarantine) preview = await blurPreview(r.frames[0]);
    S.cache.set(sha, { decision, categories, preview });
  }
  if (!decision || decision.action === "allow") return "allow";
  if (decision.action === "queue") {
    await noteStored({ ...item, sha256: sha, status: "queue", decision, categories, preview }, { bucket: item.bucket, path: item.path, url: item.url });
    return "queue";
  }
  const down = await takeDown({ bucket: item.bucket, path: item.path, url: item.url, mime: item.mime });
  const row = await store.insert({
    sha256: sha,
    user_id: item.userId,
    purpose: item.purpose,
    mime: item.mime,
    kind: item.kind,
    verdict: decision.top || "none",
    categories,
    action: "block",
    bucket: down.quarantinePath ? PRIVATE_BUCKET : item.bucket,
    object_path: down.quarantinePath || item.path,
    origin_bucket: item.bucket,
    origin_path: item.path,
    origin_url: item.url && !/[?&]token=/.test(item.url) ? item.url : null,
    quarantined: Boolean(down.quarantinePath),
    preview: decision.quarantine ? null : preview,
    urgent: Boolean(decision.urgent),
    source: "async",
  });
  alert(decision, row, item.userId);
  return "block";
}

/** One pass over the due items (exported for tests). */
async function tick({ limit = 2 } = {}) {
  if (S.ticking) return [];
  S.ticking = true;
  const results = [];
  try {
    if (!classifier.available()) {
      for (const it of S.queue.due(S.queue.size)) S.queue.later(it, 10 * 60 * 1000);
      return results;
    }
    for (const item of S.queue.due(limit)) {
      S.queue.start(item);
      try {
        const out = await rescanItem(item);
        S.queue.done(item);
        results.push(out);
      } catch {
        if (!S.queue.failed(item)) console.warn("[mediaSafety] re-scan gave up after retries");
        results.push("retry");
      }
    }
  } finally {
    S.ticking = false;
  }
  return results;
}

function start(io) {
  S.io = io || S.io;
  if (S.timer || process.env.NODE_ENV === "test" || !enabled()) return;
  const job = require("../opsJobs").job("mediaSafetyRescan", { everyMs: TICK_MS, where: "every" });
  S.timer = setInterval(() => job.run(() => tick(), { onError: () => {} }), TICK_MS);
  S.timer.unref?.();
}

function stop() {
  if (S.timer) clearInterval(S.timer);
  S.timer = null;
}

/** Signed link for the admin reveal (5 min). Public objects are signed too when private. */
async function signedUrl(bucket, path) {
  if (!bucket || !path) return null;
  const { data, error } = await db().storage.from(bucket).createSignedUrl(path, 300);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

/** An admin decision overrides the cached verdict for these bytes (approve = allow). */
function overrideVerdict(sha256, action) {
  if (!sha256) return;
  if (action === "allow") S.cache.set(sha256, { decision: null, categories: [] });
  else S.cache.set(sha256, { decision: { action: "block", quarantine: false, urgent: false, critical: false, top: "none", confidence: 0, reasons: ["admin"] }, categories: [] });
}

/** Tests only. */
function __setForTests({ supabase, io, extractFrames, notify, now } = {}) {
  if (supabase !== undefined) S.supabase = supabase;
  if (io !== undefined) S.io = io;
  if (extractFrames !== undefined) S.deps.extractFrames = extractFrames;
  if (notify !== undefined) S.deps.notify = notify;
  if (now !== undefined) S.queue = model.createRescanQueue({ max: 500, now });
  store.__reset({ supabase: supabase || null });
}

function __resetForTests() {
  S.cache.clear();
  S.queue.clear();
  S.warnedNoKey = false;
  S.ticking = false;
}

module.exports = {
  screen,
  noteStored,
  sendBlocked,
  blockedBody,
  takeDown,
  restoreObject,
  signedUrl,
  overrideVerdict,
  tick,
  start,
  stop,
  enabled,
  queueSize: () => S.queue.size,
  queueItems: () => S.queue.list(),
  PRIVATE_BUCKET,
  PUBLIC_BUCKET,
  __setForTests,
  __resetForTests,
};
