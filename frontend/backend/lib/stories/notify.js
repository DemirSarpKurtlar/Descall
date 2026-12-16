"use strict";

/**
 * In-app stories notices. Never throws, never awaited by a request that already answered.
 *
 *  - reply:    the reply itself is a DM (normal DM push from lib/notifyActions); here only the
 *              in-app notification list entry, when the owner keeps "notify_replies" on.
 *  - reaction: in-app entry + push (owner's notify_replies on, the DM with the reactor not
 *              muted, push preview off = generic text).
 *  - new:      friends who turned "notify_new" on (default off) and did not mute the owner get
 *              a push + in-app entry, at most once per owner per 6 hours.
 *
 * In-app entries: type story_reply | story_reaction | story_new, literal title / body in the
 * recipient's language (backend/i18n/stories.js) and meta { storyId, ownerId, fromId, reaction }
 * so a client can also render its own copy.
 */

const M = require("./model");
const { COPY } = require("../../i18n/stories");

const LANGS = Object.freeze(["tr", "en", "de", "es", "fr", "pt-BR", "ru"]);

function langOf(lang) {
  const l = String(lang || "").trim();
  if (LANGS.includes(l)) return l;
  const base = l.slice(0, 2).toLowerCase();
  if (base === "pt") return "pt-BR";
  return LANGS.includes(base) ? base : "tr";
}

function rt(lang, key, vars = {}) {
  const entry = COPY[key];
  if (!entry) return key;
  const text = entry[langOf(lang)] ?? entry.en;
  return String(text).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

function nameOf(u, lang) {
  return (u && (u.display_name || u.displayName || u.username)) || rt(lang, "someone");
}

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
    store: over.store || require("./store"),
    now: over.now || (() => Date.now()),
    log: over.log || console,
  };
}

let D = deps();
const lastNew = new Map(); // `${viewer}:${owner}` -> ms of the last "new story" notice

function configure(over) {
  D = deps(over);
  lastNew.clear();
}

function inApp(userId, { type, title, body, meta }) {
  try {
    D.pushNotification(D.io(), String(userId), { type, title, body, meta });
  } catch (err) {
    D.log.warn("[stories] in-app notice failed:", err?.message || err);
  }
}

async function safePush(ids, p) {
  if (!ids.length) return;
  try {
    await D.push(ids, p);
  } catch (err) {
    D.log.warn("[stories] push failed:", err?.message || err);
  }
}

async function previewSplit(ids) {
  try {
    return await D.splitByPreview(ids);
  } catch {
    return { show: ids, hide: [] };
  }
}

async function ownerSettings(ownerId) {
  try {
    return M.settingsView((await D.store.settingsOf([ownerId])).get(String(ownerId)));
  } catch {
    return M.settingsView(null);
  }
}

/** A viewer replied (the DM already went out). */
async function onReply({ owner, from, story, text }) {
  try {
    const s = await ownerSettings(owner.id);
    if (!s.notifyReplies) return false;
    const lang = langOf(owner.language);
    inApp(owner.id, {
      type: "story_reply",
      title: rt(lang, "replyTitle", { name: nameOf(from, lang) }),
      body: M.cleanText(text, 140),
      meta: { storyId: story.id, ownerId: owner.id, fromId: from.id, kind: story.kind },
    });
    return true;
  } catch (err) {
    D.log.warn("[stories] reply notice failed:", err?.message || err);
    return false;
  }
}

/** A viewer reacted. */
async function onReaction({ owner, from, story, reaction }) {
  try {
    const s = await ownerSettings(owner.id);
    if (!s.notifyReplies) return false;
    const lang = langOf(owner.language);
    const meta = { storyId: story.id, ownerId: owner.id, fromId: from.id, kind: story.kind, reaction };
    inApp(owner.id, {
      type: "story_reaction",
      title: rt(lang, "reactTitle", { name: nameOf(from, lang) }),
      body: rt(lang, "reactBody"),
      meta,
    });
    if (await D.isDmMuted(owner.id, from.id).catch(() => false)) return true;
    const split = await previewSplit([String(owner.id)]);
    const base = {
      type: "story-reaction",
      tag: `story-${story.id}`,
      deepLink: `/?story=${encodeURIComponent(story.id)}`,
      fromId: from.id,
      fromName: from.username || null,
      avatar: from.avatar_url || null,
      extra: { storyId: story.id, ownerId: owner.id, reaction },
    };
    await safePush(split.show, { ...base, texts: (l) => ({ title: rt(l, "reactTitle", { name: nameOf(from, l) }), body: rt(l, "reactBody") }) });
    await safePush(split.hide, { ...base, avatar: null, texts: (l) => ({ title: rt(l, "hiddenTitle"), body: rt(l, "hiddenBody") }) });
    return true;
  } catch (err) {
    D.log.warn("[stories] reaction notice failed:", err?.message || err);
    return false;
  }
}

