/* Server mute (mockups 19/24: "15 dk · 1 saat · 8 saat · 24 saat · Süresiz").
 *
 * Discord rule (owner, 18 Dec 2026: "susturma bütün cihazlarda ortak olsun"): a mute is stored
 * on the account (server_members.muted_until, PATCH /servers/:id/me/settings) and reaches the
 * member's other devices live (socket server:member:settings). A muted server hides its white
 * unread dot and plays / pushes nothing for plain messages; its @mentions still count (red)
 * and notify. The notification level (all | mentions | muted) is a separate setting now.
 *
 * This module is the device cache every surface reads synchronously (localStorage
 * `descall.serverMutes.v1`): { [serverId]: { until: ms | null (forever), prevLevel, account } }.
 *   account: true   mirrors the account (from /servers/my, the socket or our own PATCH)
 *   account: false  a device-only mute: an old backend / before the migration, which lowered
 *                   the level to "mentions" and remembers `prevLevel` to restore. Once the
 *                   account can hold mutes, `syncServerMutesFromList` hands these over once.
 * Pure helpers are exported for lib selftests; `applyServerMute` lives in pagesGeneral.jsx. */
const KEY = "descall.serverMutes.v1";
const EVT = "descall:server-mutes";
const FOREVER = "forever";

function readAll() {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
    const obj = raw ? JSON.parse(raw) : {};
    return obj && typeof obj === "object" ? obj : {};
  } catch {
    return {};
  }
}
function writeAll(obj) {
  try {
    localStorage.setItem(KEY, JSON.stringify(obj));
  } catch {
    /* private mode */
  }
  emitChange();
}
function emitChange() {
  try {
    window.dispatchEvent(new CustomEvent(EVT));
  } catch {
    /* ssr */
  }
}

/** { until: ms | null (forever), prevLevel, account } or null. Expired entries read as null. */
export function getServerMute(serverId, now = Date.now()) {
  if (!serverId) return null;
  const m = readAll()[String(serverId)];
  if (!m) return null;
  if (m.until != null && Number(m.until) <= now) return null;
  return m;
}
export function isServerMuted(serverId, now) {
  return Boolean(getServerMute(serverId, now));
}
/** Device-only (legacy) mute: remembers the level to restore. */
export function setServerMute(serverId, { durationMs = null, prevLevel = "all", now = Date.now(), account = false } = {}) {
  const all = readAll();
  const prev = all[String(serverId)];
  all[String(serverId)] = {
    until: durationMs == null ? null : now + durationMs,
    // Re-muting keeps the level from before the first mute.
    prevLevel: prev?.prevLevel || (prevLevel === "mentions" || prevLevel === "muted" ? prevLevel : "all"),
    account: Boolean(account),
  };
  writeAll(all);
  return all[String(serverId)];
}
export function clearServerMute(serverId) {
  const all = readAll();
  const m = all[String(serverId)] || null;
  delete all[String(serverId)];
  writeAll(all);
  return m;
}

/** Wire value of the account mute → cache `until` (ms | null = forever) or undefined = not muted. */
export function untilFromAccount(value, now = Date.now()) {
  if (value == null || value === "") return undefined;
  if (value === FOREVER || /^\+?infinity$/i.test(String(value))) return null;
  const ms = typeof value === "number" ? value : Date.parse(String(value));
  if (!Number.isFinite(ms) || ms <= now) return undefined;
  return ms;
}
/** Cache `until` → wire value for PATCH (ms → ISO, null → "forever"). */
export function untilToAccount(until) {
  return until == null ? FOREVER : new Date(Number(until)).toISOString();
}

/** True when this server object came from a backend that stores mutes on the account. */
export function accountMuteSupported(server) {
  return Boolean(server && typeof server === "object" && "mutedUntil" in server);
}

/** Mirror one server's account mute in the cache (socket event / PATCH answer / list). */
export function setAccountMute(serverId, mutedUntil, now = Date.now()) {
  if (!serverId) return;
  const all = readAll();
  const k = String(serverId);
  const until = untilFromAccount(mutedUntil, now);
  const cur = all[k];
  if (until === undefined) {
    if (!cur) return;
    delete all[k];
  } else {
    if (cur && cur.account && (cur.until ?? null) === (until ?? null)) return;
    all[k] = { until, prevLevel: cur?.prevLevel || "all", account: true };
  }
  writeAll(all);
}

