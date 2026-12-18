/**
 * Genel Bakış keeps the last good answer on this device so a slow API still shows numbers.
 * It holds new members' usernames, sources and countries, so (analysis 14 security note):
 * a copy older than OVERVIEW_CACHE_MAX_AGE_MS is dropped instead of shown, and sign-out
 * removes it (lib/storage.js ADMIN_PRIVATE_CACHE_KEYS lists the same key).
 */

export const OVERVIEW_CACHE_KEY = "descall:admin-overview";
export const OVERVIEW_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function store(storage) {
  if (storage) return storage;
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function readOverviewCache({ now = Date.now(), storage } = {}) {
  const s = store(storage);
  if (!s) return null;
  try {
    const parsed = JSON.parse(s.getItem(OVERVIEW_CACHE_KEY) || "");
    if (!parsed?.data?.live) return null;
    const at = parsed.at ? new Date(parsed.at) : null;
    const t = at ? at.getTime() : NaN;
    if (!Number.isFinite(t) || now - t > OVERVIEW_CACHE_MAX_AGE_MS || t > now + 60000) {
      s.removeItem(OVERVIEW_CACHE_KEY);
      return null;
    }
    return { data: parsed.data, at };
  } catch {
    return null;
  }
}

export function writeOverviewCache(data, { now = Date.now(), storage } = {}) {
  const s = store(storage);
  if (!s) return;
  try {
    s.setItem(OVERVIEW_CACHE_KEY, JSON.stringify({ at: new Date(now).toISOString(), data }));
  } catch {
    /* private mode / quota */
  }
}
