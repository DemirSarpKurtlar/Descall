"use strict";

/**
 * "Başla panosu" (growth phase 2, draft 2A): the first five days of an account.
 *
 *   GET  /api/onboarding/state                   dashboard: live counts, interests, three
 *                                                live suggestions, community + Rehber,
 *                                                inviter's corner, checklist, rewards
 *   PUT  /api/onboarding/interests               { interests: [] }
 *   GET  /api/onboarding/servers/:id/preview     channel preview before joining (?channel=)
 *   GET  /api/onboarding/track                   ?serverId&channelId&messageId: replies,
 *                                                reactions after "Katıl ve gönder"
 *   POST /api/onboarding/event                   { event, props } funnel events
 *   POST /api/onboarding/hide                    { hidden } "Panoyu gizle" / reopen
 *   POST /api/onboarding/undo                    { messageId } forget a pending first message
 *   /api/onboarding/personalize/*                "Deneyimini kişiselleştir" (routes/interestServers.js)
 *
 * Privacy: the preview is read-only and leaves no trace (no presence, no typing, no read
 * marks), only for servers that opted into in-app discovery or the official community
 * server, only channels @everyone can see. Voice rooms show who is in them, like the server
 * itself does for its members.
 */

const express = require("express");
const { apiError } = require("../lib/apiError");
const supabase = require("../db/supabase");
const { requireAuth } = require("../middleware/auth");
const model = require("../lib/onboarding/model");
const store = require("../lib/onboarding/store");
const live = require("../lib/onboarding/live");
const rewards = require("../lib/onboarding/rewards");
const firstHello = require("../lib/onboarding/firstHello");
const fw = require("../lib/onboarding/firstWeek");
const firstWeekBlock = require("../lib/onboarding/firstWeekBlock");

const EMPTY_BLOCK = Object.freeze({
  friends: [],
  pairId: null,
  team: [],
  people: {},
  thirdRewardable: false,
  onlyAutoFriends: false,
  teamLink: null,
  teamReady: false,
  tanidiklar: [],
  plan: null,
  planReady: false,
  reach: false,
  pairReplyAt: null,
});

/** When each account's Başla page last polled (the pair's "Şu an Başla sayfasında" line). */
const statePolls = new Map(); // userId -> ms
function noteStatePoll(userId) {
  statePolls.delete(String(userId));
  statePolls.set(String(userId), Date.now());
  if (statePolls.size > 50_000) statePolls.delete(statePolls.keys().next().value);
}
function onStartOf(userId) {
  const at = statePolls.get(String(userId));
  return Boolean(at && Date.now() - at < fw.ON_START_MS);
}

const router = express.Router();
// "Deneyimini kişiselleştir": official interest servers after sign-up (routes/interestServers.js).
router.use("/personalize", require("./interestServers"));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---- per-user rate limit (requests per minute)
const hits = new Map();
function limited(userId, max = 120) {
  const now = Date.now();
  const list = (hits.get(userId) || []).filter((t) => now - t < 60_000);
  if (list.length >= max) {
    hits.set(userId, list);
    return true;
  }
  list.push(now);
  hits.set(userId, list);
  if (hits.size > 20000) hits.delete(hits.keys().next().value);
  return false;
}

function io(req) {
  return req.app?.get?.("io") || null;
}

function presenceOf(userId) {
  try {
    const { presence } = require("../runtime/sharedState");
    const { getPresenceEntry, isVisibleStatus } = require("../lib/presenceRoster");
    const e = getPresenceEntry(presence, userId);
    return Boolean(e && isVisibleStatus(e.status));
  } catch {
    return false;
  }
}

function brief(u) {
  if (!u) return null;
  return { id: String(u.id), username: u.username || null, displayName: u.display_name || null, avatarUrl: u.avatar_url || null };
}

function analytics(userId, event, props) {
  try {
    void require("../lib/userAnalyticsStore").recordAnalyticsEvent({ userId, event, props });
  } catch {
    /* best effort */
  }
}

// ---- inviter's corner -------------------------------------------------------------------

async function friendStates(userId, ids) {
  const out = new Map();
  if (!ids.length) return out;
  const { data } = await supabase
    .from("friendships")
    .select("user_id, friend_id, status")
    .or(`user_id.eq.${userId},friend_id.eq.${userId}`);
  for (const r of data || []) {
    const other = String(r.user_id) === String(userId) ? String(r.friend_id) : String(r.user_id);
    if (!ids.includes(other)) continue;
    const state = r.status === "accepted" ? "friend" : String(r.user_id) === String(userId) ? "requested" : "incoming";
    if (out.get(other) !== "friend") out.set(other, state);
  }
  return out;
}

async function inviteServer(code) {
  const raw = String(code || "");
  const i = raw.indexOf(":");
  if (i <= 0) return null;
  const kind = raw.slice(0, i);
  const value = raw.slice(i + 1);
  try {
    if (kind === "server") {
      const { data } = await supabase.from("server_invites").select("server_id").eq("code", value).maybeSingle();
      if (!data?.server_id) return null;
      const { data: s } = await supabase.from("servers").select("id, name, icon_url").eq("id", data.server_id).maybeSingle();
      return s ? { id: String(s.id), name: s.name, iconUrl: s.icon_url || null } : null;
    }
    if (kind === "vanity") {
      const { data: s } = await supabase.from("servers").select("id, name, icon_url").eq("vanity_slug", value).maybeSingle();
      return s ? { id: String(s.id), name: s.name, iconUrl: s.icon_url || null } : null;
    }
  } catch {
    /* ignore */
  }
  return null;
}

async function inviterCorner(account) {
  const inviterId = account?.referred_by ? String(account.referred_by) : null;
  const viaCode = account?.joined_via_invite_code || null;
  if (!inviterId && !viaCode) return { inviter: null, sameInvite: [] };
  const base = await cornerCache.get(`${account.id}:${inviterId || ""}:${viaCode || ""}`, account);
  const inviter = base.inviter ? { ...base.inviter } : null;
  const peers = base.peers;
  const server = base.server;
  const ids = [...(inviter ? [inviter.id] : []), ...peers.map((p) => p.id)];
  const states = await friendStates(account.id, ids).catch(() => new Map());
  if (inviter) {
    inviter.online = presenceOf(inviter.id);
    inviter.friend = states.get(inviter.id) || null;
    inviter.server = server;
  }
  return {
    inviter,
    viaServer: server,
    sameInvite: peers.slice(0, 3).map((p) => ({ ...p, friend: states.get(p.id) || null, online: presenceOf(p.id) })),
    sameInviteCount: peers.length,
  };
}

