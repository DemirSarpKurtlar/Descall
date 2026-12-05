/* "Rozet kazandın" celebration (owner pick: draft B "Kutlama", docs/design/badge-auto/).
   Pure client rules, no React:
     - which grants open the popup (one switch: CELEBRATE_VIAS, today automatic grants only;
       promo / admin grants keep their toast)
     - the user's settings (popup, effects, sound, desktop notice), kept in the shared
       settings blob (descall_user_settings) and synced to the account by
       lib/appearanceSync.js (PUT /api/me/appearance, backend lib/appearanceSettings.js)
     - the queue (dedupe, cap, "arrived while away" = closed card), seen ids so a badge is
       shown once per device and dropped on the others (socket special-badge:celebrated)
     - card colours per tier, the locked "Sıradaki" card, the share link / chat token and
       the story-size share card (an SVG string rasterised by the component)
   Test: src/lib/badgeCelebration.selftest.mjs */
import { SETTINGS_KEY, LEGACY_SETTINGS_KEY, readStoredSettings } from "./appearancePrefs.js";

/** The single switch: grants with these `via` values open the popup, every other one keeps the toast. */
export const CELEBRATE_VIAS = Object.freeze(["auto"]);

export const BADGE_PREFS_EVENT = "descall:badge-celebration-prefs";
export const BADGE_PREF_KEYS = Object.freeze(["badgeCelebrate", "badgeEffects", "badgeSound", "badgeDesktop"]);
const DEFAULTS = Object.freeze({ badgeCelebrate: true, badgeEffects: true, badgeSound: false, badgeDesktop: true });

/** A grant older than this when it reaches the device came while the app was closed: closed card. */
export const AWAY_MS = 2 * 60_000;
export const QUEUE_MAX = 8;
const SEEN_KEY = "descall:badge-celebrated";
const SEEN_MAX = 60;
const ID_RE = /^[a-z0-9]{2,32}$/;
const REASON_RE = /^badges\.auto\.[a-z0-9]{2,32}$/;

// ---- settings -------------------------------------------------------------------------------------

export function normalizeBadgePrefs(raw = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  const out = {};
  for (const k of BADGE_PREF_KEYS) out[k] = typeof src[k] === "boolean" ? src[k] : DEFAULTS[k];
  return { celebrate: out.badgeCelebrate, effects: out.badgeEffects, sound: out.badgeSound, desktop: out.badgeDesktop };
}

/** Only booleans survive (same rule as backend/lib/appearanceSettings.js). */
export function sanitizeBadgePatch(raw = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  const out = {};
  for (const k of BADGE_PREF_KEYS) if (typeof src[k] === "boolean") out[k] = src[k];
  return out;
}

function defaultStorage() {
  return typeof localStorage !== "undefined" ? localStorage : null;
}

export function readBadgePrefs(storage = defaultStorage()) {
  return normalizeBadgePrefs(readStoredSettings(storage));
}

/** Synced shape for the account copy. */
export function badgeSyncFields(prefs = readBadgePrefs()) {
  return { badgeCelebrate: prefs.celebrate, badgeEffects: prefs.effects, badgeSound: prefs.sound, badgeDesktop: prefs.desktop };
}

/** Merges into the shared settings blob; `updatedAt` moves the appearance clock (newest copy wins). */
export function writeBadgePrefs(patch, { storage = defaultStorage(), updatedAt } = {}) {
  if (!storage) return readBadgePrefs(null);
  const blob = { ...readStoredSettings(storage), ...sanitizeBadgePatch(patch) };
  if (updatedAt) blob.appearanceUpdatedAt = updatedAt;
  const json = JSON.stringify(blob);
  try {
    storage.setItem(SETTINGS_KEY, json);
    storage.setItem(LEGACY_SETTINGS_KEY, json);
  } catch {
    /* quota / private mode */
  }
  return normalizeBadgePrefs(blob);
}

// ---- which grants, queue --------------------------------------------------------------------------

/** The server's reason ({ key: "badges.auto.<id>", vars }) or null. */
export function cleanReason(reason) {
  if (!reason || typeof reason !== "object" || !REASON_RE.test(String(reason.key || ""))) return null;
  const vars = {};
  if (reason.vars && typeof reason.vars === "object") {
    for (const [k, v] of Object.entries(reason.vars)) {
      if (/^[a-zA-Z]{1,24}$/.test(k) && (typeof v === "number" || (typeof v === "string" && v.length <= 64))) vars[k] = v;
    }
  }
  return { key: reason.key, vars };
}

