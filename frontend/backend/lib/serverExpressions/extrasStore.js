"use strict";

/**
 * Server emoji and stickers, draft C extras: data access
 * (supabase/migrations/20261206g_server_expressions_extras.sql, service role only).
 *
 * Every read and write is scoped: archive rows by server_id, favourites by the account and a
 * server the account is a member of, requests by server + channel. Before the migration every
 * reader answers { ready: false } (empty) and the routes answer writes with 503 not_ready;
 * delete then falls back to the old hard delete.
 */

const supabase = require("../../db/supabase");
const model = require("./model");
const extras = require("./extras");
const store = require("./store");

const ARCHIVE = "server_expression_archive";
const FAVORITES = "server_expression_favorites";
const REQUEST_STATE = "server_emoji_request_state";
const ARCHIVE_COLS = "id, kind, server_id, name, storage_path, animated, description, use_count, created_by, created_at, deleted_by, deleted_at, purge_after";

const kindOf = (k) => (k === "sticker" ? "sticker" : "emoji");

/* ---------------- use counters ---------------- */

/** Map(id -> use_count) for rows of one server; an old schema answers an empty map. */
async function usageFor(kind, serverId, ids) {
  const out = new Map();
  const want = (ids || []).filter(model.isUuid);
  if (!want.length) return out;
  try {
    const { data, error } = await supabase.from(store.TABLE[kindOf(kind)]).select("id, use_count").eq("server_id", serverId).in("id", want.slice(0, 1000));
    if (error) return out;
    for (const r of data || []) out.set(String(r.id).toLowerCase(), Number(r.use_count) || 0);
  } catch {
    /* counters are decoration */
  }
  return out;
}

/** +1 for the expressions a stored message carries (fire-and-forget, never throws). */
function bumpUsage(text) {
  if (typeof text !== "string" || !text.includes("<")) return;
  const ids = extras.usedIds(text);
  for (const kind of model.KINDS) {
    if (!ids[kind].length) continue;
    Promise.resolve()
      .then(() => supabase.rpc("server_expression_bump", { p_kind: kind, p_ids: ids[kind] }))
      .catch(() => {});
  }
}

/* ---------------- Descall+ elsewhere ---------------- */

async function isPlus(userId) {
  if (!userId) return false;
  try {
    return Boolean(await require("../premium/entitlements").planFor(userId));
  } catch {
    return false;
  }
}

/** Server ids the account is a member of (at most 200). */
async function memberServerIds(userId) {
  if (!userId) return [];
  const { data, error } = await supabase.from("server_members").select("server_id").eq("user_id", userId).limit(200);
  if (error) throw error;
  return [...new Set((data || []).map((r) => String(r.server_id)))];
}

/** { emojis, stickers } Maps of the ids in `text` that belong to servers the account is in. */
async function knownForMember(userId, text) {
  const { emojiIds, stickerIds } = model.referencedIds(text);
  const emojis = new Map();
  const stickers = new Map();
  if (!userId || (!emojiIds.length && !stickerIds.length)) return { emojis, stickers };
  const servers = await memberServerIds(userId);
  if (!servers.length) return { emojis, stickers };
  const load = async (kind, ids, into) => {
    if (!ids.length) return;
    const { data, error } = await supabase.from(store.TABLE[kind]).select("id, name, animated, server_id").in("id", ids.slice(0, 100)).in("server_id", servers);
    if (error) {
      if (store.isMissingTable(error)) return;
      throw error;
    }
    for (const r of data || []) into.set(String(r.id).toLowerCase(), { id: String(r.id).toLowerCase(), name: r.name, animated: Boolean(r.animated) });
  };
  await Promise.all([load("emoji", emojiIds, emojis), load("sticker", stickerIds, stickers)]);
  return { emojis, stickers };
}

/**
 * Outgoing text with only the expressions this sender may use there:
 *   serverId set   = a server channel (its own expressions for everyone, others with Descall+)
 *   serverId null  = a DM or group (only with Descall+, emoji of servers the sender is in)
 * A lookup error keeps only what is certain (fail closed); the message still sends.
 */
