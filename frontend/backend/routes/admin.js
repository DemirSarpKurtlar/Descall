"use strict";

const express = require("express");
const supabase = require("../db/supabase");
const { escapeLike } = require("../lib/usernamePolicy");
const { requireAuth } = require("../middleware/auth");
const { requireAdmin, requireSuperAdmin, userIsSuperAdmin } = require("../middleware/requireAdmin");
const state = require("../runtime/sharedState");
const { resolveSanctionReason } = require("../lib/sanctionReason");
const {
  kickUser,
  notifyAdminRoom,
  buildSnapshot,
} = require("../socket/adminHandlers");
const moderation = require("../lib/moderation");
const banExperience = require("../lib/banExperience");
const { banAuditMeta, timeoutAuditMeta } = require("../lib/moderationAuditMeta");
const {
  pruneDeadPresence,
  summarizePresence,
  getPresenceEntry,
} = require("../lib/presenceRoster");
const popupBroadcast = require("../lib/adminBroadcastPopup");
const { aggregateAttributionStats, isMissingColumnError } = require("../lib/signupAttribution");
const { buildUserTimeline } = require("../lib/userAnalytics");
const {
  mergeRecentlyActive,
  fetchDurableAdminCounts,
  composeAdminStatsPayload,
  fetchRecentOnlineRows,
  mergeOnlineSignal,
  siteUptimeFromStartedAt,
  withTimeout,
  queryRows,
  mergeAuditEntries,
  mapModerationActionToAudit,
  isRecentlySeen,
} = require("../lib/adminOverview");
const { loadSystemSettings, persistSystemConfig, applySystemConfigToState } = require("../lib/systemSettings");
const insights = require("../lib/adminInsightsStore");
const fb = require("../lib/feedbackAdmin");
const {
  parseDirectoryQuery,
  mapDirectoryUser,
  loadDirectorySummary,
  loadDirectoryPage,
} = require("../lib/adminDirectory");

const adminAuditStore = require("../lib/adminAuditStore");
const { adminRateLimit } = require("../middleware/adminRateLimit");
const { requireAdmin2fa, requireStepUp, stepUpHandler, stepUpRenewHandler, stepUpPasskeyOptionsHandler, stepUpMethodsHandler } = require("../middleware/adminSecondFactor");
const adminPermissions = require("../lib/adminPermissions");
const { apiError, apiText } = require("../lib/apiError");
const router = express.Router();

// Descall+ / Ultra: refused attempts on /premium are logged (before the chain answers 401/403).
router.use("/premium", require("./adminPremium").logDenied);
router.use(requireAuth, requireAdmin, adminRateLimit, requireAdmin2fa);
// İşlem kaydı: each audit entry written during this request carries masked IP, user agent, request id, endpoint.
router.use(require("../lib/auditRuntime").contextMiddleware);
// Yönetici güvenliği (3.2.0): a fresh code for every change; see middleware/adminSecondFactor.js.
// Passkey as the step-up (Dec 2026): which methods this admin has, and assertion options
// for the admin's own passkeys (the assertion itself goes to POST /step-up { passkey }).
router.get("/step-up/methods", stepUpMethodsHandler);
router.post("/step-up/passkey/options", stepUpPasskeyOptionsHandler);
router.post("/step-up", stepUpHandler);
// Desktop admin window: keeps its step-up token alive until the window closes (max 12 h per code).
router.post("/step-up/renew", (req, res) => stepUpRenewHandler(req, res));
router.use(requireStepUp);
// Yetkili yöneticiler (3.3.0): each admin only opens the sections the owner granted.
router.use(adminPermissions.requireAdminSection);
router.use(require("./adminStaff"));
// Yönetici bildirimleri: the panel bell inbox and the Bildirimler card (own list / prefs only).
router.use(require("./adminNotify"));
// İşlem kaydı (section audit, Draft B "Konsol"): merged list, summary, anomalies, undo, views, rules, export.
router.use(require("./adminAuditConsole"));
router.use(require("./adminAccess"));
router.use(require("./adminAppeals"));
// Moderasyon İşlem masası (section moderation): templates, escalation rules, sanctions, history, flagged queue, word filter.
router.use(require("./adminModerationDesk"));
// Medya güvenliği (section moderation): flagged uploads, blurred previews, approve / remove / sanctioned.
router.use(require("./adminMediaSafety"));
router.use(require("./adminErrors"));
// Performans (owner pick Draft A "Konsol"): real-user metrics + Lighthouse CI.
router.use(require("./adminPerf"));
// Sunucu inceleme (section serverReview): metadata lists, channel text only behind purpose + reason + audit.
router.use(require("./adminServerReview"));
// Oyunlar / Kredi (section casino): player workspace, ledger, hand history, limits, statistics.
router.use(require("./adminCasino"));
router.use(require("./adminGrowth"));
// Ses kalitesi (section voiceQuality): call telemetry counters, GET /voice-quality.
router.use(require("./adminVoiceQuality"));
// Davet ödülleri (growth phase 4, 4A): control board, holds / revokes with undo, rules.
router.use(require("./adminInvites"));
// Growth 3B "Yeniden kazanma" console (section "retention").
router.use(require("./adminReengage"));
// Kayıt İstatistikleri (3.0.0), admin-only like everything below.
router.use("/signup-stats", require("./adminSignupStats"));
router.use(require("./adminPeople"));
// Hesabı yönet (owner only): username, display name, e-mail, temporary password.
router.use(require("./adminAccountManage"));
router.use(require("./adminAgent"));
router.use(require("./adminOverview"));
// Eğlence Köşesi (admin page "fun", Genel Bakış gate): /overview/fun (section overview), owner-only goal write.
router.use(require("./adminFun"));
// Kuyruk SLA'ları (counts strip, timings, owner-edited targets) and KVKK talepleri.
router.use(require("./adminQueues"));
router.use(require("./adminPrivacyRequests"));
router.use(require("./adminMaintenance"));
// Yardım Merkezi (section helpCenter, owner grants it): support.descall.com articles, translations, status incidents.
router.use(require("./adminHelpCenter"));
router.use(require("./adminPromo"));
// Mağaza (remake): catalog desk, storefront, campaigns, gifts, reconciliation fixes.
router.use(require("./adminShopDesk"));
router.use(require("./adminSpecialBadges"));
// Bug Avcısı (section feedback): confirm a real bug, duplicates, undo, leaderboard.
router.use(require("./adminBugHunter"));
// Canlı popup (section livepopup): live tracking, schedule, recall, receipts, templates.
router.use(require("./adminLivePopup"));
// Güvenlik Merkezi (section security): score, live threat feed, emergency locks, settings history.
router.use(require("./adminSecurity"));
// Sistem (section system, Draft A "Kontrol merkezi"): health, flag rollout, kill switches, safe restart.
router.use(require("./adminSystem"));
// Operasyon (section "ops"): jobs, database breaker, rate-limit refusals, runtime per node.
router.use(require("./adminOps"));
// Masaüstü geçişi (Electron -> Tauri rollout console): a tab of Operasyon, section "ops".
router.use(require("./adminDesktopMigration"));
// Descall Yılın (yearly recap): batch status for "ops", owner-only (re)compute.
router.use(require("./adminYearRecap"));
// Duyurular (section announcements): board, list + inspector, composer, templates, languages, approvals.
router.use(require("./adminAnnouncements"));
// Topluluk çevirileri (draft C): translation editor of the localized servers ("announcements" section).
router.use(require("./adminServerTranslations"));
// Descall+ / Descall Ultra (docs/premium/CONTRACT.md), section "premium".
// Descall+ 2.0 workspace (draft 5B section 4): before /premium so its own paths win.
router.use("/premium/plus", require("./adminPlus"));
router.use("/premium", require("./adminPremium"));
// Admin Token (owner only): tokens, usage, alerts, auto-pause, and GET /openapi.json.
router.use(require("./adminTokens"));
// Sunucu Ağı (hybrid server, owner only): routes/adminNodes.js.
router.use(require("./adminNodes"));
// Apple Watch games (owner only, section "games"): best scores synced from the watch.
router.use(require("./adminWatchGames"));

router.get("/directory", async (req, res) => {
  try {
    const plan = parseDirectoryQuery(req.query);
    const io = getIo(req);
    pruneDeadPresence(state.presence, io);
    const roster = summarizePresence(state.presence, { io });
    const onlineIds = (roster.live || []).map((row) => String(row.id));
    const summary = await loadDirectorySummary(supabase, plan.nowIso);
    summary.online = roster.connectedCount || 0;
    const page = await loadDirectoryPage(supabase, plan, onlineIds);
    const users = (page.rows || []).map((row) =>
      mapDirectoryUser(row, {
        presence: getPresenceEntry(state.presence, row.id),
        live: onlineIds.includes(String(row.id)),
        bannedMemory: state.bannedUserIds.has(row.id),
        now: new Date(plan.nowIso),
      })
    );
    const filtered = page.filtered || 0;
    res.json({
      summary,
      users,
      total: summary.total,
      filtered,
      page: plan.page,
      limit: plan.limit,
      pages: Math.max(1, Math.ceil(filtered / plan.limit)),
    });
  } catch (err) {
    console.error("[admin] directory error:", err?.message || err);
    res.status(500).json({ error: "Failed to load the user directory." });
  }
});

function getIo(req) {
  return req.app.get("io");
}

function audit(actor, action, target, meta) {
  return state.appendAudit(actor.id, actor.username, action, target, meta);
}

router.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    uptime: process.uptime(),
    maintenanceMode: state.systemConfig.maintenanceMode,
    chatFrozen: state.systemConfig.chatFrozen,
  });
});

