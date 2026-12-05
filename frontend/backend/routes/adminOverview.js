"use strict";

const express = require("express");
const supabase = require("../db/supabase");
const state = require("../runtime/sharedState");
const { pruneDeadPresence, summarizePresence } = require("../lib/presenceRoster");
const reports = require("../lib/userReports");
const { isMissingColumnError } = require("../lib/signupAttribution");
const {
  istanbulDayKey,
  lastIstanbulDays,
  bucketSignupsByIstanbulDay,
  rssMb,
  mergeRecentlyActive,
  queryRows,
  withTimeout,
  deriveHealth,
  fetchDurableAdminCounts,
  fetchRecentOnlineRows,
  mergeOnlineSignal,
  siteUptimeFromStartedAt,
  mergeAuditEntries,
  mapModerationActionToAudit,
  isRecentlySeen,
} = require("../lib/adminOverview");
const { loadSystemSettings, applySystemConfigToState } = require("../lib/systemSettings");
const { createCachedLoader } = require("../lib/dbLoad/cachedLoader");
const queueSla = require("../lib/queueSla");
const queueSlaStore = require("../lib/queueSlaStore");

const ROSTER_LIMIT = 20;
const QUERY_MS = 5000;
const { signupOrigin, ORIGIN_COLS } = require("../lib/signupOrigin");

const JOINED_COLS_BASE = "id, username, display_name, avatar_url, created_at, signup_at, last_seen, first_touch_source";
// Origin detail for the newly-joined list; falls back to JOINED_COLS_BASE when a column is missing.
const JOINED_COLS = `${JOINED_COLS_BASE}, ${ORIGIN_COLS.join(", ")}`;
const JOINED_COLS_FALLBACK = "id, username, display_name, avatar_url, created_at, last_seen";
const ACTIVE_COLS = "id, username, display_name, avatar_url, created_at, last_seen";

/** Newest in-progress feedback for the overview to-do list; only what the row needs. */
function feedbackFocusRow(res) {
  const row = !res?.error && Array.isArray(res?.data) ? res.data[0] : null;
  if (!row) return null;
  const text = String(row.message || "").replace(/\s+/g, " ").trim();
  return {
    id: row.id,
    username: row.username || "",
    category: row.category || null,
    priority: row.priority || null,
    excerpt: text.length > 90 ? `${text.slice(0, 89)}…` : text,
  };
}

const adminAuditStore = require("../lib/adminAuditStore");
const { apiError } = require("../lib/apiError");
const router = express.Router();

function getIo(req) {
  return req.app.get("io");
}

function publicPerson(row) {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName || row.display_name || row.username,
    avatarUrl: row.avatarUrl || row.avatar_url || null,
    lastSeen: row.last_seen || row.lastSeen || null,
    createdAt: row.signup_at || row.created_at || row.createdAt || null,
    source: row.first_touch_source || row.source || null,
    isOnline: Boolean(row.isOnline),
    status: row.status || (row.isOnline ? "online" : "offline"),
  };
}

function presenceFor(userId) {
  return state.presence.get(userId) || state.presence.get(String(userId)) || null;
}

function enrichDbRow(u, liveIds, onlineById) {
  const last_seen = state.userLastLoginAt.get(u.id) || state.lastSeenByUserId.get(u.id) || u.last_seen || null;
  const live = liveIds.has(String(u.id));
  const recent = onlineById && onlineById.get(String(u.id));
  const p = presenceFor(u.id);
  const isOnline = live || Boolean(recent) || isRecentlySeen(last_seen);
  const status = live
    ? (p?.status || "online")
    : isOnline
      ? (recent && (recent.presence_status || recent.status)) || "online"
      : "offline";
  return {
    ...u,
    displayName: u.display_name || u.username,
    last_seen,
    isOnline,
    status,
  };
}

/**
 * The database part of Genel Bakış (14 reads). The panel refreshes it every 20 s and on
 * presence changes, so many admins / tabs share ONE build for OVERVIEW_TTL_MS (single
 * flight, Dec 2026 gap analysis item 7); live presence, memory and the error counter are
 * read per request. Off under NODE_ENV=test like the other caches.
 */