async function sanitizeForSender(text, { serverId = null, senderId = null } = {}) {
  if (typeof text !== "string" || !text.includes("<")) return text;
  const { emojiIds, stickerIds } = model.referencedIds(text);
  if (!emojiIds.length && !stickerIds.length) return text;
  let local = { emojis: new Map(), stickers: new Map() };
  if (serverId) {
    try {
      local = await store.knownForMessage(serverId, text);
    } catch (err) {
      console.warn("[serverExpressions] token lookup failed:", err?.message || err);
    }
  }
  const missing = emojiIds.some((id) => !local.emojis.has(id)) || stickerIds.some((id) => !local.stickers.has(id));
  let foreign = { emojis: new Map(), stickers: new Map() };
  let plus = false;
  if (missing && senderId) {
    try {
      plus = await isPlus(senderId);
      if (plus) foreign = await knownForMember(senderId, text);
    } catch (err) {
      console.warn("[serverExpressions] elsewhere lookup failed:", err?.message || err);
    }
  }
  return extras.keptForSender(text, {
    localEmojis: local.emojis,
    localStickers: local.stickers,
    foreignEmojis: foreign.emojis,
    foreignStickers: foreign.stickers,
    plus,
  }).text;
}

/**
 * Picker "other servers" section: every server the account is in (but `exceptServerId`)
 * with its emoji and stickers. { ready, servers: [{ id, name, iconUrl, emojis, stickers }] }.
 */
async function expressionsOfMember(userId, { exceptServerId = null } = {}) {
  const ids = (await memberServerIds(userId)).filter((id) => id !== String(exceptServerId || ""));
  if (!ids.length) return { ready: true, servers: [] };
  const [srv, em, st] = await Promise.all([
    supabase.from("servers").select("id, name, icon_url").in("id", ids),
    supabase.from(store.TABLE.emoji).select(store.COLS.emoji).in("server_id", ids).order("created_at", { ascending: true }).limit(3000),
    supabase.from(store.TABLE.sticker).select(store.COLS.sticker).in("server_id", ids).order("created_at", { ascending: true }).limit(2000),
  ]);
  if (em.error && store.isMissingTable(em.error)) return { ready: false, servers: [] };
  for (const r of [srv, em, st]) if (r.error && !store.isMissingTable(r.error)) throw r.error;
  const byServer = new Map();
  for (const s of srv.data || []) byServer.set(String(s.id), { id: String(s.id), name: s.name || "", iconUrl: s.icon_url || null, emojis: [], stickers: [] });
  for (const r of em.data || []) byServer.get(String(r.server_id))?.emojis.push(store.publicItem("emoji", r));
  for (const r of st.error ? [] : st.data || []) byServer.get(String(r.server_id))?.stickers.push(store.publicItem("sticker", r));
  const servers = [...byServer.values()].filter((s) => s.emojis.length || s.stickers.length);
  return { ready: true, servers };
}

/** { kind, url } of one expression by id (any server), for the public image redirect. */
async function imageOf(kind, id) {
  if (!model.isUuid(id)) return null;
  const k = kindOf(kind);
  const { data, error } = await supabase.from(store.TABLE[k]).select("storage_path").eq("id", String(id).toLowerCase()).maybeSingle();
  if (error) {
    if (store.isMissingTable(error)) return null;
    throw error;
  }
  return data?.storage_path ? { kind: k, url: store.publicUrl(data.storage_path) } : null;
}

/* ---------------- archive (undo delete) ---------------- */

/**
 * Move a row to the archive (same id, same image) and delete it from the live table.
 * { archived: true } or { archived: false } when the archive table is not there yet
 * (the caller then hard-deletes as before).
 */
