"use strict";

/**
 * Story DM cards, draft A "Mini hikâye" (docs: /mnt/.../04-hikaye-sistemi, AGENTS.md "Hikâye DM
 * kartları"). A story reply / reaction DM carries `reply_to.story`; this module builds that mark
 * and owns the DM-side rules:
 *
 * 1. Snapshot. Besides { id, ownerId, kind, label, reaction? } the mark now carries the story's
 *    createdAt / expiresAt, `snap` (a trimmed copy of the story body: the text story's text +
 *    colour + font + position, the streak / badge / "Şu an" card data, the photo caption and the
 *    editor layers without the drawing, capped at SNAP_MAX_CHARS) and, for a photo / video,
 *    `blur` = a 12 x 21 WebP data URI of the story thumbnail (a few hundred bytes), so the card
 *    still shows the story's colours after the 24 h media sweep. Older apps ignore the new keys.
 *    The snapshot is part of the message and stays after the story is gone (as `label` already
 *    did); the full picture never does (the live thumbnail is still a short signed link).
 * 2. Merge. Reacting again to the same story while my last reaction DM to it is still the newest
 *    message of the chat updates that DM instead of inserting a new one: `count`, the latest
 *    `reaction`, `reactions` (latest first, distinct, 3 max), `lastAt`. Both people get
 *    `dm:message:update { msgId, convWith, replyTo }` (older apps ignore replyTo there and keep
 *    showing a readable card: the reload shows the latest reaction).
 * 3. Event cards: a mention in a story = a DM from the owner to the mentioned friend
 *    (`event: "mention"`); answering a question sticker = a DM from the viewer to the owner whose
 *    text is the answer (`event: "answer"`); joining a voice invite = a DM to the owner
 *    (`event: "voice"`). Mention / voice carry a readable text in the sender's language for
 *    older apps (i18n/storyDm.js); new apps hide it and draw the card. One card per person per
 *    sticker, never for poll / slider answers (they stay in Görenler: noise in the chat).
 */

const M = require("./model");

const SNAP_MAX_CHARS = 6000;
const MAX_SNAP_LAYERS = 12;
const BLUR_W = 12;
const BLUR_H = 21;
const BLUR_MAX_CHARS = 1400;
const MAX_COUNT = 99;
const EVENTS = Object.freeze(["mention", "answer", "voice"]);

/* ---- pure ------------------------------------------------------------------------------------ */

const pick = (obj, keys) => {
  const out = {};
  for (const k of keys) if (obj && obj[k] != null && obj[k] !== "") out[k] = obj[k];
  return out;
};

