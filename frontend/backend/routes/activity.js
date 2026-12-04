'use strict';

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const supabase = require('../db/supabase');
const { apiError } = require('../lib/apiError');

const router = express.Router();

const VALID_PRIVACY = ['friends', 'servers', 'only-me', 'hidden'];
const MAX_HISTORY_ROWS = 200;
const sessionLib = import('../lib/activitySessions.mjs');

async function groupedHistory(rows) {
  const { groupActivitySessions } = await sessionLib;
  return groupActivitySessions(rows || []);
}

// ─── GET own activity history ─────────────────────────────────────────────────
router.get('/history', requireAuth, async (req, res) => {
  const { data, error } = await supabase
    .from('user_activity_log')
    .select('id,app_name,app_type,display_name,started_at,ended_at,duration_sec,is_manual')
    .eq('user_id', req.user.id)
    .order('started_at', { ascending: false })
    .limit(MAX_HISTORY_ROWS);

  if (error) {
    console.error('[activity] history failed:', error.message);
    return res.status(500).json(apiError('Could not load the activity history.'));
  }
  return res.json({ history: await groupedHistory(data) });
});

// ─── Friend activity access (security scan 17 Nov 2026, Gizlilik v4 Nov 2026) ─
// Presence used to be readable by any signed-in user (no friendship check), and both
// routes leaked raw database errors. Who sees what is lib/privacyRules.mjs (the same
// module the Gizlilik tab's preview uses):
//   self → everything; audience nobody ("hidden" / "only-me") → nothing;
//   friends (default) → accepted friends; servers → friends + people who share a server;
//   a block either way → nothing; show_game_activity / show_app_activity / show_browser /
//   show_descall_time and the "never share" list hide those rows; an invisible user shows
//   no live presence.
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const privacy = require('../lib/privacySettings');
const { recordFailure, rejectIfLimited } = require('../lib/rateLimit');

/** { ok, relation, settings } for viewerId looking at targetId. */
async function activityAccess(viewerId, targetId) {
  const { relationAllowed, audienceOf } = await privacy.rules();
  const { settings } = await privacy.loadActivitySettings(targetId);
  const audience = audienceOf(settings.privacy);
  if (String(viewerId) === String(targetId)) return { ok: true, self: true, relation: 'self', settings };
  if (audience === 'nobody') return { ok: false, reason: settings.privacy === 'only-me' ? 'only-me' : 'hidden', settings };
  const relation = await privacy.relationOf(viewerId, targetId, { needServer: audience === 'servers' });
  if (!relationAllowed(audience, relation)) return { ok: false, reason: 'not_allowed', relation, settings };
  return { ok: true, self: false, relation, settings };
}

async function isInvisible(userId) {
  const { presence } = require('../runtime/sharedState');
  const live = presence.get(userId);
  if (live && live.status) return live.status === 'invisible';
  const { data } = await supabase.from('users').select('presence_status').eq('id', userId).maybeSingle();
  return String(data?.presence_status || '') === 'invisible';
}

// ─── GET friend's activity history (privacy-gated) ───────────────────────────
router.get('/friend/:userId/history', requireAuth, async (req, res) => {
  const { userId } = req.params;
  if (!SAFE_ID.test(String(userId))) return res.status(400).json(apiError('Invalid user.'));
  try {
    const access = await activityAccess(req.user.id, userId);
    if (!access.ok) return res.json({ history: [], restricted: true });

    const { data, error } = await supabase
      .from('user_activity_log')
      .select('id,app_name,app_type,display_name,started_at,ended_at,duration_sec,is_manual')
      .eq('user_id', userId)
      .order('started_at', { ascending: false })
      .limit(50);
    if (error) throw error;
    const { historyRowVisible } = await privacy.rules();
    const rows = (data || []).filter((row) => historyRowVisible({ relation: access.relation, settings: access.settings, row }));
    return res.json({ history: await groupedHistory(rows) });
  } catch (err) {
    console.error('[activity] friend history failed:', err?.message || err);
    return res.status(500).json(apiError('Could not load the activity history.'));
  }
});