router.get("/attribution", async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from("users")
      .select(
        "created_at, signup_at, auth_method, first_touch_source, first_touch_medium, first_touch_campaign, first_touch_gclid"
      );
    if (error) {
      if (isMissingColumnError(error)) {
        return res.json({
          totalSignups: 0,
          bySource: {},
          byAuthMethod: {},
          byCampaign: {},
          byDay: {},
          sourceAuthMatrix: {},
          googleAdsSignups: 0,
          googleAdsShare: 0,
          unavailable: true,
        });
      }
      return res.status(500).json({ error: error.message });
    }
    return res.json(aggregateAttributionStats(data || []));
  } catch (err) {
    return res.status(500).json({ error: "Failed to load attribution stats." });
  }
});

// Analitik (Dec 2026 gap analysis item 7): one users read, visitor rows summed in SQL,
// single-flight cache of 5 minutes (lib/adminAnalytics.js).
router.get("/analytics", async (_req, res) => {
  try {
    res.set("Cache-Control", "no-store");
    return res.json(await require("../lib/adminAnalytics").getAnalytics());
  } catch (err) {
    if (err?.code === "TIMEOUT") return res.status(503).json(apiError("Analytics timed out. Please try again."));
    console.error("[admin] analytics:", err?.message || err);
    return res.status(500).json(apiError("Failed to load analytics."));
  }
});

router.get("/users/:id/analytics", async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("users")
      .select(
        "id, username, email, created_at, signup_at, last_seen, auth_method, first_touch_source, last_touch_source, first_touch_campaign, first_touch_medium, signup_device, signup_browser, signup_os, signup_country, first_app_opened_at, first_action_at, first_message_at, first_touch_referrer, first_touch_landing_page, suspicious_signup"
      )
      .eq("id", req.params.id)
      .maybeSingle();
    if (error) {
      if (isMissingColumnError(error)) return res.status(404).json({ error: "Analytics columns are not ready." });
      return res.status(500).json({ error: error.message });
    }
    if (!data) return res.status(404).json({ error: "User not found." });
    return res.json({
      user: data,
      timeline: buildUserTimeline(data),
    });
  } catch (err) {
    return res.status(500).json({ error: "Failed to load user analytics." });
  }
});

router.get("/users", async (req, res) => {
  try {
    const q = String(req.query.q || "").trim();
    const page = Math.max(0, parseInt(req.query.page || "0", 10) || 0);
    const limit = Math.min(500, Math.max(1, parseInt(req.query.limit || "200", 10) || 200));
    const from = page * limit;
    const to = from + limit - 1;

    let query = supabase
      .from("users")
      .select("id, username, display_name, created_at, avatar_url, is_admin, last_seen", { count: "exact" });
    if (q) {
      query = query.ilike("username", `%${escapeLike(q)}%`);
    }
    const { data, error, count } = await query.order("username", { ascending: true }).range(from, to);
    if (error) return res.status(500).json({ error: error.message });

    pruneDeadPresence(state.presence, getIo(req));

    const rows = (data || []).map((u) => {
      const isAdmin = Boolean(u.is_admin) || u.username === "admin";
      // Keep in-memory role map in sync with durable DB flag
      if (isAdmin) state.userRoles.set(u.id, "admin");
      else if (state.userRoles.get(u.id) === "admin") state.userRoles.set(u.id, "user");
      const role = isAdmin ? "admin" : (state.userRoles.get(u.id) || "user");
      const lastSeen =
        state.userLastLoginAt.get(u.id) ||
        state.lastSeenByUserId.get(u.id) ||
        u.last_seen ||
        null;
      return {
        ...u,
        displayName: u.display_name || u.username,
        is_admin: isAdmin,
        isOnline: Boolean(getPresenceEntry(state.presence, u.id)) || isRecentlySeen(lastSeen),
        last_seen: lastSeen,
        banned: state.bannedUserIds.has(u.id),
        role,
        lastLoginAt: lastSeen,
        onlineMsTotal: state.userOnlineAccumMs.get(u.id) || 0,
      };
    });

    res.json({ users: rows, total: count ?? rows.length, page, limit });
  } catch (e) {
    res.status(500).json({ error: "Failed to list users." });
  }
});

/** Recently active + newly joined boards for the admin panel. */
router.get("/member-pulse", async (req, res) => {
  try {
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit || "40", 10) || 40));

    const [joinedRes, activeRes] = await Promise.all([
      supabase
        .from("users")
        .select("id, username, display_name, avatar_url, created_at, last_seen, is_admin")
        .order("created_at", { ascending: false })
        .limit(limit),
      supabase
        .from("users")
        .select("id, username, display_name, avatar_url, created_at, last_seen, is_admin")
        .not("last_seen", "is", null)
        .order("last_seen", { ascending: false })
        .limit(limit),
    ]);

    if (joinedRes.error) return res.status(500).json({ error: joinedRes.error.message });
    if (activeRes.error) return res.status(500).json({ error: activeRes.error.message });

    const io = getIo(req);
    pruneDeadPresence(state.presence, io);
    const roster = summarizePresence(state.presence, { io });

    const enrich = (u) => {
      const lastSeen =
        state.userLastLoginAt.get(u.id) ||
        state.lastSeenByUserId.get(u.id) ||
        u.last_seen ||
        null;
      const p = getPresenceEntry(state.presence, u.id);
      const live = Boolean(p) && (!io || roster.live.some((row) => row.id === String(u.id)));
      return {
        id: u.id,
        username: u.username,
        display_name: u.display_name || null,
        displayName: u.display_name || u.username,
        avatar_url: u.avatar_url || p?.avatar_url || null,
        created_at: u.created_at || null,
        last_seen: lastSeen,
        is_admin: Boolean(u.is_admin) || u.username === "admin",
        isOnline: live || isRecentlySeen(lastSeen),
        status: live ? (p?.status || "online") : (isRecentlySeen(lastSeen) ? "online" : "offline"),
      };
    };

    const newlyJoined = (joinedRes.data || []).map(enrich);

    const liveRows = (roster.live || []).map((row) => {
      const p = getPresenceEntry(state.presence, row.id);
      return {
        id: row.id,
        username: row.username || p?.username || state.usernameById.get(row.id) || "?",
        display_name: null,
        displayName: row.username || p?.username || state.usernameById.get(row.id) || "?",
        avatar_url: row.avatar_url || p?.avatar_url || null,
        created_at: null,
        last_seen: state.userLastLoginAt.get(row.id) || state.lastSeenByUserId.get(row.id) || new Date().toISOString(),
        is_admin: state.userRoles.get(row.id) === "admin" || p?.username === "admin",
        isOnline: true,
        status: row.status || "online",
      };
    });

    const recentlyActive = mergeRecentlyActive({
      liveRows,
      dbRows: (activeRes.data || []).map(enrich),
      limit,
    });

    const dbOnline = await fetchRecentOnlineRows(supabase, { timeoutMs: 5000 });
    const online = mergeOnlineSignal({ liveRows: roster.live, dbRows: dbOnline });

    res.json({
      newlyJoined,
      recentlyActive,
      onlineCount: online.connectedCount,
      connectedCount: online.connectedCount,
      visibleCount: online.visibleCount,
      invisibleCount: online.invisibleCount,
      statusCounts: online.statusCounts,
      generatedAt: new Date().toISOString(),
    });
  } catch (e) {
    res.status(500).json({ error: "Failed to load member pulse." });
  }
});

router.get("/users/:id", async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("users")
      .select("id, username")
      .eq("id", req.params.id)
      .maybeSingle();
    if (error) return res.status(500).json({ error: error.message });
    if (!data) return res.status(404).json({ error: "User not found." });

    const p = state.presence.get(data.id);
    res.json({
      user: data,
      presence: p
        ? { status: p.status, socketId: p.socketId }
        : { status: "offline", socketId: null },
      banned: state.bannedUserIds.has(data.id),
      role: state.userRoles.get(data.id) || "user",
      friends: state.friends.get(data.id) ? [...state.friends.get(data.id)] : [],
      lastLoginAt: state.userLastLoginAt.get(data.id) || null,
      onlineMsTotal: state.userOnlineAccumMs.get(data.id) || 0,
    });
  } catch (e) {
    res.status(500).json({ error: "Failed to load user." });
  }
});

/**
 * Accounts are never created or hard-deleted from the admin panel (polish admin-b-01):
 * these routes sat behind the read-only "Kullanicilar" (directory) section, so any
 * legacy admin could delete the owner. Nothing in the panel used them.
 */
const ACCOUNT_ROUTES_GONE = () =>
  apiError("Accounts are not created or deleted from the admin panel.", null, { code: "ACCOUNT_ROUTE_REMOVED" });
router.post("/users", (_req, res) => res.status(410).json(ACCOUNT_ROUTES_GONE()));

router.patch("/users/:id", async (req, res) => {
  try {
    const { role } = req.body || {};
    // 3.3.0: no moderator role. "admin" / "user" go through the owner-only
    // make-admin / remove-admin flow so section grants stay consistent.
    if (role === "mod") {
      return res.status(400).json({ error: "The moderator role was removed. Make them an admin and give section access.", code: "ROLE_REMOVED" });
    }
    if (role === "admin" || role === "user") {
      if (!(await userIsSuperAdmin(req))) {
        return res.status(403).json({ error: "Only the super admin can change admin roles." });
      }
      const result = await setAdminFlag(req, req.params.id, role === "admin");
      if (!result.ok) return res.status(result.status).json({ error: result.error });
    }
    notifyAdminRoom(getIo(req), { type: "user_patch", id: req.params.id });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: "Patch failed." });
  }
});

/**
 * Owner-only: grant or remove admin. A new admin starts with only Genel Bakış;
 * the owner grants sections in Yöneticiler (routes/adminStaff.js).
 */
