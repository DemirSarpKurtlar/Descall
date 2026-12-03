'use strict';

const supabase = require('../db/supabase');
const { friends: friendsMap, presence: presenceMap } = require('../runtime/sharedState');
const { normalizeActivityType } = require('../lib/activityKind');

const VALID_PRIVACY = new Set(['friends', 'servers', 'only-me', 'hidden']);
// Who sees what: lib/privacyRules.mjs, loaded through lib/privacySettings.js.
const privacy = require('../lib/privacySettings');

/**
 * Retrieve the friend IDs for a given user from Supabase.
 * Returns a Set of friend user IDs.
 */
async function getFriendIds(userId) {
  // Primary: Supabase (persistent, cross-restart)
  const { data, error } = await supabase
    .from('friendships')
    .select('user_id,friend_id')
    .or(`user_id.eq.${userId},friend_id.eq.${userId}`)
    .eq('status', 'accepted');

  if (!error && data && data.length > 0) {
    return new Set(
      data.map(row => (row.user_id === userId ? row.friend_id : row.user_id))
    );
  }

  if (error && error.code !== '42P01') {
    console.error('[activity] getFriendIds supabase error:', error.message);
  }

  // Fallback: in-memory friends map (populated by handlers.js on socket connect)
  const memoryFriends = friendsMap.get(userId);
  if (memoryFriends && memoryFriends.size > 0) {
    console.log(`[activity] getFriendIds: using memory fallback for ${userId} (${memoryFriends.size} friends)`);
    return new Set(memoryFriends);
  }

  return new Set();
}

/**
 * Görünmez (invisible) users look offline, so their game / app must not reach
 * friends either (polish world-social-04): the row is still stored, only the
 * live broadcast is held back until they leave invisible.
 */
function isInvisible(userId) {
  return String(presenceMap.get(userId)?.status || '') === 'invisible';
}

/**
 * Broadcast presence update to all online friends who are allowed to see it.
 */
// Friends' user rooms (every device joins `user:<id>`), not a walk over every socket
// on the server for each update (polish world-social-09).
function friendRooms(friendIds) {
  return [...(friendIds || [])].filter(Boolean).map((id) => `user:${id}`);
}

function broadcastPresenceToFriends(io, userId, username, presencePayload, friendIds) {
  const rooms = friendRooms(friendIds);
  if (!rooms.length) return;
  io.to(rooms).emit('activity:friend:update', { userId, username, ...presencePayload });
}

function broadcastPresenceClear(io, userId, friendIds) {
  const rooms = friendRooms(friendIds);
  if (!rooms.length) return;
  io.to(rooms).emit('activity:friend:clear', { userId });
}