async function inviterCornerStatic(account) {
  const inviterId = account?.referred_by ? String(account.referred_by) : null;
  const viaCode = account?.joined_via_invite_code || null;
  let inviter = null;
  if (inviterId) {
    const { data } = await supabase.from("users").select("id, username, display_name, avatar_url, is_banned, deleted_at").eq("id", inviterId).maybeSingle();
    if (data && !data.is_banned && !data.deleted_at) inviter = brief(data);
  }
  // Others who came with the same invite in the last two weeks (not me).
  let peers = [];
  try {
    const since = new Date(Date.now() - 14 * model.DAY_MS).toISOString();
    let q = supabase.from("users").select("id, username, display_name, avatar_url, created_at").neq("id", account.id).gte("created_at", since).limit(6);
    if (inviterId) q = q.eq("referred_by", inviterId);
    else q = q.eq("joined_via_invite_code", viaCode);
    const { data } = await q;
    peers = (data || []).map(brief).filter(Boolean);
  } catch {
    peers = [];
  }
  const server = await inviteServer(viaCode);
  return { inviter, peers, server };
}

// ---- community + Rehber -----------------------------------------------------------------

const REHBER = {
  id: "descall-rehber",
  username: "Rehber",
  displayName: "Rehber",
  display_name: "Rehber",
  avatar_url: "/brand/descall-logo.png",
  avatarUrl: "/brand/descall-logo.png",
  isBot: true,
};

/** Public text channels of a server with "can @everyone write here" (display order). */
async function publicTextChannels(serverId) {
  const pp = require("../lib/serverPublicPage");
  const { Permissions, hasPermission, computeMemberBaseBits, computeChannelOverwriteBits } = require("../lib/serverPermissions");
  const [{ data: channels }, { data: roles }] = await Promise.all([
    supabase.from("server_channels").select("id, name, type, parent_id, position, nsfw").eq("server_id", serverId),
    supabase.from("server_roles").select("id, permissions, position, is_everyone").eq("server_id", serverId),
  ]);
  const ids = (channels || []).map((c) => c.id);
  let overrides = [];
  if (ids.length) {
    const { data } = await supabase
      .from("server_channel_overrides")
      .select("channel_id, target_type, target_id, allow_permissions, deny_permissions")
      .in("channel_id", ids.slice(0, 200));
    overrides = data || [];
  }
  const vis = pp.publicChannels({ channels: channels || [], roles: roles || [], overrides, voiceCounts: null });
  const base = computeMemberBaseBits(roles || [], []);
  const byId = new Map((channels || []).map((c) => [String(c.id), c]));
  const canSend = (id) => {
    const ch = byId.get(String(id));
    const bits = computeChannelOverwriteBits({ baseBits: base, roles: roles || [], assigned: [], overrides, channelId: id, parentId: ch?.parent_id || null, userId: "__public__" });
    return hasPermission(bits, Permissions.SEND_MESSAGES);
  };
  return {
    text: vis.text.map((c) => ({ id: c.id, name: c.name, canSend: canSend(c.id), type: byId.get(String(c.id))?.type || "text" })),
    voice: vis.voice,
  };
}

async function greetFromRehber(req, { userId, account, serverId }) {
  const ioRef = io(req);
  if (!ioRef || model.isQuietHour()) return false;
  const { data: server } = await supabase.from("servers").select("id, name, welcome_channel_id").eq("id", serverId).maybeSingle();
  if (!server) return false;
  const ch = await publicTextChannels(serverId).catch(() => ({ text: [] }));
  const intro = model.pickIntroChannel(ch.text, { welcomeChannelId: server.welcome_channel_id });
  if (!intro) return false;
  const won = await store.patchRow(userId, { rehber_greeted_at: new Date().toISOString() }, { onlyIfNull: "rehber_greeted_at" });
  if (!won) return false;
  const name = account.display_name || account.username || "";
  const now = new Date().toISOString();
  const { put } = require("../lib/botText");
  const message = {
    id: `rehber-${Date.now()}-${userId}`,
    server_id: server.id,
    channel_id: intro.id,
    sender_id: REHBER.id,
    sender: { ...REHBER },
    type: "system",
    isBot: true,
    isAppMessage: true,
    created_at: now,
    timestamp: now,
  };
  // English fallback for old clients, the reader's language through bot.onb.* keys.
  put(message, "content", "bot.onb.rehberWelcome", { name, user: require("../lib/mentionText").mentionText(account), channel: intro.name });
  message.text = message.content;
  const payload = { serverId: server.id, channelId: intro.id, message };
  ioRef.to(`server-channel:${intro.id}`).emit("server:channel:message", payload);
  ioRef.to(`user:${userId}`).emit("server:channel:message", payload);
  return true;
}

const introCache = new Map();
/** The community's introductions channel ({ id, name }), cached for five minutes. */
async function communityIntro(serverId) {
  const hit = introCache.get(serverId);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.value;
  let value = null;
  try {
    const { data: server } = await supabase.from("servers").select("welcome_channel_id").eq("id", serverId).maybeSingle();
    const ch = await publicTextChannels(serverId);
    const intro = model.pickIntroChannel(ch.text, { welcomeChannelId: server?.welcome_channel_id });
    value = intro ? { id: intro.id, name: intro.name } : null;
  } catch {
    value = null;
  }
  introCache.set(serverId, { at: Date.now(), value });
  return value;
}

// DB incident 29 Nov 2026: the dashboard of every new account polls /state every minute.
// Values that are the same for everybody (or change slowly) are read once a minute, not once
// per poll per person.
const { createCachedLoader } = require("../lib/dbLoad/cachedLoader");
const SHARED_TTL_MS = 60_000;

const joinedTodayCache = createCachedLoader({
  name: "onboarding-joined-today",
  ttlMs: SHARED_TTL_MS,
  max: 4,
  load: async (day) => {
    const start = `${day}T00:00:00+03:00`;
    const { count, error } = await supabase.from("users").select("id", { count: "exact", head: true }).gte("created_at", new Date(start).toISOString());
    if (error) throw error;
    return Number(count) || 0;
  },
});

async function joinedToday() {
  try {
    return await joinedTodayCache.get(model.localDay(Date.now()));
  } catch {
    return 0;
  }
}