async function setAdminFlag(req, userId, makeAdmin) {
  if (!makeAdmin && userId === req.user.id) return { ok: false, status: 400, error: "Cannot remove your own admin." };
  const { data: target } = await supabase.from("users").select("username, is_admin").eq("id", userId).maybeSingle();
  if (!target) return { ok: false, status: 404, error: "User not found." };
  if (!makeAdmin && target.username === "admin") return { ok: false, status: 400, error: "The owner account stays admin." };
  // Re-making an existing admin keeps their sections.
  const patch = makeAdmin && target.is_admin ? { is_admin: true } : { is_admin: makeAdmin, admin_permissions: makeAdmin ? [] : null };
  let res = await supabase.from("users").update(patch).eq("id", userId).select("id, username, avatar_url, is_admin").single();
  if (res.error && /admin_permissions/.test(String(res.error.message || ""))) {
    res = await supabase.from("users").update({ is_admin: makeAdmin }).eq("id", userId).select("id, username, avatar_url, is_admin").single();
  }
  if (res.error || !res.data) return { ok: false, status: 500, error: "Could not update admin role." };
  state.userRoles.set(userId, makeAdmin ? "admin" : "user");
  adminPermissions.invalidate(userId);
  audit(req.user, makeAdmin ? "make_admin" : "remove_admin", userId, { username: res.data.username });
  const io = getIo(req);
  io?.to(`user:${userId}`)?.emit("user:updated", { is_admin: makeAdmin });
  notifyAdminRoom(io, { type: "user_admin", id: userId, is_admin: makeAdmin });
  try {
    const adminNotify = require("../lib/adminNotify");
    adminNotify.invalidateAdmins();
    // A new admin hears about it on their phone; the recipients list reloads first.
    if (makeAdmin && !target.is_admin) setTimeout(() => adminNotify.emit("staffAdded", { to: [String(userId)], dedupeKey: String(userId) }), 0);
  } catch {
    /* notifications never block the role change */
  }
  return { ok: true, user: res.data };
}

// Durable make/remove admin — used by AdminPanel Users tab
router.put("/make-admin/:userId", requireSuperAdmin, async (req, res) => {
  try {
    const result = await setAdminFlag(req, req.params.userId, true);
    if (!result.ok) return res.status(result.status).json({ success: false, error: result.error });
    return res.json({ success: true, user: result.user });
  } catch {
    return res.status(500).json({ success: false, error: "Could not update admin role." });
  }
});

router.put("/remove-admin/:userId", requireSuperAdmin, async (req, res) => {
  try {
    const result = await setAdminFlag(req, req.params.userId, false);
    if (!result.ok) return res.status(result.status).json({ success: false, error: result.error });
    return res.json({ success: true, user: result.user });
  } catch {
    return res.status(500).json({ success: false, error: "Could not update admin role." });
  }
});

router.delete("/users/:id", (_req, res) => res.status(410).json(ACCOUNT_ROUTES_GONE()));

router.get("/moderation/meta", (_req, res) => {
  res.json({
    categories: moderation.MOD_CATEGORIES,
    timeoutPresets: moderation.TIMEOUT_PRESETS,
    banPresets: moderation.BAN_PRESETS,
  });
});

router.get("/moderation/active", async (_req, res) => {
  try {
    res.json(await moderation.listActiveSanctions());
  } catch (e) {
    res.status(500).json({ error: e.message || "Failed to load sanctions." });
  }
});

router.get("/moderation/history", async (req, res) => {
  try {
    const history = await moderation.listHistory({
      limit: parseInt(req.query.limit || "80", 10) || 80,
      targetUserId: req.query.userId || undefined,
    });
    res.json({ history });
  } catch (e) {
    res.status(500).json({ error: e.message || "Failed to load history." });
  }
});

router.post("/users/:id/ban", async (req, res) => {
  try {
    const id = req.params.id;
    if (id === req.user.id) return res.status(400).json({ error: "Cannot ban yourself." });
    const target = await banExperience.banTarget(id);
    if (!target.found) return res.status(404).json({ error: "User not found." });
    if (target.protected) return res.status(403).json({ ...banExperience.ADMIN_PROTECTED });
    const body = req.body || {};
    // A reason is required (lib/sanctionReason.js); only the Watch bridge gets "Watch" as default.
    const why = resolveSanctionReason(req);
    if (!why.ok) return res.status(400).json(apiError("Choose a reason for the ban.", null, { code: why.code }));
    const result = await banExperience.performBan({
      io: getIo(req),
      actor: req.user,
      targetUserId: id,
      username: target.row?.username || null,
      category: why.category,
      otherText: why.otherText,
      message: body.message,
      presetId: body.presetId || "permanent",
      durationSeconds: body.durationSeconds,
      ...banExperience.banOptionsFrom(body),
    });
    // Same audit shape as a ban taken from a report (lib/moderationAuditMeta).
    audit(req.user, "ban", id, { ...banAuditMeta(result, { auditLink: body.auditLink }), ...(why.defaulted ? { reasonDefaulted: why.defaulted } : {}) });
    notifyAdminRoom(getIo(req), { type: "ban", userId: id, ...result });
    res.json({ ok: true, ...result });
  } catch (e) {
    console.error("[ban]", e);
    res.status(500).json({ error: e.message || "Ban failed." });
  }
});

router.post("/users/:id/unban", async (req, res) => {
  try {
    const id = req.params.id;
    await moderation.revokeBan({
      targetUserId: id,
      actorUserId: req.user.id,
      note: req.body?.note,
    });
    audit(req.user, "unban", id, {});
    notifyAdminRoom(getIo(req), { type: "unban", userId: id });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message || "Unban failed." });
  }
});

router.post("/users/:id/timeout", async (req, res) => {
  try {
    const id = req.params.id;
    if (id === req.user.id) return res.status(400).json({ error: "Cannot timeout yourself." });
    if (await banExperience.targetProtected(id)) return res.status(403).json({ ...banExperience.ADMIN_TARGET_PROTECTED });
    const body = req.body || {};
    const why = resolveSanctionReason(req);
    if (!why.ok) return res.status(400).json(apiError("Choose a reason for the timeout.", null, { code: why.code }));
    const result = await moderation.applyTimeout({
      targetUserId: id,
      actorUserId: req.user.id,
      category: why.category,
      otherText: why.otherText,
      message: body.message,
      presetId: body.presetId,
      durationSeconds: body.durationSeconds,
    });
    const io = getIo(req);
    io.to(`user:${id}`).emit("system:timeout", result);
    // Kullanıcı dosyası: "Kullanıcıya bildirim gönder" also leaves a bell notification
    // (the admin's note as the body, else the standard line). Off = only the in-app lock.
    const notify = body.notify === true;
    if (notify) {
      try {
        const { pushNotification } = require("../socket/handlers");
        pushNotification(io, id, {
          type: "moderation_timeout",
          titleKey: "bot.notify.timeoutTitle",
          ...(result.message ? { body: result.message } : { bodyKey: "bot.notify.timeoutBody" }),
          meta: { until: result.until, category: result.category },
        });
      } catch {
        /* the notification is best effort; the timeout itself is applied */
      }
    }
    audit(req.user, "timeout", id, { ...timeoutAuditMeta(result, { notified: notify }), ...(why.defaulted ? { reasonDefaulted: why.defaulted } : {}) });
    notifyAdminRoom(io, { type: "timeout", userId: id, ...result });
    // Kademe kuralları: what the escalation rules say after this timeout (suggestion only for admins).
    const escalation = await require("../lib/moderationDesk")
      .afterSanction({ io, userId: id, category: result.category, actionType: "timeout", appliedSeconds: result.durationSeconds })
      .catch(() => null);
    res.json({ ok: true, ...result, escalation });
  } catch (e) {
    console.error("[timeout]", e);
    res.status(400).json({ error: e.message || "Timeout failed." });
  }
});

router.post("/users/:id/untimeout", async (req, res) => {
  try {
    const id = req.params.id;
    await moderation.revokeTimeout({
      targetUserId: id,
      actorUserId: req.user.id,
      note: req.body?.note,
    });
    const io = getIo(req);
    io.to(`user:${id}`).emit("system:timeout:cleared", { ok: true });
    audit(req.user, "untimeout", id, {});
    notifyAdminRoom(io, { type: "untimeout", userId: id });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message || "Remove timeout failed." });
  }
});

router.post("/users/:id/kick", async (req, res) => {
  const id = req.params.id;
  try {
    if (await banExperience.targetProtected(id)) return res.status(403).json({ ...banExperience.ADMIN_TARGET_PROTECTED });
  } catch {
    return res.status(500).json({ error: "Internal server error." });
  }
  const body = req.body || {};
  const { category: cat, reason } = moderation.normalizeCategory(body.category, body.otherText || body.reason);
  const message = String(body.message || "").trim() || null;
  kickUser(getIo(req), {
    actorId: req.user.id,
    actorUsername: req.user.username,
    targetUserId: id,
    reason: reason || "Kicked",
    action: "kick",
    category: cat,
    message,
  });
  moderation
    .recordAction({
      actionType: "kick",
      targetUserId: id,
      actorUserId: req.user.id,
      category: cat,
      reason,
      message,
    })
    .catch(() => {});
  res.json({ ok: true });
});

router.patch("/users/:id/status", (req, res) => {
  const { status } = req.body || {};
  const allowed = ["online", "idle", "dnd", "invisible"];
  if (!allowed.includes(status)) return res.status(400).json({ error: "Invalid status." });
  const p = state.presence.get(req.params.id);
  if (p) {
    p.status = status;
    state.presence.set(req.params.id, p);
    require("../runtime/presenceFanoutInstance").markPresenceDirty(req.params.id);
  }
  audit(req.user, "force_status", req.params.id, { status });
  res.json({ ok: true });
});

