"use strict";

/**
 * Group-call signaling is members-only. SDP and ICE are relayed only when
 * both users are already in the live call. `assertGroupMember` (ring, accept,
 * join, decline: anything that creates a seat) fails closed on a database error.
 *
 * Offer / answer / ICE relays do not await a lookup (Dec 2026): a seat is only
 * taken after `assertGroupMember` passed, and removal from the group drops the
 * seat (routes/groups.js detachFromGroupLive), so the seat is the membership
 * proof. While the database was overloaded (breaker open, 4-5 Dec) every relay
 * lookup failed closed and the offer, the answer and the candidates of seated
 * people were dropped: "answer-timeout" / "no-remote-cands". The relays still
 * refuse a sender the last lookup found NOT to be a member
 * (`knownNonGroupMember`) and refresh that answer in the background.
 */

const CACHE_MS = 30_000;
const cache = new Map();
/** One lookup per (group, user) at a time: a burst of ICE no longer fires a query each. */
const inflight = new Map();

function cacheKey(groupId, userId) {
  return `${groupId}::${userId}`;
}

async function assertGroupMember(supabase, groupId, userId) {
  if (!groupId || !userId || !supabase) return false;
  const key = cacheKey(groupId, userId);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.ok;
  if (inflight.has(key)) return inflight.get(key);
  const p = lookupGroupMember(supabase, groupId, userId, key);
  inflight.set(key, p);
  try {
    return await p;
  } finally {
    inflight.delete(key);
  }
}

async function lookupGroupMember(supabase, groupId, userId, key) {
  try {
    const { data, error } = await supabase
      .from("group_members")
      .select("user_id")
      .eq("group_id", groupId)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) {
      console.warn("[GroupCall] membership check failed:", error.message || error);
      return false;
    }
    const ok = Boolean(data);
    cache.set(key, { ok, at: Date.now() });
    return ok;
  } catch (err) {
    console.warn("[GroupCall] membership check failed:", err?.message || err);
    return false;
  }
}

/**
 * Sync: did the last lookup (within CACHE_MS) say this user is not a member?
 * Unknown or failed lookups are not a "no" (the seat decides then).
 */
function knownNonGroupMember(groupId, userId) {
  const hit = cache.get(cacheKey(groupId, userId));
  return Boolean(hit && Date.now() - hit.at < CACHE_MS && hit.ok === false);
}

/** Refresh the cached answer without waiting for it (never throws). */
function refreshGroupMember(supabase, groupId, userId) {
  try {
    Promise.resolve(assertGroupMember(supabase, groupId, userId)).catch(() => {});
  } catch {
    /* ignore */
  }
}

/** The user left / was removed: refuse their signals until a lookup says otherwise. */
function markNotGroupMember(groupId, userId) {
  if (!groupId || !userId) return;
  cache.set(cacheKey(groupId, userId), { ok: false, at: Date.now() });
}

function bothInGroupCall(activeGroupCalls, groupId, userA, userB) {
  if (!groupId || !userA || !userB || userA === userB) return false;
  const call = activeGroupCalls?.get?.(groupId);
  if (!call?.participants) return false;
  return call.participants.has(userA) && call.participants.has(userB);
}

function resetGroupMemberCache() {
  cache.clear();
  inflight.clear();
}

module.exports = {
  assertGroupMember,
  bothInGroupCall,
  knownNonGroupMember,
  markNotGroupMember,
  refreshGroupMember,
  resetGroupMemberCache,
};