async function loadOverviewDb() {
  const since = new Date(Date.now() - 8 * 24 * 3600_000).toISOString();
  const emptyInbox = { openCount: 0, uniqueTargets: 0, autoOpenUserId: null, hotTargets: [] };
  const emptyAudit = { data: [], error: { message: "timeout" } };
  // Kuyruk SLA'ları strip for Yapılacaklar (counts only, never fails the overview); part of
  // the shared build so parallel viewers count the queues once.
  const queueTargets = queueSla.targetsFromConfig(state.systemConfig);
  const queuesPromise = withTimeout(queueSlaStore.counts(queueTargets).catch(() => null), QUERY_MS + 500, null);
  let [joinedRes, activeRes, signupRes, feedbackRes, inbox, durable, auditRes, dbOnline, settings, feedbackActiveRes] = await Promise.all([
    withTimeout(
      supabase.from("users").select(JOINED_COLS).order("created_at", { ascending: false }).limit(ROSTER_LIMIT),
      QUERY_MS,
      { error: { message: "timeout" } }
    ),
    withTimeout(
      supabase.from("users").select(ACTIVE_COLS).not("last_seen", "is", null).order("last_seen", { ascending: false }).limit(ROSTER_LIMIT),
      QUERY_MS,
      { error: { message: "timeout" } }
    ),
    withTimeout(
      supabase.from("users").select("created_at, signup_at").gte("created_at", since),
      QUERY_MS,
      { error: { message: "timeout" } }
    ),
    withTimeout(
      supabase.from("user_feedback").select("id", { count: "exact", head: true }).eq("status", "new"),
      QUERY_MS,
      { count: 0, error: { message: "timeout" } }
    ),
    withTimeout(reports.summarizeInbox().catch(() => emptyInbox), QUERY_MS, emptyInbox),
    fetchDurableAdminCounts(supabase, { timeoutMs: QUERY_MS }),
    withTimeout(
      supabase
        .from("moderation_actions")
        .select("id, action_type, target_user_id, actor_user_id, created_at")
        .order("created_at", { ascending: false })
        .limit(8),
      QUERY_MS,
      emptyAudit
    ),
    fetchRecentOnlineRows(supabase, { timeoutMs: QUERY_MS }),
    loadSystemSettings(supabase, { timeoutMs: QUERY_MS }),
    // Genel Bakış › Yapılacaklar: the feedback an admin is working on (3.1).
    withTimeout(
      supabase
        .from("user_feedback")
        .select("id, username, category, priority, message", { count: "exact" })
        .eq("status", "in_progress")
        .order("updated_at", { ascending: false })
        .limit(1),
      QUERY_MS,
      { data: [], count: 0, error: { message: "timeout" } }
    ),
  ]);
  const durableAudit = await withTimeout(adminAuditStore.list({ limit: 8 }), QUERY_MS, null);
  const queuesRes = await queuesPromise;
  const queues = queuesRes ? { targets: queueTargets, ...queuesRes } : null;

  if (joinedRes.error && isMissingColumnError(joinedRes.error)) {
    joinedRes = await withTimeout(
      supabase.from("users").select(JOINED_COLS_BASE).order("created_at", { ascending: false }).limit(ROSTER_LIMIT),
      QUERY_MS,
      { error: { message: "timeout" } }
    );
  }
  if (joinedRes.error && isMissingColumnError(joinedRes.error)) {
    joinedRes = await withTimeout(
      supabase
        .from("users")
        .select(JOINED_COLS_FALLBACK)
        .order("created_at", { ascending: false })
        .limit(ROSTER_LIMIT),
      QUERY_MS,
      { error: { message: "timeout" } }
    );
  }
  const out = { joinedRes, activeRes, signupRes, feedbackRes, inbox, durable, auditRes, dbOnline, settings, feedbackActiveRes, durableAudit, queues };
  // Every core read failed (database down or the breaker open): do not keep this for the
  // TTL; a copy from the last few minutes answers instead when there is one.
  if (joinedRes.error && activeRes.error && signupRes.error) {
    const err = new Error("overview reads failed");
    err.partial = out;
    throw err;
  }
  return out;
}

const OVERVIEW_TTL_MS = process.env.NODE_ENV === "test" ? 0 : 25 * 1000;
const overviewCache = createCachedLoader({
  name: "adminOverview",
  ttlMs: OVERVIEW_TTL_MS,
  staleMs: process.env.NODE_ENV === "test" ? 0 : 5 * 60 * 1000,
  max: 2,
  load: () => loadOverviewDb(),
});

async function loadOverviewDbCached() {
  try {
    return await overviewCache.get("all");
  } catch (err) {
    if (err?.partial) return err.partial;
    throw err;
  }
}

/** Drop per-person / per-entry details of sections the viewer cannot open. */
function withoutClosedSections(body, canSee) {
  if (!canSee("reports")) body.safety = { ...body.safety, hotTargets: [], autoOpenUserId: null };
  if (!canSee("feedback")) body.product = { ...body.product, feedbackFocus: null };
  if (!canSee("audit")) body.recentAudit = [];
  return body;
}

