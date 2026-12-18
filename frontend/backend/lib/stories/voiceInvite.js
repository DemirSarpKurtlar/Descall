"use strict";

/**
 * Story stickers polish (owner pick 18 Dec 2026: draft A "Cam" look + draft C voice-invite
 * behaviour). The voice invite is a real meet-up now, never a dead end on "Katılıyorsun":
 *
 *  - when:      startsAt on the sticker (the composer works it out from "at" in the author's
 *               time zone; lib/stories/layers.js keeps it), else the viewer's own reading of
 *               "at" on the story's day (`startsAt` hint in the join, clamped to the story's day).
 *               No "at" = an open invite (no time, no reminder).
 *  - phase:     open | upcoming | live (start .. start + 2 h) | ended. Joining an ended invite
 *               answers 409 ended; leaving is always possible.
 *  - join:      the owner gets one notice per joiner per invite (6 h), in-app type story_voice
 *               (event "join") + push story-voice (tag per invite, so the pushes replace each
 *               other: "Ayşe ve 2 kişi daha katılıyor: Oyun gecesi"), only with the owner's
 *               notify_replies on; a DM mute of the joiner skips the push, never the in-app entry.
 *  - reminder:  a joiner with a start ahead gets a story_reminders row; at the start the sweeper
 *               (lib/stories/reminders.js) sends "Şimdi canlı: Oyun gecesi" (event "start").
 *               A countdown's Hatırlat is the same row with kind countdown, sent when it ends
 *               (event "countdown"), also after the story itself expired.
 *
 * Pure helpers (startMs / phaseOf / remindPlan) are covered by voiceInvite.selftest.cjs.
 */

const M = require("./model");
const { VOICE_COPY } = require("../../i18n/storyVoice");

const LIVE_MS = 2 * 3600000;
const DAY_MS = 24 * 3600000;
const JOIN_NOTICE_GAP_MS = 6 * 3600000;
const MIN_LEAD_MS = 30000;
const LANGS = Object.freeze(["tr", "en", "de", "es", "fr", "pt-BR", "ru"]);

function langOf(lang) {
  const l = String(lang || "").trim();
  if (LANGS.includes(l)) return l;
  const base = l.slice(0, 2).toLowerCase();
  if (base === "pt") return "pt-BR";
  return LANGS.includes(base) ? base : "tr";
}

