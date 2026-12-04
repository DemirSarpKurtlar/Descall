"use strict";

/**
 * The first-week part of GET /api/onboarding/state: pair, team, team link, tanıdıklar,
 * evening plan and the facts of the "team" and "reach" steps. The database reads are made once
 * per account per BLOCK_TTL_MS (the dashboard polls every minute, DB incident 29 Nov 2026) and
 * forgotten on the account's own writes (link, plan, group, attach); presence stays live.
 * An account without any friend is read again on every poll: that is the step it is on.
 */

const fw = require("./firstWeek");
const fws = require("./firstWeekStore");
const { createCachedLoader } = require("../dbLoad/cachedLoader");

const BLOCK_TTL_MS = 45_000;

function brief(u) {
  if (!u) return null;
  return { id: String(u.id), username: u.username || null, displayName: u.display_name || null, avatarUrl: u.avatar_url || null };
}

function db() {
  return require("../../db/supabase");
}

/** When the pair last wrote to me (the "cevap geldi" line), null when never. */
async function pairReplyAt(meId, pairId) {
  try {
    const { data } = await db()
      .from("dm_messages")
      .select("created_at")
      .eq("from_user_id", pairId)
      .eq("to_user_id", meId)
      .order("created_at", { ascending: false })
      .limit(1);
    return data?.[0]?.created_at || null;
  } catch {
    return null;
  }
}

function visibilityOf(u) {
  const v = u?.profile_visibility;
  return v && typeof v === "object" ? v : {};
}

async function loadStatic(userId, ctx) {
  const { account, row, memberships = [], communityId = null } = ctx;
  const me = String(userId);
  const { friends, pending } = await fws.friendRows(me);
  const inviterId = account?.referred_by ? String(account.referred_by) : null;
  const pairId = fw.pickPair(friends, { inviterId });
  const out = {
    friends,
    pairId,
    team: [me],
    people: {},
    thirdRewardable: false,
    onlyAutoFriends: false,
    teamLink: null,
    teamReady: true,
    tanidiklar: [],
    plan: null,
    planReady: true,
    reach: false,
    pairReplyAt: null,
    at: Date.now(),
  };
  if (!friends.length) {
    out.reach = await reachOf(me, account);
    const link = await fws.teamInviteOf(me).catch(() => ({ ready: false }));
    out.teamReady = Boolean(link.ready);
    return out;
  }

  // Auto friendships (the invite's own, the pair a team link added) pay the friend step only
  // after a real message (lib/referrals/autoFriend.js rule).
  const auto = new Set();
  if (inviterId) auto.add(inviterId);
  const allAuto = () => friends.every((f) => auto.has(String(f.id)));
  // Only read what can still change the answer (and nothing after the first message).
  if (!row?.first_hello_at && !allAuto()) {
    const join = await fws.teamJoinOf(me).catch(() => null);
    if (join?.pair_id) auto.add(String(join.pair_id));
    if (join?.inviter_id) auto.add(String(join.inviter_id));
    if (!allAuto()) for (const id of await require("../referrals/autoFriend").inviteAutoFriendIds(me)) auto.add(String(id));
  }
  out.onlyAutoFriends = allAuto();

  const pairFriendIds = pairId ? await fws.acceptedFriendIds(pairId) : new Set();
  out.team = fw.teamOf({ meId: me, pairId, myFriends: friends, pairFriendIds });

  // Tanıdıklar: friends of the pair, and people in a server I share with the pair.
  const myServers = memberships.map((m) => m.serverId).filter((id) => id !== String(communityId || ""));
  const pairServers = pairId ? (await fws.membershipsOf([pairId], myServers)).get(pairId) || new Set() : new Set();
  const shared = [...pairServers];
  const sharedMembers = shared.length ? await fws.membersOfServers(shared, { limit: 80 }) : [];
  const known = new Set([me, ...friends.map((f) => String(f.id)), ...pending]);
  const viaPairIds = [...pairFriendIds].filter((id) => !known.has(id));
  const viaServer = new Map(); // userId -> serverId of the first shared server
  for (const m of sharedMembers) if (!known.has(m.userId) && !viaServer.has(m.userId)) viaServer.set(m.userId, m.serverId);
  const candidateIds = [...new Set([...viaPairIds.slice(0, 30), ...[...viaServer.keys()].slice(0, 30)])];
  const mutual = candidateIds.length ? await fws.membershipsOf(candidateIds, myServers) : new Map();

  const peopleIds = [...new Set([me, ...out.team, ...candidateIds])];
  const users = await fws.usersByIds(peopleIds);
  const mine = users.get(me) || {};
  const myBlocked = new Set(Array.isArray(mine.blocked_users) ? mine.blocked_users.map(String) : []);
  const blocked = [...users.values()]
    .filter((u) => myBlocked.has(String(u.id)) || (Array.isArray(u.blocked_users) && u.blocked_users.map(String).includes(me)))
    .map((u) => String(u.id));

  const ranked = fw.rankTanidiklar(
    candidateIds.map((id) => ({ id, viaPair: pairFriendIds.has(id), mutualServers: mutual.get(id)?.size || 0, serverId: viaServer.get(id) || [...(mutual.get(id) || [])][0] || null })),
    { exclude: [...known], blocked, users }
  );
  const nameIds = [...new Set(ranked.map((r) => r.serverId).filter(Boolean))];
  const names = nameIds.length ? await fws.serverNames(nameIds) : new Map();
  out.tanidiklar = ranked.map((r) => {
    const u = users.get(r.id);
    // The server is one I am in too; it is left out when the person hid shared servers.
    const showServer = visibilityOf(u).sharedServers !== false;
    return {
      ...brief(u),
      viaPair: Boolean(r.viaPair),
      mutualServers: showServer ? r.mutualServers : 0,
      server: showServer && r.serverId && !r.viaPair ? names.get(r.serverId) || null : null,
    };
  });

  for (const id of out.team) if (users.get(id)) out.people[id] = brief(users.get(id));
  const thirds = out.team.slice(2).map((id) => users.get(id)).filter(Boolean);
  const pair = pairId ? users.get(pairId) : null;
  out.thirdRewardable = thirds.some((t) => fw.teamRewardable(t, { me: mine, pair }));

  // Team link (created once; the pair follows the current first-week friend).
  const link = await fws.ensureTeamInvite(me, pairId).catch(() => ({ ready: false, row: null }));
  out.teamReady = Boolean(link.ready);
  if (link.row) {
    out.teamLink = {
      code: link.row.code,
      slug: fw.slugFor(account?.username, link.row.code),
      url: fw.teamUrl(account?.username, link.row.code),
      opens: Number(link.row.opens) || 0,
      startedAt: link.row.signup_started_at || null,
      lastJoinAt: link.row.last_join_at || null,
      joined: Number(link.row.joined_count) || 0,
    };
  }

  if (pairId) {
    const plan = await fws.planOf(fw.pairKey(me, pairId)).catch(() => ({ ready: false, row: null }));
    out.planReady = Boolean(plan.ready);
    out.plan = plan.row && fw.planLive(plan.row) ? plan.row : null;
    if (row?.first_hello_at) out.pairReplyAt = await pairReplyAt(me, pairId);
  }
  out.reach = await reachOf(me, account);
  return out;
}

