/**
 * Settings v4 "Profil" (owner pick draft A): pure rules the tab, the profile card and the
 * hover card share. Mirrors the server rules in backend/lib/profileExtras.js (links: https
 * only, max 5, same kinds; visibility: Herkes / Arkadaşlar per field). Tested by
 * profileV4.selftest.mjs.
 */

export const MAX_LINKS = 5;
export const MAX_URL_LENGTH = 200;
export const VIS_FIELDS = Object.freeze(["bio", "status", "links", "country", "joined"]);
export const DEFAULT_VISIBILITY = Object.freeze({ bio: "everyone", status: "everyone", links: "everyone", country: "everyone", joined: "everyone", sharedServers: true });

const KIND_HOSTS = Object.freeze({
  "github.com": "github",
  "gitlab.com": "gitlab",
  "youtube.com": "youtube",
  "m.youtube.com": "youtube",
  "youtu.be": "youtube",
  "music.youtube.com": "youtube",
  "twitch.tv": "twitch",
  "m.twitch.tv": "twitch",
  "x.com": "x",
  "twitter.com": "x",
  "mobile.twitter.com": "x",
  "instagram.com": "instagram",
  "tiktok.com": "tiktok",
  "linkedin.com": "linkedin",
  "reddit.com": "reddit",
  "old.reddit.com": "reddit",
  "open.spotify.com": "spotify",
  "spotify.com": "spotify",
  "steamcommunity.com": "steam",
  "store.steampowered.com": "steam",
  "soundcloud.com": "soundcloud",
  "t.me": "telegram",
  "telegram.me": "telegram",
  "behance.net": "behance",
  "dribbble.com": "dribbble",
  "pinterest.com": "pinterest",
  "patreon.com": "patreon",
  "facebook.com": "facebook",
  "threads.net": "threads",
  "linktr.ee": "linktree",
  "medium.com": "medium",
});

/** Brand names stay the same in every language; only "website" is translated. */
export const LINK_KIND_NAMES = Object.freeze({
  github: "GitHub",
  gitlab: "GitLab",
  youtube: "YouTube",
  twitch: "Twitch",
  x: "X",
  instagram: "Instagram",
  tiktok: "TikTok",
  linkedin: "LinkedIn",
  reddit: "Reddit",
  spotify: "Spotify",
  steam: "Steam",
  soundcloud: "SoundCloud",
  telegram: "Telegram",
  behance: "Behance",
  dribbble: "Dribbble",
  pinterest: "Pinterest",
  patreon: "Patreon",
  facebook: "Facebook",
  threads: "Threads",
  linktree: "Linktree",
  medium: "Medium",
});