/** Copy in a language: voice keys here, the shared ones (hiddenTitle, someone) from stories. */
function vt(lang, key, vars = {}) {
  const entry = VOICE_COPY[key];
  if (!entry) return require("./notify").rt(lang, key, vars);
  const text = entry[langOf(lang)] ?? entry.en;
  return String(text).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

const nameOf = (u, lang) => (u && (u.display_name || u.displayName || u.username)) || vt(lang, "someone");

/* ---- pure ---------------------------------------------------------------- */

/**
 * The start of an invite in ms, or null (no time). sticker = the layer, story = the row
 * ({ created_at }), hint = the viewer's ISO reading of "at" (older stories without startsAt).
 */
function startMs(sticker, story, hint = null) {
  if (!sticker || sticker.kind !== "voice" || !sticker.at) return null;
  const own = Date.parse(sticker.startsAt || "");
  if (Number.isFinite(own)) return own;
  const h = Date.parse(hint || "");
  const created = Date.parse(story?.created_at || story?.createdAt || "");
  if (!Number.isFinite(h)) return null;
  if (Number.isFinite(created) && (h < created - LIVE_MS || h > created + DAY_MS + 3600000)) return null;
  return h;
}

/** open (no time) | upcoming | live | ended. */
function phaseOf(start, now) {
  if (!Number.isFinite(start)) return "open";
  if (now < start) return "upcoming";
  if (now < start + LIVE_MS) return "live";
  return "ended";
}

/** When to remind for this sticker (voice start / countdown end), or null when not ahead. */
function remindPlan(sticker, story, { hint = null, now = Date.now() } = {}) {
  let at = null;
  if (sticker?.kind === "voice") at = startMs(sticker, story, hint);
  else if (sticker?.kind === "countdown") at = Date.parse(sticker.endsAt || "");
  if (!Number.isFinite(at) || at <= now + MIN_LEAD_MS) return null;
  return new Date(at).toISOString();
}

/* ---- notices ------------------------------------------------------------- */

function deps(over = {}) {
  return {
    io: over.io || (() => require("../reengage/io").getIo()),
    pushNotification:
      over.pushNotification ||
      ((io, userId, n) => {
        const { pushNotification } = require("../../socket/handlers");
        if (io && typeof pushNotification === "function") pushNotification(io, userId, n);
      }),
    push: over.push || ((ids, p) => require("../webPush").sendGrowthPush(ids, p)),
    splitByPreview: over.splitByPreview || ((ids) => require("../pushPreview").splitByPreview(ids)),
    isDmMuted: over.isDmMuted || ((a, b) => require("../dmConversationPrefs").isMuted(a, b)),
    blockedSet:
      over.blockedSet ||
      (async (id) => {
        try {
          return new Set((await require("../blocking").getBlockedList(String(id))).map(String));
        } catch {
          return new Set();
        }
      }),
    store: over.store || require("./store"),
    now: over.now || (() => Date.now()),
    log: over.log || console,
  };
}

let D = deps();
const lastJoin = new Map(); // `${story}:${sticker}:${user}` -> ms of the last join notice

function configure(over = {}) {
  D = deps(over);
  lastJoin.clear();
}

function inApp(userId, n) {
  try {
    D.pushNotification(D.io(), String(userId), n);
  } catch (err) {
    D.log.warn("[stories] voice notice failed:", err?.message || err);
  }
}

async function pushTo(ids, base, texts) {
  if (!ids.length) return;
  let split;
  try {
    split = await D.splitByPreview(ids);
  } catch {
    split = { show: ids, hide: [] };
  }
  try {
    if (split.show.length) await D.push(split.show, { ...base, texts });
    if (split.hide.length) await D.push(split.hide, { ...base, avatar: null, texts: (l) => ({ title: vt(l, "hiddenTitle"), body: vt(l, "hiddenBody") }) });
  } catch (err) {
    D.log.warn("[stories] voice push failed:", err?.message || err);
  }
}

/** Someone joined `sticker` on `story`; total = joiners now (them included). */
async function onJoin({ owner, from, story, sticker, total = 1 }) {
  try {
    const key = `${story.id}:${sticker.id}:${from.id}`;
    const now = D.now();
    if (now - (lastJoin.get(key) || 0) < JOIN_NOTICE_GAP_MS) return false;
    lastJoin.set(key, now);
    if (lastJoin.size > 50000) lastJoin.delete(lastJoin.keys().next().value);
    let settings = null;
    try {
      settings = M.settingsView((await D.store.settingsOf([owner.id])).get(String(owner.id)));
    } catch {
      settings = M.settingsView(null);
    }
    if (!settings.notifyReplies) return false;
    const others = Math.max(0, Math.floor(Number(total) || 1) - 1);
    const title = (l) => {
      const t = sticker.title || vt(l, "voiceDefault");
      return others > 0 ? vt(l, "joinMany", { name: nameOf(from, l), n: others, title: t }) : vt(l, "joinOne", { name: nameOf(from, l), title: t });
    };
    const lang = langOf(owner.language);
    const meta = { storyId: story.id, ownerId: owner.id, fromId: from.id, stickerId: sticker.id, event: "join", total };
    inApp(owner.id, { type: "story_voice", title: title(lang), body: vt(lang, "joinBody"), meta });
    if (await D.isDmMuted(owner.id, from.id).catch(() => false)) return true;
    await pushTo(
      [String(owner.id)],
      {
        type: "story-voice",
        tag: `story-voice-${story.id}-${sticker.id}`,
        deepLink: `/?story=${encodeURIComponent(story.id)}`,
        fromId: from.id,
        fromName: from.username || null,
        avatar: from.avatar_url || null,
        extra: meta,
      },
      (l) => ({ title: title(l), body: vt(l, "joinBody") }),
    );
    return true;
  } catch (err) {
    D.log.warn("[stories] voice join notice failed:", err?.message || err);
    return false;
  }
}

/**
 * A reminder is due (the sweeper already marked it sent). Voice: only while the story is still
 * up (an invite whose story was removed is off). Countdown: also after the story expired, not
 * after its owner deleted it. Never between people who blocked each other since.
 */
async function sendReminder(row, { now = D.now() } = {}) {
  const story = await D.store.getStory(row.story_id).catch(() => null);
  if (story?.deleted_at) return false;
  const active = Boolean(story && M.isActive(story, now));
  if (row.kind === "voice" && !active) return false;
  const [mine, theirs] = await Promise.all([D.blockedSet(row.user_id), D.blockedSet(row.owner_id)]);
  if (mine.has(String(row.owner_id)) || theirs.has(String(row.user_id))) return false;
  const people = await D.store.usersByIds([row.user_id, row.owner_id]).catch(() => new Map());
  const me = people.get(String(row.user_id)) || null;
  const owner = people.get(String(row.owner_id)) || null;
  const lang = langOf(me?.language);
  const voice = row.kind === "voice";
  const titleOf = (l) => row.title || vt(l, voice ? "voiceDefault" : "countdownDefault");
  const texts = (l) => ({
    title: vt(l, voice ? "startTitle" : "countdownTitle", { title: titleOf(l) }),
    body: vt(l, voice ? "startBody" : "countdownBody", { name: nameOf(owner, l) }),
  });
  const meta = { storyId: row.story_id, ownerId: row.owner_id, fromId: row.owner_id, stickerId: row.sticker_id, event: voice ? "start" : "countdown" };
  inApp(row.user_id, { type: "story_voice", ...texts(lang), meta });
  await pushTo(
    [String(row.user_id)],
    {
      type: "story-voice",
      tag: `story-voice-${row.story_id}-${row.sticker_id}`,
      deepLink: active ? `/?story=${encodeURIComponent(row.story_id)}` : "/",
      fromId: row.owner_id,
      fromName: owner?.username || null,
      avatar: owner?.avatar_url || null,
      extra: meta,
    },
    texts,
  );
  return true;
}

module.exports = { LIVE_MS, JOIN_NOTICE_GAP_MS, LANGS, langOf, vt, startMs, phaseOf, remindPlan, configure, onJoin, sendReminder };