async function reachOf(userId, account) {
  if (fw.reachDone({ sessions: account?.active_sessions || [] })) return true;
  return fws.hasPush(userId).catch(() => false);
}

const cache = createCachedLoader({
  name: "onboarding-first-week",
  ttlMs: BLOCK_TTL_MS,
  max: 5000,
  load: (userId, ctx) => loadStatic(userId, ctx),
});

/** The static block for an account (cached, re-read while the account has no friend). */
async function staticBlock(userId, ctx) {
  const key = String(userId);
  let v = await cache.get(key, ctx);
  if (!v.friends.length && Date.now() - v.at > 2000) {
    cache.invalidate(key);
    v = await cache.get(key, ctx);
  }
  return v;
}

function forget(userId) {
  try {
    cache.invalidate(String(userId));
  } catch {
    /* ignore */
  }
}

/** The client view: live presence on top of the cached block. */
function view(block, { userId, presenceOf = () => false, onStartOf = () => false, groupId = null, now = Date.now() }) {
  const me = String(userId);
  const pair = block.pairId ? block.people[block.pairId] || { id: block.pairId } : null;
  const plan = block.plan;
  let voicePlan = null;
  if (plan) {
    const mineIsA = String(plan.user_a) === me;
    const startsAt = plan.starts_at;
    voicePlan = {
      hour: Number(plan.hour) || new Date(Date.parse(startsAt) + 3 * 3600_000).getUTCHours(),
      startsAt,
      tomorrow: require("./model").localDay(Date.parse(startsAt)) !== require("./model").localDay(now),
      remind: mineIsA ? plan.remind_a !== false : plan.remind_b !== false,
      byMe: String(plan.created_by || "") === me,
      reminded: Boolean(plan.reminded_at),
    };
  }
  const link = block.teamLink ? { ...block.teamLink, ...fw.linkLive({ opens: block.teamLink.opens, startedAt: block.teamLink.startedAt, lastJoinAt: block.teamLink.lastJoinAt, now }) } : null;
  if (link) {
    delete link.startedAt;
    delete link.lastJoinAt;
  }
  return {
    ready: Boolean(block.teamReady && block.planReady),
    pair: pair ? { ...pair, online: presenceOf(pair.id), onStart: presenceOf(pair.id) && onStartOf(pair.id), replyAt: block.pairReplyAt } : null,
    team: block.team.map((id) => block.people[id] || { id }),
    teamLink: link,
    tanidiklar: block.tanidiklar.map((t) => ({ ...t, online: presenceOf(t.id) })),
    voicePlan,
    groupId: groupId || null,
    reachDone: Boolean(block.reach),
  };
}

module.exports = { staticBlock, forget, view, BLOCK_TTL_MS, __cache: cache };
