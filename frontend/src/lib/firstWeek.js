/**
 * "İlk gün planı" (first-week draft A): pure client helpers, no React, no network.
 *
 *  - team links: descall.com/d/<handle>-<code> (parse, path, display form), the code kept for
 *    the sign-up that follows the landing (2 h, like a pending invite)
 *  - which plan rows a platform shows (the Windows download only on desktop web; the desktop
 *    apps finish it themselves, phones leave it out) and which row is "now"
 *  - share targets (WhatsApp text link), plan hours and the people meta line
 * Mirrors backend/lib/onboarding/firstWeek.js where both sides read the same thing.
 * Tests: src/lib/firstWeek.selftest.mjs.
 */

export const PLAN_STEP_IDS = ["friend", "first_message", "team", "voice", "reach"];
export const PLAN_HOURS = [20, 21, 22];
export const TEAM_MAX = 4;
export const TEAM_CODE_KEY = "descall:teamCode";
export const TEAM_CODE_TTL_MS = 2 * 60 * 60 * 1000;

const CODE_RE = /^[a-z2-9]{4,8}$/;

/** "deniz-k7m2" -> { handle: "deniz", code: "k7m2" }; null when it is not a team link. */
export function parseTeamSlug(slug) {
  const s = String(slug ?? "").trim().toLowerCase();
  if (!s || s.length > 40) return null;
  const i = s.lastIndexOf("-");
  const code = i >= 0 ? s.slice(i + 1) : s;
  const handle = i >= 0 ? s.slice(0, i) : "";
  if (!CODE_RE.test(code)) return null;
  if (handle && !/^[a-z0-9._-]{1,24}$/.test(handle)) return null;
  return { handle, code };
}

/** "/d/deniz-k7m2" -> "deniz-k7m2" (only a valid team slug). */
export function teamSlugFromPath(pathname) {
  const m = /^\/d\/([^/?#]+)\/?$/.exec(String(pathname || ""));
  if (!m) return "";
  let raw = m[1];
  try {
    raw = decodeURIComponent(raw);
  } catch {
    return "";
  }
  return parseTeamSlug(raw) ? raw.toLowerCase() : "";
}

/** "https://descall.com/d/deniz-k7m2" -> "descall.com/d/deniz-k7m2". */
export function displayLink(url) {
  return String(url || "").replace(/^https?:\/\//, "").replace(/\/$/, "");
}

export function rememberTeamCode(storage, { slug, code }, now = Date.now()) {
  const parsed = parseTeamSlug(slug || code);
  const c = String(code || parsed?.code || "").toLowerCase();
  if (!storage || !CODE_RE.test(c)) return false;
  try {
    storage.setItem(TEAM_CODE_KEY, JSON.stringify({ code: c, slug: slug || c, at: now }));
    return true;
  } catch {
    return false;
  }
}

/** The kept team code (null when missing or older than 2 h). */
export function peekTeamCode(storage, now = Date.now()) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(TEAM_CODE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw);
    if (!v || !CODE_RE.test(String(v.code || "")) || !(now - Number(v.at) < TEAM_CODE_TTL_MS)) {
      storage.removeItem(TEAM_CODE_KEY);
      return null;
    }
    return { code: v.code, slug: v.slug || v.code };
  } catch {
    return null;
  }
}

export function clearTeamCode(storage) {
  try {
    storage?.removeItem(TEAM_CODE_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Where the plan runs: "phone", "desktop-app" (Electron / Tauri) or "desktop-web".
 * The download row is a desktop-web row only.
 */
export function planPlatform({ isMobile = false, desktopApp = false } = {}) {
  if (isMobile) return "phone";
  return desktopApp ? "desktop-app" : "desktop-web";
}

/** Plan rows this platform shows, in plan order. A done download row always stays. */
export function visibleSteps(items, platform = "desktop-web") {
  const list = Array.isArray(items) ? items : [];
  return PLAN_STEP_IDS.map((id) => list.find((i) => i && i.id === id))
    .filter(Boolean)
    .filter((i) => i.id !== "reach" || i.done || platform === "desktop-web");
}

/** The first row that is not done yet (the expanded "now" row), else null. */
export function nowStep(rows) {
  return (rows || []).find((r) => !r.done) || null;
}

/** Ring numbers for the visible rows: { done, total, percent }. */
export function planCounts(rows) {
  const total = (rows || []).length;
  const done = (rows || []).filter((r) => r.done).length;
  return { done, total, percent: total ? Math.round((done / total) * 100) : 0 };
}

/** stroke-dasharray for a ring of radius r showing `done / total`. */
export function ringDash(done, total, r = 31) {
  const c = 2 * Math.PI * r;
  const p = total > 0 ? Math.max(0, Math.min(1, done / total)) : 0;
  return `${c * p} ${c}`;
}

/** "21:00" for a plan hour. */
export function hourLabel(hour) {
  const h = Number(hour);
  return Number.isInteger(h) ? `${String(h).padStart(2, "0")}:00` : "";
}

/** WhatsApp share link with the text and the url in one message. */
export function whatsappShareUrl(text, url) {
  const body = [String(text || "").trim(), String(url || "").trim()].filter(Boolean).join(" ");
  return `https://wa.me/?text=${encodeURIComponent(body)}`;
}

/** Up to TEAM_MAX seats: the people, then open slots (only the first open one is "next"). */
export function teamSeats(team) {
  const people = (Array.isArray(team) ? team : []).slice(0, TEAM_MAX);
  const seats = people.map((p) => ({ kind: "person", person: p }));
  while (seats.length < TEAM_MAX) seats.push({ kind: seats.some((s) => s.kind === "slot") ? "later" : "slot" });
  return seats;
}

/**
 * Meta line for one "tanıdık" (friend-of-friend suggestion), as a translation key + vars.
 * viaPair and shared servers: "Mert'in arkadaşı · 2 ortak sunucu"; a shared server only:
 * "Mert ile Kampüs Ağı'nda". `compact` (phone cards) drops the pair's name.
 */
export function tanidikMeta(row, { compact = false } = {}) {
  const n = Number(row?.mutualServers) || 0;
  if (row?.viaPair) {
    if (compact) return n > 0 ? { key: "fw.fof.mutual", vars: { n } } : { key: "fw.fof.friendOf" };
    return n > 0 ? { key: "fw.fof.friendOfMutual", vars: { n } } : { key: "fw.fof.friendOf" };
  }
  if (row?.server) return compact ? { key: "fw.fof.serverShort", vars: { server: row.server } } : { key: "fw.fof.withServer", vars: { server: row.server } };
  if (n > 0) return { key: "fw.fof.mutual", vars: { n } };
  return { key: "fw.fof.friendOf" };
}

/** The reward on a row: what was paid once paid, else what it pays. */
export function rowReward(item) {
  if (!item) return 0;
  return item.done && item.paid ? Number(item.paidAmount) || 0 : Number(item.reward) || 0;
}
