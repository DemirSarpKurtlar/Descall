"use strict";

/**
 * "İlk gün planı" persistence (supabase/migrations/20261204a_first_week_plan.sql). Every read
 * is tolerant: before the migration the team link, its opens and the evening plan answer
 * "not ready" and the plan still shows the friend / first message / voice steps.
 */

const fw = require("./firstWeek");
const { isMissing } = require("./store");

function db() {
  return require("../../db/supabase");
}

/** Accepted friends ({ id, since }) and pending requests either way of one account. */
async function friendRows(userId) {
  const uid = String(userId);
  const { data, error } = await db()
    .from("friendships")
    .select("user_id, friend_id, status, created_at")
    .or(`user_id.eq.${uid},friend_id.eq.${uid}`)
    .limit(500);
  if (error) return { friends: [], pending: new Set(), known: new Set() };
  const friends = new Map();
  const pending = new Set();
  for (const r of data || []) {
    const other = String(r.user_id) === uid ? String(r.friend_id) : String(r.user_id);
    if (!other || other === uid) continue;
    if (r.status === "accepted") {
      const prev = friends.get(other);
      if (!prev || Date.parse(r.created_at || 0) < Date.parse(prev.since || 0)) friends.set(other, { id: other, since: r.created_at || null });
    } else if (r.status !== "blocked") pending.add(other);
  }
  return { friends: [...friends.values()], pending, known: new Set([...friends.keys(), ...pending]) };
}

async function acceptedFriendIds(userId) {
  const uid = String(userId);
  const { data, error } = await db()
    .from("friendships")
    .select("user_id, friend_id")
    .or(`user_id.eq.${uid},friend_id.eq.${uid}`)
    .eq("status", "accepted")
    .limit(500);
  if (error) return new Set();
  return new Set((data || []).map((r) => (String(r.user_id) === uid ? String(r.friend_id) : String(r.user_id))).filter((id) => id !== uid));
}

const USER_COLS = [
  "id, username, display_name, avatar_url, is_banned, deleted_at, allow_friend_requests, profile_visible_to, profile_visibility, blocked_users, first_message_at, suspicious_signup, active_sessions, language",
  "id, username, display_name, avatar_url, is_banned, allow_friend_requests, blocked_users, first_message_at, suspicious_signup, active_sessions",
  "id, username, display_name, avatar_url",
];

/** Profile rows by id (columns degrade before older migrations). */
async function usersByIds(ids) {
  const list = [...new Set((ids || []).filter(Boolean).map(String))].slice(0, 80);
  const out = new Map();
  if (!list.length) return out;
  for (const cols of USER_COLS) {
    const { data, error } = await db().from("users").select(cols).in("id", list);
    if (!error) {
      for (const u of data || []) out.set(String(u.id), u);
      return out;
    }
    if (!isMissing(error)) return out;
  }
  return out;
}

/** Servers of some accounts: Map userId -> Set(serverId), only within `serverIds` when given. */
async function membershipsOf(userIds, serverIds = null) {
  const out = new Map();
  const ids = [...new Set((userIds || []).map(String))].slice(0, 80);
  if (!ids.length) return out;
  let q = db().from("server_members").select("server_id, user_id, temporary").in("user_id", ids).limit(2000);
  if (serverIds) {
    if (!serverIds.length) return out;
    q = q.in("server_id", serverIds.slice(0, 50));
  }
  const { data, error } = await q;
  if (error) return out;
  for (const r of data || []) {
    if (r.temporary) continue;
    const k = String(r.user_id);
    if (!out.has(k)) out.set(k, new Set());
    out.get(k).add(String(r.server_id));
  }
  return out;
}

/** Members of some servers (not `exclude`), for "people who share a server with the pair". */
async function membersOfServers(serverIds, { limit = 60 } = {}) {
  if (!serverIds.length) return [];
  const { data, error } = await db().from("server_members").select("server_id, user_id, temporary").in("server_id", serverIds.slice(0, 20)).limit(limit);
  if (error) return [];
  return (data || []).filter((r) => !r.temporary).map((r) => ({ serverId: String(r.server_id), userId: String(r.user_id) }));
}

async function serverNames(ids) {
  const out = new Map();
  if (!ids.length) return out;
  const { data } = await db().from("servers").select("id, name").in("id", ids.slice(0, 40));
  for (const s of data || []) out.set(String(s.id), s.name || "");
  return out;
}

/** A push subscription on any device (web push, iPhone, Android). */
async function hasPush(userId) {
  const reads = await Promise.all([
    db().from("device_push_tokens").select("user_id").eq("user_id", userId).limit(1),
    db().from("web_push_subscriptions").select("user_id").eq("user_id", userId).limit(1),
  ]).catch(() => []);
  return reads.some((r) => !r?.error && Array.isArray(r?.data) && r.data.length > 0);
}

// ---- team link --------------------------------------------------------------------------

/** { ready, row }: ready false before the migration. */
async function teamInviteOf(inviterId) {
  const { data, error } = await db().from("team_invites").select("*").eq("inviter_id", inviterId).maybeSingle();
  if (error) return { ready: !isMissing(error) ? true : false, row: null, error };
  return { ready: true, row: data || null };
}

