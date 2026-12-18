"use strict";

/**
 * "Deneyimini kişiselleştir" (owner pick draft A, Dec 2026, docs/design/interest-servers/):
 * after sign-up the app asks up to four short questions and suggests official interest
 * servers. Mounted by routes/onboarding.js at /api/onboarding/personalize.
 *
 *   GET    /                 { ready, status, auto, answers, questions, suggestions }
 *                            status: pending (never answered) | done | skipped | cleared
 *                            auto:   the app opens the flow by itself, once per account:
 *                                    autoKind "new" (first AUTO_HOURS after sign-up) or
 *                                    "legacy" (older account that never saw it, owner ask
 *                                    17 Dec 2026; PERSONALIZE_LEGACY=off turns it off)
 *                            Older accounts get a small invite card first (owner pick draft D,
 *                            18 Dec 2026): "Başla" opens the flow, "Şimdi değil" brings the card
 *                            back once after 7 days, then never (inviteNextAt in the answer
 *                            while it waits; migration 20261218p, without it: once only)
 *   POST   /claim            the flow / invite is opening by itself: claim it once per account
 *                            (-> { claimed, autoKind, invite, nextAt }); a second device gets false
 *   POST   /invite           { action: start | later } the invite card's buttons (-> { nextAt })
 *   PUT    /                 { answers, skip? } save; answers the new suggestions
 *   POST   /join             { serverIds } join through routes/servers.js joinServerForUser
 *                            (bans, paused joins, verification, the 200 cap, member cap,
 *                            audit, welcome message) and the same join rate budget
 *   DELETE /                 clear the answers (Ayarlar › Gizlilik › İlgi alanların)
 *
 * Scoring: lib/interestServers/model.js (pure). Ties by the Canlılık sırası of the start
 * dashboard (lib/onboarding/live.js snapshot, one shared scan a minute).
 * Privacy: answers are read only by the person's own requests; nothing here leaves them to a
 * server, another person or the admin panel. Under 18 or with no birth date, servers with
 * min_age (Tanışma) are never listed and cannot be joined through this route.
 */

const express = require("express");
const { apiError } = require("../lib/apiError");
const { requireAuth } = require("../middleware/auth");
const model = require("../lib/interestServers/model");
const store = require("../lib/interestServers/store");

const router = express.Router();
/** The flow opens by itself only for accounts this young that never answered. */
const AUTO_HOURS = 24;
/** Older accounts that never saw the flow get it once too (owner ask, 17 Dec 2026). */
const legacyOn = () => String(process.env.PERSONALIZE_LEGACY || "").toLowerCase() !== "off";