function iso(v) {
  const t = typeof v === "number" ? v : Date.parse(v || "");
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/** Layers worth drawing on a mini copy: text + stickers (never the drawing), 12 at most. */
function snapLayers(layers) {
  if (!Array.isArray(layers)) return null;
  const out = layers.filter((l) => l && typeof l === "object" && (l.type === "text" || l.type === "sticker")).slice(0, MAX_SNAP_LAYERS);
  return out.length ? out : null;
}

/** Trimmed story body for the DM card (see the header). Never larger than SNAP_MAX_CHARS. */
function snapBody(row) {
  const b = row?.body && typeof row.body === "object" ? row.body : {};
  let out;
  switch (row?.kind) {
    case "text":
      out = pick(b, ["text", "bg", "font", "align", "pos"]);
      break;
    case "photo":
    case "video":
      out = pick(b, ["caption", "media"]);
      break;
    case "streak":
      out = pick(b, ["count", "tier", "startedOn"]);
      if (b.peer && typeof b.peer === "object") out.peer = M.publicUser(b.peer);
      else if (b.peerId) out.peer = { id: b.peerId };
      break;
    case "badge":
      out = pick(b, ["badgeId", "name", "tier", "serial", "holders", "grantedAt"]);
      break;
    case "now":
      out = pick(b, ["type", "title", "subtitle", "startedAt"]);
      break;
    default:
      return null;
  }
  const layers = snapLayers(b.layers);
  if (layers) {
    const withLayers = { ...out, layers };
    if (JSON.stringify(withLayers).length <= SNAP_MAX_CHARS) return withLayers;
  }
  return JSON.stringify(out).length <= SNAP_MAX_CHARS ? out : pick(out, ["text", "bg", "font", "count", "tier", "badgeId", "name", "type", "title"]);
}

/** The `reply_to.story` mark of a story DM (blur = data URI or null). */
function storyMark(row, { blur = null, reaction = null, event = null, sticker = null } = {}) {
  const mark = {
    id: row.id,
    ownerId: row.user_id,
    kind: row.kind,
    label: M.labelFor(row),
    ...(reaction ? { reaction } : {}),
  };
  const createdAt = iso(row.created_at);
  const expiresAt = iso(row.expires_at);
  if (createdAt) mark.createdAt = createdAt;
  if (expiresAt) mark.expiresAt = expiresAt;
  const snap = snapBody(row);
  if (snap) mark.snap = snap;
  if (typeof blur === "string" && blur.startsWith("data:image/") && blur.length <= BLUR_MAX_CHARS) mark.blur = blur;
  if (event && EVENTS.includes(event)) mark.event = event;
  if (sticker) mark.sticker = sticker;
  return mark;
}

/** The sticker part of an answer / voice card: what the card shows next to the mini story. */
function stickerMark(sticker) {
  if (!sticker || typeof sticker !== "object") return null;
  if (sticker.kind === "question") return { id: sticker.id, kind: "question", prompt: String(sticker.prompt || "").slice(0, 80) };
  if (sticker.kind === "voice") return { id: sticker.id, kind: "voice", title: String(sticker.title || "").slice(0, 40), at: String(sticker.at || "").slice(0, 5) };
  return null;
}

function parseReply(v) {
  if (typeof v === "string") {
    try {
      return JSON.parse(v);
    } catch {
      return null;
    }
  }
  return v && typeof v === "object" ? v : null;
}

/**
 * May `last` (the newest DM row between me and the owner) absorb another reaction of mine to
 * `storyId`? Only my own text-less reaction DM to that story, no media, no event card.
 */
function canMerge(last, { me, storyId }) {
  if (!last || String(last.from_user_id) !== String(me)) return false;
  if (String(last.content ?? "").trim() || last.media_url || last.media_type) return false;
  const s = parseReply(last.reply_to)?.story;
  return Boolean(s && String(s.id) === String(storyId) && s.reaction && !s.event);
}

/** The merged mark: count + 1, latest reaction, distinct recent reactions (latest first). */
function mergedMark(prev, fresh, reaction, nowIso) {
  const p = prev && typeof prev === "object" ? prev : {};
  const count = Math.min(MAX_COUNT, Math.max(1, Math.floor(Number(p.count) || 1)) + 1);
  const seen = [reaction, ...(Array.isArray(p.reactions) ? p.reactions : []), p.reaction].filter((r) => M.isReaction(r));
  const reactions = [...new Set(seen)].slice(0, 3);
  // Keep the first send's picture (blur) and timestamps; refresh the rest from the story.
  return { ...p, ...fresh, ...(p.blur && !fresh.blur ? { blur: p.blur } : {}), reaction, count, reactions, lastAt: nowIso };
}

/** Did I already send a card for this story sticker? rows = my recent DMs to the owner. */
function alreadyCarded(rows, { storyId, stickerId }) {
  return (rows || []).some((r) => {
    const s = parseReply(r?.reply_to)?.story;
    return Boolean(s && String(s.id) === String(storyId) && s.sticker && s.sticker.id === stickerId);
  });
}

/* ---- effects --------------------------------------------------------------------------------- */

function defaultDeps() {
  return {
    db: () => require("../../db/supabase"),
    sharp: () => require("sharp"),
    actions: () => require("../notifyActions").createNotifyActions(),
    io: () => require("../reengage/io").getIo(),
    now: () => Date.now(),
    log: console,
  };
}
let D = defaultDeps();
function configure(over = {}) {
  D = { ...defaultDeps(), ...over };
  blurCache.clear();
}

const PRIVATE_BUCKET = "media-private";
const blurCache = new Map(); // storyId -> data URI | null (small LRU)
const BLUR_CACHE_MAX = 300;

function withTimeout(p, ms) {
  let t;
  return Promise.race([p, new Promise((resolve) => { t = setTimeout(() => resolve(null), ms); })]).finally(() => clearTimeout(t));
}

/** 12 x 21 WebP data URI of a photo / video story's thumbnail (null when there is none). */
async function blurOf(row) {
  if (!row || (row.kind !== "photo" && row.kind !== "video")) return null;
  const path = row.thumb_path || (row.kind === "photo" ? row.media_path : null);
  if (!path) return null;
  if (blurCache.has(row.id)) return blurCache.get(row.id);
  const work = (async () => {
    try {
      const { data, error } = await D.db().storage.from(PRIVATE_BUCKET).download(path);
      if (error || !data) return null;
      const buf = Buffer.from(await data.arrayBuffer());
      const out = await D.sharp()(buf, { limitInputPixels: 50_000_000 }).rotate().resize(BLUR_W, BLUR_H, { fit: "cover" }).webp({ quality: 50 }).toBuffer();
      const uri = `data:image/webp;base64,${out.toString("base64")}`;
      return uri.length <= BLUR_MAX_CHARS ? uri : null;
    } catch {
      return null;
    }
  })();
  const uri = await withTimeout(work, 1500);
  if (blurCache.size >= BLUR_CACHE_MAX) blurCache.delete(blurCache.keys().next().value);
  blurCache.set(row.id, uri);
  return uri;
}

/** The mark with its blur (best effort, never throws). */
async function markFor(row, opts = {}) {
  let blur = null;
  try {
    blur = await blurOf(row);
  } catch {
    blur = null;
  }
  return storyMark(row, { ...opts, blur });
}

const locks = new Map();
/** Run `fn` one at a time per key (two quick taps must not both insert). */
function serial(key, fn) {
  const prev = locks.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  const tail = next.catch(() => {});
  locks.set(key, tail);
  tail.then(() => {
    if (locks.get(key) === tail) locks.delete(key);
  });
  return next;
}

function emitTo(io, userId, event, payload) {
  if (!io) return;
  try {
    io.to(`user:${userId}`).emit(event, payload);
  } catch {
    /* best effort */
  }
}

/** The newest DM row between two people (either direction), or null. */
async function lastDmBetween(a, b) {
  const { data, error } = await D.db()
    .from("dm_messages")
    .select("id, from_user_id, to_user_id, content, media_url, media_type, reply_to, created_at")
    .or(`and(from_user_id.eq.${a},to_user_id.eq.${b}),and(from_user_id.eq.${b},to_user_id.eq.${a})`)
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) return null;
  return Array.isArray(data) ? data[0] || null : data || null;
}