// ─── GET friend's current presence (privacy-gated) ───────────────────────────
router.get('/friend/:userId/presence', requireAuth, async (req, res) => {
  const { userId } = req.params;
  if (!SAFE_ID.test(String(userId))) return res.status(400).json(apiError('Invalid user.'));
  try {
    const access = await activityAccess(req.user.id, userId);
    if (!access.ok) {
      return res.json({ presence: access.reason === 'only-me' ? { privacy: 'only-me' } : null });
    }
    if (!access.self && (await isInvisible(userId))) return res.json({ presence: null });

    const { data, error } = await supabase
      .from('user_presence')
      .select('app_name,app_type,display_name,started_at,is_manual,updated_at')
      .eq('user_id', userId)
      .maybeSingle();
    if (error && error.code !== 'PGRST116') throw error;
    const { liveActivityVisible } = await privacy.rules();
    if (data && !liveActivityVisible({ relation: access.relation, settings: access.settings, activity: data })) {
      return res.json({ presence: null });
    }
    return res.json({ presence: data || null });
  } catch (err) {
    console.error('[activity] friend presence failed:', err?.message || err);
    return res.status(500).json(apiError('Could not load the activity.'));
  }
});

// ─── GET what a viewer may see of someone right now (hover card) ─────────────
// { presence: row | null, usage: { todaySec, weekSec } | null }. Friends AND, with the
// "servers" audience, server members (who get no live socket push). `day` / `week`: the
// viewer's local day / week start (ISO), clamped to the last 8 days.
const DAY_MS = 24 * 60 * 60 * 1000;
function periodParam(value, fallbackMs, now = Date.now()) {
  const t = Date.parse(String(value || ''));
  if (!Number.isFinite(t) || t > now || now - t > 8 * DAY_MS) return now - fallbackMs;
  return t;
}

router.get('/user/:userId/glance', requireAuth, async (req, res) => {
  const { userId } = req.params;
  if (!SAFE_ID.test(String(userId))) return res.status(400).json(apiError('Invalid user.'));
  if (rejectIfLimited(res, [recordFailure(`activity-glance:${req.user.id}`, { windowMs: 60 * 1000, max: 120 })])) return;
  try {
    const access = await activityAccess(req.user.id, userId);
    if (!access.ok) return res.json({ presence: null, usage: null });
    const { liveActivityVisible, usageVisible, usageTotals } = await privacy.rules();
    const now = Date.now();
    const dayStartMs = periodParam(req.query.day, DAY_MS, now);
    const weekStartMs = Math.min(dayStartMs, periodParam(req.query.week, 7 * DAY_MS, now));
    const wantUsage = usageVisible({ relation: access.relation, settings: access.settings });
    const [invisible, presenceRes, logRes] = await Promise.all([
      access.self ? false : isInvisible(userId),
      supabase
        .from('user_presence')
        .select('app_name,app_type,display_name,started_at,is_manual,updated_at')
        .eq('user_id', userId)
        .maybeSingle(),
      wantUsage
        ? supabase
            .from('user_activity_log')
            .select('app_name,app_type,started_at,duration_sec')
            .eq('user_id', userId)
            .eq('app_name', 'Descall')
            .gte('started_at', new Date(weekStartMs).toISOString())
            .limit(200)
        : Promise.resolve({ data: null }),
    ]);
    const row = presenceRes?.data || null;
    const presence = row && liveActivityVisible({ relation: access.relation, settings: access.settings, activity: row, invisible }) ? row : null;
    const usage = wantUsage ? usageTotals(logRes?.data || [], { dayStartMs, weekStartMs }) : null;
    return res.json({ presence, usage });
  } catch (err) {
    console.error('[activity] glance failed:', err?.message || err);
    return res.status(500).json(apiError('Could not load the activity.'));
  }
});

// ─── GET own settings ────────────────────────────────────────────────────────
router.get('/settings', requireAuth, async (req, res) => {
  try {
    const { settings, ready } = await privacy.loadActivitySettings(req.user.id);
    return res.json({ settings, ready: { hiddenApps: ready.hiddenApps, audienceServers: ready.hiddenApps } });
  } catch (err) {
    console.error('[activity] settings read failed:', err?.message || err);
    return res.status(500).json(apiError('Could not load the activity settings.'));
  }
});