/** { id, name, icon_url } per server id, one batched read for the ids not seen this minute. */
const serverBriefCache = new Map(); // id -> { at, row }
async function serverBriefs(ids) {
  const now = Date.now();
  const out = new Map();
  const missing = [];
  for (const id of ids) {
    const hit = serverBriefCache.get(String(id));
    if (hit && now - hit.at < SHARED_TTL_MS) {
      if (hit.row) out.set(String(id), hit.row);
    } else missing.push(id);
  }
  if (missing.length) {
    const { data, error } = await supabase.from("servers").select("id, name, icon_url").in("id", missing);
    if (!error) {
      const got = new Map((data || []).map((s) => [String(s.id), s]));
      for (const id of missing) {
        const row = got.get(String(id)) || null;
        serverBriefCache.set(String(id), { at: now, row });
        if (row) out.set(String(id), row);
      }
      while (serverBriefCache.size > 5000) serverBriefCache.delete(serverBriefCache.keys().next().value);
    }
  }
  return out;
}

/** The inviter's corner without the friend states (those stay live): a minute per account. */
const cornerCache = createCachedLoader({
  name: "onboarding-corner",
  ttlMs: SHARED_TTL_MS,
  max: 5000,
  load: (_userId, account) => inviterCornerStatic(account),
});

/** The dashboard of one account is built once at a time (the 60 s poll, visibilitychange
 *  and a second tab land together; they also raced to claim the same reward). */
const stateInflight = new Map(); // key -> Promise<{ status, body }>

/** A finished build answers repeat polls of the same row generation for STATE_REUSE_MS
 *  (DB incident 4-5 Dec 2026: clients up to 4.2.9 re-fetched /state on every App render,
 *  ~19 builds a minute per new account). Rewards, team and plan events bump the generation,
 *  so they always get a fresh build. Off under NODE_ENV=test. */
const STATE_REUSE_MS = Number(process.env.ONBOARDING_STATE_REUSE_MS || 0) || 20_000;
const stateReuseOn = process.env.NODE_ENV !== "test" || Boolean(process.env.ONBOARDING_STATE_REUSE_MS);
const stateRecent = new Map(); // userId -> { key, at, body }

/** Accounts past their five days stay past them: no reads for their (rare) polls. */
const pastWindow = new Map(); // userId -> created
function rememberPastWindow(userId, created) {
  pastWindow.set(userId, created);
  if (pastWindow.size > 50_000) pastWindow.delete(pastWindow.keys().next().value);
}

// ---- state ------------------------------------------------------------------------------

router.get("/state", requireAuth, async (req, res) => {
  const userId = String(req.user.id);
  if (limited(userId)) return res.status(429).json(apiError("Too many requests."));
  res.set("Cache-Control", "no-store");
  try {
    live.setIo(io(req));
    const known = pastWindow.get(userId);
    if (known) {
      const settings = await store.getSettings();
      return res.json({ active: false, inWindow: false, day: model.dayOfAccount(known), windowDays: model.WINDOW_DAYS, enabled: settings.enabled });
    }
    // A write to the row (interests, hide, undo, ...) starts a new build: never a stale shared one.
    const key = `${userId}:${store.rowGen(userId)}`;
    if (stateReuseOn) {
      const recent = stateRecent.get(userId);
      if (recent && recent.key === key && Date.now() - recent.at < STATE_REUSE_MS) {
        return res.status(200).json(recent.body);
      }
    }
    let pending = stateInflight.get(key);
    const joined = Boolean(pending);
    if (!pending) {
      pending = buildState(req, userId).finally(() => {
        if (stateInflight.get(key) === pending) stateInflight.delete(key);
      });
      stateInflight.set(key, pending);
    }
    const out = await pending;
    if (stateReuseOn && !joined && out.status === 200 && out.body && typeof out.body === "object") {
      stateRecent.delete(userId);
      stateRecent.set(userId, { key, at: Date.now(), body: { ...out.body, newlyPaid: [] } });
      if (stateRecent.size > 20_000) stateRecent.delete(stateRecent.keys().next().value);
    }
    // A reward toast belongs to one answer, not to every request that waited on it.
    if (joined && out.status === 200 && Array.isArray(out.body?.newlyPaid) && out.body.newlyPaid.length) {
      return res.status(200).json({ ...out.body, newlyPaid: [] });
    }
    return res.status(out.status).json(out.body);
  } catch (err) {
    console.error("[onboarding] state failed:", err?.message || err);
    return res.status(500).json(apiError("Could not load the start dashboard."));
  }
});

