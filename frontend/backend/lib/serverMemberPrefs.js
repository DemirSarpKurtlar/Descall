"use strict";

/**
 * Per-member server notification prefs on the account (Discord parity, 18 Dec 2026,
 * migration supabase/migrations/20261218n_server_mute_sync.sql):
 *
 *   muted_until        server mute; 'infinity' = until turned back on, null = not muted
 *   suppress_everyone  "@everyone ve @here'ı bastır"
 *   suppress_roles     "Rol bahsetmelerini bastır"
 *
 * The notification level (all | mentions | muted) stays a separate setting: a mute only
 * hides the white unread dot and stops plain message pushes; mentions still count and notify.
 *
 * Before the migration the columns do not exist: every read here falls back to the old
 * columns (prefs read as "not muted, nothing suppressed") and `prefsPayload` leaves the keys
 * out, so clients keep their device-only mute.
 */

const FOREVER = "forever";
const MAX_MUTE_MS = 400 * 24 * 3600_000; // timed mutes up to ~a year; longer = forever

let columnsMissing = false;

function isMissingPrefsColumn(error) {
  const code = String(error?.code || "");
  const text = `${error?.message || ""} ${error?.details || ""}`;
  return code === "PGRST204" || code === "42703" || /muted_until|suppress_everyone|suppress_roles/.test(text);
}

/** Milliseconds of a muted_until value; Infinity for 'infinity'; null when not muted / bad. */
function mutedUntilMs(value) {
  if (value == null || value === "") return null;
  if (value === Infinity || /^\+?infinity$/i.test(String(value))) return Infinity;
  const ms = typeof value === "number" ? value : Date.parse(String(value));
  return Number.isFinite(ms) ? ms : null;
}

function isMutedNow(row, now = Date.now()) {
  const ms = mutedUntilMs(row?.muted_until);
  return ms != null && ms > now;
}

/**
 * Client input → the column value. Accepts null / false (unmute), "forever" / "infinity",
 * an ISO time or epoch ms. Returns { ok, value } (value: null | 'infinity' | ISO string).
 * A time in the past means "unmute"; past ~a year it becomes forever.
 */
function normalizeMutedUntil(input, now = Date.now()) {
  if (input === null || input === false || input === "" || input === undefined) return { ok: true, value: null };
  if (input === true || /^(forever|\+?infinity)$/i.test(String(input))) return { ok: true, value: "infinity" };
  const ms = typeof input === "number" ? input : Date.parse(String(input));
  if (!Number.isFinite(ms)) return { ok: false, value: null };
  if (ms <= now) return { ok: true, value: null };
  if (ms - now > MAX_MUTE_MS) return { ok: true, value: "infinity" };
  return { ok: true, value: new Date(ms).toISOString() };
}

/**
 * Wire format for a membership row: { mutedUntil, suppressEveryone, suppressRoles } when the
 * columns exist (mutedUntil: ISO | "forever" | null; an expired mute reads null), else {}.
 */
function prefsPayload(row, now = Date.now()) {
  if (!row || typeof row !== "object" || !("muted_until" in row)) return {};
  const ms = mutedUntilMs(row.muted_until);
  return {
    mutedUntil: ms == null || ms <= now ? null : ms === Infinity ? FOREVER : new Date(ms).toISOString(),
    suppressEveryone: Boolean(row.suppress_everyone),
    suppressRoles: Boolean(row.suppress_roles),
  };
}

/**
 * Map userId → { level, mutedUntilMs, suppressEveryone, suppressRoles } for `userIds` in
 * `serverId` (members only). Falls back to the level alone before the migration.
 */
async function loadMemberPrefs(db, serverId, userIds) {
  const ids = [...new Set((userIds || []).filter(Boolean))];
  const out = new Map();
  if (!serverId || !ids.length) return out;
  let rows = null;
  if (!columnsMissing) {
    const { data, error } = await db
      .from("server_members")
      .select("user_id, notification_level, muted_until, suppress_everyone, suppress_roles")
      .eq("server_id", serverId)
      .in("user_id", ids);
    if (!error) rows = data || [];
    else if (isMissingPrefsColumn(error)) columnsMissing = true;
    else throw error;
  }
  if (rows == null) {
    const { data, error } = await db
      .from("server_members")
      .select("user_id, notification_level")
      .eq("server_id", serverId)
      .in("user_id", ids);
    if (error) throw error;
    rows = data || [];
  }
  for (const r of rows) {
    if (!r?.user_id) continue;
    out.set(r.user_id, {
      level: String(r.notification_level || "all").toLowerCase(),
      mutedUntilMs: mutedUntilMs(r.muted_until),
      suppressEveryone: Boolean(r.suppress_everyone),
      suppressRoles: Boolean(r.suppress_roles),
    });
  }
  return out;
}

/** Level "muted" ("Hiçbiri"; old rows may say "none"): no mentions at all. */
function dropsMentions(pref) {
  return !pref || pref.level === "muted" || pref.level === "none";
}

/**
 * Plain (non-mention) message push / card: level "all", the server not muted now, and the
 * channel (or its category) not muted.
 */
function wantsPlainPush(pref, { channelMuted = false, now = Date.now() } = {}) {
  if (!pref || channelMuted) return false;
  if (pref.level !== "all") return false;
  return !(pref.mutedUntilMs != null && pref.mutedUntilMs > now);
}

/**
 * Who of a role / @everyone / @here ping is pinged after their own filters. `viaMass` / `viaRole`
 * are the user ids reached through @everyone-@here / a role. A member reached both ways is
 * pinged unless they suppress both.
 */
function keepAfterSuppress(uid, pref, { viaMass, viaRole }) {
  if (dropsMentions(pref)) return false;
  const mass = viaMass?.has?.(uid) && !pref.suppressEveryone;
  const role = viaRole?.has?.(uid) && !pref.suppressRoles;
  return Boolean(mass || role);
}

/**
 * user ids of `userIds` that muted `channelId` itself or its category `parentId`
 * (server_channel_mutes; a category's id mutes every channel under it).
 */
async function channelMutedUsers(db, { channelId, parentId = null, userIds }) {
  const ids = [...new Set((userIds || []).filter(Boolean))];
  if (!channelId || !ids.length) return new Set();
  const channelIds = parentId ? [channelId, parentId] : [channelId];
  const { data, error } = await db
    .from("server_channel_mutes")
    .select("user_id")
    .in("channel_id", channelIds)
    .in("user_id", ids);
  if (error) throw error;
  return new Set((data || []).map((r) => r.user_id));
}

function __reset() {
  columnsMissing = false;
}

module.exports = {
  FOREVER,
  isMissingPrefsColumn,
  mutedUntilMs,
  isMutedNow,
  normalizeMutedUntil,
  prefsPayload,
  loadMemberPrefs,
  dropsMentions,
  wantsPlainPush,
  keepAfterSuppress,
  channelMutedUsers,
  __reset,
};
