/**
 * In-app stories, pure rules (draft B "Tam ekran", docs/design/in-app-stories/BUILD_SPEC.md).
 * No React, no DOM: the store (store.js), the rings, the strip, the viewer and the composer
 * all read these, and model.selftest.mjs pins them.
 *
 * Feed shape (GET /api/stories/feed):
 *   { ready, me: { stories: Story[] }, people: [{ user, stories, latestAt, allSeen, muted }] }
 *   Story = { id, userId, kind, body, mediaUrl, thumbUrl, mediaType, width, height, durationMs,
 *             createdAt, expiresAt, seen, reaction, viewCount? }
 */

/** Ring look of draft B (kit.js K.RING.b): 4-stop gradient, soft glow, thin grey "seen" ring. */
export const RING_STOPS = Object.freeze(["#2FC1FF", "#587AF5", "#9B5CFF", "#FF4FA3"]);
const RING_W = 3;
const RING_GAP = 2.5;
const RING_SEEN_W = 2;

/**
 * Yakın arkadaşlar (close-friends draft A "Instagram gibi", docs/design/close-friends/): an
 * unseen story shared with the owner's close friends only draws this green ring.
 */
export const CLOSE_RING_STOPS = Object.freeze(["#7CF2A6", "#2FD27A", "#17B36A", "#0E9C5E"]);

/** Ring states `useStoryRing` answers ("close" = unseen close-friends story, green ring). */
export const RING_STATES = Object.freeze(["none", "unseen", "close", "seen", "own-none", "own", "uploading"]);

/** Story shared with close friends only (server field `audience`, missing = "all"). */
export function isCloseStory(story) {
  return story?.audience === "close";
}

/** A coloured ring: something new to watch (rainbow or green). */
export function ringIsNew(state) {
  return state === "unseen" || state === "close";
}

/** Strip balloon sizes from the draft: desktop column 54, phone Sohbetler 66. */
export const STRIP_SIZE = Object.freeze({ desk: 54, phone: 66 });

/** Story kinds the server accepts. */
export const STORY_KINDS = Object.freeze(["photo", "video", "text", "streak", "badge", "now"]);

/** How long one story stays on screen (ms): photo / text 5 s, cards 6 s, video its length (max 60 s). */
export function storyDurationMs(story) {
  const kind = story?.kind;
  if (kind === "video") {
    const d = Number(story?.durationMs);
    if (Number.isFinite(d) && d > 0) return Math.min(60000, Math.max(1000, Math.round(d)));
    return 15000;
  }
  if (kind === "streak" || kind === "badge" || kind === "now") return 6000;
  return 5000;
}

/**
 * Ring geometry for an avatar of `size` px.
 * mode "outside" (rows, headers, cards): the avatar keeps its size, the ring sits around it
 *   (`out` px past every edge), so a list looks exactly as before when nobody has a story.
 * mode "inset" (strip balloons, the draft's own sizes): `size` is the whole balloon and the
 *   avatar shrinks to `inner`.
 * Stroke and gap grow with the size like the draft (x1.15 from 52 px, x1.5 from 80 px).
 */
