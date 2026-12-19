"use strict";

/**
 * Chat game pushes. Only two notices exist (draft A rules): an invite ("{name} seni oyuna
 * çağırıyor") and "Sıra sende" after the other player moved. Both go out only when the
 * recipient has no open Descall (no socket in user:<id>; the open app shows the card itself),
 * never in a muted chat: DM mute / per-chat level "none" (lib/dmConversationPrefs,
 * lib/notifyPrefs), group level "none", server level "Hiçbiri" (lib/serverMentions
 * filterNotifiable). A turn notice is sent at most once per game, player and 5 minutes.
 * Never throws, never awaited by a request.
 */

const { COPY } = require("../../i18n/chatGames");

const LANGS = Object.freeze(["tr", "en", "de", "es", "fr", "pt-BR", "ru"]);
const TURN_GAP_MS = 5 * 60000;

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

function deps(over = {}) {
  return {
    io: over.io || null,
    push: over.push || ((ids, p) => require("../webPush").sendGrowthPush(ids, p)),
    isDmMuted: over.isDmMuted || ((a, b) => require("../dmConversationPrefs").isMuted(a, b)),
    levelFor: over.levelFor || ((u, t, id) => require("../notifyPrefs").levelFor(u, t, id)),
    filterServer: over.filterServer || ((serverId, channelId, ids) => require("../serverMentions").filterNotifiable(require("../../db/supabase"), { serverId, channelId, userIds: ids })),
    now: over.now || (() => Date.now()),
    log: over.log || console,
  };
}

let D = deps();
const lastTurn = new Map();

function configure(over = {}) {
  D = deps(over);
  lastTurn.clear();
}

async function isOnline(io, userId) {
  if (!io) return false;
  try {
    const sockets = await io.in(`user:${userId}`).fetchSockets();
    return sockets.length > 0;
  } catch {
    return true; // unknown: do not push
  }
}

async function allowedRecipients(row, ids, fromId) {
  const out = [];
  if (row.scope === "server") {
    let keep = [];
    try {
      keep = await D.filterServer(row.server_id, row.channel_id, ids);
    } catch {
      keep = [];
    }
    return keep;
  }
  for (const uid of ids) {
    try {
      if (row.scope === "dm") {
        if (await D.isDmMuted(uid, fromId)) continue;
        if ((await D.levelFor(uid, "dm", fromId)) === "none") continue;
      } else if (row.scope === "group") {
        if ((await D.levelFor(uid, "group", row.group_id)) === "none") continue;
      }
      out.push(uid);
    } catch {
      /* unknown preference: skip */
    }
  }
  return out;
}

function deepLinkOf(row, fromId) {
  if (row.scope === "dm") return `/?dm=${encodeURIComponent(fromId)}`;
  if (row.scope === "group") return `/?group=${encodeURIComponent(row.group_id)}`;
  return `/?server=${encodeURIComponent(row.server_id)}&channel=${encodeURIComponent(row.channel_id)}`;
}

async function send(io, row, ids, from, kind) {
  const live = [];
  for (const uid of ids) if (uid && uid !== from.id && !(await isOnline(io || D.io, uid))) live.push(uid);
  if (!live.length) return 0;
  const targets = await allowedRecipients(row, live, from.id);
  if (!targets.length) return 0;
  const name = from.name;
  const game = row.kind;
  try {
    await D.push(targets, {
      type: "chat-game",
      fromId: from.id,
      fromName: name,
      avatar: from.avatar || null,
      tag: `cgm-${row.id}`,
      deepLink: deepLinkOf(row, from.id),
      extra: { gameId: row.id, gameKind: game, notice: kind },
      texts: (lang) =>
        kind === "invite"
          ? { title: rt(lang, "inviteTitle", { name: name || rt(lang, "someone") }), body: rt(lang, "inviteBody", { game: rt(lang, `kind.${game}`) }) }
          : { title: rt(lang, "turnTitle"), body: rt(lang, "turnBody", { game: rt(lang, `kind.${game}`), name: name || rt(lang, "someone") }) },
    });
    return targets.length;
  } catch (err) {
    D.log.warn("[chatGames] push failed:", err?.message || err);
    return 0;
  }
}

/** Invite: the invited people (DM peer / picked member). Public invites push nobody. */
async function notifyInvite(io, row, state, from) {
  try {
    const ids = Array.isArray(state.invited) ? state.invited : [];
    return await send(io, row, ids, from, "invite");
  } catch (err) {
    D.log.warn("[chatGames] invite notice failed:", err?.message || err);
    return 0;
  }
}

/** "Sıra sende" for the player whose turn it now is (2-player games and the word chain). */
async function notifyTurn(io, row, turnId, from) {
  try {
    if (!turnId || turnId === from.id) return 0;
    const key = `${row.id}:${turnId}`;
    const now = D.now();
    if (now - (lastTurn.get(key) || 0) < TURN_GAP_MS) return 0;
    const n = await send(io, row, [turnId], from, "turn");
    if (n) {
      lastTurn.set(key, now);
      if (lastTurn.size > 5000) lastTurn.delete(lastTurn.keys().next().value);
    }
    return n;
  } catch (err) {
    D.log.warn("[chatGames] turn notice failed:", err?.message || err);
    return 0;
  }
}

module.exports = { LANGS, langOf, rt, configure, notifyInvite, notifyTurn };