router.post("/users/bulk", async (req, res) => {
  const { userIds, action } = req.body || {};
  if (!Array.isArray(userIds)) return res.status(400).json({ error: "userIds array required." });
  const io = getIo(req);
  if (action === "ban" || action === "kick") {
    // Owner and admin accounts are never banned or kicked: refuse the whole batch.
    const protectedIds = [];
    for (const id of userIds) {
      if (typeof id !== "string" || id === req.user.id) continue;
      if ((await banExperience.banTarget(id)).protected) protectedIds.push(id);
    }
    if (protectedIds.length) {
      return res.status(403).json({ ...banExperience.ADMIN_PROTECTED, userIds: protectedIds });
    }
  }
  // Ban and kick need a reason like the single routes; it is recorded on every target.
  let why = { ok: true, category: "other", otherText: null, defaulted: null };
  if (action === "ban" || action === "kick") {
    why = resolveSanctionReason(req);
    if (!why.ok) return res.status(400).json(apiError("Choose a reason for the bulk action.", null, { code: why.code }));
  }
  const reasonText = why.otherText || moderation.normalizeCategory(why.category, null).reason;
  const banOptions = banExperience.banOptionsFrom(req.body || {});
  const done = [];
  let n = 0;
  for (const id of userIds) {
    if (typeof id !== "string" || id === req.user.id) continue;
    if (action === "ban") {
      const result = await banExperience.performBan({
        io,
        actor: req.user,
        targetUserId: id,
        category: why.category,
        otherText: why.otherText,
        message: typeof req.body?.message === "string" ? req.body.message : null,
        presetId: req.body?.presetId || "permanent",
        durationSeconds: req.body?.durationSeconds,
        ...banOptions,
      });
      audit(req.user, "ban", id, { category: result.category, reason: result.reason, expiresAt: result.expiresAt, bulk: true, ...(why.defaulted ? { reasonDefaulted: why.defaulted } : {}) });
      done.push(id);
      n++;
    } else if (action === "unban") {
      await moderation.revokeBan({
        targetUserId: id,
        actorUserId: req.user.id,
        note: "Bulk unban",
      });
      audit(req.user, "unban", id, { bulk: true });
      done.push(id);
      n++;
    } else if (action === "kick") {
      kickUser(io, { actorId: req.user.id, actorUsername: req.user.username, targetUserId: id, reason: reasonText || "Bulk kick", action: "kick", category: why.category });
      done.push(id);
      n++;
    }
  }
  audit(req.user, "bulk", action, { count: n, userIds: done.slice(0, 50), ...(action === "ban" || action === "kick" ? { category: why.category, reason: reasonText } : {}) });
  res.json({ ok: true, affected: n });
});

router.get("/users/:id/activity", (req, res) => {
  const id = req.params.id;
  const tail = state.auditLog.filter((e) => e.target === id || e.actorId === id).slice(0, 100);
  res.json({
    lastLoginAt: state.userLastLoginAt.get(id) || null,
    onlineMsTotal: state.userOnlineAccumMs.get(id) || 0,
    sessionStartMs: state.userSessionStartMs.get(id) || null,
    audit: tail,
  });
});

function presenceUserIds(req) {
  pruneDeadPresence(state.presence, getIo(req));
  return [...state.presence.keys()].map(String);
}

function lastSeenExtras() {
  const extras = {};
  for (const [id, at] of state.lastSeenByUserId || []) extras[id] = at;
  for (const [id, at] of state.userLastLoginAt || []) {
    if (!extras[id]) extras[id] = at;
  }
  return extras;
}

router.get("/activity/leaderboard", async (req, res) => {
  try {
    const sort = String(req.query.sort || "messages") === "activity" ? "activity" : "messages";
    const windowKey = ["24h", "7d", "30d", "all"].includes(String(req.query.window || ""))
      ? String(req.query.window)
      : "all";
    const limit = Math.min(100, parseInt(req.query.limit || "50", 10) || 50);
    const payload = await insights.getLeaderboard({
      sort,
      windowKey,
      limit,
      presenceIds: presenceUserIds(req),
      lastSeenExtras: lastSeenExtras(),
    });
    res.json(payload);
  } catch (e) {
    console.error("[ADMIN] leaderboard failed:", e);
    res.status(500).json({ error: e.message || "Failed to load leaderboard." });
  }
});

// DM inceleme (3.7.1, section dmReview). The privacy policy allows reading a
// conversation only for a report, a security investigation or a legal request,
// so the list is metadata only and the text of one conversation is returned by
// POST /dm/:key/view with a written reason (step-up code, audited). There is no
// bulk export of everyone's messages.
const DM_VIEW_PURPOSES = Object.freeze(["report", "security", "legal"]);

router.get("/dm/conversations", async (req, res) => {
  try {
    const payload = await insights.listDmConversations({ presenceIds: presenceUserIds(req) });
    const userId = String(req.query.userId || "");
    if (userId) payload.conversations = payload.conversations.filter((c) => c.users.some((u) => String(u.id) === userId));
    res.set("Cache-Control", "no-store");
    res.json(payload);
  } catch (e) {
    console.error("[ADMIN] dm conversations failed:", e);
    res.status(500).json({ error: "Could not load the DM list." });
  }
});

router.post("/dm/:key/view", async (req, res) => {
  const purpose = String(req.body?.purpose || "");
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 300) : "";
  if (!DM_VIEW_PURPOSES.includes(purpose)) return res.status(400).json({ error: "Choose a review reason.", code: "DM_VIEW_PURPOSE" });
  if (reason.length < 10) return res.status(400).json({ error: "Write the reason in at least 10 characters.", code: "DM_VIEW_REASON" });
  try {
    const key = decodeURIComponent(req.params.key);
    const payload = await insights.listDmThread(key);
    audit(req.user, "dm_view", payload.key, {
      purpose,
      reason,
      users: payload.users.map((u) => u.username),
      messages: payload.messages.length,
    });
    res.set("Cache-Control", "no-store");
    res.json({
      ...payload,
      messages: payload.messages.map(({ preview, ...m }) => {
        const media = String(m.mediaType || "").toLowerCase();
        const kind = m.isVoice || media === "audio" ? "voice" : media === "image" ? "image" : m.mediaType || m.mediaUrl ? "file" : "text";
        return { ...m, kind, text: kind === "text" || kind === "image" ? m.text : "" };
      }),
      viewedAt: new Date().toISOString(),
    });
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) console.error("[ADMIN] dm view failed:", e);
    res.status(status).json({ error: status === 400 ? "Invalid conversation." : "Could not load the conversation." });
  }
});

// Gruplar (3.7.3): same rule as DMs. /dm/groups* sits under section dmReview.
router.get("/dm/groups", async (_req, res) => {
  try {
    const payload = await insights.listGroupConversations();
    res.set("Cache-Control", "no-store");
    res.json(payload);
  } catch (e) {
    console.error("[ADMIN] group list failed:", e);
    res.status(500).json({ error: "Could not load the group list." });
  }
});

router.post("/dm/groups/:groupId/view", async (req, res) => {
  const purpose = String(req.body?.purpose || "");
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 300) : "";
  if (!DM_VIEW_PURPOSES.includes(purpose)) return res.status(400).json({ error: "Choose a review reason.", code: "DM_VIEW_PURPOSE" });
  if (reason.length < 10) return res.status(400).json({ error: "Write the reason in at least 10 characters.", code: "DM_VIEW_REASON" });
  try {
    const payload = await insights.listGroupThread(req.params.groupId);
    audit(req.user, "group_view", payload.key, { purpose, reason, group: payload.name, messages: payload.messages.length });
    res.set("Cache-Control", "no-store");
    res.json({
      ...payload,
      messages: payload.messages.map((m) => {
        const media = String(m.mediaType || "").toLowerCase();
        const kind = m.isVoice ? "voice" : media === "image" ? "image" : m.mediaType || m.mediaUrl ? "file" : "text";
        return { ...m, kind, text: kind === "text" || kind === "image" ? m.text : "" };
      }),
      viewedAt: new Date().toISOString(),
    });
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) console.error("[ADMIN] group view failed:", e);
    res.status(status).json({ error: status === 404 ? "Group not found." : status === 400 ? "Invalid group." : "Could not load the group." });
  }
});

router.delete("/dm/groups/:groupId/messages/:msgId", async (req, res) => {
  try {
    await insights.deleteGroupMessage(req.params.groupId, req.params.msgId);
    audit(req.user, "group_msg_delete", req.params.msgId, { group: req.params.groupId });
    res.json({ ok: true });
  } catch (e) {
    const status = e.status || 500;
    res.status(status).json({ error: status === 404 ? "The message is not in this group." : status === 400 ? "Invalid group." : "Could not delete the message." });
  }
});

router.delete("/dm/:key", async (req, res) => {
  try {
    const result = await insights.deleteDmThread(decodeURIComponent(req.params.key));
    const parsedKey = decodeURIComponent(req.params.key);
    state.dmHistory.delete(parsedKey);
    audit(req.user, "dm_conv_delete", parsedKey, { removed: result.removed });
    res.json(result);
  } catch (e) {
    const status = e.status || 500;
    res.status(status).json({ error: e.message || "Failed to delete conversation." });
  }
});

router.delete("/dm/:key/messages/:msgId", async (req, res) => {
  try {
    await insights.deleteDmMessage(decodeURIComponent(req.params.key), req.params.msgId);
    const arr = state.dmHistory.get(req.params.key);
    if (arr) {
      state.dmHistory.set(req.params.key, arr.filter((m) => m.id !== req.params.msgId));
    }
    audit(req.user, "dm_msg_delete", req.params.msgId, { conversation: decodeURIComponent(req.params.key) });
    res.json({ ok: true });
  } catch (e) {
    const status = e.status || 500;
    res.status(status).json({ error: status === 404 ? "The message is not in this conversation." : status === 400 ? "Invalid conversation." : "Could not delete the message." });
  }
});