/**
 * Try to fold a reaction into my last reaction DM to this story. Returns { merged: true,
 * messageId, count } or { merged: false }. Never throws (falls back to a new DM).
 */
async function mergeReaction({ io = null, me, row, reaction, mark }) {
  try {
    const ownerId = String(row.user_id);
    const last = await lastDmBetween(String(me), ownerId);
    if (!canMerge(last, { me, storyId: row.id })) return { merged: false };
    const prevReply = parseReply(last.reply_to) || {};
    const nowIso = new Date(D.now()).toISOString();
    const story = mergedMark(prevReply.story, mark, reaction, nowIso);
    const replyTo = { ...prevReply, story };
    const { data, error } = await D.db()
      .from("dm_messages")
      .update({ reply_to: replyTo })
      .eq("id", last.id)
      .eq("from_user_id", String(me))
      .select("id")
      .maybeSingle();
    if (error || !data) return { merged: false };
    try {
      const dm = require("../dmMessages");
      const key = dm.convKey(String(me), ownerId);
      const shared = require("../../runtime/sharedState");
      const cached = shared.dmHistory?.get?.(key);
      const hit = Array.isArray(cached) ? cached.find((m) => String(m.id) === String(last.id)) : null;
      if (hit) hit.replyTo = replyTo;
      require("../cluster").invalidate("dmConv", key);
    } catch {
      /* the DB row is the truth; the cache refills */
    }
    const sock = io || D.io();
    emitTo(sock, ownerId, "dm:message:update", { msgId: last.id, convWith: String(me), replyTo });
    emitTo(sock, String(me), "dm:message:update", { msgId: last.id, convWith: ownerId, replyTo });
    return { merged: true, messageId: last.id, count: story.count };
  } catch (err) {
    D.log.warn?.("[stories] reaction merge skipped:", err?.message || err);
    return { merged: false };
  }
}