router.get("/overview", async (req, res) => {
  try {
    const io = getIo(req);
    pruneDeadPresence(state.presence, io);
    const roster = summarizePresence(state.presence, { io });
    const memory = process.memoryUsage();
    const mem = rssMb(memory);
    // Hata Kayıtları is the source: events of open issues in the last hour (lib/errorPulse.js,
    // cached 30 s). Not this node's in-memory server error list, which a deploy empties.
    const errorPulsePromise = require("../lib/errorPulse").lastHour(supabase);

    const db = await loadOverviewDbCached();
    const { joinedRes, activeRes, signupRes, feedbackRes, inbox, durable, auditRes, dbOnline, settings, feedbackActiveRes, durableAudit, queues } = db;
    applySystemConfigToState(state, settings.config);
    const nowIso = new Date().toISOString();

    const joinedRows = queryRows(joinedRes, "newly-joined");
    const activeRows = queryRows(activeRes, "recently-active");

    const signupRows = signupRes.error ? [] : signupRes.data || [];
    const dayKeys = lastIstanbulDays(7);
    const todayKey = istanbulDayKey();
    const signupsToday = signupRows.filter((row) => istanbulDayKey(row.signup_at || row.created_at) === todayKey).length;
    const sparkline = bucketSignupsByIstanbulDay(signupRows, dayKeys);

    const online = mergeOnlineSignal({ liveRows: roster.live, dbRows: dbOnline });
    const onlineById = new Map((dbOnline || []).filter((row) => row && row.id != null).map((row) => [String(row.id), row]));
    const liveIds = new Set([...(roster.live || []).map((row) => String(row.id)), ...online.ids]);
    const livePulse = (roster.live || []).map((row) => ({
      id: String(row.id),
      username: row.username || state.usernameById.get(row.id) || "?",
      display_name: null,
      displayName: row.username || state.usernameById.get(row.id) || "?",
      avatar_url: row.avatar_url || null,
      created_at: null,
      last_seen: state.userLastLoginAt.get(row.id) || state.lastSeenByUserId.get(row.id) || nowIso,
      isOnline: true,
      status: row.status || "online",
    }));

    const live = livePulse.slice(0, 12).map(publicPerson);
    const newlyJoined = joinedRows.map((u) => ({
      ...publicPerson(enrichDbRow(u, liveIds, onlineById)),
      origin: signupOrigin(u),
    }));
    const recentlyActive = mergeRecentlyActive({
      liveRows: livePulse,
      dbRows: activeRows.map((u) => enrichDbRow(u, liveIds, onlineById)),
      limit: ROSTER_LIMIT,
    }).map(publicPerson);

    const errorPulse = await errorPulsePromise;
    const errorsLastHour = errorPulse ? errorPulse.events : 0;
    const health = deriveHealth({
      maintenance: Boolean(state.systemConfig.maintenanceMode),
      chatFrozen: Boolean(state.systemConfig.chatFrozen),
      openReports: inbox.openCount || 0,
      hotTargets: (inbox.hotTargets || []).length,
      errorsLastHour,
      rssMb: mem,
    });

    // Genel Bakis is open to every admin: blocks from sections this admin cannot open
    // are left out (polish admin-b-06). Counts stay; names, excerpts and actions do not.
    const canSee = (section) => !Array.isArray(req.adminSections) || req.adminSections.includes(section);
    res.json(withoutClosedSections({
      generatedAt: new Date().toISOString(),
      queues: queues || null,
      health,
      live: {
        connected: online.connectedCount,
        visible: online.visibleCount,
        invisible: online.invisibleCount,
        statusCounts: online.statusCounts,
        people: live.length
          ? live
          : (dbOnline || []).slice(0, 12).map((row) =>
              publicPerson({
                ...row,
                displayName: row.display_name || row.username,
                isOnline: true,
                status: row.presence_status || row.status || "online",
              })
            ),
      },
      product: {
        signupsToday,
        sparkline,
        newFeedback: feedbackRes.error ? 0 : feedbackRes.count || 0,
        feedbackInProgress: feedbackActiveRes.error ? 0 : feedbackActiveRes.count || 0,
        feedbackFocus: feedbackFocusRow(feedbackActiveRes),
      },
      safety: {
        openReports: inbox.openCount || 0,
        uniqueTargets: inbox.uniqueTargets || 0,
        hotTargets: inbox.hotTargets || [],
        autoOpenUserId: inbox.autoOpenUserId || null,
        bans: durable.bans || 0,
        timeouts: durable.timeouts || 0,
      },
      system: {
        uptime: siteUptimeFromStartedAt(settings.startedAt),
        maintenance: Boolean(state.systemConfig.maintenanceMode),
        chatFrozen: Boolean(state.systemConfig.chatFrozen),
        rssMb: mem,
        errorsLastHour,
        errorIssuesLastHour: errorPulse ? errorPulse.issues : 0,
        errorsKnown: Boolean(errorPulse),
        flaggedMessages: state.flaggedMessages?.length || 0,
      },
      newlyJoined,
      recentlyActive,
      recentAudit: mergeAuditEntries(
        (durableAudit || []).concat(state.auditLog || []).slice(0, 16).map((e) => ({
          id: e.id,
          at: e.at,
          actor: e.actorUsername,
          actorUsername: e.actorUsername,
          action: e.action,
          target: e.target,
        })),
        queryRows(auditRes, "recent-audit").map((row) => mapModerationActionToAudit(row)),
        8
      ).map((e) => ({
        id: e.id,
        at: e.at,
        actor: e.actor,
        action: e.action,
        target: e.target,
      })),
    }, canSee));
  } catch (err) {
    console.error("[overview]", err);
    res.status(500).json(apiError("Failed to load overview."));
  }
});

module.exports = router;
module.exports.loadOverviewDb = loadOverviewDb;
module.exports.overviewCache = overviewCache;
module.exports.OVERVIEW_TTL_MS = OVERVIEW_TTL_MS;