async function buildState(req, userId) {
  {
    const [account, settings] = await Promise.all([store.accountFacts(userId), store.getSettings()]);
    if (!account) return { status: 404, body: apiError("Account not found.") };
    const created = account.signup_at || account.created_at;
    const day = model.dayOfAccount(created);
    const inWin = model.inWindow(created);
    if (!inWin && created && Date.parse(created) < Date.now()) rememberPastWindow(userId, created);
    if (!settings.enabled || !inWin) {
      return { status: 200, body: { active: false, inWindow: inWin, day, windowDays: model.WINDOW_DAYS, enabled: settings.enabled } };
    }

    let row = await store.getRow(userId);
    // Only re-read the row below when this build changed it.
    let touched = false;
    if (row && !row.opened_at) {
      await store.patchRow(userId, { opened_at: new Date().toISOString() }, { onlyIfNull: "opened_at" });
      touched = true;
      analytics(userId, "onboarding_opened", {});
    }
    if (row && (await firstHello.finalizeIfDue({ io: io(req), userId, row }))) touched = true;

    // Official community server: join once, never again after the user left it. A suspicious
    // sign-up (second account from the same browser) joins too (owner, Dec 2026: most of them
    // were real people left out of the community); the flag still blocks every reward.
    const communityId = settings.communityServerId;
    let memberships = await store.serverIdsOf(userId);
    let communityJoinedNow = false;
    if (row && communityId && settings.autoJoin && !row.community_joined_at && !row.community_left_at) {
      const already = memberships.some((m) => m.serverId === String(communityId));
      const servers = require("./servers");
      const r = already ? { ok: true } : await servers.joinServerForUser(req, communityId, userId, { via: "onboarding_community" });
      if (r.ok) {
        await store.patchRow(userId, { community_joined_at: new Date().toISOString(), community_server_id: communityId });
        touched = true;
        communityJoinedNow = !already;
        if (!already) memberships = await store.serverIdsOf(userId);
      }
    } else if (row?.community_joined_at && !row.community_left_at && communityId && !memberships.some((m) => m.serverId === String(communityId))) {
      await store.patchRow(userId, { community_left_at: new Date().toISOString() });
      touched = true;
      analytics(userId, "onboarding_community_left", { server: String(communityId) });
    }
    if (row && communityId && settings.rehberEnabled && !row.rehber_greeted_at && memberships.some((m) => m.serverId === String(communityId))) {
      if (await greetFromRehber(req, { userId, account, serverId: communityId }).catch(() => false)) touched = true;
    }
    if (touched || !row) row = (await store.getRow(userId, { create: false })) || row;

    // "İlk gün planı" facts, paid server side (lib/onboarding/firstWeek.js).
    const memberOf = new Set(memberships.map((m) => m.serverId));
    let claimed = row ? await store.claimedSteps(userId) : {};
    const block =
      (await firstWeekBlock.staticBlock(userId, { account, row, memberships, communityId }).catch((err) => {
        console.warn("[onboarding] first week block failed:", err?.message || err);
        return null;
      })) || EMPTY_BLOCK;
    // A paid voice step means a voice_activity ledger row exists (ledger rows stay): no read.
    const voice = claimed.voice != null ? true : await store.hasVoiceMinute(userId, created);
    const facts = fw.planFacts({ friends: block.friends, firstHelloAt: row?.first_hello_at, team: block.team, voice, reach: block.reach });
    const newlyPaid = [];
    if (row) {
      for (const step of ["friend", "voice", "team", "reach"]) {
        if (claimed[step] != null) continue;
        // "team" / "reach" exist only after the first-week migration (onboarding_rewards CHECK).
        if ((step === "team" || step === "reach") && !block.teamReady) continue;
        if (!fw.payable(step, { facts, onlyAutoFriends: block.onlyAutoFriends, thirdRewardable: block.thirdRewardable })) continue;
        const r = await rewards.payStep({ userId, step, io: io(req), account, settings });
        if (r.paid) newlyPaid.push({ step, amount: r.amount });
      }
      if (newlyPaid.length) claimed = await store.claimedSteps(userId, { fresh: true });
    }
    const checklist = model.buildChecklist({ facts, claimed });
    noteStatePoll(userId);
    const plan = firstWeekBlock.view(block, { userId, presenceOf, onStartOf, groupId: row?.team_group_id || null });
    const hidden = Boolean(row?.hidden_at);
    const active = model.dashboardVisible({ inWindow: inWin, complete: checklist.complete, hidden, enabled: settings.enabled });

    // Live numbers and suggestions.
    const snap = await live.snapshot({ extraIds: communityId ? [communityId] : [] });
    const interests = row?.interests || [];
    const exclude = [...memberOf, ...(communityId ? [String(communityId)] : [])];
    const suggestions = model.rankSuggestions(snap.servers.filter((s) => s.isPublic), { interests, exclude, n: 3 }).map(live.publicCard);
    const counts = model.interestCounts(snap.servers.filter((s) => s.isPublic));
    const inInterest = snap.servers.filter((s) => s.isPublic && s.category && interests.includes(s.category) && model.isLive(s));
    const comm = communityId ? snap.servers.find((s) => s.id === String(communityId)) : null;
    let community = null;
    if (communityId && (comm || memberOf.has(String(communityId)))) {
      let name = comm?.name;
      let iconUrl = comm?.iconUrl || null;
      if (!name) {
        const { data } = await supabase.from("servers").select("name, icon_url").eq("id", communityId).maybeSingle();
        name = data?.name || "Descall";
        iconUrl = data?.icon_url || null;
      }
      community = {
        id: String(communityId),
        name,
        iconUrl,
        members: comm?.members ?? null,
        online: comm?.online ?? null,
        joined: memberOf.has(String(communityId)),
        autoJoined: Boolean(row?.community_joined_at),
        joinedNow: communityJoinedNow,
        left: Boolean(row?.community_left_at),
        introChannel: await communityIntro(String(communityId)),
      };
    }
    const myServerIds = [...memberOf].slice(0, 12);
    let myServers = [];
    if (myServerIds.length) {
      const briefs = await serverBriefs(myServerIds).catch(() => new Map());
      myServers = myServerIds
        .map((id) => briefs.get(String(id)))
        .filter(Boolean)
        .map((s) => ({ id: String(s.id), name: s.name, iconUrl: s.icon_url || null, official: String(s.id) === String(communityId || "") }));
    }
    const corner = await inviterCorner(account).catch(() => ({ inviter: null, sameInvite: [] }));
    // The invite's server is already joined by the landing; it is not suggested again.
    return { status: 200, body: {
      active,
      inWindow: inWin,
      hidden,
      enabled: true,
      schema: Boolean(row),
      day,
      windowDays: model.WINDOW_DAYS,
      me: { id: userId, username: account.username, displayName: account.display_name || null },
      balance: Number(account.descoin_balance) || 0,
      interests,
      interestCatalog: model.INTERESTS.map((id) => ({ id, ...counts[id] })),
      online: snap.online,
      interestLive: {
        servers: inInterest.length,
        online: inInterest.reduce((n, s) => n + (s.online || 0), 0),
        lastHour: inInterest.reduce((n, s) => n + (s.lastHour || 0), 0),
      },
      suggestions,
      community,
      rehber: settings.rehberEnabled && community ? { joinedToday: await joinedToday(), greeted: Boolean(row?.rehber_greeted_at) } : null,
      ...corner,
      myServers,
      checklist,
      newlyPaid,
      firstHello: { at: row?.first_hello_at || null, pending: Boolean(row?.first_hello_pending), reward: model.STEPS.find((x) => x.id === "first_message").reward, badge: model.BADGE_ID },
      plan,
      generatedAt: new Date().toISOString(),
    } };
  }
}

router.put("/interests", requireAuth, async (req, res) => {
  const userId = String(req.user.id);
  if (limited(userId)) return res.status(429).json(apiError("Too many requests."));
  try {
    const interests = model.sanitizeInterests(req.body?.interests);
    const row = await store.getRow(userId);
    if (!row) return res.status(503).json(apiError("Not available yet.", null, { code: "ONBOARDING_UNAVAILABLE" }));
    const patch = { interests };
    if (interests.length && !row.interests_at) patch.interests_at = new Date().toISOString();
    await store.patchRow(userId, patch);
    if (interests.length) analytics(userId, "onboarding_interests", { interest: interests.join(",") });
    // Interests are no longer a paid step (the first-week plan, Dec 2026).
    return res.json({ interests, paid: null });
  } catch (err) {
    console.error("[onboarding] interests failed:", err?.message || err);
    return res.status(500).json(apiError("Could not save interests."));
  }
});

// ---- preview before joining -------------------------------------------------------------

