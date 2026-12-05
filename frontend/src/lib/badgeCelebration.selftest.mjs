// node src/lib/badgeCelebration.selftest.mjs
// "Rozet kazandın" (draft B) pure rules: settings + sync whitelist, which grants celebrate,
// away / closed card, queue + seen, opening mode, locked "Sıradaki" card, share link / chat
// token, the real Descall mark and the story card.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AWAY_MS,
  BADGE_PREF_KEYS,
  CELEBRATE_VIAS,
  DESCALL_MARK_PATH,
  QUEUE_MAX,
  badgeSharePreview,
  badgeShareToken,
  badgeSyncFields,
  celebrationItem,
  cleanReason,
  dropIds,
  enqueue,
  markSeen,
  markTileSvg,
  motionLevel,
  nextLocked,
  normalizeBadgePrefs,
  openingMode,
  parseBadgeShare,
  profileShareUrl,
  readBadgePrefs,
  readSeen,
  sanitizeBadgePatch,
  shouldNotifyDesktop,
  storyCardSvg,
  tierLook,
  wasSeen,
  writeBadgePrefs,
} from "./badgeCelebration.js";
import { stickerPreviewText } from "./descallStickers.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const require = createRequire(import.meta.url);

function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

// ---- settings ----------------------------------------------------------------------------------------
assert.deepEqual(normalizeBadgePrefs({}), { celebrate: true, effects: true, sound: false, desktop: true }, "defaults: on, sound off");
assert.deepEqual(normalizeBadgePrefs({ badgeEffects: false, badgeSound: "yes" }), { celebrate: true, effects: false, sound: false, desktop: true });
assert.deepEqual(sanitizeBadgePatch({ badgeSound: true, badgeDesktop: 1, theme: "x" }), { badgeSound: true }, "only booleans of the four keys");
{
  const st = memStorage();
  st.setItem("descall_user_settings", JSON.stringify({ themeMode: "dark" }));
  const next = writeBadgePrefs({ badgeEffects: false, junk: true }, { storage: st, updatedAt: "2026-12-05T10:00:00.000Z" });
  assert.equal(next.effects, false);
  const blob = JSON.parse(st.getItem("descall_user_settings"));
  assert.equal(blob.themeMode, "dark", "other appearance prefs kept");
  assert.equal(blob.badgeEffects, false);
  assert.equal(blob.junk, undefined);
  assert.equal(blob.appearanceUpdatedAt, "2026-12-05T10:00:00.000Z");
  assert.deepEqual(readBadgePrefs(st), { celebrate: true, effects: false, sound: false, desktop: true });
  assert.deepEqual(badgeSyncFields(readBadgePrefs(st)), { badgeCelebrate: true, badgeEffects: false, badgeSound: false, badgeDesktop: true });
}
// Same whitelist as the backend (PUT /api/me/appearance).
{
  const { BADGE_CELEBRATION_KEYS, sanitizeAppearance } = require(join(root, "backend/lib/appearanceSettings.js"));
  assert.deepEqual([...BADGE_CELEBRATION_KEYS], [...BADGE_PREF_KEYS], "client and server keys match");
  const clean = sanitizeAppearance({ badgeCelebrate: false, badgeSound: true, badgeEffects: "no" });
  assert.equal(clean.badgeCelebrate, false);
  assert.equal(clean.badgeSound, true);
  assert.equal("badgeEffects" in clean, false);
}
// appearanceSync carries the four keys both ways.
{
  const src = readFileSync(join(here, "appearanceSync.js"), "utf8");
  assert.match(src, /badgeSyncFields\(readBadgePrefs\(\)\)/, "pickSync sends the badge prefs");
  assert.match(src, /sanitizeBadgePatch\(res\.appearance\)/, "pull applies the account copy");
}