/** Which of `ids` get a "new story" notice now (and remember it). */
function takeNewSlots(ids, ownerId, now) {
  const out = [];
  for (const id of ids) {
    const key = `${id}:${ownerId}`;
    const last = lastNew.get(key) || 0;
    if (now - last < M.NEW_NOTICE_GAP_MS) continue;
    lastNew.set(key, now);
    out.push(id);
  }
  if (lastNew.size > 100000) lastNew.delete(lastNew.keys().next().value);
  return out;
}

/** A new story: audience = friends who may see it (never the owner). */
async function onNew({ owner, story, audience }) {
  try {
    const ids = [...new Set((audience || []).map(String))].filter((id) => id !== String(owner.id));
    if (!ids.length) return [];
    const settings = await D.store.settingsOf(ids);
    let wanted = ids.filter((id) => settings.get(id)?.notify_new === true);
    if (!wanted.length) return [];
    const muted = await D.store.mutedOwnerAmong(wanted, owner.id);
    wanted = wanted.filter((id) => !muted.has(id));
    const to = takeNewSlots(wanted, String(owner.id), D.now());
    if (!to.length) return [];
    const people = await D.store.usersByIds(to).catch(() => new Map());
    for (const id of to) {
      const lang = langOf(people.get(id)?.language);
      inApp(id, {
        type: "story_new",
        title: rt(lang, "newTitle", { name: nameOf(owner, lang) }),
        body: rt(lang, "newBody"),
        meta: { storyId: story.id, ownerId: owner.id, fromId: owner.id, kind: story.kind },
      });
    }
    const split = await previewSplit(to);
    const base = {
      type: "story-new",
      tag: `story-new-${owner.id}`,
      deepLink: `/?story=${encodeURIComponent(story.id)}`,
      fromId: owner.id,
      fromName: owner.username || null,
      avatar: owner.avatar_url || null,
      extra: { storyId: story.id, ownerId: owner.id },
    };
    await safePush(split.show, { ...base, texts: (l) => ({ title: rt(l, "newTitle", { name: nameOf(owner, l) }), body: rt(l, "newBody") }) });
    await safePush(split.hide, { ...base, avatar: null, texts: (l) => ({ title: rt(l, "hiddenTitle"), body: rt(l, "hiddenBody") }) });
    return to;
  } catch (err) {
    D.log.warn("[stories] new story notice failed:", err?.message || err);
    return [];
  }
}

/**
 * Bahset (story editor draft A): the friends named in a mention sticker get an in-app entry and a
 * push, once per story (the service only passes friends who can see the story). The DM mute of
 * the owner skips the push, never the in-app entry.
 */
async function onMention({ owner, story, userIds }) {
  try {
    const ids = [...new Set((userIds || []).map(String))].filter((id) => id !== String(owner.id));
    if (!ids.length) return [];
    const people = await D.store.usersByIds(ids).catch(() => new Map());
    const meta = { storyId: story.id, ownerId: owner.id, fromId: owner.id, kind: story.kind };
    for (const id of ids) {
      const lang = langOf(people.get(id)?.language);
      inApp(id, { type: "story_mention", title: rt(lang, "mentionTitle", { name: nameOf(owner, lang) }), body: rt(lang, "mentionBody"), meta });
    }
    const pushTo = [];
    for (const id of ids) if (!(await D.isDmMuted(id, owner.id).catch(() => false))) pushTo.push(id);
    const split = await previewSplit(pushTo);
    const base = {
      type: "story-mention",
      tag: `story-mention-${story.id}`,
      deepLink: `/?story=${encodeURIComponent(story.id)}`,
      fromId: owner.id,
      fromName: owner.username || null,
      avatar: owner.avatar_url || null,
      extra: { storyId: story.id, ownerId: owner.id },
    };
    await safePush(split.show, { ...base, texts: (l) => ({ title: rt(l, "mentionTitle", { name: nameOf(owner, l) }), body: rt(l, "mentionBody") }) });
    await safePush(split.hide, { ...base, avatar: null, texts: (l) => ({ title: rt(l, "hiddenTitle"), body: rt(l, "hiddenBody") }) });
    return ids;
  } catch (err) {
    D.log.warn("[stories] mention notice failed:", err?.message || err);
    return [];
  }
}

module.exports = { LANGS, langOf, rt, configure, onReply, onReaction, onNew, onMention, takeNewSlots };
