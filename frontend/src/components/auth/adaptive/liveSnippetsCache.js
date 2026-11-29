/**
 * The live snippets' last good answer in localStorage (phone sign-in bottom strip, 29 Nov
 * 2026): the next launch shows "N people are here" with the card instead of a moment later.
 */
/** Last good answer, kept between launches so the counter is on screen with the card. */
export const LIVE_CACHE_KEY = "descall:live-snippets-v1";
/** An older answer is not shown (the count would be stale); the fetch replaces it anyway. */
export const LIVE_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function normalizeLiveSnippets(next) {
  return { servers: Array.isArray(next.servers) ? next.servers : [], platform: next.platform || {}, builtAt: next.builtAt || null };
}

/** The cached answer if it is recent enough, else null. */
export function readLiveCache(storage = safeStorage(), now = Date.now()) {
  try {
    const raw = storage?.getItem(LIVE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const at = Number(parsed?.at) || 0;
    if (!parsed?.data || typeof parsed.data !== "object" || !at || now - at > LIVE_CACHE_MAX_AGE_MS || at > now + 60 * 1000) return null;
    return { ...normalizeLiveSnippets(parsed.data), cached: true };
  } catch {
    return null;
  }
}

export function writeLiveCache(data, storage = safeStorage(), now = Date.now()) {
  try {
    storage?.setItem(LIVE_CACHE_KEY, JSON.stringify({ at: now, data }));
  } catch {
    /* private mode / quota: the counter just waits for the network next time */
  }
}

function safeStorage() {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}