const hits = new Map();
function limited(userId, max) {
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

function db() {
  return require("../db/supabase");
}

function onboardingStore() {
  return require("../lib/onboarding/store");
}

/** { createdAt, age } of the account (age null = unknown birth date). */
async function accountOf(userId) {
  const { ageFromBirthDate } = require("../lib/ageGate");
  for (const cols of ["id, created_at, signup_at, birth_date", "id, created_at, birth_date", "id, created_at"]) {
    const { data, error } = await db().from("users").select(cols).eq("id", userId).maybeSingle();
    if (error) {
      if (store.isMissing(error)) continue;
      throw error;
    }
    if (!data) return null;
    const age = data.birth_date ? ageFromBirthDate(data.birth_date) : null;
    return { createdAt: data.signup_at || data.created_at || null, age: Number.isFinite(age) ? age : null };
  }
  return null;
}

/** Live numbers per server id from the dashboard snapshot. */
async function liveNumbers(ids) {
  try {
    const live = require("../lib/onboarding/live");
    const snap = await live.snapshot({ extraIds: ids });
    return new Map(snap.servers.map((s) => [String(s.id), s]));
  } catch {
    return new Map();
  }
}

/** Descall Topluluk (onboarding settings), its card and public channels, cached a minute. */
const { createCachedLoader } = require("../lib/dbLoad/cachedLoader");
const communityLoader = createCachedLoader({
  name: "interest-community",
  ttlMs: process.env.NODE_ENV === "test" ? 1 : 60_000,
  max: 4,
  load: async (serverId) => {
    const [{ data: s }, { data: ch }] = await Promise.all([
      db().from("servers").select("id, name, icon_url, banner_url, description").eq("id", serverId).maybeSingle(),
      db().from("server_channels").select("id, name, type, position").eq("server_id", serverId).order("position", { ascending: true }),
    ]);
    if (!s) return null;
    const list = (ch || []).slice(0, 40);
    return {
      key: "community",
      serverId: String(s.id),
      name: s.name || "Descall",
      description: s.description || "",
      iconUrl: s.icon_url || null,
      bannerUrl: s.banner_url || null,
      text: list.filter((c) => c.type === "text" || c.type === "announcement").map((c) => ({ id: String(c.id), name: c.name })),
      voice: list.filter((c) => c.type === "voice" || c.type === "stage").map((c) => ({ id: String(c.id), name: c.name })),
    };
  },
});

async function communityCard() {
  try {
    const settings = await onboardingStore().getSettings();
    if (!settings?.communityServerId) return null;
    return await communityLoader.get(String(settings.communityServerId));
  } catch {
    return null;
  }
}

async function memberOf(userId) {
  const { data, error } = await db().from("server_members").select("server_id").eq("user_id", userId);
  if (error) return new Set();
  return new Set((data || []).map((r) => String(r.server_id)));
}

/** A server card for the client: catalog info + live counts (never member ids). */
function card(entry, liveRow) {
  const voiceTop = liveRow?.voice || null;
  return {
    key: entry.key,
    serverId: entry.serverId,
    name: entry.name,
    description: entry.description,
    iconUrl: entry.iconUrl || null,
    bannerUrl: entry.bannerUrl || null,
    official: true,
    members: liveRow?.members ?? null,
    online: liveRow?.online ?? 0,
    inVoice: liveRow?.inVoice ?? 0,
    lastHour: liveRow?.lastHour ?? 0,
    text: (entry.text || []).slice(0, 6).map((c) => ({ id: c.id, name: c.name })),
    voice: (entry.voice || []).slice(0, 4).map((c) => {
      const here = voiceTop && String(voiceTop.id) === String(c.id) ? voiceTop : null;
      return { id: c.id, name: c.name, count: here?.count || 0, people: (here?.people || []).slice(0, 3).map((p) => ({ name: p.name || null, avatarUrl: p.avatarUrl || null })) };
    }),
  };
}

/** The suggestion list for these answers, with cards. */
async function buildSuggestions(userId, answers, { account, catalog }) {
  const community = await communityCard();
  const ids = [...catalog.rows.map((r) => r.serverId), ...(community ? [community.serverId] : [])];
  const [liveMap, joined] = await Promise.all([liveNumbers(ids), memberOf(userId)]);
  const liveness = new Map(catalog.rows.map((r) => [r.key, liveMap.get(r.serverId)?.score || 0]));
  const out = model.suggest(answers, catalog.rows, { age: account?.age ?? null, liveness, joined, community });
  const byKey = new Map(catalog.rows.map((r) => [r.key, r]));
  if (community) byKey.set("community", community);
  const items = out.items
    .map((i) => {
      const entry = byKey.get(i.key);
      if (!entry) return null;
      return { ...card(entry, liveMap.get(String(entry.serverId))), on: i.on, locked: i.locked, joined: i.joined, section: i.section, reason: i.reason };
    })
    .filter(Boolean);
  return { items, onCount: out.onCount };
}

function statusOf(row) {
  return row ? row.status : "pending";
}

/** The invite card's second (last) showing is due: "Şimdi değil" on the first one, 7 days ago. */
function inviteAgain(row) {
  if (!row || row.status !== "skipped" || row.inviteCount !== 1 || !row.inviteNextAt) return false;
  const at = Date.parse(row.inviteNextAt);
  return Number.isFinite(at) && at <= Date.now();
}

/** "new" | "legacy" | null: whether (and why) the app opens the flow (or its invite) by itself. */
function autoKind({ ready, catalog, row, account }) {
  if (!ready || !catalog.rows.length || !account?.createdAt) return null;
  const age = Date.now() - Date.parse(account.createdAt);
  if (!Number.isFinite(age) || age < 0) return null;
  if (row) return age >= AUTO_HOURS * 3600_000 && legacyOn() && inviteAgain(row) ? "legacy" : null;
  if (age < AUTO_HOURS * 3600_000) return "new";
  return legacyOn() ? "legacy" : null;
}

/** When a waiting invite card may come back (future only), for the app's local "ask later". */
function inviteNextAt(row) {
  if (!row || row.status !== "skipped" || row.inviteCount !== 1 || !row.inviteNextAt) return null;
  const at = Date.parse(row.inviteNextAt);
  return Number.isFinite(at) && at > Date.now() ? new Date(at).toISOString() : null;
}

function sendError(res, err, fallback) {
  if (err?.code === "not_ready") return res.status(503).json(apiError("Not available yet.", null, { code: "not_ready" }));
  console.error(`[interestServers] ${fallback}:`, err?.message || err);
  return res.status(500).json(apiError(fallback));
}

router.get("/", requireAuth, async (req, res) => {
  const userId = String(req.user.id);
  if (limited(userId, 60)) return res.status(429).json(apiError("Too many requests."));
  res.set("Cache-Control", "no-store");
  try {
    const [catalog, mine, account] = await Promise.all([store.catalog(), store.getAnswers(userId), accountOf(userId)]);
    const ready = Boolean(catalog.ready && mine.ready);
    if (!ready) return res.json({ ready: false, status: "off", auto: false });
    const row = mine.row;
    const kind = autoKind({ ready, catalog, row, account });
    const answers = row?.answers || model.sanitizeAnswers({});
    // Questions only: the start of the flow needs no suggestions (and no live scan).
    const withSuggestions = req.query.suggestions !== "0";
    const suggestions = withSuggestions && catalog.rows.length ? await buildSuggestions(userId, answers, { account, catalog }) : null;
    const community = await communityCard();
    return res.json({
      ready: true,
      status: statusOf(row),
      auto: Boolean(kind),
      autoKind: kind,
      // Older accounts: the invite card comes first; it may come back once at this time.
      invite: kind === "legacy",
      inviteNextAt: kind ? null : inviteNextAt(row),
      answers,
      answeredAt: row?.updatedAt || null,
      joinedAt: row?.joinedAt || null,
      questions: model.questionCatalog(),
      available: catalog.rows.length > 0,
      // Names and a few channels for the question screens (no live counts, no scan).
      servers: catalog.rows
        .filter((r) => model.ageAllows(r.minAge, account?.age ?? null))
        .map((r) => ({ key: r.key, name: r.name, iconUrl: r.iconUrl || null, text: (r.text || []).slice(0, 3).map((c) => c.name), voice: (r.voice || []).slice(0, 1).map((c) => c.name) })),
      community: community ? { name: community.name, iconUrl: community.iconUrl || null } : null,
      suggestions,
    });
  } catch (err) {
    return sendError(res, err, "Could not load your suggestions.");
  }
});

router.post("/claim", requireAuth, async (req, res) => {
  const userId = String(req.user.id);
  // Own bucket: the GET right before it must not use up the claim's budget.
  if (limited(`${userId}:claim`, 10)) return res.status(429).json(apiError("Too many requests."));
  try {
    const [catalog, mine, account] = await Promise.all([store.catalog(), store.getAnswers(userId), accountOf(userId)]);
    if (!catalog.ready || !mine.ready) return res.status(503).json(apiError("Not available yet.", null, { code: "not_ready" }));
    // Re-checked here: only a person the GET would open it for can claim it.
    const kind = autoKind({ ready: true, catalog, row: mine.row, account });
    if (!kind) return res.json({ ok: true, claimed: false, autoKind: null, invite: false, nextAt: inviteNextAt(mine.row) });
    const invite = kind === "legacy";
    const again = invite && Boolean(mine.row);
    const { claimed, nextAt } = await store.claimAutoOpen(userId, { invite, again });
    if (claimed) analytics(userId, "personalize_shown", { slot: again ? "legacy_again" : kind });
    return res.json({ ok: true, claimed, autoKind: kind, invite, nextAt: nextAt || null });
  } catch (err) {
    return sendError(res, err, "Could not open the flow.");
  }
});

router.post("/invite", requireAuth, async (req, res) => {
  const userId = String(req.user.id);
  if (limited(`${userId}:invite`, 10)) return res.status(429).json(apiError("Too many requests."));
  const action = req.body?.action === "start" ? "start" : req.body?.action === "later" ? "later" : null;
  if (!action) return res.status(400).json(apiError("Unknown action."));
  try {
    const { nextAt } = await store.inviteAction(userId, action);
    // Funnel only: which button.
    analytics(userId, "personalize_invite", { slot: action });
    return res.json({ ok: true, nextAt: nextAt || null });
  } catch (err) {
    return sendError(res, err, "Could not save that.");
  }
});

router.put("/", requireAuth, async (req, res) => {
  const userId = String(req.user.id);
  if (limited(userId, 30)) return res.status(429).json(apiError("Too many requests."));
  try {
    const answers = model.sanitizeAnswers(req.body?.answers);
    const status = req.body?.skip === true ? "skipped" : "done";
    const [catalog, account] = await Promise.all([store.catalog(), accountOf(userId)]);
    if (!catalog.ready) return res.status(503).json(apiError("Not available yet.", null, { code: "not_ready" }));
    await store.saveAnswers(userId, answers, { status });
    // Funnel only: which screen, never what was picked.
    analytics(userId, status === "skipped" ? "personalize_skipped" : "personalize_answered", { slot: String(req.body?.step || "").slice(0, 20) });
    const suggestions = catalog.rows.length ? await buildSuggestions(userId, answers, { account, catalog }) : { items: [], onCount: 0 };
    return res.json({ ok: true, status, answers, suggestions });
  } catch (err) {
    return sendError(res, err, "Could not save your answers.");
  }
});

router.post("/join", requireAuth, async (req, res) => {
  const userId = String(req.user.id);
  if (limited(userId, 10)) return res.status(429).json(apiError("Too many requests."));
  try {
    const [catalog, mine, account] = await Promise.all([store.catalog(), store.getAnswers(userId), accountOf(userId)]);
    if (!catalog.ready || !mine.ready) return res.status(503).json(apiError("Not available yet.", null, { code: "not_ready" }));
    // Re-checked on the server: only servers of this person's own list (age rule applied).
    const answers = mine.row?.answers || model.sanitizeAnswers({});
    const list = await buildSuggestions(userId, answers, { account, catalog });
    const ids = model.joinable(req.body?.serverIds, list.items.filter((i) => !i.joined));
    const servers = require("./servers");
    const joined = [];
    const refused = [];
    let rateLimited = null;
    for (const serverId of ids) {
      const stamp = servers.joinRateStamp ? servers.joinRateStamp(req) : { ok: true };
      if (stamp.ok === false) {
        rateLimited = stamp;
        refused.push({ serverId, reason: "rate_limited" });
        continue;
      }
      const r = await servers.joinServerForUser(req, serverId, userId, { via: "interest_servers" });
      if (r?.ok) {
        joined.push(serverId);
        // More than four new interest servers: the extra ones notify on @mentions only.
        if (!r.alreadyMember && joined.length > model.MAX_ON) {
          await db().from("server_members").update({ notification_level: "mentions" }).eq("server_id", serverId).eq("user_id", userId).then(() => null, () => null);
        }
      } else refused.push({ serverId, reason: r?.refused || "error" });
    }
    if (joined.length) await store.markJoined(userId).catch(() => null);
    analytics(userId, "personalize_joined", { slot: String(joined.length) });
    if (rateLimited && !joined.length) {
      res.set("Retry-After", String(Math.max(1, rateLimited.retryAfterSec || 1)));
      return res.status(429).json({ ...apiError("Too many requests."), joined, refused });
    }
    try {
      onboardingStore().bumpRowGen?.(userId);
    } catch {
      /* the dashboard re-reads on its next poll */
    }
    return res.json({ ok: true, joined, refused });
  } catch (err) {
    return sendError(res, err, "Could not join the servers.");
  }
});

router.delete("/", requireAuth, async (req, res) => {
  const userId = String(req.user.id);
  if (limited(userId, 20)) return res.status(429).json(apiError("Too many requests."));
  try {
    await store.clearAnswers(userId);
    analytics(userId, "personalize_cleared", {});
    return res.json({ ok: true, status: "cleared", answers: model.sanitizeAnswers({}) });
  } catch (err) {
    return sendError(res, err, "Could not delete your answers.");
  }
});

function analytics(userId, event, props) {
  try {
    void require("../lib/userAnalyticsStore").recordAnalyticsEvent({ userId, event, props });
  } catch {
    /* best effort */
  }
}

module.exports = router;
module.exports.AUTO_HOURS = AUTO_HOURS;