/** Reaction DM: merged into the previous one when possible, else a new DM. */
async function sendReaction({ io = null, me, row, reaction }) {
  return serial(`${me}:${row.id}`, async () => {
    const mark = await markFor(row);
    const merged = await mergeReaction({ io, me, row, reaction, mark });
    if (merged.merged) return { dm: true, merged: true, count: merged.count, messageId: merged.messageId };
    await D.actions().reply(io || D.io(), String(me), {
      conv: `dm:${row.user_id}`,
      text: "",
      replyTo: { story: { ...mark, reaction } },
      silent: true,
      markRead: false,
    });
    return { dm: true, merged: false };
  });
}

/** The reply_to of a story reply DM (snapshot + blur). */
async function replyMarkFor(row) {
  return { story: await markFor(row) };
}

/**
 * Mention cards: the owner "sends" each mentioned friend a card (silent: the story_mention
 * notification already rang). `owner` = users row ({ id, language }). Never throws.
 */
async function sendMentionCards({ io = null, owner, row, userIds }) {
  const ids = [...new Set((userIds || []).map(String))].slice(0, 10);
  if (!ids.length || !owner?.id) return 0;
  const { dt } = require("../../i18n/storyDm");
  let n = 0;
  try {
    const mark = await markFor(row, { event: "mention" });
    for (const uid of ids) {
      try {
        await D.actions().reply(io || D.io(), String(owner.id), {
          conv: `dm:${uid}`,
          text: dt(owner.language, "mentionText"),
          replyTo: { story: mark },
          silent: true,
          markRead: false,
          system: true,
        });
        n += 1;
      } catch (err) {
        D.log.warn?.("[stories] mention card not sent:", err?.code || err?.message || err);
      }
    }
  } catch (err) {
    D.log.warn?.("[stories] mention cards skipped:", err?.message || err);
  }
  return n;
}

/**
 * A question answer / voice join card to the owner (once per person per sticker; never when
 * the owner turned replies off). `me` = the viewer's users row ({ id, language }). Never throws.
 */
async function sendStickerCard({ io = null, me, row, sticker, answer, repliesOff = false }) {
  try {
    if (repliesOff || !me?.id || !row || !sticker) return false;
    const sm = stickerMark(sticker);
    if (!sm) return false;
    const event = sm.kind === "question" ? "answer" : "voice";
    const { data } = await D.db()
      .from("dm_messages")
      .select("id, reply_to, created_at")
      .eq("from_user_id", String(me.id))
      .eq("to_user_id", String(row.user_id))
      .order("created_at", { ascending: false })
      .limit(40);
    if (alreadyCarded(data, { storyId: row.id, stickerId: sm.id })) return false;
    const { dt } = require("../../i18n/storyDm");
    const text = event === "answer"
      ? String(answer?.text || "").trim()
      : sm.title ? dt(me.language, "voiceText", { title: sm.title }) : dt(me.language, "voiceTextNoTitle");
    if (!text) return false;
    const mark = await markFor(row, { event, sticker: sm });
    await D.actions().reply(io || D.io(), String(me.id), {
      conv: `dm:${row.user_id}`,
      text,
      replyTo: { story: mark },
      // A written answer rings like any DM; a voice join is quiet (the owner sees it in Görenler).
      silent: event === "voice",
      markRead: false,
      system: true,
    });
    return true;
  } catch (err) {
    D.log.warn?.("[stories] sticker card not sent:", err?.code || err?.message || err);
    return false;
  }
}

module.exports = {
  SNAP_MAX_CHARS,
  MAX_COUNT,
  EVENTS,
  configure,
  snapBody,
  storyMark,
  stickerMark,
  canMerge,
  mergedMark,
  alreadyCarded,
  blurOf,
  markFor,
  replyMarkFor,
  mergeReaction,
  sendReaction,
  sendMentionCards,
  sendStickerCard,
};