/**
 * Pure plan for a fresh server list: `servers` from /servers/my, `cache` = the device cache.
 * Returns { next, migrate } where `next` is the new cache and `migrate` lists device-only
 * mutes to hand to the account once ([{ serverId, until, prevLevel }]). The account wins for
 * every server that reports `mutedUntil`; servers that do not (old backend) keep the device mute.
 */
export function planAccountMutes(servers = [], cache = {}, now = Date.now()) {
  const next = { ...(cache || {}) };
  const migrate = [];
  for (const s of servers || []) {
    if (!s || s.id == null || !accountMuteSupported(s)) continue;
    const k = String(s.id);
    const cur = next[k];
    const until = untilFromAccount(s.mutedUntil, now);
    if (until !== undefined) {
      next[k] = { until, prevLevel: cur?.prevLevel || "all", account: true };
      continue;
    }
    if (!cur) continue;
    const live = cur.until == null || Number(cur.until) > now;
    if (cur.account || !live) {
      // Unmuted on another device (or the device mute ran out): gone here too.
      delete next[k];
      continue;
    }
    migrate.push({ serverId: k, until: cur.until ?? null, prevLevel: cur.prevLevel || "all" });
  }
  return { next, migrate };
}

/** Apply `planAccountMutes` to the cache; returns the device mutes to hand over. */
export function syncServerMutesFromList(servers, now = Date.now()) {
  const before = readAll();
  const { next, migrate } = planAccountMutes(servers, before, now);
  if (JSON.stringify(next) !== JSON.stringify(before)) writeAll(next);
  return migrate;
}

/** Entries whose time ran out: [{ serverId, prevLevel, account }]. */
export function expiredServerMutes(now = Date.now()) {
  const out = [];
  for (const [serverId, m] of Object.entries(readAll())) {
    if (m && m.until != null && Number(m.until) <= now) out.push({ serverId, prevLevel: m.prevLevel || "all", account: Boolean(m.account) });
  }
  return out;
}

/** The next time a timed mute ends (ms) or null. */
export function nextMuteExpiry(now = Date.now(), all = readAll()) {
  let next = null;
  for (const m of Object.values(all || {})) {
    const u = m?.until == null ? null : Number(m.until);
    if (u != null && u > now && (next == null || u < next)) next = u;
  }
  return next;
}

// One timer for every subscriber: when a timed mute ends, the white dots come back without
// a reload. Scheduled only while something listens and a timed mute is pending (no idle work).
let expiryTimer = null;
let subscribers = 0;
function armExpiryTimer() {
  if (typeof window === "undefined") return;
  if (expiryTimer) {
    window.clearTimeout(expiryTimer);
    expiryTimer = null;
  }
  if (!subscribers) return;
  const now = Date.now();
  const at = nextMuteExpiry(now);
  if (at == null) return;
  const wait = Math.min(Math.max(250, at - now + 50), 2_000_000_000);
  expiryTimer = window.setTimeout(() => {
    expiryTimer = null;
    emitChange();
  }, wait);
}

export function subscribeServerMutes(cb) {
  const run = () => {
    cb();
    armExpiryTimer();
  };
  const onStorage = (e) => { if (!e || e.key === KEY) run(); };
  window.addEventListener(EVT, run);
  window.addEventListener("storage", onStorage);
  subscribers += 1;
  armExpiryTimer();
  return () => {
    window.removeEventListener(EVT, run);
    window.removeEventListener("storage", onStorage);
    subscribers = Math.max(0, subscribers - 1);
    if (!subscribers && expiryTimer) {
      window.clearTimeout(expiryTimer);
      expiryTimer = null;
    }
  };
}
export const MUTE_DURATIONS = { h1: 3600_000, h8: 8 * 3600_000, h24: 24 * 3600_000, forever: null };
export const __test = { KEY, FOREVER };