async function teamInviteByCode(code) {
  const c = fw.cleanCode(code);
  if (!c) return { ready: true, row: null };
  const { data, error } = await db().from("team_invites").select("*").eq("code", c).maybeSingle();
  if (error) return { ready: !isMissing(error), row: null };
  return { ready: true, row: data || null };
}

/** The inviter's link, created on first use; the pair follows the current first-week friend. */
async function ensureTeamInvite(inviterId, pairId, rand = Math.random) {
  const cur = await teamInviteOf(inviterId);
  if (!cur.ready) return cur;
  if (cur.row) {
    if (pairId && String(cur.row.pair_id || "") !== String(pairId)) {
      await db().from("team_invites").update({ pair_id: pairId }).eq("code", cur.row.code);
      return { ready: true, row: { ...cur.row, pair_id: pairId } };
    }
    return cur;
  }
  for (let i = 0; i < 6; i += 1) {
    const row = { code: fw.makeCode(rand, i < 4 ? 4 : 5), inviter_id: inviterId, pair_id: pairId || null, created_at: new Date().toISOString(), opens: 0, joined_count: 0 };
    const { error } = await db().from("team_invites").insert(row);
    if (!error) return { ready: true, row };
    if (isMissing(error)) return { ready: false, row: null };
    // 23505: a taken code (try another) or a second tab created the row first.
    const again = await teamInviteOf(inviterId);
    if (again.row) return again;
  }
  return { ready: true, row: null };
}

/** Count an anonymous open once per visitor per day. Returns true when it was new. */
async function recordOpen(code, visitorHash, day) {
  const { error } = await db().from("team_invite_opens").insert({ code, visitor_hash: visitorHash, day });
  if (error) return false;
  const { data } = await db().from("team_invites").select("opens").eq("code", code).maybeSingle();
  await db()
    .from("team_invites")
    .update({ opens: (Number(data?.opens) || 0) + 1, last_open_at: new Date().toISOString() })
    .eq("code", code);
  return true;
}

async function markSignupStarted(code) {
  await db().from("team_invites").update({ signup_started_at: new Date().toISOString() }).eq("code", code);
}

async function teamJoinOf(inviteeId) {
  const { data, error } = await db().from("team_invite_joins").select("*").eq("invitee_id", inviteeId).maybeSingle();
  if (error) return null;
  return data || null;
}

/** Record a join (once per account). false when the account already joined one. */
async function recordJoin({ inviteeId, code, inviterId, pairId, pairLinked }) {
  const { error } = await db()
    .from("team_invite_joins")
    .insert({ invitee_id: inviteeId, code, inviter_id: inviterId, pair_id: pairId || null, pair_linked: pairLinked, joined_at: new Date().toISOString() });
  if (error) return false;
  const { data } = await db().from("team_invites").select("joined_count").eq("code", code).maybeSingle();
  await db()
    .from("team_invites")
    .update({ joined_count: (Number(data?.joined_count) || 0) + 1, last_join_at: new Date().toISOString() })
    .eq("code", code);
  return true;
}

// ---- evening plan -----------------------------------------------------------------------

async function planOf(pairKey) {
  const { data, error } = await db().from("onboarding_voice_plans").select("*").eq("pair_key", pairKey).maybeSingle();
  if (error) return { ready: !isMissing(error), row: null };
  return { ready: true, row: data || null };
}

async function savePlan(row) {
  const { error } = await db().from("onboarding_voice_plans").upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: "pair_key" });
  if (error) return { ok: false, ready: !isMissing(error) };
  return { ok: true, ready: true };
}

async function patchPlan(pairKey, patch) {
  const { error } = await db().from("onboarding_voice_plans").update({ ...patch, updated_at: new Date().toISOString() }).eq("pair_key", pairKey);
  return !error;
}

/** Plans whose reminder is due around `now` (not sent, not cancelled). */
async function duePlans(now = Date.now()) {
  const from = new Date(now - 10 * 60_000).toISOString();
  const to = new Date(now + fw.REMIND_BEFORE_MS).toISOString();
  const { data, error } = await db()
    .from("onboarding_voice_plans")
    .select("*")
    .is("reminded_at", null)
    .is("cancelled_at", null)
    .gte("starts_at", from)
    .lte("starts_at", to)
    .limit(200);
  if (error) return [];
  return data || [];
}

/** Claim a reminder (only one node / tick sends it). */
async function claimReminder(pairKey) {
  const { data, error } = await db()
    .from("onboarding_voice_plans")
    .update({ reminded_at: new Date().toISOString() })
    .eq("pair_key", pairKey)
    .is("reminded_at", null)
    .select("pair_key");
  if (error) return false;
  return Array.isArray(data) ? data.length > 0 : Boolean(data);
}

module.exports = {
  friendRows,
  acceptedFriendIds,
  usersByIds,
  membershipsOf,
  membersOfServers,
  serverNames,
  hasPush,
  teamInviteOf,
  teamInviteByCode,
  ensureTeamInvite,
  recordOpen,
  markSignupStarted,
  teamJoinOf,
  recordJoin,
  planOf,
  savePlan,
  patchPlan,
  duePlans,
  claimReminder,
};