const CONTROL_RE = /[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/;

function hostOf(u) {
  return String(u.hostname || "").toLowerCase().replace(/\.$/, "");
}

export function linkKind(url) {
  try {
    return KIND_HOSTS[hostOf(new URL(String(url))).replace(/^www\./, "")] || "website";
  } catch {
    return "website";
  }
}

/** "github.com/descall" */
export function displayLink(url) {
  try {
    const u = new URL(String(url));
    let path = u.pathname;
    try {
      path = decodeURIComponent(path);
    } catch {
      /* keep */
    }
    return `${hostOf(u).replace(/^www\./, "")}${path.replace(/\/+$/, "")}`;
  } catch {
    return String(url || "");
  }
}

/** One link typed by the user → { ok, url, kind } | { ok: false, error } (server error codes). */
export function parseLinkInput(raw) {
  let text = String(raw ?? "").trim();
  if (!text) return { ok: false, error: "link_empty" };
  if (text.length > MAX_URL_LENGTH) return { ok: false, error: "link_too_long" };
  if (CONTROL_RE.test(text) || /\s/.test(text)) return { ok: false, error: "link_invalid" };
  if (/^http:\/\//i.test(text)) return { ok: false, error: "link_https_only" };
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = `https://${text.replace(/^\/+/, "")}`;
  let u;
  try {
    u = new URL(text);
  } catch {
    return { ok: false, error: "link_invalid" };
  }
  if (u.protocol !== "https:") return { ok: false, error: "link_https_only" };
  if (u.username || u.password || (u.port && u.port !== "443")) return { ok: false, error: "link_invalid" };
  const host = hostOf(u);
  if (!host || !host.includes(".") || /^[\d.]+$/.test(host) || host.includes(":") || host.startsWith("[")) return { ok: false, error: "link_invalid" };
  if (/(^|\.)(localhost|local|internal|home\.arpa|invalid|test)$/.test(host)) return { ok: false, error: "link_invalid" };
  u.hash = "";
  const url = u.toString();
  if (url.length > MAX_URL_LENGTH) return { ok: false, error: "link_too_long" };
  return { ok: true, url, kind: linkKind(url) };
}

/** Add or replace (at `index`) a link in a list; refuses duplicates and a sixth link. */
export function upsertLink(list, raw, index = -1) {
  const parsed = parseLinkInput(raw);
  if (!parsed.ok) return parsed;
  const links = Array.isArray(list) ? list : [];
  if (links.some((l, i) => i !== index && l.url === parsed.url)) return { ok: false, error: "link_duplicate" };
  if (index < 0 && links.length >= MAX_LINKS) return { ok: false, error: "links_too_many" };
  const entry = { url: parsed.url, kind: parsed.kind, label: displayLink(parsed.url), verified: false };
  if (index >= 0 && links[index]?.url === parsed.url) entry.verified = Boolean(links[index].verified);
  const next = [...links];
  if (index >= 0) next[index] = entry;
  else next.push(entry);
  return { ok: true, links: next };
}

export function moveLink(list, index, delta) {
  const next = [...(list || [])];
  const to = index + delta;
  if (index < 0 || index >= next.length || to < 0 || to >= next.length) return next;
  const [item] = next.splice(index, 1);
  next.splice(to, 0, item);
  return next;
}

export function normalizeVisibility(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const out = { ...DEFAULT_VISIBILITY };
  for (const f of VIS_FIELDS) if (src[f] === "friends" || src[f] === "everyone") out[f] = src[f];
  if (typeof src.sharedServers === "boolean") out.sharedServers = src.sharedServers;
  return out;
}

/** "Görünürlük" tile: everyone / friends / mixed and how many fields are friends-only. */
export function visibilitySummary(raw) {
  const vis = normalizeVisibility(raw);
  const friends = VIS_FIELDS.filter((f) => vis[f] === "friends").length;
  const mode = friends === 0 ? "everyone" : friends === VIS_FIELDS.length ? "friends" : "mixed";
  return { mode, friends, total: VIS_FIELDS.length, sharedServers: vis.sharedServers };
}

export function sameVisibility(a, b) {
  const x = normalizeVisibility(a);
  const y = normalizeVisibility(b);
  return VIS_FIELDS.every((f) => x[f] === y[f]) && x.sharedServers === y.sharedServers;
}

export function sameLinks(a, b) {
  const x = (a || []).map((l) => l.url);
  const y = (b || []).map((l) => l.url);
  return x.length === y.length && x.every((u, i) => u === y[i]);
}

/** Profile completeness: six steps, in the order "Tamamla" walks them. */
export const COMPLETION_STEPS = Object.freeze(["avatar", "banner", "name", "bio", "status", "links"]);

/**
 * `nameSet`: the account has a saved display name (a display name equal to the username still
 * counts once it was saved on purpose).
 */
export function completeness({ avatarUrl, bannerUrl, displayName, username, nameSet = false, bio, customStatus, links } = {}) {
  const name = String(displayName || "").trim();
  const done = {
    avatar: Boolean(String(avatarUrl || "").trim()),
    banner: Boolean(String(bannerUrl || "").trim()),
    name: Boolean(name) && (name.toLowerCase() !== String(username || "").trim().toLowerCase() || Boolean(nameSet)),
    bio: Boolean(String(bio || "").trim()),
    status: Boolean(String(customStatus || "").trim()),
    links: Array.isArray(links) && links.length > 0,
  };
  const missing = COMPLETION_STEPS.filter((s) => !done[s]);
  const percent = Math.round(((COMPLETION_STEPS.length - missing.length) / COMPLETION_STEPS.length) * 100);
  return { percent, done, missing };
}

/** "Durumu temizle" choices. */
export const CLEAR_OPTIONS = Object.freeze(["never", "30m", "1h", "4h", "today", "custom"]);
const DURATIONS = { "30m": 30 * 60 * 1000, "1h": 60 * 60 * 1000, "4h": 4 * 60 * 60 * 1000 };
export const MAX_TIMER_MS = 31 * 24 * 60 * 60 * 1000;

/** End of the local day (23:59:59.999) for `now`. */
export function endOfLocalDay(now = Date.now()) {
  const d = new Date(now);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

/**
 * ISO time the server should clear the status at, or null (never). "keep" returns the saved
 * timer; "custom" reads the <input type="datetime-local"> value (local time). Returns
 * { ok: false, error } for a custom time in the past or too far out.
 */
export function expiryFor(option, { now = Date.now(), custom = "", saved = null } = {}) {
  if (option === "keep") return { ok: true, value: saved || null };
  if (option === "never" || !option) return { ok: true, value: null };
  if (DURATIONS[option]) return { ok: true, value: new Date(now + DURATIONS[option]).toISOString() };
  if (option === "today") {
    let end = endOfLocalDay(now);
    if (end - now < 2 * 60 * 1000) end = now + 2 * 60 * 1000;
    return { ok: true, value: new Date(end).toISOString() };
  }
  if (option === "custom") {
    const t = Date.parse(String(custom || ""));
    if (!Number.isFinite(t)) return { ok: false, error: "expiry_invalid" };
    if (t < now + 60 * 1000) return { ok: false, error: "expiry_past" };
    if (t > now + MAX_TIMER_MS) return { ok: false, error: "expiry_too_far" };
    return { ok: true, value: new Date(t).toISOString() };
  }
  return { ok: false, error: "expiry_invalid" };
}

/** Remaining time split for "3 sa 40 dk" ({ d, h, m }), or null when there is none. */
export function remainingParts(expiresAt, now = Date.now()) {
  const t = Date.parse(String(expiresAt || ""));
  if (!Number.isFinite(t)) return null;
  const ms = t - now;
  if (ms <= 0) return { d: 0, h: 0, m: 0, past: true };
  const totalMin = Math.max(1, Math.ceil(ms / 60000));
  return { d: Math.floor(totalMin / 1440), h: Math.floor((totalMin % 1440) / 60), m: totalMin % 60, past: false };
}

/** "2026-11-30T18:30" for a datetime-local input, in local time. */
export function toLocalInputValue(ms) {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Bars of the 7-day mini chart: 0..100 per day; days with no view get a faint 8 %. */
export function sparkHeights(days) {
  const counts = (days || []).map((d) => Math.max(0, Number(d?.count) || 0));
  const max = Math.max(0, ...counts);
  return counts.map((c) => (max === 0 || c === 0 ? 8 : Math.max(14, Math.round((c / max) * 100))));
}