function registerActivityHandlers(io, socket) {
  const me = socket.user;
  const myId = me.id;

  // ─── activity:update ────────────────────────────────────────────────────────
  // Gizlilik (lib/privacyRules.mjs): a kind that is switched off or an app on the
  // "never share" list is neither stored nor sent (the client already holds it back;
  // this is the server's own check). Audience nobody / invisible: stored, never sent.
  socket.on('activity:update', async ({ appName, appType, displayName, startedAt } = {}) => {
    if (!appName || typeof appName !== 'string') return;

    const payload = {
      app_name:     String(appName).slice(0, 100),
      app_type:     normalizeActivityType(appName, appType),
      display_name: String(displayName || appName).slice(0, 120),
      started_at:   startedAt || new Date().toISOString(),
      updated_at:   new Date().toISOString(),
    };

    const [{ activityShareable, broadcastPlan }, { settings }] = await Promise.all([
      privacy.rules(),
      privacy.loadActivitySettings(myId),
    ]);
    if (!activityShareable(payload, settings)) {
      await supabase.from('user_presence').delete().eq('user_id', myId);
      broadcastPresenceClear(io, myId, await getFriendIds(myId));
      return;
    }

    // Non-blocking DB persist — broadcast must not wait on this
    supabase.from('user_presence')
      .upsert({ user_id: myId, ...payload, is_manual: false }, { onConflict: 'user_id' })
      .then(({ error }) => { if (error) console.error('[activity:update] upsert error:', error.message); });

    if (broadcastPlan({ settings, activity: payload, invisible: isInvisible(myId) }) !== 'update') return;
    const friendIds = await getFriendIds(myId);
    broadcastPresenceToFriends(io, myId, me.username, {
      appName:     payload.app_name,
      appType:     payload.app_type,
      displayName: payload.display_name,
      startedAt:   payload.started_at,
      isManual:    false,
    }, friendIds);
  });

  // ─── activity:clear ─────────────────────────────────────────────────────────
  socket.on('activity:clear', async () => {
    await supabase
      .from('user_presence')
      .delete()
      .eq('user_id', myId);

    const friendIds = await getFriendIds(myId);
    broadcastPresenceClear(io, myId, friendIds);
  });

  // ─── activity:manual ────────────────────────────────────────────────────────
  socket.on('activity:manual', async ({ displayName, expiresIn } = {}) => {
    if (!displayName || typeof displayName !== 'string') return;

    const EXPIRY_MAP = { '1h': 3600, '4h': 14400 };
    const expirySec  = EXPIRY_MAP[expiresIn] ?? null;
    const expiresAt  = expirySec ? new Date(Date.now() + expirySec * 1000).toISOString() : null;
    const startedAt  = new Date().toISOString();
    const displayStr = String(displayName).slice(0, 120);

    // Non-blocking DB persist — broadcast doesn't wait on this
    supabase.from('user_presence').upsert({
      user_id: myId, app_name: 'manual', app_type: 'manual',
      display_name: displayStr, started_at: startedAt,
      updated_at: startedAt, is_manual: true, manual_expires_at: expiresAt,
    }, { onConflict: 'user_id' }).then(({ error }) => {
      if (error) console.error('[activity:manual] upsert error:', error.message);
    });

    const [{ broadcastPlan }, { settings }] = await Promise.all([privacy.rules(), privacy.loadActivitySettings(myId)]);
    const activity = { app_name: 'manual', app_type: 'manual', is_manual: true };
    if (broadcastPlan({ settings, activity, invisible: isInvisible(myId) }) !== 'update') return;

    const friendIds = await getFriendIds(myId);
    broadcastPresenceToFriends(io, myId, me.username, {
      appName: 'manual', appType: 'manual',
      displayName: displayStr, startedAt, isManual: true,
    }, friendIds);
  });

  // ─── disconnect: drop stale presence once the user's last socket is gone ────
  // Without this, user_presence kept the last activity forever after the app
  // closed, so friends saw "Using X" for someone who was already offline.
  socket.on('disconnect', async () => {
    try {
      for (const [, sock] of io.sockets.sockets) {
        if (sock.id !== socket.id && sock.user && String(sock.user.id) === String(myId)) return;
      }
      await supabase.from('user_presence').delete().eq('user_id', myId);
      const friendIds = await getFriendIds(myId);
      broadcastPresenceClear(io, myId, friendIds);
    } catch (err) {
      console.error('[activity:disconnect] cleanup error:', err?.message || err);
    }
  });

  // ─── activity:privacy ───────────────────────────────────────────────────────
  socket.on('activity:privacy', async ({ privacy: value } = {}) => {
    if (!VALID_PRIVACY.has(value)) return;
    const out = await privacy.saveActivitySettings(myId, { privacy: value });
    if (!out.ok) return;
    await rebroadcastActivity(io, myId, me.username);
  });
}

/**
 * After a settings change: friends get the stored activity again when it is still
 * shareable under the new settings, otherwise a clear (a switch turned off, an app added
 * to the "never share" list or the audience set to nobody takes it off their screens).
 */
async function rebroadcastActivity(io, userId, username) {
  const [{ broadcastPlan, activityShareable }, { settings }, { data: row }] = await Promise.all([
    privacy.rules(),
    privacy.loadActivitySettings(userId),
    supabase
      .from('user_presence')
      .select('app_name,app_type,display_name,started_at,is_manual')
      .eq('user_id', userId)
      .maybeSingle(),
  ]);
  const friendIds = await getFriendIds(userId);
  if (row && !activityShareable(row, settings)) {
    // Never keep a row the person no longer shares (it would leak on the next read).
    await supabase.from('user_presence').delete().eq('user_id', userId);
  }
  if (!row || broadcastPlan({ settings, activity: row, invisible: isInvisible(userId) }) !== 'update') {
    broadcastPresenceClear(io, userId, friendIds);
    return 'clear';
  }
  broadcastPresenceToFriends(io, userId, username, {
    appName: row.app_name,
    appType: row.app_type,
    displayName: row.display_name,
    startedAt: row.started_at,
    isManual: Boolean(row.is_manual),
  }, friendIds);
  return 'update';
}

/**
 * Status change hook (socket status:set): going invisible clears the live activity
 * on friends' screens; coming back re-sends the stored one (privacy permitting).
 */
async function onPresenceStatusChange(io, userId, username, prevStatus, nextStatus) {
  const wasInvisible = prevStatus === 'invisible';
  const isNowInvisible = nextStatus === 'invisible';
  if (wasInvisible === isNowInvisible) return;
  try {
    if (isNowInvisible) {
      broadcastPresenceClear(io, userId, await getFriendIds(userId));
      return;
    }
    await rebroadcastActivity(io, userId, username);
  } catch (err) {
    console.error('[activity:status] update error:', err?.message || err);
  }
}

module.exports = { registerActivityHandlers, onPresenceStatusChange, rebroadcastActivity, isInvisible };