function initials(name) {
  return String(name || "?").trim().slice(0, 1).toLocaleUpperCase("tr") || "?";
}

router.get("/servers/:id/preview", requireAuth, async (req, res) => {
  const userId = String(req.user.id);
  const serverId = String(req.params.id || "");
  if (!UUID_RE.test(serverId)) return res.status(400).json(apiError("Bad server id."));
  if (limited(userId, 90)) return res.status(429).json(apiError("Too many requests."));
  try {
    const settings = await store.getSettings();
    const { data: server } = await supabase
      .from("servers")
      .select("id, name, icon_url, description, owner_id, is_public, directory_hidden_at, welcome_channel_id, rules_text")
      .eq("id", serverId)
      .maybeSingle();
    const official = String(settings.communityServerId || "") === serverId;
    if (!server || server.directory_hidden_at || (!server.is_public && !official)) {
      return res.status(404).json(apiError("Preview not available.", null, { code: "PREVIEW_UNAVAILABLE" }));
    }
    const { data: ban } = await supabase.from("server_bans").select("user_id").eq("server_id", serverId).eq("user_id", userId).maybeSingle();
    if (ban) return res.status(403).json(apiError("You are banned from this server.", null, { code: "BANNED" }));

    const snap = await live.snapshot({ extraIds: [serverId] });
    const stats = snap.servers.find((s) => s.id === serverId) || null;
    const ch = await publicTextChannels(serverId);
    const intro = model.pickIntroChannel(ch.text, { welcomeChannelId: server.welcome_channel_id });
    const wanted = String(req.query.channel || "");
    const shown = ch.text.find((c) => c.id === wanted) || ch.text.find((c) => /^(genel|general|sohbet|chat)$/i.test(c.name)) || intro || ch.text[0] || null;

    let messages = [];
    if (shown) {
      const { maskProfanity } = require("../lib/profanity");
      const { data } = await supabase
        .from("server_messages")
        .select("id, sender_id, content, media_type, created_at")
        .eq("channel_id", shown.id)
        .order("created_at", { ascending: false })
        .limit(10);
      const rows = (data || []).reverse();
      const senderIds = [...new Set(rows.map((r) => String(r.sender_id)))];
      const users = new Map();
      if (senderIds.length) {
        const { data: us } = await supabase.from("users").select("id, username, display_name, avatar_url").in("id", senderIds);
        for (const u of us || []) users.set(String(u.id), u);
      }
      messages = rows.map((r) => {
        const u = users.get(String(r.sender_id));
        const name = u?.display_name || u?.username || "?";
        const text = String(r.content || "").replace(/<@!?[0-9a-f-]{20,}>/gi, "@").slice(0, 280);
        return {
          id: String(r.id),
          author: { name, initial: initials(name), avatarUrl: u?.avatar_url || null, me: String(r.sender_id) === userId },
          text: text && !/^__voice__:/.test(text) ? maskProfanity(text) : "",
          media: r.media_type ? (r.media_type === "voice" ? "voice" : "media") : null,
          at: r.created_at,
        };
      });
    }
    const rules = String(server.rules_text || "")
      .split(/\r?\n/)
      .map((l) => l.replace(/^\s*(?:\d+[.)]|[-•*])\s*/, "").trim())
      .filter(Boolean);
    const { maskProfanity } = require("../lib/profanity");
    analytics(userId, "onboarding_previewed", { server: serverId });
    res.set("Cache-Control", "no-store");
    return res.json({
      server: {
        id: serverId,
        name: maskProfanity(server.name || ""),
        iconUrl: server.icon_url || null,
        description: server.description ? maskProfanity(String(server.description).slice(0, 200)) : null,
        members: stats?.members ?? null,
        online: stats?.online ?? null,
        official,
      },
      channels: ch.text.slice(0, 6).map((c) => ({ id: c.id, name: c.name, canSend: c.canSend, intro: intro ? c.id === intro.id : false })),
      channelId: shown?.id || null,
      introChannel: intro ? { id: intro.id, name: intro.name } : null,
      messages,
      voice: stats?.voice || (ch.voice.find((v) => v.count > 0) ? { ...ch.voice.find((v) => v.count > 0), people: [] } : null),
      crowd: stats?.crowd || model.crowdHours([]),
      today: stats?.today ?? 0,
      replyMinutes: stats?.replyMinutes ?? null,
      rules: rules.slice(0, 3).map((r) => maskProfanity(r.slice(0, 140))),
      rulesCount: rules.length,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error("[onboarding] preview failed:", err?.message || err);
    return res.status(500).json(apiError("Could not load the preview."));
  }
});

// ---- after "Katıl ve gönder" ------------------------------------------------------------

router.get("/track", requireAuth, async (req, res) => {
  const userId = String(req.user.id);
  const { serverId, channelId, messageId } = req.query || {};
  if (![serverId, channelId, messageId].every((v) => UUID_RE.test(String(v || "")))) return res.status(400).json(apiError("Bad ids."));
  if (limited(userId, 90)) return res.status(429).json(apiError("Too many requests."));
  try {
    const { data: mine } = await supabase
      .from("server_messages")
      .select("id, created_at, channel_id, sender_id")
      .eq("id", messageId)
      .eq("sender_id", userId)
      .maybeSingle();
    if (!mine || String(mine.channel_id) !== String(channelId)) return res.json({ exists: false, replies: 0, reactions: 0, repliers: [] });
    const [{ data: after }, { count: reactions }] = await Promise.all([
      supabase
        .from("server_messages")
        .select("id, sender_id, content, reply_to, created_at")
        .eq("channel_id", channelId)
        .gt("created_at", mine.created_at)
        .order("created_at", { ascending: true })
        .limit(60),
      supabase.from("reactions").select("message_id", { count: "exact", head: true }).eq("message_id", messageId),
    ]);
    // Replies mention the sender as "@username" (the "<@id>" form is kept for old rows).
    const { data: meRow } = await supabase.from("users").select("username").eq("id", userId).maybeSingle();
    const { MENTIONABLE } = require("../lib/mentionText");
    const meMention = MENTIONABLE.test(String(meRow?.username || "")) ? `@${meRow.username}` : null;
    const replies = (after || []).filter((m) => {
      if (String(m.sender_id) === userId) return false;
      const rt = m.reply_to && typeof m.reply_to === "object" ? m.reply_to : null;
      if (rt && String(rt.id || rt.messageId || "") === String(messageId)) return true;
      const text = String(m.content || "");
      return text.includes(`<@${userId}>`) || (meMention ? new RegExp(`${meMention}(?![A-Za-z0-9_])`).test(text) : false);
    });
    const ids = [...new Set(replies.map((r) => String(r.sender_id)))].slice(0, 3);
    let repliers = [];
    if (ids.length) {
      const { data: us } = await supabase.from("users").select("id, username, display_name, avatar_url").in("id", ids);
      repliers = (us || []).map(brief);
    }
    const others = new Set((after || []).filter((m) => String(m.sender_id) !== userId).map((m) => String(m.sender_id))).size;
    res.set("Cache-Control", "no-store");
    return res.json({ exists: true, replies: replies.length, reactions: Number(reactions) || 0, repliers, activeAfter: others, serverId, channelId, messageId });
  } catch (err) {
    console.error("[onboarding] track failed:", err?.message || err);
    return res.status(500).json(apiError("Could not load replies."));
  }
});

const CLIENT_EVENTS = new Set([
  "onboarding_previewed",
  "onboarding_joined",
  "onboarding_undo",
  "onboarding_invite_shared",
  "onboarding_invite_strip_shown",
  "onboarding_greeted_inviter",
  "onboarding_team_shared",
  "onboarding_call_pair",
  "onboarding_fof_added",
  "onboarding_download",
]);

router.post("/event", requireAuth, async (req, res) => {
  const userId = String(req.user.id);
  if (limited(userId)) return res.status(204).end();
  const event = String(req.body?.event || "");
  if (!CLIENT_EVENTS.has(event)) return res.status(400).json(apiError("Unknown event."));
  const src = req.body?.props && typeof req.body.props === "object" ? req.body.props : {};
  const props = {
    server: UUID_RE.test(String(src.server || "")) ? String(src.server) : "",
    slot: model.cleanSlot(src.slot),
    interest: model.sanitizeInterests(String(src.interest || "").split(",")).join(","),
    channel: ["wa", "ig", "qr", "other", "copy"].includes(String(src.channel || "")) ? String(src.channel) : "",
  };
  if (event === "onboarding_joined" && props.server) {
    await store.patchRow(userId, { last_join: { serverId: props.server, slot: props.slot, interest: props.interest || null, at: new Date().toISOString() } });
  }
  analytics(userId, event, props);
  return res.status(204).end();
});

router.post("/hide", requireAuth, async (req, res) => {
  const userId = String(req.user.id);
  if (limited(userId)) return res.status(429).json(apiError("Too many requests."));
  const hidden = req.body?.hidden !== false;
  const row = await store.getRow(userId);
  if (!row) return res.status(503).json(apiError("Not available yet.", null, { code: "ONBOARDING_UNAVAILABLE" }));
  await store.patchRow(userId, { hidden_at: hidden ? new Date().toISOString() : null });
  if (hidden) analytics(userId, "onboarding_hidden", {});
  return res.json({ hidden });
});

router.post("/undo", requireAuth, async (req, res) => {
  const userId = String(req.user.id);
  if (limited(userId)) return res.status(429).json(apiError("Too many requests."));
  const messageId = String(req.body?.messageId || "");
  const serverId = String(req.body?.serverId || "");
  const cancelled = await firstHello.cancelPending(userId, UUID_RE.test(messageId) ? messageId : null).catch(() => false);
  analytics(userId, "onboarding_undo", { server: UUID_RE.test(serverId) ? serverId : "" });
  return res.json({ cancelled: Boolean(cancelled) });
});

/** The personal invite link (same as src/lib/referral.js) and its QR code as SVG. */
router.get("/invite-qr", requireAuth, async (req, res) => {
  const userId = String(req.user.id);
  if (limited(userId, 30)) return res.status(429).json(apiError("Too many requests."));
  try {
    const { data: u } = await supabase.from("users").select("username").eq("id", userId).maybeSingle();
    const name = String(u?.username || req.user.username || "").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 24);
    const url = name ? `https://descall.com/register?ref=${encodeURIComponent(name)}` : "https://descall.com/register";
    const QRCode = require("qrcode");
    const svg = (await QRCode.toString(`${url}${url.includes("?") ? "&" : "?"}src=qr`, {
      type: "svg",
      errorCorrectionLevel: "M",
      margin: 1,
      color: { dark: "#0b0c12ff", light: "#ffffffff" },
    })).replace(/<\?xml[^>]*>/, "").trim();
    res.set("Cache-Control", "private, max-age=3600");
    return res.json({ url, svg });
  } catch (err) {
    console.error("[onboarding] invite qr failed:", err?.message || err);
    return res.status(500).json(apiError("Could not load the preview."));
  }
});