export function ringGeometry(size, { mode = "outside" } = {}) {
  const s = Math.max(12, Number(size) || 40);
  const outerGuess = mode === "inset" ? s : s + 2 * (RING_W + RING_GAP);
  const k = outerGuess >= 80 ? 1.5 : outerGuess >= 52 ? 1.15 : 1;
  const kg = outerGuess >= 80 ? 1.4 : outerGuess >= 52 ? 1.1 : 1;
  const w = round2(RING_W * k);
  const gap = round2(RING_GAP * kg);
  const out = round2(w + gap);
  const outer = mode === "inset" ? s : round2(s + 2 * out);
  const inner = mode === "inset" ? round2(s - 2 * out) : s;
  return { w, gap, out, outer, inner, seenW: RING_SEEN_W, glow: outer >= 40 };
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

const toMs = (v) => {
  const n = typeof v === "number" ? v : Date.parse(String(v || ""));
  return Number.isFinite(n) ? n : 0;
};

/** A story is live until its expires_at (and never once deleted). */
export function isLive(story, now = Date.now()) {
  if (!story || story.deletedAt) return false;
  const exp = toMs(story.expiresAt);
  return !exp || exp > now;
}

/** The feed with expired stories (and people left with none) removed. Same object when nothing changed. */
export function pruneExpired(feed, now = Date.now()) {
  if (!feed) return feed;
  let changed = false;
  const meStories = (feed.me?.stories || []).filter((s) => isLive(s, now));
  if (meStories.length !== (feed.me?.stories || []).length) changed = true;
  const people = [];
  for (const p of feed.people || []) {
    const stories = (p.stories || []).filter((s) => isLive(s, now));
    if (stories.length !== (p.stories || []).length) changed = true;
    if (!stories.length) {
      changed = true;
      continue;
    }
    people.push(stories.length === (p.stories || []).length ? p : withStories(p, stories));
  }
  if (!changed) return feed;
  return { ...feed, me: { ...(feed.me || {}), stories: meStories }, people };
}

/** The earliest expiry still ahead (ms), or 0. The store sleeps until then (no polling). */
export function nextExpiry(feed, now = Date.now()) {
  let min = 0;
  const all = [...(feed?.me?.stories || []), ...(feed?.people || []).flatMap((p) => p.stories || [])];
  for (const s of all) {
    const e = toMs(s.expiresAt);
    if (e > now && (!min || e < min)) min = e;
  }
  return min;
}

function withStories(p, stories) {
  const latestAt = stories.reduce((m, s) => Math.max(m, toMs(s.createdAt)), 0);
  return { ...p, stories, latestAt: latestAt ? new Date(latestAt).toISOString() : p.latestAt, allSeen: stories.every((s) => s.seen) };
}

/** Unseen stories of one person. */
export function unseenCount(person) {
  return (person?.stories || []).filter((s) => !s.seen).length;
}

/**
 * Strip / viewer order: unseen first (newest first), then seen (newest first), muted last.
 * Stable for equal keys (server order kept).
 */
export function orderPeople(people) {
  const list = (people || []).map((p, i) => ({ p, i }));
  const rank = (p) => (p.muted ? 2 : unseenCount(p) > 0 ? 0 : 1);
  list.sort((a, b) => rank(a.p) - rank(b.p) || toMs(b.p.latestAt) - toMs(a.p.latestAt) || a.i - b.i);
  return list.map((x) => x.p);
}

/** People with at least one unseen story, muted people excluded ("HİKÂYELER · 3 yeni"). */
export function newPeopleCount(feed) {
  return (feed?.people || []).filter((p) => !p.muted && unseenCount(p) > 0).length;
}

/**
 * Ring state of one user.
 *   ready false            -> "none" for everyone (the app looks exactly like before stories)
 *   me + uploading         -> "uploading"
 *   me + live stories      -> "own", else "own-none"
 *   friend, muted          -> "seen" (grey ring, last in the strip)
 *   friend, an unseen close-friends story -> "close" (green ring)
 *   friend, any unseen     -> "unseen", all seen -> "seen", no live story -> "none"
 */
export function ringStateFor(feed, userId, { meId = null, uploading = false } = {}) {
  if (!feed || !feed.ready || userId == null || userId === "") return "none";
  const id = String(userId);
  if (meId != null && String(meId) === id) {
    if (uploading) return "uploading";
    return (feed.me?.stories || []).length ? "own" : "own-none";
  }
  const p = (feed.people || []).find((x) => String(x.user?.id) === id);
  if (!p || !(p.stories || []).length) return "none";
  if (p.muted) return "seen";
  return personRingState(p);
}

/** One friend's ring from their stories (not muted): green, rainbow or grey. */
export function personRingState(person) {
  const unseen = (person?.stories || []).filter((s) => !s.seen);
  if (!unseen.length) return "seen";
  return unseen.some(isCloseStory) ? "close" : "unseen";
}

/** userId -> ring state for every person in the feed (plus me). Built once per store change. */
export function ringIndex(feed, { meId = null, uploading = false } = {}) {
  const out = new Map();
  if (!feed || !feed.ready) return out;
  for (const p of feed.people || []) {
    const id = String(p.user?.id ?? "");
    if (!id) continue;
    out.set(id, ringStateFor(feed, id, { meId, uploading }));
  }
  if (meId != null && meId !== "") out.set(String(meId), ringStateFor(feed, meId, { meId, uploading }));
  return out;
}

/** True when this ring opens the viewer (own-none opens the composer, none does nothing). */
export function ringOpensViewer(state) {
  return state === "unseen" || state === "close" || state === "seen" || state === "own";
}

/** The feed after `storyId` was seen (optimistic). People keep their order until the next load. */
export function applySeen(feed, storyId) {
  if (!feed || !storyId) return feed;
  const id = String(storyId);
  let hit = false;
  const people = (feed.people || []).map((p) => {
    if (!(p.stories || []).some((s) => String(s.id) === id && !s.seen)) return p;
    hit = true;
    const stories = p.stories.map((s) => (String(s.id) === id ? { ...s, seen: true } : s));
    return { ...p, stories, allSeen: stories.every((s) => s.seen) };
  });
  return hit ? { ...feed, people } : feed;
}

/** The feed after muting / unmuting a person (optimistic). */
export function applyMute(feed, userId, muted) {
  if (!feed || userId == null) return feed;
  const id = String(userId);
  let hit = false;
  const people = (feed.people || []).map((p) => {
    if (String(p.user?.id) !== id || Boolean(p.muted) === Boolean(muted)) return p;
    hit = true;
    return { ...p, muted: Boolean(muted) };
  });
  return hit ? { ...feed, people } : feed;
}

/** The feed without one story (deleted / gone). */
export function removeStory(feed, storyId, userId = null) {
  if (!feed || !storyId) return feed;
  const id = String(storyId);
  const meStories = (feed.me?.stories || []).filter((s) => String(s.id) !== id);
  let changed = meStories.length !== (feed.me?.stories || []).length;
  const people = [];
  for (const p of feed.people || []) {
    if (userId != null && String(p.user?.id) !== String(userId)) {
      people.push(p);
      continue;
    }
    const stories = (p.stories || []).filter((s) => String(s.id) !== id);
    if (stories.length === (p.stories || []).length) {
      people.push(p);
      continue;
    }
    changed = true;
    if (stories.length) people.push(withStories(p, stories));
  }
  return changed ? { ...feed, me: { ...(feed.me || {}), stories: meStories }, people } : feed;
}

/** The feed with a new own story (after a successful POST). */
export function addOwnStory(feed, story) {
  if (!feed || !story?.id) return feed;
  const mine = (feed.me?.stories || []).filter((s) => String(s.id) !== String(story.id));
  return { ...feed, me: { ...(feed.me || {}), stories: [...mine, story] } };
}

/** Next / previous person for the viewer (ordered list, by user id). null at either end. */
export function nextPerson(people, userId) {
  const list = people || [];
  const i = list.findIndex((p) => String(p.user?.id) === String(userId));
  return i >= 0 && i + 1 < list.length ? list[i + 1] : null;
}
export function prevPerson(people, userId) {
  const list = people || [];
  const i = list.findIndex((p) => String(p.user?.id) === String(userId));
  return i > 0 ? list[i - 1] : null;
}

/** Where the viewer starts in one person's stories: the first unseen, else the first. */
export function startIndex(person) {
  const list = person?.stories || [];
  const i = list.findIndex((s) => !s.seen);
  return i >= 0 ? i : 0;
}

/**
 * Age of a story for "3 sa" / "12 dk" / "şimdi": { unit: "now" | "m" | "h", n }.
 * Stories live 24 h, so hours never pass 23.
 */
export function storyAge(createdAt, now = Date.now()) {
  const at = toMs(createdAt);
  if (!at) return { unit: "now", n: 0 };
  const min = Math.floor(Math.max(0, now - at) / 60000);
  if (min < 1) return { unit: "now", n: 0 };
  if (min < 60) return { unit: "m", n: min };
  return { unit: "h", n: Math.min(23, Math.floor(min / 60)) };
}

/** Catalog key + vars for storyAge (sto.age.now | sto.age.m | sto.age.h). */
export function storyAgeKey(createdAt, now = Date.now()) {
  const a = storyAge(createdAt, now);
  return { key: `sto.age.${a.unit}`, vars: { n: a.n } };
}

/** Catalog key of a kind's label ("Fotoğraf", "Video", ...). */
export function kindLabelKey(kind) {
  return STORY_KINDS.includes(kind) ? `sto.kind.${kind}` : "sto.kind.photo";
}

/** Quick reaction keys (backend contract; draft K.REACTS + ThumbsUp), in the draft's order. */
export const STORY_REACTIONS = Object.freeze(["heart", "fire", "handsclapping", "smileywink", "sparkle", "thumbsup"]);
/** Colour of each reaction icon (draft K.REACTS, ThumbsUp #6FA0FF). */
export const STORY_REACTION_COLORS = Object.freeze({
  heart: "#FF4D6A",
  fire: "#FF8A2A",
  handsclapping: "#FFC94D",
  smileywink: "#FFD15C",
  sparkle: "#A3B6FF",
  thumbsup: "#6FA0FF",
});

const STORY_DM_EVENTS = Object.freeze(["mention", "answer", "voice"]);
const isoOrNull = (v) => (typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null);

/** The sticker of an answer / voice card (`reply_to.story.sticker`), or null. */
function storyDmSticker(v) {
  if (!v || typeof v !== "object" || typeof v.id !== "string") return null;
  if (v.kind === "question") return { id: v.id, kind: "question", prompt: typeof v.prompt === "string" ? v.prompt.slice(0, 80) : "" };
  if (v.kind === "voice") {
    return { id: v.id, kind: "voice", title: typeof v.title === "string" ? v.title.slice(0, 40) : "", at: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v.at || "")) ? v.at : "" };
  }
  return null;
}