router.get("/system", async (_req, res) => {
  try {
    const nowIso = new Date().toISOString();
    const [settings, bannedRes] = await Promise.all([
      loadSystemSettings(supabase, { timeoutMs: 5000 }),
      withTimeout(
        supabase
          .from("users")
          .select("id")
          .eq("is_banned", true)
          .or("ban_expires_at.is.null,ban_expires_at.gt.\"" + nowIso + "\"")
          .limit(1000),
        5000,
        { data: [], error: { message: "timeout" } }
      ),
    ]);
    applySystemConfigToState(state, settings.config);
    let bannedRows = queryRows(bannedRes, "banned-ids");
    if (bannedRes?.error) {
      const fallback = await withTimeout(
        supabase.from("users").select("id").eq("is_banned", true).limit(1000),
        5000,
        { data: [] }
      );
      bannedRows = queryRows(fallback, "banned-ids-fallback");
    }
    const bannedUserIds = bannedRows.map((row) => row.id).filter(Boolean);
    // Lists, not only counts (the old Content filters box always showed them empty).
    const lists = await withTimeout(require("../lib/moderationDesk").systemLists(), 5000, { profanityWords: [...state.profanityWords], flaggedMessages: [], flaggedCount: state.flaggedMessages.length });
    res.json({
      config: state.systemConfig,
      profanityCount: lists.profanityWords.length,
      profanityWords: lists.profanityWords,
      flaggedCount: lists.flaggedCount,
      flaggedMessages: lists.flaggedMessages,
      bannedUserIds,
      edge: require("../runtime/edgeRuntime").edgeStats(),
    });
  } catch (error) {
    res.json({
      config: state.systemConfig,
      profanityCount: state.profanityWords.size,
      flaggedCount: state.flaggedMessages.length,
      bannedUserIds: [...state.bannedUserIds],
    });
  }
});

router.patch("/system", async (req, res) => {
  // Known keys only (pickConfig); the audit entry and the settings history keep the old
  // and new value of every changed key (lib/systemSettingsChange.js, revertible from
  // Güvenlik Merkezi › Ayar geçmişi). Locks go through /security/locks only.
  const body = { ...(req.body || {}) };
  delete body.securityLocks;
  const io = getIo(req);
  await require("../lib/systemSettingsChange").applySettingsChange({
    patch: body,
    actor: req.user,
    reason: typeof body.reason === "string" ? body.reason : null,
    source: "system",
    action: "system_config",
    io,
  });
  // Each socket gets the flags resolved for its own account (rollout rules, Sistem page).
  require("../lib/systemFlags").emitFeaturesToAll(io);
  require("../runtime/edgeRuntime").broadcastAdvice();
  res.json({ config: state.systemConfig, edge: require("../runtime/edgeRuntime").edgeStats() });
});

router.post("/chat/freeze", async (req, res) => {
  state.systemConfig.chatFrozen = !!req.body?.frozen;
  await persistSystemConfig(supabase, { chatFrozen: state.systemConfig.chatFrozen });
  audit(req.user, "chat_freeze", String(state.systemConfig.chatFrozen), {});
  notifyAdminRoom(getIo(req), { type: "chat_freeze", frozen: state.systemConfig.chatFrozen });
  res.json({ chatFrozen: state.systemConfig.chatFrozen });
});

router.post("/chat/slowmode", async (req, res) => {
  const s = Math.max(0, parseInt(req.body?.seconds || "0", 10) || 0);
  state.systemConfig.slowModeSeconds = s;
  await persistSystemConfig(supabase, { slowModeSeconds: s });
  audit(req.user, "slowmode", String(s), {});
  res.json({ slowModeSeconds: s });
});

router.post("/maintenance", async (req, res) => {
  state.systemConfig.maintenanceMode = !!req.body?.enabled;
  await persistSystemConfig(supabase, { maintenanceMode: state.systemConfig.maintenanceMode });
  audit(req.user, "maintenance", String(state.systemConfig.maintenanceMode), {});
  res.json({ maintenanceMode: state.systemConfig.maintenanceMode });
});

router.post("/profanity", async (req, res) => {
  const w = String(req.body?.word || "").trim();
  if (!w) return res.status(400).json({ error: "word required." });
  // Single source: the Moderasyon word filter (profanity_rules); the legacy list follows it.
  try {
    await require("../lib/contentFilter").addLegacyWord(w, req.user.id);
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message || "Could not add the word.", code: e.code });
  }
  audit(req.user, "profanity_add", w, {});
  res.json({ ok: true, count: state.profanityWords.size });
});

router.delete("/profanity/:word", async (req, res) => {
  try {
    await require("../lib/contentFilter").removeLegacyWord(req.params.word);
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message || "Could not remove the word.", code: e.code });
  }
  audit(req.user, "profanity_remove", req.params.word, {});
  res.json({ ok: true });
});

// Instant notice to everyone lives in Sistem > Yayin (/system/broadcast) now (polish admin-b-11).
router.post("/broadcast", (_req, res) => res.status(410).json(apiError("This tool moved to System.", null, { code: "LEGACY_TOOL_REMOVED" })));

router.get("/popup/recent", (_req, res) => {
  res.json({ entries: popupBroadcast.listRecent(20) });
});

router.post("/popup", (req, res) => {
  // One person only (Kullanici dosyasi). A popup to everyone goes through Canli popup, which
  // has the daily limit, receipts and recall (polish admin-b-11).
  if (!req.body?.targetUserId) {
    return res.status(410).json(apiError("Send popups to everyone from Live popup.", null, { code: "USE_LIVE_POPUP" }));
  }
  const io = getIo(req);
  pruneDeadPresence(state.presence, io);
  const roster = summarizePresence(state.presence, { io });
  const built = popupBroadcast.buildPopupPayload(req.body || {}, { actor: req.user });
  if (!built.ok) return res.status(400).json({ error: built.error, errorKey: built.errorKey, errorVars: built.errorVars });

  // Kullanıcı dosyası: one person only (targetUserId), when they are connected right now.
  const targetUserId = req.body?.targetUserId ? String(req.body.targetUserId) : null;
  const audience = targetUserId ? "user" : req.body?.audience === "visible" ? "visible" : "connected";
  const includeSelf = req.body?.includeSelf !== false;
  const recipients = targetUserId
    ? (roster.live || []).filter((row) => String(row?.id) === targetUserId)
    : popupBroadcast.selectRecipients(roster.live, {
        audience,
        includeSelf,
        actorId: req.user.id,
      });
  if (targetUserId && !recipients.length && !req.body?.preview) {
    return res.status(400).json(apiError("This person is not online right now.", null, { code: "USER_OFFLINE" }));
  }

  if (req.body?.preview) {
    return res.json({
      ok: true,
      preview: true,
      count: recipients.length,
      recipients: recipients.slice(0, 24).map((row) => ({
        id: row.id,
        username: row.username,
        avatar_url: row.avatar_url,
        status: row.status,
      })),
    });
  }

  if (!recipients.length) {
    return res.status(400).json({ error: "No online recipients to send to." });
  }

  const rate = popupBroadcast.checkRateLimit(req.user.id);
  if (!rate.ok) {
    return res.status(429).json({ error: rate.error, retryAfterMs: rate.retryAfterMs });
  }

  const delivered = popupBroadcast.deliverPopup(io, recipients, built.popup);
  const skipped = Math.max(0, recipients.length - delivered);
  popupBroadcast.rememberSend({
    actorId: req.user.id,
    actorUsername: req.user.username,
    popup: built.popup,
    delivered,
    skipped,
    audience,
  });
  audit(req.user, "live_popup", targetUserId || audience, {
    ...(targetUserId ? { single: true } : {}),
    id: built.popup.id,
    title: built.popup.title,
    severity: built.popup.severity,
    delivered,
    skipped,
  });
  notifyAdminRoom(io, { type: "live_popup", delivered, title: built.popup.title });
  res.json({
    ok: true,
    delivered,
    skipped,
    count: recipients.length,
    popup: built.popup,
  });
});

// Disconnecting everyone had no reason, confirm or screen (polish admin-b-15): use
// Sistem > Guvenli yeniden baslat.
router.post("/sockets/kick-all", (_req, res) => res.status(410).json(apiError("This tool moved to System.", null, { code: "LEGACY_TOOL_REMOVED" })));

router.post("/sockets/kick/:userId", (req, res) => {
  kickUser(getIo(req), {
    actorId: req.user.id,
    actorUsername: req.user.username,
    targetUserId: req.params.userId,
    reason: req.body?.reason || "Kicked by admin",
  });
  res.json({ ok: true });
});

router.get("/sockets", (_req, res) => {
  const list = [];
  for (const [userId, p] of state.presence) {
    list.push({ userId, username: p.username, socketId: p.socketId, status: p.status });
  }
  res.json({ sockets: list });
});

// GET /audit lives in routes/adminAuditConsole.js (merged, filtered, paged).

// Legacy Sistem endpoints with no screen (polish admin-b-15): they changed state with no
// reason or audit (cache/clear silently lifted admin DM blocks, cleanup trimmed the audit
// log). Sistem has the safe restart, history and backup now.
const LEGACY_GONE = (_req, res) => res.status(410).json(apiError("This tool moved to System.", null, { code: "LEGACY_TOOL_REMOVED" }));
router.post("/cleanup", LEGACY_GONE);

router.post("/backup", LEGACY_GONE);

// Sistem page: the only restart is the safe one (drain, notify, backup, typed confirm,
// fresh code): POST /system/restart in routes/adminSystem.js.
router.post("/restart", (_req, res) => {
  res.status(410).json(apiError("Use System > Safe restart.", null, { code: "USE_SAFE_RESTART" }));
});