// ---- "İlk gün planı": team link, evening plan, team group ----------------------------
// Draft A (docs/design/first-week): descall.com/d/<handle>-<code>. Whoever signs up through it
// becomes friends with the inviter (the usual friend invite, ?ref=) and with the inviter's
// first-week friend (POST /team/attach). Opens are anonymous counts.

function ipOf(req) {
  try {
    return require("../lib/clientIp").ipOfRequest(req) || "";
  } catch {
    return req.ip || "";
  }
}

function notReady(res) {
  return res.status(503).json(apiError("Not available yet.", null, { code: "not_ready" }));
}

function fwStore() {
  return require("../lib/onboarding/firstWeekStore");
}

async function landingOf(slug) {
  const parsed = fw.parseSlug(slug);
  if (!parsed) return null;
  const link = await fwStore().teamInviteByCode(parsed.code);
  if (!link.ready) return { ready: false };
  if (!link.row) return null;
  const users = await fwStore().usersByIds([link.row.inviter_id, link.row.pair_id].filter(Boolean));
  const inviter = users.get(String(link.row.inviter_id));
  if (!inviter || inviter.is_banned || inviter.deleted_at) return null;
  if (parsed.handle && fw.handleOf(inviter.username) !== parsed.handle) return null;
  const pair = link.row.pair_id ? users.get(String(link.row.pair_id)) : null;
  const pairOk = pair && !pair.is_banned && !pair.deleted_at && pair.profile_visible_to !== "nobody";
  return { ready: true, row: link.row, inviter, pair: pairOk ? pair : null };
}