/** `special-badge:granted` payload → queue item, or null when it does not open the popup. */
export function celebrationItem(payload, { prefs = readBadgePrefs(), known = () => true, now = Date.now() } = {}) {
  const p = payload && typeof payload === "object" ? payload : {};
  const id = String(p.id || p.badgeId || "");
  if (!ID_RE.test(id) || !known(id)) return null;
  if (!CELEBRATE_VIAS.includes(p.via) || !prefs.celebrate) return null;
  const serial = Math.max(0, Math.floor(Number(p.serial) || 0));
  const at = Date.parse(p.grantedAt || "");
  const grantedAt = Number.isFinite(at) ? new Date(at).toISOString() : null;
  return { id, serial, via: p.via, reason: cleanReason(p.reason), grantedAt, away: Boolean(grantedAt && now - at > AWAY_MS) };
}

export const itemKey = (item) => `${item.id}:${item.serial}`;

/** Adds one item: one card per badge, newest data wins, at most QUEUE_MAX. */
export function enqueue(list, item) {
  if (!item) return list;
  const rest = (list || []).filter((x) => x.id !== item.id);
  return [...rest, item].slice(-QUEUE_MAX);
}

/** Drops ids another device already showed. */
export function dropIds(list, ids) {
  const set = new Set((ids || []).map(String));
  return (list || []).filter((x) => !set.has(x.id));
}

export function readSeen(storage = defaultStorage()) {
  try {
    const raw = JSON.parse(storage?.getItem(SEEN_KEY) || "[]");
    return Array.isArray(raw) ? raw.filter((x) => typeof x === "string").slice(-SEEN_MAX) : [];
  } catch {
    return [];
  }
}

export function wasSeen(item, storage = defaultStorage()) {
  return readSeen(storage).includes(itemKey(item));
}