router.get("/snapshot", (req, res) => {
  const io = req.app.get("io");
  if (!io) return res.status(500).json({ error: "IO not ready." });
  res.json(buildSnapshot(io));
});

// Removed legacy tools (Dec 2026 admin gap analysis item 6): the whole friendship graph,
// the in-memory "general chat" messages + export, the in-memory DM block, the old in-memory
// error log tools (Hata Kayıtları reads /error-groups) and /permissions (retired "mod" role).
// Old installed admin builds may still call them, so they answer 410 instead of 404.
router.all(adminPermissions.LEGACY_REMOVED_PATH, (_req, res) =>
  res.status(410).json(apiError("This admin tool was removed.", null, { errorKey: "This admin tool was removed.", code: "LEGACY_TOOL_REMOVED" }))
);

// ========== USER FEEDBACK SYSTEM ==========
// 3.0 Geri Bildirim: one list call carries every row (newest first, capped)
// with the sender card, PLATFORM / SÜRÜM / CİHAZ and the thread; the panel
// filters and counts on the client. Admin-only via router.use(requireAdmin).

async function loadFeedbackUsers(rows) {
  const ids = [...new Set(rows.map((f) => String(f.user_id || "")).filter(Boolean))];
  // Help center guests (support.descall.com) have a keyed "guest:<hash>" owner, not an account.
  const accountIds = ids.filter((id) => !require("../lib/helpCenter/model").isGuestOwner(id));
  const users = new Map();
  const counts = new Map();
  if (!ids.length) return { users, counts };
  try {
    if (accountIds.length) {
      const { data } = await supabase.from("users").select("id, username, display_name, avatar_url, created_at").in("id", accountIds);
      for (const u of data || []) users.set(String(u.id), u);
    }
  } catch { /* card falls back to the stored username */ }
  try {
    const { data } = await supabase.from("user_feedback").select("user_id").in("user_id", ids);
    for (const r of data || []) counts.set(String(r.user_id), (counts.get(String(r.user_id)) || 0) + 1);
  } catch { /* count falls back to 1 */ }
  return { users, counts };
}

router.get("/feedback", async (req, res) => {
  try {
    const { category, priority, status, sort = "newest" } = req.query;
    let query = supabase.from("user_feedback").select("*");
    if (fb.CATEGORIES.includes(category)) query = query.eq("category", category);
    if (fb.PRIORITIES.includes(priority)) query = query.eq("priority", priority);
    if (fb.STATUSES.includes(status)) query = query.eq("status", status);
    const q = fb.safeSearch(req.query.q || "");
    if (q) query = query.or(`message.ilike.%${q}%,username.ilike.%${q}%`);
    // 3.7.19: the Apple Watch asks for a short page (?limit=15); the panel keeps 500.
    const limit = Math.max(1, Math.min(500, Number.parseInt(req.query.limit, 10) || 500));
    query = query.order("created_at", { ascending: sort === "oldest" }).limit(limit);
    const { data: rows, error } = await query;
    if (error) throw error;
    const { users, counts } = await loadFeedbackUsers(rows || []);
    const feedbacks = (rows || []).map((f) => fb.shapeFeedback(f, users, counts));
    res.json({ feedbacks, total: feedbacks.length, stats: fb.statsOf(feedbacks) });
  } catch (error) {
    console.error("[Admin] Failed to load feedback:", error?.message || error);
    res.status(500).json({ error: "Could not load feedback." });
  }
});

router.get("/feedback/stats", async (req, res) => {
  try {
    const { data, error } = await supabase.from("user_feedback").select("status, category, priority, viewed");
    if (error) throw error;
    res.json(fb.statsOf(data || []));
  } catch (error) {
    console.error("[Admin] Failed to load feedback stats:", error?.message || error);
    res.status(500).json({ error: "Could not load statistics." });
  }
});

async function reloadFeedback(id) {
  const { data, error } = await supabase.from("user_feedback").select("*").eq("id", id).maybeSingle();
  if (error || !data) return null;
  const { users, counts } = await loadFeedbackUsers([data]);
  return fb.shapeFeedback(data, users, counts);
}

// Status / priority / category only; each change leaves a system line in the thread.
router.patch("/feedback/:id", async (req, res) => {
  try {
    const patch = fb.sanitizePatch(req.body);
    if (!Object.keys(patch).length) return res.status(400).json({ error: "No valid change." });
    const { data: cur, error: getError } = await supabase
      .from("user_feedback").select("id, user_id, status, priority, admin_replies").eq("id", req.params.id).maybeSingle();
    if (getError) throw getError;
    if (!cur) return res.status(404).json({ error: "Feedback not found." });
    const lines = fb.systemLines(cur, patch, req.user.username);
    const before = { status: cur.status, priority: cur.priority, userId: cur.user_id, id: cur.id };
    const update = { ...patch, updated_at: new Date().toISOString() };
    if (lines.length) update.admin_replies = [...(Array.isArray(cur.admin_replies) ? cur.admin_replies : []), ...lines];
    const { error } = await supabase.from("user_feedback").update(update).eq("id", req.params.id);
    if (error) throw error;
    // A confirmed bug marked resolved: the sender gets "Düzeltildi" (and linked duplicates too)
    // from lib/bugHunter instead of the generic status notification. An unconfirmed bug report
    // marked resolved earns its sender the Bug Hunter badge (fixed.award) next to the generic one.
    const guest = require("../lib/helpCenter/model").isGuestOwner(before.userId);
    const fixed = patch.status === "resolved" && patch.status !== before.status && !guest
      ? await require("../lib/bugHunter/service").onResolved({ feedbackId: before.id, actor: req.user, io: getIo(req) }).catch(() => ({ handled: false }))
      : { handled: false };
    if (patch.status && patch.status !== before.status && guest) {
      // Help center guest: no account to notify, the update goes by e-mail.
      supabase.from("user_feedback").select("id, subject, details").eq("id", before.id).maybeSingle()
        .then(({ data }) => data && require("../lib/helpCenter/mail").sendGuestStatus(data, patch.status))
        .catch((err) => console.warn("[Admin] guest status mail failed:", err?.message || err));
    } else if (patch.status && patch.status !== before.status && before.userId && !fixed.handled) {
      require("../lib/feedbackNotify").notifyFeedbackStatus(getIo(req), before.userId, { feedbackId: before.id, status: patch.status });
    }
    // İşlem kaydı: one entry per change (status first), never the feedback text.
    for (const field of ["status", "priority"]) {
      if (patch[field] && patch[field] !== before[field]) {
        audit(req.user, `feedback_${field}`, before.userId || null, { feedbackId: before.id, from: before[field] || null, to: patch[field] });
      }
    }
    const award = fixed.award;
    res.json({
      feedback: await reloadFeedback(req.params.id),
      ...(award && (award.awarded || award.owned) ? { bugHunter: { badge: award.awarded ? "new" : "owned", username: award.username || null } } : {}),
    });
  } catch (error) {
    console.error("[Admin] Failed to update feedback:", error?.message || error);
    res.status(500).json({ error: "Could not update the feedback." });
  }
});

router.post("/feedback/:id/view", async (req, res) => {
  try {
    const { error } = await supabase
      .from("user_feedback").update({ viewed: true, viewed_at: new Date().toISOString() }).eq("id", req.params.id);
    if (error) throw error;
    state.appendAudit(req.user.id, req.user.username, "feedback_view", String(req.params.id).slice(0, 80), { feedbackId: String(req.params.id).slice(0, 80) });
    res.json({ success: true });
  } catch (error) {
    console.error("[Admin] Failed to mark feedback as viewed:", error?.message || error);
    res.status(500).json({ error: "Could not mark as read." });
  }
});

// "Kullanıcıya yanıt" (the sender gets a live feedback:reply event) or "Dahili not" (admins only).
router.post("/feedback/:id/reply", async (req, res) => {
  try {
    const text = String(req.body?.text || "").trim().slice(0, 4000);
    const internal = req.body?.internal === true;
    if (!text) return res.status(400).json({ error: "The reply can't be empty." });
    const { data: cur, error: getError } = await supabase
      .from("user_feedback").select("id, user_id, status, subject, details, admin_replies").eq("id", req.params.id).maybeSingle();
    if (getError) throw getError;
    if (!cur) return res.status(404).json({ error: "Feedback not found." });
    const reply = {
      id: fb.newId(), text, internal, isAdmin: true,
      adminId: req.user.id, adminUsername: req.user.username, created_at: new Date().toISOString(),
    };
    const update = {
      admin_replies: [...(Array.isArray(cur.admin_replies) ? cur.admin_replies : []), reply],
      updated_at: new Date().toISOString(),
    };
    if (!internal && cur.status === "new") update.status = "in_progress";
    const { error } = await supabase.from("user_feedback").update(update).eq("id", req.params.id);
    if (error) throw error;
    if (!internal && require("../lib/helpCenter/model").isGuestOwner(cur.user_id)) {
      // Help center guest (support.descall.com): the reply goes by e-mail, never awaited.
      require("../lib/helpCenter/mail").sendGuestReply(cur, text)
        .catch((err) => console.warn("[Admin] guest reply mail failed:", err?.message || err));
    } else if (!internal && cur.user_id) {
      // 3.7.14: live event + in-app notification + iOS push (lib/feedbackNotify.js).
      require("../lib/feedbackNotify").notifyFeedbackReply(getIo(req), cur.user_id, { feedbackId: cur.id, text, subject: cur.subject });
    }
    audit(req.user, internal ? "feedback_note" : "feedback_reply", cur.user_id || null, { feedbackId: cur.id, length: text.length });
    res.json({ reply: fb.shapeReply(reply), feedback: await reloadFeedback(req.params.id) });
  } catch (error) {
    console.error("[Admin] Failed to send reply:", error?.message || error);
    res.status(500).json({ error: "Could not send the reply." });
  }
});