/** Public: who is behind a team link (names and faces the landing shows anyway). */
router.get("/team/landing/:slug", async (req, res) => {
  if (limited(`team-landing:${ipOf(req)}`, 60)) return res.status(429).json(apiError("Too many requests."));
  try {
    const l = await landingOf(req.params.slug);
    if (l && l.ready === false) return notReady(res);
    if (!l) return res.status(404).json(apiError("This invite link is not valid.", null, { code: "TEAM_LINK_NOT_FOUND" }));
    res.set("Cache-Control", "no-store");
    return res.json({ code: l.row.code, inviter: brief(l.inviter), pair: l.pair ? brief(l.pair) : null });
  } catch (err) {
    console.error("[onboarding] team landing failed:", err?.message || err);
    return res.status(500).json(apiError("Could not load the preview."));
  }
});

/** Public: an anonymous open (once per visitor per day). */
router.post("/team/open", async (req, res) => {
  const ip = ipOf(req);
  if (limited(`team-open:${ip}`, 20)) return res.status(429).json(apiError("Too many requests."));
  try {
    const l = await landingOf(req.body?.slug);
    if (l && l.ready === false) return notReady(res);
    if (!l) return res.status(404).json(apiError("This invite link is not valid.", null, { code: "TEAM_LINK_NOT_FOUND" }));
    const ua = String(req.get("user-agent") || "").slice(0, 200);
    const visitor = require("../lib/referrals/model").hashOf("team-visitor", `${ip}|${ua}|${String(req.body?.visitor || "").slice(0, 64)}`);
    const fresh = visitor ? await fwStore().recordOpen(l.row.code, visitor, model.localDay(Date.now())) : false;
    if (fresh) {
      firstWeekBlock.forget(l.row.inviter_id);
      try {
        store.bumpRowGen(String(l.row.inviter_id));
        io(req)?.to(`user:${l.row.inviter_id}`).emit("onboarding:team", { kind: "open" });
      } catch {
        /* best effort */
      }
    }
    return res.json({ ok: true });
  } catch (err) {
    console.error("[onboarding] team open failed:", err?.message || err);
    return res.status(500).json(apiError("Could not save."));
  }
});

/** Public: the visitor started signing up ("Biri şu an kayıt oluyor"). */
router.post("/team/started", async (req, res) => {
  if (limited(`team-started:${ipOf(req)}`, 6)) return res.status(429).json(apiError("Too many requests."));
  try {
    const l = await landingOf(req.body?.slug);
    if (!l || l.ready === false) return res.status(204).end();
    const last = Date.parse(l.row.signup_started_at || 0) || 0;
    if (Date.now() - last > 60_000) {
      await fwStore().markSignupStarted(l.row.code);
      firstWeekBlock.forget(l.row.inviter_id);
      try {
        store.bumpRowGen(String(l.row.inviter_id));
        io(req)?.to(`user:${l.row.inviter_id}`).emit("onboarding:team", { kind: "signing_up" });
      } catch {
        /* best effort */
      }
    }
    return res.status(204).end();
  } catch {
    return res.status(204).end();
  }
});

function blocks(u, otherId) {
  return Array.isArray(u?.blocked_users) && u.blocked_users.map(String).includes(String(otherId));
}

/** After a sign-up through a team link: befriend the pair too (once per account). */
router.post("/team/attach", requireAuth, async (req, res) => {
  const userId = String(req.user.id);
  if (limited(`${userId}:team-attach`, 10)) return res.status(429).json(apiError("Too many requests."));
  const fws = fwStore();
  try {
    const code = fw.cleanCode(req.body?.code);
    if (!code) return res.status(400).json(apiError("Bad code."));
    const link = await fws.teamInviteByCode(code);
    if (!link.ready) return notReady(res);
    if (!link.row) return res.status(404).json(apiError("This invite link is not valid.", null, { code: "TEAM_LINK_NOT_FOUND" }));
    const inviterId = String(link.row.inviter_id);
    const pairId = link.row.pair_id ? String(link.row.pair_id) : null;
    if (inviterId === userId) return res.status(409).json(apiError("This is your own link.", null, { code: "TEAM_OWN_LINK" }));
    const account = await store.accountFacts(userId);
    const created = Date.parse(account?.signup_at || account?.created_at || 0) || 0;
    // Only a new account, and only the one the link's own invite brought in.
    if (!account || Date.now() - created > model.DAY_MS) return res.status(409).json(apiError("Only for new accounts.", null, { code: "TEAM_TOO_LATE" }));
    if (account.referred_by && String(account.referred_by) !== inviterId) {
      return res.status(409).json(apiError("Another invite brought you in.", null, { code: "TEAM_OTHER_INVITE" }));
    }
    const already = await fws.teamJoinOf(userId);
    if (already) return res.json({ ok: true, already: true, pairLinked: already.pair_linked });
    const myFriends = await fws.acceptedFriendIds(userId);
    if (!myFriends.has(inviterId)) return res.status(409).json(apiError("Add the inviter first.", null, { code: "TEAM_NOT_FRIENDS" }));

    let pairLinked = "none";
    const users = await fws.usersByIds([userId, pairId].filter(Boolean));
    const me = users.get(userId);
    const pair = pairId ? users.get(pairId) : null;
    const pairUsable =
      pair && pairId !== userId && !pair.is_banned && !pair.deleted_at && !blocks(me, pairId) && !blocks(pair, userId) && pair.allow_friend_requests !== false;
    if (pairUsable && (await fws.acceptedFriendIds(pairId)).has(inviterId)) {
      if (myFriends.has(pairId)) pairLinked = "friend";
      else {
        const pairOr = `and(user_id.eq.${userId},friend_id.eq.${pairId}),and(user_id.eq.${pairId},friend_id.eq.${userId})`;
        const { data: rows } = await supabase.from("friendships").select("id, status").or(pairOr);
        if (!(rows || []).some((r) => r.status === "blocked")) {
          if (rows?.length) await supabase.from("friendships").delete().or(pairOr);
          const { error } = await supabase.from("friendships").insert({ user_id: userId, friend_id: pairId, status: "accepted" });
          if (!error) pairLinked = "friend";
        }
      }
    }
    const won = await fws.recordJoin({ inviteeId: userId, code, inviterId, pairId, pairLinked });
    if (!won) return res.json({ ok: true, already: true, pairLinked });
    if (pairLinked === "friend") {
      try {
        const { friends: friendsMap } = require("../runtime/sharedState");
        if (!friendsMap.has(userId)) friendsMap.set(userId, new Set());
        if (!friendsMap.has(pairId)) friendsMap.set(pairId, new Set());
        friendsMap.get(userId).add(pairId);
        friendsMap.get(pairId).add(userId);
      } catch {
        /* runtime sync is best effort */
      }
      try {
        const { emitFriendState } = require("../socket/handlers");
        await Promise.all([emitFriendState(io(req), userId, { requests: false }), emitFriendState(io(req), pairId, { requests: false })]);
      } catch {
        /* best effort */
      }
    }
    for (const id of [userId, inviterId, pairId]) if (id) firstWeekBlock.forget(id);
    await require("../lib/onboarding/firstWeekNotify").notifyJoined({
      io: io(req),
      invitee: account,
      inviterId,
      pairId: pairLinked === "friend" ? pairId : null,
    });
    analytics(userId, "onboarding_team_joined", { slot: pairLinked });
    return res.json({ ok: true, pairLinked, pair: pairLinked === "friend" && pair ? brief(pair) : null });
  } catch (err) {
    console.error("[onboarding] team attach failed:", err?.message || err);
    return res.status(500).json(apiError("Could not save."));
  }
});