export function markSeen(items, storage = defaultStorage()) {
  const keys = (items || []).map(itemKey);
  const next = [...readSeen(storage).filter((k) => !keys.includes(k)), ...keys].slice(-SEEN_MAX);
  try {
    storage?.setItem(SEEN_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  return next;
}

/** How the popup opens: one card flips at once, a card that came while away starts closed, 2+ = closed row. */
export function openingMode(items) {
  const list = items || [];
  if (list.length >= 2) return "multi";
  if (list.length === 1 && list[0].away) return "closed";
  return "single";
}

/** The OS notification is for a window the user is not looking at, and only when switched on. */
export function shouldNotifyDesktop(prefs, { visible = true, focused = true } = {}) {
  return Boolean(prefs?.desktop && (!visible || !focused));
}

/** Full effects only when switched on and the system does not ask for less motion. */
export function motionLevel(prefs, { reducedMotion = false } = {}) {
  return prefs?.effects && !reducedMotion ? "full" : "still";
}

// ---- card look ------------------------------------------------------------------------------------

/** Tier ribbon (NADİR / EPİK / ...), glow and ray colours; the face itself uses the badge art palette. */
export const TIER_LOOK = Object.freeze({
  nadir: { ribbon: ["#cfe4ff", "#7fb0ff"], glow: "90,150,255", ray: "130,170,255", ink: "#7fb0ff" },
  epik: { ribbon: ["#e6cfff", "#c9a4ff"], glow: "176,120,255", ray: "190,150,255", ink: "#c9a4ff" },
  efsanevi: { ribbon: ["#ffe7a6", "#ffd27a"], glow: "255,196,64", ray: "255,214,140", ink: "#ffd27a" },
  tekil: { ribbon: ["#ffd1f0", "#ffc4ef"], glow: "255,170,240", ray: "255,190,240", ink: "#ffc4ef" },
});
export const tierLook = (tier) => TIER_LOOK[tier] || TIER_LOOK.nadir;

/** Face background (art palette core + rim), the same recipe as the draft. */
export function faceBackground(palette) {
  const core = palette?.core || ["#183966", "#0a1528"];
  const rim = palette?.rim || ["#cfe4ff", "#3d78d6"];
  return `radial-gradient(130% 70% at 50% 10%,${core[0]},${core[1]}) padding-box,linear-gradient(160deg,${rim.join(",")}) border-box`;
}

// ---- "Sıradaki" locked card -----------------------------------------------------------------------

/** Automatic badges you can still work towards, in the order the locked card offers them. */
export const NEXT_ORDER = Object.freeze(["ilkarama", "gece", "yil1", "dost", "hergun", "saat1000"]);
const DAY = 86_400_000;

/**
 * The next automatic badge: switched on server side (`enabled`), not owned, not one of the
 * cards in this popup. yil1 carries the account-age progress. null when there is none.
 */
export function nextLocked({ enabled = [], owned = [], shown = [], createdAt = null, now = Date.now() } = {}) {
  const on = new Set(enabled);
  const skip = new Set([...owned, ...shown]);
  for (const id of NEXT_ORDER) {
    if (!on.has(id) || skip.has(id)) continue;
    if (id === "yil1") {
      const born = Date.parse(createdAt || "");
      if (!Number.isFinite(born)) continue;
      const days = Math.max(0, Math.min(365, Math.floor((now - born) / DAY)));
      return { id, progress: { value: days, max: 365 }, vars: { left: 365 - days } };
    }
    return { id, progress: null, vars: {} };
  }
  return null;
}

// ---- sharing --------------------------------------------------------------------------------------

/** Public profile link (descall.com/r/<username>), the only personal detail a share carries. */
export function profileShareUrl(username) {
  const u = String(username || "").trim();
  if (!/^[a-zA-Z0-9_.-]{1,32}$/.test(u)) return null;
  return `https://descall.com/r/${encodeURIComponent(u.toLowerCase())}`;
}

// Chat badge card token helpers live in lib/badgeShare.js (MessageList imports only that file).
export { badgeShareToken, parseBadgeShare, badgeSharePreview } from "./badgeShare.js";

/** The real Descall mark (frontend/public/brand/descall-mark.svg; AdminBadge DescallMark). */
export const DESCALL_MARK_PATH = "M67.58 62.5A27.25 27.25 0 1 1 37.5 32.42A5.75 5.75 0 0 1 38.76 43.85A15.75 15.75 0 1 0 56.15 61.24A5.75 5.75 0 0 1 67.58 62.5ZM32.42 37.5A27.25 27.25 0 1 1 62.5 67.58A5.75 5.75 0 0 1 61.24 56.15A15.75 15.75 0 1 0 43.85 38.76A5.75 5.75 0 0 1 32.42 37.5ZM44.25 50a5.75 5.75 0 1 0 11.5 0a5.75 5.75 0 1 0 -11.5 0Z";
/** The app tile from descall-mark.svg, for the story card: x, y, size in px. */
export function markTileSvg(x, y, size) {
  const s = size / 1024;
  return `<g transform="translate(${x} ${y}) scale(${s})"><rect x="0" y="0" width="1024" height="1024" rx="230" fill="#393C4D"/><path transform="translate(87.07 87.07) scale(8.5)" fill="#587AF5" d="${DESCALL_MARK_PATH}"/></g>`;
}
/** Just the glyph (the mark without its tile), centred on cx, cy, `size` = glyph box. */
export function markGlyphSvg(cx, cy, size, fill) {
  const s = size / 60;
  return `<path transform="translate(${cx - 50 * s} ${cy - 50 * s}) scale(${s})" fill="${fill}" d="${DESCALL_MARK_PATH}"/>`;
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/**
 * Story-size share card (1080 x 1920) as SVG. `badgeSvg` is the badge art serialised from
 * the open popup; text arrives translated. Holds only: badge, display name, serial, tier,
 * holder count and the public profile link.
 */
export function storyCardSvg({ badgeSvg = "", tier = "nadir", palette = null, ribbon = "", serial = "", name = "", sub = "", title = "", line = "", url = "", footer = "" } = {}) {
  const W = 1080;
  const H = 1920;
  const look = tierLook(tier);
  const core = palette?.core || ["#183966", "#0a1528"];
  const rim = palette?.rim || ["#cfe4ff", "#3d78d6"];
  const cw = 620;
  const ch = 846;
  const cx = (W - cw) / 2;
  const cy = 330;
  const rays = [];
  for (let i = 0; i < 24; i += 1) {
    const a0 = (i * 15 * Math.PI) / 180;
    const a1 = ((i * 15 + 5) * Math.PI) / 180;
    const r = 1400;
    rays.push(`M540 760L${(540 + r * Math.sin(a0)).toFixed(1)} ${(760 - r * Math.cos(a0)).toFixed(1)}L${(540 + r * Math.sin(a1)).toFixed(1)} ${(760 - r * Math.cos(a1)).toFixed(1)}Z`);
  }
  const badge = badgeSvg
    ? badgeSvg.replace(/^<svg\b/, `<svg x="${(W - 336) / 2}" y="${cy + 120}" width="336" height="336"`)
    : "";
  const urlText = url.replace(/^https:\/\//, "");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>
<radialGradient id="bg1" cx="50%" cy="38%" r="55%"><stop offset="0" stop-color="#3c5ac8" stop-opacity=".6"/><stop offset="1" stop-color="#3c5ac8" stop-opacity="0"/></radialGradient>
<linearGradient id="bg2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#121836"/><stop offset="1" stop-color="#07091a"/></linearGradient>
<radialGradient id="rm" cx="540" cy="760" r="900" gradientUnits="userSpaceOnUse"><stop offset=".14" stop-color="#fff"/><stop offset=".45" stop-color="#fff" stop-opacity=".5"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
<mask id="rmask"><rect width="${W}" height="${H}" fill="url(#rm)"/></mask>
<radialGradient id="face" cx="50%" cy="10%" r="90%"><stop offset="0" stop-color="${core[0]}"/><stop offset="1" stop-color="${core[1]}"/></radialGradient>
<linearGradient id="rim" x1="0" y1="0" x2="1" y2="1">${rim.map((c, i) => `<stop offset="${rim.length > 1 ? i / (rim.length - 1) : 0}" stop-color="${c}"/>`).join("")}</linearGradient>
<linearGradient id="rib" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${look.ribbon[0]}"/><stop offset="1" stop-color="${look.ribbon[1]}"/></linearGradient>
<filter id="glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="40"/></filter>
</defs>
<rect width="${W}" height="${H}" fill="url(#bg2)"/>
<rect width="${W}" height="${H}" fill="url(#bg1)"/>
<g mask="url(#rmask)" fill="rgb(${look.ray})" fill-opacity=".22"><path d="${rays.join("")}"/></g>
<rect x="${cx}" y="${cy}" width="${cw}" height="${ch}" rx="58" fill="rgb(${look.glow})" fill-opacity=".45" filter="url(#glow)"/>
<rect x="${cx}" y="${cy}" width="${cw}" height="${ch}" rx="58" fill="url(#rim)"/>
<rect x="${cx + 5}" y="${cy + 5}" width="${cw - 10}" height="${ch - 10}" rx="53" fill="url(#face)"/>
<g opacity=".07">${markGlyphSvg(cx + cw - 90, cy + ch - 90, 316, "#fff")}</g>
<rect x="${cx + 42}" y="${cy + 42}" width="${Math.max(120, ribbon.length * 23 + 46)}" height="56" rx="18" fill="url(#rib)"/>
<text x="${cx + 65}" y="${cy + 80}" font-family="Inter,'Segoe UI',system-ui,sans-serif" font-size="27" font-weight="800" letter-spacing="4.3" fill="#0b1428">${esc(ribbon)}</text>
<text x="${cx + cw - 42}" y="${cy + 80}" text-anchor="end" font-family="'JetBrains Mono','SF Mono',ui-monospace,monospace" font-size="31" font-weight="700" fill="#fff" fill-opacity=".8">${esc(serial)}</text>
${badge}
<text x="540" y="${cy + 560}" text-anchor="middle" font-family="Inter,'Segoe UI',system-ui,sans-serif" font-size="60" font-weight="800" fill="#fff">${esc(name)}</text>
<text x="540" y="${cy + 612}" text-anchor="middle" font-family="Inter,'Segoe UI',system-ui,sans-serif" font-size="30" font-weight="600" fill="#fff" fill-opacity=".62">${esc(sub)}</text>
<text x="${cx + 42}" y="${cy + ch - 46}" font-family="Inter,'Segoe UI',system-ui,sans-serif" font-size="27" font-weight="700" letter-spacing="2.2" fill="#fff" fill-opacity=".5">${esc(footer)}</text>
<g opacity=".5">${markGlyphSvg(cx + cw - 64, cy + ch - 56, 40, "#fff")}</g>
<text x="540" y="${cy + ch + 120}" text-anchor="middle" font-family="Inter,'Segoe UI',system-ui,sans-serif" font-size="46" font-weight="700" fill="#eef1fb">${esc(title)}</text>
<text x="540" y="${cy + ch + 180}" text-anchor="middle" font-family="Inter,'Segoe UI',system-ui,sans-serif" font-size="32" font-weight="600" fill="#a2aac2">${esc(line)}</text>
${markTileSvg(540 - 24 - urlText.length * 8.6, H - 150, 48)}
<text x="${540 - 24 - urlText.length * 8.6 + 64}" y="${H - 114}" font-family="Inter,'Segoe UI',system-ui,sans-serif" font-size="32" font-weight="700" fill="#c9d3f5">${esc(urlText)}</text>
</svg>`;
}