// Deleting removes the sender's whole thread, so it takes a reason and lands in İşlem kaydı.
router.delete("/feedback/:id", async (req, res) => {
  try {
    const reason = String(req.body?.reason ?? req.query?.reason ?? "").trim().slice(0, 300);
    if (reason.length < 3) {
      return res.status(400).json(apiError("Write a reason (at least 3 characters).", null, { code: "REASON_REQUIRED" }));
    }
    const { data: cur, error: getError } = await supabase
      .from("user_feedback").select("id, user_id, category, status, admin_replies").eq("id", req.params.id).maybeSingle();
    if (getError) throw getError;
    if (!cur) return res.status(404).json({ error: "Feedback not found." });
    const { error } = await supabase.from("user_feedback").delete().eq("id", req.params.id);
    if (error) throw error;
    audit(req.user, "feedback_delete", cur.user_id || null, {
      feedbackId: cur.id, category: cur.category || null, status: cur.status || null,
      replies: Array.isArray(cur.admin_replies) ? cur.admin_replies.length : 0, reason,
    });
    res.json({ success: true });
  } catch (error) {
    console.error("[Admin] Failed to delete feedback:", error?.message || error);
    res.status(500).json({ error: "Could not delete the feedback." });
  }
});

// ========== ADDITIONAL ADMIN ROUTES ==========

// Clear cache
router.post("/cache/clear", LEGACY_GONE);

// Archive old logs
router.post("/logs/archive", LEGACY_GONE);

// ==========================================
// CASINO / CREDITS MANAGEMENT API
// ==========================================

// Get all user credits with usernames
router.get("/credits", async (req, res) => {
  try {
    const { data: credits, error: creditsError } = await supabase
      .from("user_credits")
      .select("user_id, credits, total_won, total_lost, games_played, updated_at")
      .order("credits", { ascending: false });

    if (creditsError) throw creditsError;

    // Get usernames for all users
    const userIds = credits?.map(c => c.user_id) || [];
    const { data: users, error: usersError } = await supabase
      .from("users")
      .select("id, username")
      .in("id", userIds);

    if (usersError) throw usersError;

    const userMap = new Map(users?.map(u => [u.id, u.username]) || []);

    const enrichedCredits = credits?.map(c => ({
      ...c,
      username: userMap.get(c.user_id) || "Unknown"
    })) || [];

    res.json({ users: enrichedCredits });
  } catch (error) {
    console.error("[Admin] Error fetching credits:", error);
    res.status(500).json({ error: "Failed to fetch credits." });
  }
});

// Get credits statistics
router.get("/credits/stats", async (req, res) => {
  try {
    const { data: credits, error } = await supabase
      .from("user_credits")
      .select("credits, games_played");

    if (error) throw error;

    const stats = {
      totalCredits: credits?.reduce((sum, c) => sum + (c.credits || 0), 0) || 0,
      totalPlayers: credits?.length || 0,
      totalGames: credits?.reduce((sum, c) => sum + (c.games_played || 0), 0) || 0,
      avgCredits: credits?.length > 0 
        ? Math.round(credits.reduce((sum, c) => sum + (c.credits || 0), 0) / credits.length) 
        : 0
    };

    res.json(stats);
  } catch (error) {
    console.error("[Admin] Error fetching credit stats:", error);
    res.status(500).json({ error: "Failed to fetch credit stats." });
  }
});

// Get game history
router.get("/credits/history", async (req, res) => {
  try {
    const limit = Math.min(500, parseInt(req.query.limit || "100", 10) || 100);
    
    const { data: games, error } = await supabase
      .from("game_history")
      .select("user_id, bet_amount, result, win_amount, played_at")
      .order("played_at", { ascending: false })
      .limit(limit);

    if (error) throw error;

    // Get usernames
    const userIds = [...new Set(games?.map(g => g.user_id) || [])];
    const { data: users } = await supabase
      .from("users")
      .select("id, username")
      .in("id", userIds);

    const userMap = new Map(users?.map(u => [u.id, u.username]) || []);

    const enrichedGames = games?.map(g => ({
      ...g,
      username: userMap.get(g.user_id) || "Unknown"
    })) || [];

    res.json({ history: enrichedGames, games: enrichedGames });
  } catch (error) {
    console.error("[Admin] Error fetching game history:", error);
    res.status(500).json({ error: "Failed to fetch game history." });
  }
});

// Update user credits (add/remove)
router.post("/credits/update", async (req, res) => {
  try {
    const { userId, amount, operation, reason } = req.body;
    const numericAmount = typeof amount === "number" ? amount : Number(amount);

    if (!userId || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({ error: "Invalid userId or amount." });
    }

    if (!["add", "remove"].includes(operation)) {
      return res.status(400).json({ error: "Operation must be 'add' or 'remove'." });
    }

    const delta = Math.floor(numericAmount);
    // Same path as Oyunlar / Kredi: credit lock, ledger row, audit, admin room.
    const { adjustCredits } = require("./adminCasino");
    const out = await adjustCredits(req, {
      userId,
      operation,
      amount: delta,
      reason: String(reason || "").trim().slice(0, 500) || "Admin adjustment",
    });

    res.json({
      success: true,
      userId,
      previousBalance: out.previousBalance,
      newBalance: out.newBalance,
      operation,
      amount: delta
    });
  } catch (error) {
    console.error("[Admin] Error updating credits:", error);
    res.status(500).json({ error: error?.message || "Failed to update credits." });
  }
});

// ============================================================================
// SHOP — catalog management + gifting cosmetics to users
// ============================================================================

const shop = require("../lib/shop");
const descoin = require("../lib/descoin");

// List every item (including inactive) for the admin catalog editor.
router.get("/shop/items", async (_req, res) => {
  try {
    const items = await shop.listAllItems();
    res.json({ items });
  } catch (err) {
    console.error("[Admin] shop items error:", err.message);
    res.status(500).json({ error: "Failed to load shop items." });
  }
});

const SHOP_CATEGORIES = [
  "banner",
  "avatar_frame",
  "profile_background",
  "theme",
  "profile_badge",
  "profile_title",
  "name_effect",
  "avatar_effect",
  "chat_bubble",
  "presence_flare",
  "profile_aura",
  "sound_pack",
  "typing_flare",
  "reaction_burst",
  "call_overlay",
  "countries",
  "profile_color",
];

// Categories that render from a small piece of metadata rather than an
// image/SVG asset — createItem/updateItem still write a placeholder
// asset_url for these (never rendered) to satisfy the NOT NULL column.
const METADATA_ONLY_CATEGORIES = new Set([
  "countries",
  "profile_badge",
  "profile_title",
  "name_effect",
  "avatar_effect",
  "chat_bubble",
  "presence_flare",
  "profile_aura",
  "sound_pack",
  "typing_flare",
  "reaction_burst",
  "call_overlay",
  "profile_color",
]);
const EFFECT_KEY_CATEGORIES = new Set([
  "name_effect",
  "avatar_effect",
  "chat_bubble",
  "presence_flare",
  "profile_aura",
  "sound_pack",
  "typing_flare",
  "reaction_burst",
  "call_overlay",
  "profile_color",
]);

router.post("/shop/items", async (req, res) => {
  try {
    const {
      sku,
      name,
      description,
      category,
      assetUrl,
      previewUrl,
      priceDescoin,
      themeKey,
      badgeIcon,
      titleText,
      effectKey,
      rarity,
      sortOrder,
    } = req.body || {};
    if (!sku || !name || !category || priceDescoin == null) {
      return res.status(400).json({ error: "sku, name, category, and priceDescoin are required." });
    }
    if (!SHOP_CATEGORIES.includes(category)) {
      return res.status(400).json({ error: "Invalid category." });
    }
    if (shop.RETIRED_SHOP_CATEGORIES.has(category)) {
      return res.status(400).json({ error: "This category is retired." });
    }
    if (category === shop.COUNTRY_CATEGORY) {
      // The 245 flags come from the catalogue migration (ISO code, region, kind).
      return res.status(400).json({ error: "Countries are managed by the catalogue migration." });
    }
    if (!METADATA_ONLY_CATEGORIES.has(category) && !assetUrl) {
      return res.status(400).json({ error: "assetUrl is required for this category." });
    }
    if (category === "theme" && !themeKey) {
      return res.status(400).json({ error: "themeKey is required for theme items." });
    }
    if (category === "profile_badge" && !badgeIcon) {
      return res.status(400).json({ error: "badgeIcon is required for profile_badge items." });
    }
    if (category === "profile_title" && !titleText) {
      return res.status(400).json({ error: "titleText is required for profile_title items." });
    }
    if (EFFECT_KEY_CATEGORIES.has(category) && !effectKey) {
      return res.status(400).json({ error: "effectKey is required for this category." });
    }
    const item = await shop.createItem({
      sku,
      name,
      description: description || null,
      category,
      asset_url: assetUrl || "data:,",
      preview_url: previewUrl || assetUrl || null,
      price_descoin: Math.max(0, Math.round(Number(priceDescoin))),
      theme_key: category === "theme" ? themeKey : null,
      badge_icon: category === "profile_badge" ? badgeIcon : null,
      title_text: category === "profile_title" ? titleText : null,
      effect_key: EFFECT_KEY_CATEGORIES.has(category) ? effectKey : null,
      rarity: rarity || "common",
      sort_order: Number(sortOrder) || 0,
    });
    audit(req.user, "shop_item_create", item.id, { sku });
    res.json({ item });
  } catch (err) {
    console.error("[Admin] create shop item error:", err.message);
    res.status(500).json({ error: "Failed to create shop item." });
  }
});