// ---- which grants open the popup (one switch) --------------------------------------------------------
assert.deepEqual([...CELEBRATE_VIAS], ["auto"], "only automatic grants celebrate");
const prefs = normalizeBadgePrefs({});
const now = Date.parse("2026-12-05T20:00:00Z");
const auto = { id: "ekim29", serial: 12, via: "auto", reason: { key: "badges.auto.ekim29", vars: { year: 2026 } }, grantedAt: new Date(now - 5_000).toISOString() };
const it = celebrationItem(auto, { prefs, now });
assert.deepEqual(it, { id: "ekim29", serial: 12, via: "auto", reason: { key: "badges.auto.ekim29", vars: { year: 2026 } }, grantedAt: new Date(now - 5_000).toISOString(), away: false });
assert.equal(celebrationItem({ ...auto, via: "promo" }, { prefs, now }), null, "promo keeps its toast");
assert.equal(celebrationItem({ ...auto, via: "admin" }, { prefs, now }), null, "admin keeps its toast");
assert.equal(celebrationItem({ ...auto, via: undefined }, { prefs, now }), null);
assert.equal(celebrationItem(auto, { prefs: { ...prefs, celebrate: false }, now }), null, "switched off = toast");
assert.equal(celebrationItem({ ...auto, id: "Bad Id" }, { prefs, now }), null);
assert.equal(celebrationItem(auto, { prefs, now, known: () => false }), null, "unknown art never opens");
assert.equal(celebrationItem({ ...auto, grantedAt: new Date(now - AWAY_MS - 1).toISOString() }, { prefs, now }).away, true, "old grant = closed card");
assert.equal(celebrationItem({ ...auto, grantedAt: "nope" }, { prefs, now }).grantedAt, null);
assert.equal(cleanReason({ key: "badges.auto.gece", vars: { n: 3, bad: { x: 1 }, "x y": 1 } }).vars.n, 3);
assert.deepEqual(cleanReason({ key: "badges.auto.gece", vars: { n: 3, bad: { x: 1 } } }).vars, { n: 3 });
assert.equal(cleanReason({ key: "evil.key" }), null);

// ---- queue, seen, modes ----------------------------------------------------------------------------
let q = [];
q = enqueue(q, it);
q = enqueue(q, { ...it, serial: 13 });
assert.equal(q.length, 1, "one card per badge");
assert.equal(q[0].serial, 13);
for (let i = 0; i < 12; i += 1) q = enqueue(q, { ...it, id: `b${i}x` });
assert.equal(q.length, QUEUE_MAX);
assert.deepEqual(dropIds([{ id: "a" }, { id: "b" }], ["a"]), [{ id: "b" }]);
{
  const st = memStorage();
  assert.equal(wasSeen(it, st), false);
  markSeen([it], st);
  assert.equal(wasSeen(it, st), true);
  assert.equal(wasSeen({ ...it, serial: 99 }, st), false, "seen is per id + serial");
  for (let i = 0; i < 80; i += 1) markSeen([{ id: `z${i}z`, serial: i }], st);
  assert.equal(readSeen(st).length, 60, "seen list is capped");
}
assert.equal(openingMode([it]), "single");
assert.equal(openingMode([{ ...it, away: true }]), "closed");
assert.equal(openingMode([it, { ...it, id: "gece" }]), "multi");
assert.equal(shouldNotifyDesktop({ desktop: true }, { visible: true, focused: false }), true);
assert.equal(shouldNotifyDesktop({ desktop: true }, { visible: true, focused: true }), false);
assert.equal(shouldNotifyDesktop({ desktop: false }, { visible: false, focused: false }), false);
assert.equal(motionLevel({ effects: true }), "full");
assert.equal(motionLevel({ effects: true }, { reducedMotion: true }), "still");
assert.equal(motionLevel({ effects: false }), "still");
assert.equal(tierLook("nope"), tierLook("nadir"));

// ---- locked "Sıradaki" card --------------------------------------------------------------------------
assert.equal(nextLocked({ enabled: [] }), null);
assert.deepEqual(nextLocked({ enabled: ["gece", "ilkarama"], owned: ["ilkarama"] }), { id: "gece", progress: null, vars: {} });
assert.equal(nextLocked({ enabled: ["gece"], shown: ["gece"] }), null, "never the card on screen");
{
  const n = nextLocked({ enabled: ["yil1"], createdAt: new Date(now - 100 * 86_400_000).toISOString(), now });
  assert.deepEqual(n, { id: "yil1", progress: { value: 100, max: 365 }, vars: { left: 265 } });
  assert.equal(nextLocked({ enabled: ["yil1"], createdAt: null, now }), null, "no join date, no progress card");
}

// ---- sharing -----------------------------------------------------------------------------------------
assert.equal(profileShareUrl("Deniz"), "https://descall.com/r/deniz");
assert.equal(profileShareUrl("a b"), null);
assert.equal(profileShareUrl(""), null);
assert.equal(badgeShareToken("ekim29", 12), ":ds-badge-ekim29-12:");
assert.equal(badgeShareToken("<x>", 1), null);
assert.deepEqual(parseBadgeShare(" :ds-badge-ekim29-12: "), { id: "ekim29", serial: 12 });
assert.equal(parseBadgeShare("hey :ds-badge-ekim29-12:"), null, "only a whole-message token is a card");
assert.equal(parseBadgeShare(":ds-sticker-wave:"), null);
const tt = (k, v) => (k === "bcel.chat.preview" ? `Rozet: ${v.name}` : k === "badges.names.ekim29" ? "29 Ekim" : k);
assert.equal(badgeSharePreview(":ds-badge-ekim29-12:", { t: tt, nameOf: () => "29 Ekim" }), "Rozet: 29 Ekim");
assert.equal(stickerPreviewText(":ds-badge-ekim29-12:", tt), "Rozet: 29 Ekim", "chat list / notification previews never show the token");