// ─── POST update settings ────────────────────────────────────────────────────
router.post('/settings', requireAuth, async (req, res) => {
  if (rejectIfLimited(res, [recordFailure(`activity-settings:${req.user.id}`, { windowMs: 60 * 1000, max: 60 })])) return;
  const { privacy: privacyIn, show_game_activity, show_app_activity, show_browser, show_descall_time, hidden_apps } = req.body || {};

  if (privacyIn !== undefined && !VALID_PRIVACY.includes(privacyIn)) {
    return res.status(400).json({ error: 'Invalid privacy value' });
  }
  if (hidden_apps !== undefined && !Array.isArray(hidden_apps)) {
    return res.status(400).json({ error: 'bad_hidden_apps', code: 'bad_hidden_apps' });
  }
  const { normalizeHiddenApps, MAX_HIDDEN_APPS } = await privacy.rules();
  if (Array.isArray(hidden_apps) && hidden_apps.length > MAX_HIDDEN_APPS * 2) {
    return res.status(400).json({ error: 'bad_hidden_apps', code: 'bad_hidden_apps' });
  }

  const patch = {};
  if (privacyIn !== undefined) patch.privacy = privacyIn;
  if (show_game_activity !== undefined) patch.show_game_activity = !!show_game_activity;
  if (show_app_activity !== undefined) patch.show_app_activity = !!show_app_activity;
  if (show_browser !== undefined) patch.show_browser = !!show_browser;
  if (show_descall_time !== undefined) patch.show_descall_time = !!show_descall_time;
  if (hidden_apps !== undefined) patch.hidden_apps = normalizeHiddenApps(hidden_apps);

  const out = await privacy.saveActivitySettings(req.user.id, patch);
  if (!out.ok) {
    if (out.error === 'not_ready') return res.status(503).json({ error: 'not_ready', code: 'not_ready' });
    console.error('[activity] settings save failed');
    return res.status(500).json(apiError('Could not save the activity settings.'));
  }
  // What friends see follows the new settings at once (a switch turned off clears it).
  try {
    const io = req.app.get('io');
    if (io) await require('../socket/activityHandlers').rebroadcastActivity(io, req.user.id, req.user.username);
  } catch (err) {
    console.error('[activity] rebroadcast failed:', err?.message || err);
  }
  return res.json({ success: true, ...(patch.hidden_apps ? { hidden_apps: patch.hidden_apps } : {}) });
});

// ─── POST log a completed session (called by client on activity end) ─────────
router.post('/session', requireAuth, async (req, res) => {
  const { app_name, app_type, display_name, started_at, ended_at, duration_sec, is_manual } = req.body;

  if (!app_name || !started_at) {
    return res.status(400).json({ error: 'app_name and started_at are required' });
  }

  const incoming = {
    app_name: String(app_name).slice(0, 100),
    app_type: String(app_type || 'app').slice(0, 32),
    display_name: String(display_name || app_name).slice(0, 120),
    started_at,
    ended_at: ended_at || new Date().toISOString(),
    duration_sec: Number(duration_sec) || 0,
    is_manual: !!is_manual,
  };

  // Extend the latest same-game row when this session continues it.
  // Older fragment rows stay in the table; history reads group them.
  const { findExtendTarget, mergeSessionFields } = await sessionLib;
  const { data: recent, error: recentError } = await supabase
    .from('user_activity_log')
    .select('id,app_name,app_type,display_name,started_at,ended_at,duration_sec,is_manual')
    .eq('user_id', req.user.id)
    .eq('app_name', incoming.app_name)
    .order('started_at', { ascending: false })
    .limit(40);

  if (recentError) return res.status(500).json({ error: recentError.message });

  const target = findExtendTarget(recent || [], incoming);
  if (target) {
    const merged = mergeSessionFields(target, incoming);
    const { error: updateError } = await supabase
      .from('user_activity_log')
      .update({
        started_at: merged.started_at,
        ended_at: merged.ended_at,
        duration_sec: merged.duration_sec,
        display_name: merged.display_name,
      })
      .eq('id', target.id)
      .eq('user_id', req.user.id);

    if (updateError) return res.status(500).json({ error: updateError.message });
    return res.json({ success: true, merged: true });
  }

  const { error: insertError } = await supabase
    .from('user_activity_log')
    .insert({
      user_id: req.user.id,
      ...incoming,
    });

  if (insertError) return res.status(500).json({ error: insertError.message });

  // Prune oldest rows beyond MAX_HISTORY_ROWS
  const { data: rows } = await supabase
    .from('user_activity_log')
    .select('id')
    .eq('user_id', req.user.id)
    .order('started_at', { ascending: false })
    .range(MAX_HISTORY_ROWS, MAX_HISTORY_ROWS + 50);

  if (rows?.length) {
    const ids = rows.map(r => r.id);
    await supabase.from('user_activity_log').delete().in('id', ids);
  }

  return res.json({ success: true });
});

module.exports = router;