router.patch("/shop/items/:id", async (req, res) => {
  try {
    const {
      name,
      description,
      active,
      priceDescoin,
      previewUrl,
      assetUrl,
      sortOrder,
      rarity,
      themeKey,
      badgeIcon,
      titleText,
      effectKey,
    } = req.body || {};
    const fields = {};
    if (name != null) fields.name = name;
    if (description !== undefined) fields.description = description;
    if (active != null) fields.active = Boolean(active);
    if (priceDescoin != null) fields.price_descoin = Math.max(0, Math.round(Number(priceDescoin)));
    if (previewUrl !== undefined) fields.preview_url = previewUrl;
    if (assetUrl != null) fields.asset_url = assetUrl;
    if (sortOrder != null) fields.sort_order = Number(sortOrder);
    if (rarity != null) fields.rarity = rarity;
    if (themeKey !== undefined) fields.theme_key = themeKey || null;
    if (badgeIcon !== undefined) fields.badge_icon = badgeIcon || null;
    if (titleText !== undefined) fields.title_text = titleText || null;
    if (effectKey !== undefined) fields.effect_key = effectKey || null;
    const item = await shop.updateItem(req.params.id, fields);
    if (!item) return res.status(404).json({ error: "Item not found." });
    audit(req.user, "shop_item_update", item.id, fields);
    res.json({ item });
  } catch (err) {
    console.error("[Admin] update shop item error:", err.message);
    res.status(500).json({ error: "Failed to update shop item." });
  }
});

// DesCoin reconciliation (2.11.2): read-only balance vs ledger comparison.
// Never changes a balance; an admin decides whether to correct drift with /descoin/grant.
router.get("/descoin/reconciliation", async (_req, res) => {
  try {
    const reconcile = require("../lib/descoinReconcile");
    const runs = await reconcile.listRuns(supabase, 14);
    const latest = runs[0] || null;
    const ids = latest ? (latest.mismatches || []).map((m) => m.user_id).filter(Boolean).slice(0, 500) : [];
    let users = {};
    if (ids.length) {
      const { data } = await supabase.from("users").select("id, username, display_name, descoin_frozen").in("id", ids);
      users = Object.fromEntries((data || []).map((u) => [u.id, u]));
    }
    res.json({
      latest: latest && {
        ...latest,
        mismatches: (latest.mismatches || []).map((m) => ({ ...m, user: users[m.user_id] || null })),
      },
      history: runs.map(({ mismatches, ...r }) => r),
    });
  } catch (err) {
    if (/descoin_reconciliation_runs|schema cache|does not exist/i.test(err.message || "")) {
      return res.json({ latest: null, history: [], notInstalled: true });
    }
    console.error("[Admin] descoin reconciliation list error:", err.message);
    res.status(500).json({ error: "Failed to load reconciliation runs." });
  }
});

router.post("/descoin/reconciliation/run", async (req, res) => {
  try {
    const reconcile = require("../lib/descoinReconcile");
    const run = await reconcile.runManual(req.user.id);
    audit(req.user, "descoin_reconcile_run", null, { mismatch_count: run.mismatch_count ?? null, error: run.error || null });
    res.json({ success: !run.error, run: { ...run, mismatches: undefined } });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.status ? err.message : "Reconciliation failed." });
  }
});

// Directly credit or debit a user's DesCoin balance (support / compensation).
// A positive grant can carry an optional `message`, in which case it behaves
// just like gifting an item: the recipient gets a real-time celebratory
// popup naming the admin and showing their note (delivered on next connect
// if they're offline right now), not just a silent balance bump.
const DESCOIN_GRANT_ADMIN_MAX = 1_000_000;
const DESCOIN_GRANT_OWNER_MAX = 10_000_000_000;
router.post("/descoin/grant", async (req, res) => {
  try {
    const { userId, amount, message } = req.body || {};
    const parsedAmount = Math.round(Number(amount));
    if (!userId || !Number.isFinite(parsedAmount) || parsedAmount === 0) {
      return res.status(400).json({ error: "userId and a non-zero amount are required." });
    }
    // Real currency (polish admin-b-03): every change carries the admin's reason, and only
    // the owner can move more than DESCOIN_GRANT_ADMIN_MAX in one step.
    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 300) : "";
    if (reason.length < 3) {
      return res.status(400).json(apiError("Write a reason (at least 3 characters).", null, { code: "REASON_REQUIRED" }));
    }
    const limit = (await userIsSuperAdmin(req)) ? DESCOIN_GRANT_OWNER_MAX : DESCOIN_GRANT_ADMIN_MAX;
    if (Math.abs(parsedAmount) > limit) {
      return res.status(400).json(apiError("One change can move at most {max} DesCoin.", { max: limit }, { code: "AMOUNT_TOO_LARGE", max: limit }));
    }
    const cleanMessage = typeof message === "string" && message.trim() ? message.trim() : null;

    const result =
      parsedAmount > 0
        ? await descoin.credit(userId, parsedAmount, "admin_grant", { by: req.user.id, reason: reason || null }, cleanMessage)
        : await descoin.debit(userId, Math.abs(parsedAmount), "admin_revoke", { by: req.user.id, reason: reason || null });
    audit(req.user, "descoin_grant", userId, { amount: parsedAmount, reason: reason || null, message: cleanMessage });

    const io = getIo(req);
    io?.to(`user:${userId}`)?.emit("descoin:balance", {
      balance: result.balance,
      delta: parsedAmount,
      reason: parsedAmount > 0 ? "admin_grant" : "admin_revoke",
    });

    // Only claim the popup as delivered if the recipient has a live socket
    // right now — same online-check pattern as /shop/gift below — otherwise
    // socket/handlers.js delivers it on their next connect.
    if (cleanMessage && result.ledgerId) {
      const isOnline = Boolean(io?.sockets?.adapter?.rooms?.get(`user:${userId}`)?.size);
      if (io && isOnline) {
        io.to(`user:${userId}`).emit("descoin:gift", {
          amount: parsedAmount,
          message: cleanMessage,
          from: { id: req.user.id, username: req.user.username },
        });
        await descoin.markGrantsNotified([result.ledgerId]).catch(() => {});
      }
    }

    res.json({ success: true, balance: result.balance });
  } catch (err) {
    if (err.message === "INSUFFICIENT_BALANCE") {
      return res.status(400).json({ error: "User does not have enough DesCoin to revoke that amount." });
    }
    console.error("[Admin] descoin grant error:", err.message);
    res.status(500).json({ error: "Failed to update DesCoin balance." });
  }
});

// Gift an item to a user with an optional message. Grants it immediately
// (acquired_via = 'gift') and pushes a real-time popup notification.
router.post("/shop/gift", async (req, res) => {
  try {
    const { userId, itemId, message } = req.body || {};
    if (!userId || !itemId) {
      return res.status(400).json({ error: "userId and itemId are required." });
    }

    const item = await shop.getItemById(itemId);
    if (!item) return res.status(404).json({ error: "Item not found." });
    if (shop.isRemovedCosmeticItem(item)) {
      return res.status(410).json({ error: "This item is no longer available.", code: "cosmetic_removed" });
    }

    const { data: targetUser } = await supabase
      .from("users")
      .select("id, username")
      .eq("id", userId)
      .maybeSingle();
    if (!targetUser) return res.status(404).json({ error: "User not found." });

    const inventoryRow = await shop.grantItem(userId, itemId, {
      acquiredVia: "gift",
      giftedBy: req.user.id,
      giftMessage: message || null,
    });

    audit(req.user, "shop_gift", userId, { itemId, sku: item.sku, message: message || null });

    const io = getIo(req);
    // Only claim the popup as "delivered" if the recipient actually has a
    // live socket connection right now — otherwise leave notified_at unset
    // so socket/handlers.js delivers it the moment they next connect,
    // instead of losing the popup silently.
    const isOnline = Boolean(io?.sockets?.adapter?.rooms?.get(`user:${userId}`)?.size);
    if (io && isOnline) {
      io.to(`user:${userId}`).emit("shop:gift:received", {
        item,
        message: message || null,
        from: { id: req.user.id, username: req.user.username },
      });
      if (inventoryRow?.id) {
        await shop.markGiftsNotified([inventoryRow.id]).catch(() => {});
      }
    }

    res.json({ success: true });
  } catch (err) {
    console.error("[Admin] shop gift error:", err.message);
    res.status(500).json({ error: "Failed to gift item." });
  }
});

/**
 * Server directory moderation (item 8): hide a listed server from the public directory
 * (web pages and Discover) or show it again. The owner's listing settings stay as they
 * are; while directory_hidden_at is set the server is never shown.
 */
router.post("/moderation/server-directory/:serverId", async (req, res) => {
  try {
    const hidden = Boolean(req.body?.hidden);
    const note = req.body?.reason ? String(req.body.reason).trim().slice(0, 300) : null;
    const patch = hidden
      ? { directory_hidden_at: new Date().toISOString(), directory_hidden_reason: note }
      : { directory_hidden_at: null, directory_hidden_reason: null };
    const { data, error } = await supabase.from("servers").update(patch).eq("id", req.params.serverId).select("id").maybeSingle();
    if (error) {
      if (require("../lib/serverDirectory").isMissingSchemaError(error)) {
        return res.status(503).json(apiError("The directory is not available yet.", null, { code: "DIRECTORY_UNAVAILABLE" }));
      }
      throw error;
    }
    if (!data) return res.status(404).json(apiError("Server not found."));
    audit(req.user, hidden ? "server_directory_hide" : "server_directory_show", req.params.serverId, { note });
    require("./directory").__resetDirectoryCache();
    return res.json({ ok: true, hidden });
  } catch (e) {
    console.error("[admin] server-directory:", e?.message || e);
    return res.status(500).json(apiError("Could not save the directory listing."));
  }
});

module.exports = router;