// ---- the real Descall mark -----------------------------------------------------------------------
{
  const svg = readFileSync(join(root, "public/brand/descall-mark.svg"), "utf8");
  assert.ok(svg.includes(`d="${DESCALL_MARK_PATH}"`), "mark path = public/brand/descall-mark.svg");
  assert.ok(svg.includes('rx="230" fill="#393C4D"') && svg.includes('transform="translate(87.07 87.07) scale(8.5)" fill="#587AF5"'));
  assert.ok(markTileSvg(0, 0, 1024).includes('rx="230" fill="#393C4D"'), "tile is the same drawing");
  const admin = readFileSync(join(here, "../components/social/AdminBadge.jsx"), "utf8");
  assert.ok(admin.includes(DESCALL_MARK_PATH), "AdminBadge DescallMark is the same path");
  const parts = readFileSync(join(here, "../components/badges/BadgeCelebrationParts.jsx"), "utf8");
  assert.ok(parts.includes('fill="#393C4D"') && parts.includes("DESCALL_MARK_PATH") && parts.includes("DescallMark"), "popup draws the real mark");
  assert.ok(!/<img[^>]+descall/i.test(parts), "no stand-in images for the mark");
}

// ---- story card ----------------------------------------------------------------------------------
{
  const svg = storyCardSvg({
    badgeSvg: '<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="30"/></svg>',
    tier: "nadir",
    ribbon: "NADİR",
    serial: "#012",
    name: "29 Ekim",
    sub: "Cumhuriyet",
    title: 'Deniz <script>alert(1)</script>, 29 Ekim rozetini kazandı',
    line: "Nadir · #012",
    url: "https://descall.com/r/deniz",
    footer: "DESCALL ROZETİ",
  });
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="1080" height="1920"/);
  assert.ok(!svg.includes("<script>"), "text is escaped");
  assert.ok(svg.includes("&lt;script&gt;"));
  assert.ok(svg.includes(DESCALL_MARK_PATH), "carries the real mark");
  assert.ok(svg.includes(">descall.com/r/deniz<"), "public profile link only");
  assert.ok(svg.includes('<svg x="372" y="450" width="336" height="336" viewBox="0 0 64 64">'), "badge art placed on the card");
  assert.ok(!/@|e-?mail/i.test(svg.replace(/xmlns="[^"]+"/, "")), "no e-mail or other personal detail");
}

// ---- no emoji in the popup sources and strings ------------------------------------------------------
{
  const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}]/u;
  const files = [
    "components/badges/BadgeCelebration.jsx",
    "components/badges/BadgeCelebrationParts.jsx",
    "components/badges/BadgeShareMessage.jsx",
    "components/badges/SpecialBadgeHost.jsx",
    "lib/badgeCelebration.js",
    "lib/badgeShare.js",
    ...["tr", "en", "de", "es", "fr", "pt-BR", "ru"].map((l) => `i18n/locales/bcel.${l}.js`),
  ];
  for (const f of files) assert.ok(!EMOJI.test(readFileSync(join(here, "..", f), "utf8")), `no emoji in ${f}`);
}

// ---- motion stays transform / opacity and finite -----------------------------------------------------
{
  const css = readFileSync(join(here, "../styles/badge-celebration.css"), "utf8");
  assert.ok(!/animation[^;{}]*infinite/.test(css), "no infinite animation");
  for (const [, body] of css.matchAll(/@keyframes\s+[\w-]+\s*\{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g)) {
    for (const [, decls] of body.matchAll(/\{([^{}]*)\}/g)) {
      for (const d of decls.split(";").map((x) => x.trim()).filter(Boolean)) {
        const prop = d.split(":")[0].trim();
        assert.ok(["transform", "opacity", "visibility"].includes(prop), `keyframes animate only transform / opacity (got ${prop})`);
      }
    }
  }
  assert.match(css, /html\.a11y-solid[^{]*\.bcel-wash|\.a11y-solid[^{]*bcel/, "opaque under a11y-solid");
  assert.match(css, /prefers-reduced-transparency/);
  assert.match(css, /prefers-reduced-motion/);
}

console.log("badgeCelebration selftest ok");
