"use strict";

/**
 * Yakın arkadaşlar listesi (owner pick draft A "Instagram gibi", docs/design/close-friends/):
 * pure rules, no I/O. Tested by model.selftest.cjs; the client mirror is
 * src/lib/closeFriends/model.js (same MAX_SIZE, audiences and suggestion order).
 *
 *  - the list holds at most MAX_SIZE accepted friends of its owner, never the owner
 *  - a story's audience is "all" (every friend who may see the owner's stories) or "close"
 *    (only the friends on the owner's list); anything else reads "all"
 *  - who may see a story of a given audience
 *  - PUT body -> unique ids, the diff against the stored list
 *  - suggestions: the friends you wrote with most this week, not on the list yet
 */

const MAX_SIZE = 50;
const AUDIENCES = Object.freeze(["all", "close"]);
const SUGGESTION_LIMIT = 6;
const SUGGESTION_WINDOW_MS = 7 * 24 * 3600000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(v) {
  return typeof v === "string" && UUID_RE.test(v);
}

function lower(v) {
  return String(v == null ? "" : v).toLowerCase();
}

/** Client value -> "close" | "all" (unknown or missing = "all"). */
function normalizeAudience(v) {
  return v === "close" ? "close" : "all";
}

/** A stored story row's audience (rows without the column read "all"). */
function audienceOf(row) {
  return row && row.audience === "close" ? "close" : "all";
}

/**
 * May this viewer see a story of `audience`, given the owner-level check already passed?
 * The owner always; a "close" story only when the viewer is on the owner's list.
 */
function audienceAllows(audience, { isOwner = false, onList = false } = {}) {
  if (isOwner) return true;
  return normalizeAudience(audience) === "close" ? Boolean(onList) : true;
}

/**
 * PUT /api/close-friends { ids } -> { ok, ids } | { ok: false, code }.
 * Unique lower-case uuids, the owner dropped, at most MAX_SIZE (more = too_many).
 */
function cleanIds(input, { selfId } = {}) {
  if (!Array.isArray(input)) return { ok: false, code: "bad_ids" };
  const self = lower(selfId);
  const out = [];
  for (const v of input) {
    if (!isUuid(v)) return { ok: false, code: "bad_ids" };
    const id = v.toLowerCase();
    if (id === self || out.includes(id)) continue;
    out.push(id);
  }
  if (out.length > MAX_SIZE) return { ok: false, code: "too_many" };
  return { ok: true, ids: out };
}

/** before / after id lists -> { added, removed } (order of `after` / `before`). */
function diffLists(before, after) {
  const was = new Set((before || []).map(lower));
  const is = new Set((after || []).map(lower));
  return {
    added: [...is].filter((id) => !was.has(id)),
    removed: [...was].filter((id) => !is.has(id)),
  };
}

/**
 * Of `ids`, the ones that may stay on / join the list: accepted friends not blocked either way.
 * `friendSet` = the owner's accepted friend ids, `blockedSet` = blocked either way.
 */
function eligible(ids, { friendSet, blockedSet = new Set() } = {}) {
  const f = new Set([...(friendSet || [])].map(lower));
  const b = new Set([...(blockedSet || [])].map(lower));
  return (ids || []).map(lower).filter((id) => f.has(id) && !b.has(id));
}

/**
 * Suggestions "Öneriler · en çok yazıştıkların": friends not on the list, most messages this
 * week first (ties: newer last message first, then id), at most `limit`; friends with no
 * message this week are not suggested.
 * `stats` = Map(id -> { messages, lastAt }).
 */
function rankSuggestions({ friendIds = [], listIds = [], stats = new Map(), limit = SUGGESTION_LIMIT } = {}) {
  const on = new Set(listIds.map(lower));
  const rows = [];
  for (const raw of friendIds) {
    const id = lower(raw);
    if (on.has(id)) continue;
    const s = stats.get(id);
    if (!s || !(s.messages > 0)) continue;
    rows.push({ id, messages: Math.floor(s.messages), lastAt: Number(s.lastAt) || 0 });
  }
  rows.sort((a, b) => b.messages - a.messages || b.lastAt - a.lastAt || a.id.localeCompare(b.id));
  return rows.slice(0, Math.max(0, limit));
}

/**
 * DM rows of the last week (from / to ids) -> Map(otherId -> { messages, lastAt }).
 * Rows that are not between `me` and someone else are ignored.
 */
function messageStats(me, rows) {
  const self = lower(me);
  const out = new Map();
  for (const r of rows || []) {
    const from = lower(r.from_user_id);
    const to = lower(r.to_user_id);
    const other = from === self ? to : to === self ? from : "";
    if (!other || other === self) continue;
    const at = Date.parse(r.created_at || "") || 0;
    const cur = out.get(other) || { messages: 0, lastAt: 0 };
    cur.messages += 1;
    if (at > cur.lastAt) cur.lastAt = at;
    out.set(other, cur);
  }
  return out;
}

module.exports = {
  MAX_SIZE,
  AUDIENCES,
  SUGGESTION_LIMIT,
  SUGGESTION_WINDOW_MS,
  isUuid,
  normalizeAudience,
  audienceOf,
  audienceAllows,
  cleanIds,
  diffLists,
  eligible,
  rankSuggestions,
  messageStats,
};