/**
 * The `reply_to.story` mark of a DM row, or null (kept tolerant: string JSON or object).
 * Draft A "Mini hikâye" (backend lib/stories/dmCards.js) adds, all optional so older rows read
 * the same: expiresAt, snap (trimmed story body for the mini copy), blur (tiny data URI),
 * count / reactions / lastAt (a folded reaction DM), event ("mention" | "answer" | "voice") and
 * sticker ({ id, kind: question, prompt } | { id, kind: voice, title, at }).
 */
export function storyReplyOf(replyTo) {
  let r = replyTo;
  if (typeof r === "string") {
    try {
      r = JSON.parse(r);
    } catch {
      return null;
    }
  }
  const s = r && typeof r === "object" ? r.story : null;
  if (!s || typeof s !== "object" || !s.id) return null;
  return {
    id: String(s.id),
    ownerId: s.ownerId != null ? String(s.ownerId) : "",
    kind: STORY_KINDS.includes(s.kind) ? s.kind : "photo",
    label: typeof s.label === "string" ? s.label.slice(0, 80) : "",
    createdAt: s.createdAt || null,
    ownerName: typeof s.ownerName === "string" ? s.ownerName.slice(0, 64) : "",
    reaction: STORY_REACTIONS.includes(s.reaction) ? s.reaction : null,
    expiresAt: isoOrNull(s.expiresAt),
    snap: s.snap && typeof s.snap === "object" && !Array.isArray(s.snap) ? s.snap : null,
    blur: typeof s.blur === "string" && /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(s.blur) && s.blur.length <= 2000 ? s.blur : null,
    count: Math.min(99, Math.max(1, Math.floor(Number(s.count) || 1))),
    reactions: Array.isArray(s.reactions) ? [...new Set(s.reactions.filter((r) => STORY_REACTIONS.includes(r)))].slice(0, 3) : [],
    lastAt: isoOrNull(s.lastAt),
    event: STORY_DM_EVENTS.includes(s.event) ? s.event : null,
    sticker: storyDmSticker(s.sticker),
  };
}

/** Story settings defaults (GET /settings before anything was saved). */
export const DEFAULT_SETTINGS = Object.freeze({ hideFrom: [], replies: "friends", notifyReplies: true, notifyNew: false });

/** Normalised settings from the server answer. */
export function normalizeSettings(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const hide = Array.isArray(s.hideFrom) ? s.hideFrom : Array.isArray(s.hide_from) ? s.hide_from : [];
  return {
    hideFrom: [...new Set(hide.map((x) => String(x?.id ?? x)).filter(Boolean))].slice(0, 200),
    replies: s.replies === "off" ? "off" : "friends",
    notifyReplies: s.notifyReplies !== false && s.notify_replies !== false,
    notifyNew: s.notifyNew === true || s.notify_new === true,
  };
}