/** The team link as a QR code (SVG) for "QR kod". */
router.get("/team/qr", requireAuth, async (req, res) => {
  const userId = String(req.user.id);
  if (limited(`${userId}:team-qr`, 30)) return res.status(429).json(apiError("Too many requests."));
  try {
    const link = await fwStore().teamInviteOf(userId);
    if (!link.ready) return notReady(res);
    if (!link.row) return res.status(404).json(apiError("No team link yet.", null, { code: "TEAM_LINK_NOT_FOUND" }));
    const account = await store.accountFacts(userId);
    const url = fw.teamUrl(account?.username, link.row.code);
    const QRCode = require("qrcode");
    const svg = (
      await QRCode.toString(`${url}?src=qr`, { type: "svg", errorCorrectionLevel: "M", margin: 1, color: { dark: "#0b0c12ff", light: "#ffffffff" } })
    )
      .replace(/<\?xml[^>]*>/, "")
      .trim();
    res.set("Cache-Control", "private, max-age=3600");
    return res.json({ url, svg });
  } catch (err) {
    console.error("[onboarding] team qr failed:", err?.message || err);
    return res.status(500).json(apiError("Could not load the preview."));
  }
});

/**
 * "Bu akşam sese girin": PUT { hour: 20 | 21 | 22 } sets tonight's plan with the first-week
 * friend, { hour: null } cancels it, { remind: bool } switches my reminder.
 */
router.put("/plan", requireAuth, async (req, res) => {
  const userId = String(req.user.id);
  if (limited(`${userId}:plan`, 20)) return res.status(429).json(apiError("Too many requests."));
  const fws = fwStore();
  try {
    const account = await store.accountFacts(userId);
    if (!account) return res.status(404).json(apiError("Account not found."));
    const { friends } = await fws.friendRows(userId);
    const pairId = fw.pickPair(friends, { inviterId: account.referred_by || null });
    if (!pairId) return res.status(409).json(apiError("Add a friend first.", null, { code: "PLAN_NO_PAIR" }));
    const key = fw.pairKey(userId, pairId);
    const cur = await fws.planOf(key);
    if (!cur.ready) return notReady(res);
    const mineIsA = key.startsWith(`${userId}:`);
    const body = req.body || {};
    let row = cur.row && fw.planLive(cur.row) ? { ...cur.row } : null;
    if ("hour" in body) {
      if (body.hour == null) {
        if (row) await fws.patchPlan(key, { cancelled_at: new Date().toISOString() });
        row = null;
      } else {
        const start = fw.planStart(Number(body.hour));
        if (!start) return res.status(400).json(apiError("Pick 20:00, 21:00 or 22:00.", null, { code: "PLAN_BAD_HOUR" }));
        const [a, b] = key.split(":");
        const startsAt = new Date(start.at).toISOString();
        row = {
          pair_key: key,
          user_a: a,
          user_b: b,
          created_by: userId,
          starts_at: startsAt,
          hour: Number(body.hour),
          remind_a: row ? row.remind_a !== false : true,
          remind_b: row ? row.remind_b !== false : true,
          reminded_at: row && row.starts_at === startsAt ? row.reminded_at || null : null,
          cancelled_at: null,
        };
        const saved = await fws.savePlan(row);
        if (!saved.ready) return notReady(res);
        if (!saved.ok) return res.status(500).json(apiError("Could not save."));
      }
    }
    if (typeof body.remind === "boolean") {
      if (!row) return res.status(409).json(apiError("No plan yet.", null, { code: "PLAN_NONE" }));
      const patch = mineIsA ? { remind_a: body.remind } : { remind_b: body.remind };
      await fws.patchPlan(key, patch);
      row = { ...row, ...patch };
    }
    firstWeekBlock.forget(userId);
    firstWeekBlock.forget(pairId);
    const out = row
      ? {
          hour: Number(row.hour),
          startsAt: row.starts_at,
          tomorrow: model.localDay(Date.parse(row.starts_at)) !== model.localDay(Date.now()),
          remind: mineIsA ? row.remind_a !== false : row.remind_b !== false,
          byMe: String(row.created_by) === userId,
        }
      : null;
    if ("hour" in body) {
      try {
        store.bumpRowGen(String(pairId));
        io(req)?.to(`user:${pairId}`).emit("onboarding:plan", { from: brief(account), plan: out ? { hour: out.hour, startsAt: out.startsAt } : null });
      } catch {
        /* best effort */
      }
      analytics(userId, "onboarding_plan_set", { slot: out ? String(out.hour) : "none" });
    }
    return res.json({ plan: out });
  } catch (err) {
    console.error("[onboarding] plan failed:", err?.message || err);
    return res.status(500).json(apiError("Could not save."));
  }
});

/** "Grup kur": remember the team group the client created (POST /groups/create). */
router.post("/team/group", requireAuth, async (req, res) => {
  const userId = String(req.user.id);
  if (limited(`${userId}:team-group`, 10)) return res.status(429).json(apiError("Too many requests."));
  const groupId = String(req.body?.groupId || "");
  if (!UUID_RE.test(groupId)) return res.status(400).json(apiError("Bad group id."));
  try {
    const { data } = await supabase.from("group_members").select("group_id").eq("group_id", groupId).eq("user_id", userId).maybeSingle();
    if (!data) return res.status(404).json(apiError("Group not found."));
    const ok = await store.patchRow(userId, { team_group_id: groupId });
    if (!ok) return notReady(res);
    analytics(userId, "onboarding_team_group", {});
    return res.json({ groupId });
  } catch (err) {
    console.error("[onboarding] team group failed:", err?.message || err);
    return res.status(500).json(apiError("Could not save."));
  }
});

module.exports = router;
module.exports.__test = { limited, hits, REHBER, publicTextChannels, inviterCorner };