async function archiveRow(kind, row, actorId) {
  const k = kindOf(kind);
  const usage = await usageFor(k, row.server_id, [row.id]);
  const { error } = await supabase.from(ARCHIVE).upsert(
    {
      id: row.id,
      kind: k,
      server_id: row.server_id,
      name: row.name,
      storage_path: row.storage_path,
      animated: Boolean(row.animated),
      description: k === "sticker" ? row.description || null : null,
      use_count: usage.get(String(row.id).toLowerCase()) || 0,
      created_by: row.created_by || null,
      created_at: row.created_at || new Date().toISOString(),
      deleted_by: actorId || null,
      deleted_at: new Date().toISOString(),
      purge_after: new Date(Date.now() + extras.ARCHIVE_MS).toISOString(),
    },
    { onConflict: "id" },
  );
  if (error) {
    if (store.isMissingTable(error)) return { archived: false };
    throw error;
  }
  const { error: delErr } = await supabase.from(store.TABLE[k]).delete().eq("id", row.id).eq("server_id", row.server_id);
  if (delErr) {
    await supabase.from(ARCHIVE).delete().eq("id", row.id).eq("server_id", row.server_id);
    throw delErr;
  }
  return { archived: true };
}

/** Restorable rows of one server and kind, newest first: { ready, rows }. */
async function listArchive(kind, serverId) {
  const { data, error } = await supabase
    .from(ARCHIVE)
    .select(ARCHIVE_COLS)
    .eq("server_id", serverId)
    .eq("kind", kindOf(kind))
    .gt("purge_after", new Date().toISOString())
    .order("deleted_at", { ascending: false })
    .limit(100);
  if (error) {
    if (store.isMissingTable(error)) return { ready: false, rows: [] };
    throw error;
  }
  return { ready: true, rows: data || [] };
}

async function getArchived(kind, serverId, id) {
  if (!model.isUuid(id)) return { ready: true, row: null };
  const { data, error } = await supabase
    .from(ARCHIVE)
    .select(ARCHIVE_COLS)
    .eq("id", String(id).toLowerCase())
    .eq("server_id", serverId)
    .eq("kind", kindOf(kind))
    .maybeSingle();
  if (error) {
    if (store.isMissingTable(error)) return { ready: false, row: null };
    throw error;
  }
  return { ready: true, row: data || null };
}

/** Put an archived row back (same id). The caller checked slots and the name. */
async function restoreRow(kind, archived) {
  const k = kindOf(kind);
  const insert = {
    id: archived.id,
    server_id: archived.server_id,
    name: archived.name,
    storage_path: archived.storage_path,
    animated: Boolean(archived.animated),
    created_by: archived.created_by || null,
    created_at: archived.created_at || new Date().toISOString(),
    ...(k === "sticker" ? { description: archived.description || null } : {}),
  };
  const { data, error } = await supabase.from(store.TABLE[k]).insert(insert).select(store.COLS[k]).single();
  if (error) throw error;
  // Counter back (a schema without the column ignores this).
  if (Number(archived.use_count) > 0) {
    await supabase.from(store.TABLE[k]).update({ use_count: Number(archived.use_count) }).eq("id", archived.id).eq("server_id", archived.server_id).then(() => {}, () => {});
  }
  await supabase.from(ARCHIVE).delete().eq("id", archived.id).eq("server_id", archived.server_id);
  return data;
}

/** Remove expired archive rows and their images (one server, or every server). Never throws. */
const lastPurge = new Map();
async function purgeExpired({ serverId = null, limit = 100, force = false } = {}) {
  const key = serverId || "*";
  const now = Date.now();
  if (!force && now - (lastPurge.get(key) || 0) < 10 * 60 * 1000) return 0;
  lastPurge.set(key, now);
  if (lastPurge.size > 5000) lastPurge.delete(lastPurge.keys().next().value);
  try {
    let q = supabase.from(ARCHIVE).select("id, server_id, storage_path").lte("purge_after", new Date(now).toISOString()).limit(limit);
    if (serverId) q = q.eq("server_id", serverId);
    const { data, error } = await q;
    if (error || !data?.length) return 0;
    await store.removeObjects(data.map((r) => r.storage_path));
    await supabase.from(ARCHIVE).delete().in("id", data.map((r) => r.id));
    return data.length;
  } catch {
    return 0;
  }
}

function publicArchived(row, now = Date.now()) {
  if (!row) return null;
  return {
    id: row.id,
    serverId: row.server_id,
    kind: kindOf(row.kind),
    name: row.name,
    animated: Boolean(row.animated),
    url: store.publicUrl(row.storage_path),
    deletedAt: row.deleted_at || null,
    purgeAfter: row.purge_after || null,
    daysLeft: extras.daysLeft(row.purge_after, now),
  };
}

/* ---------------- favourites ---------------- */

/** { ready, items: [{ kind, id, serverId, createdAt }] } oldest first. */
async function listFavorites(userId) {
  const { data, error } = await supabase
    .from(FAVORITES)
    .select("kind, item_id, server_id, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: true })
    .limit(extras.FAVORITES_MAX);
  if (error) {
    if (store.isMissingTable(error)) return { ready: false, items: [] };
    throw error;
  }
  return { ready: true, items: (data || []).map((r) => ({ kind: kindOf(r.kind), id: String(r.item_id), serverId: String(r.server_id), createdAt: r.created_at })) };
}

/**
 * Pin / unpin. On: the item must exist and belong to a server the account is a member of
 * (404 otherwise); FAVORITES_MAX per account (409 favorites_full).
 */
async function setFavorite(userId, { kind, id }, on) {
  const k = kindOf(kind);
  if (!on) {
    const { error } = await supabase.from(FAVORITES).delete().eq("user_id", userId).eq("kind", k).eq("item_id", id);
    if (error) {
      if (store.isMissingTable(error)) return { ready: false };
      throw error;
    }
    return { ready: true, ok: true };
  }
  const { data: item, error: itemErr } = await supabase.from(store.TABLE[k]).select("id, server_id").eq("id", id).maybeSingle();
  if (itemErr) {
    if (store.isMissingTable(itemErr)) return { ready: false };
    throw itemErr;
  }
  if (!item) return { ready: true, notFound: true };
  const { data: mem, error: memErr } = await supabase.from("server_members").select("user_id").eq("server_id", item.server_id).eq("user_id", userId).maybeSingle();
  if (memErr) throw memErr;
  if (!mem) return { ready: true, notFound: true };
  const { count, error: cErr } = await supabase.from(FAVORITES).select("item_id", { count: "exact", head: true }).eq("user_id", userId);
  if (cErr) {
    if (store.isMissingTable(cErr)) return { ready: false };
    throw cErr;
  }
  if ((count || 0) >= extras.FAVORITES_MAX) return { ready: true, full: true };
  const { error } = await supabase.from(FAVORITES).upsert({ user_id: userId, kind: k, item_id: id, server_id: item.server_id }, { onConflict: "user_id,kind,item_id" });
  if (error) {
    if (store.isMissingTable(error)) return { ready: false };
    throw error;
  }
  return { ready: true, ok: true, serverId: String(item.server_id) };
}

/* ---------------- requests (#emoji-istekleri) ---------------- */

/** The request channel of a server ({ id, name } or null): a text channel named like REQUEST_CHANNEL_NAMES. */
async function findRequestChannel(serverId) {
  const { data, error } = await supabase.from("server_channels").select("id, name, type").eq("server_id", serverId).in("type", ["text", "announcement"]).limit(500);
  if (error) throw error;
  const hit = (data || []).find((c) => extras.isRequestChannelName(c.name));
  return hit ? { id: String(hit.id), name: hit.name } : null;
}

/**
 * Pending requests of one channel (scoped by server + channel):
 * { ready, items: [{ messageId, name, imageUrl, votes, author, createdAt }] }.
 */
async function listRequests(serverId, channelId, existingNames = new Set()) {
  const { data: msgs, error } = await supabase
    .from("server_messages")
    .select("id, sender_id, content, media_url, media_type, created_at")
    .eq("server_id", serverId)
    .eq("channel_id", channelId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  const candidates = (msgs || []).map((m) => ({ message: m, request: extras.parseRequest(m) })).filter((r) => r.request);
  if (!candidates.length) return { ready: true, items: [] };
  const ids = candidates.map((r) => r.message.id);
  const [{ data: reacts }, stateRes] = await Promise.all([
    supabase.from("reactions").select("message_id, user_id").eq("conversation_type", "server").eq("conversation_id", channelId).in("message_id", ids).limit(5000),
    supabase.from(REQUEST_STATE).select("message_id, state").eq("server_id", serverId).in("message_id", ids),
  ]);
  if (stateRes.error && store.isMissingTable(stateRes.error)) return { ready: false, items: [] };
  if (stateRes.error) throw stateRes.error;
  const byMsg = new Map();
  for (const r of reacts || []) {
    const k = String(r.message_id);
    if (!byMsg.has(k)) byMsg.set(k, []);
    byMsg.get(k).push(r);
  }
  const states = new Map((stateRes.data || []).map((s) => [String(s.message_id), s.state]));
  const rows = candidates.map((r) => ({
    ...r,
    votes: extras.voteCount(byMsg.get(String(r.message.id)), r.message.sender_id),
    state: states.get(String(r.message.id)) || null,
  }));
  const ranked = extras.rankRequests(rows, existingNames);
  const people = await store.usersById(ranked.map((r) => r.message.sender_id));
  const items = ranked.map((r) => {
    const u = people.get(String(r.message.sender_id));
    return {
      messageId: String(r.message.id),
      name: r.request.name,
      imageUrl: r.request.imageUrl,
      votes: r.votes,
      author: u ? { id: String(u.id), username: u.username, displayName: u.display_name || u.username } : null,
      createdAt: r.message.created_at,
    };
  });
  return { ready: true, items };
}

async function decideRequest(serverId, messageId, { state, kind = null, itemId = null, actorId = null }) {
  const { error } = await supabase.from(REQUEST_STATE).upsert(
    { server_id: serverId, message_id: messageId, state, item_kind: kind, item_id: itemId, decided_by: actorId, decided_at: new Date().toISOString() },
    { onConflict: "server_id,message_id" },
  );
  if (error) {
    if (store.isMissingTable(error)) return { ready: false };
    throw error;
  }
  return { ready: true };
}

async function requestStateReady() {
  const { error } = await supabase.from(REQUEST_STATE).select("message_id", { head: true, count: "exact" }).limit(1);
  return !(error && store.isMissingTable(error));
}

/* ---------------- create from a chat message ---------------- */

/**
 * One stored message of THIS server and channel with an image: { row, buffer } or a reason.
 * The caller has checked VIEW_CHANNEL + READ_MESSAGE_HISTORY on that channel.
 */
async function imageOfMessage(serverId, channelId, messageId) {
  if (!model.isUuid(messageId) || !model.isUuid(channelId)) return { reason: "not_found" };
  const { data: row, error } = await supabase
    .from("server_messages")
    .select("id, server_id, channel_id, sender_id, content, media_url, media_type")
    .eq("id", messageId)
    .eq("channel_id", channelId)
    .eq("server_id", serverId)
    .maybeSingle();
  if (error) throw error;
  if (!row) return { reason: "not_found" };
  if (!row.media_url || !["image", "gif"].includes(String(row.media_type || "").toLowerCase())) return { reason: "no_image" };
  const privateMedia = require("../privateMedia");
  const parsed = privateMedia.parseMediaUrl(row.media_url);
  if (!parsed || parsed.path.startsWith("quarantine/")) return { reason: "no_image" };
  const bucket = parsed.kind === "legacy" ? privateMedia.PUBLIC_BUCKET : privateMedia.PRIVATE_BUCKET;
  const { data: blob, error: dlErr } = await supabase.storage.from(bucket).download(parsed.path);
  if (dlErr || !blob) return { reason: "no_image" };
  return { row, buffer: Buffer.from(await blob.arrayBuffer()) };
}

module.exports = {
  ARCHIVE,
  FAVORITES,
  REQUEST_STATE,
  usageFor,
  bumpUsage,
  isPlus,
  memberServerIds,
  knownForMember,
  sanitizeForSender,
  expressionsOfMember,
  imageOf,
  archiveRow,
  listArchive,
  getArchived,
  restoreRow,
  purgeExpired,
  publicArchived,
  listFavorites,
  setFavorite,
  findRequestChannel,
  listRequests,
  decideRequest,
  requestStateReady,
  imageOfMessage,
};
