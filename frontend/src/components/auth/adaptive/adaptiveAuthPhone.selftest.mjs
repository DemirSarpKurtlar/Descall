// Phone sign-in page (29 Nov 2026 owner's report; draft A "Odak" 18 Dec 2026): the keyboard
// layout, the live line under the card (cached, place held), the top bar's language picker
// and no designer note in the card.
// node src/components/auth/adaptive/adaptiveAuthPhone.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { KB_TIGHT_PX, phoneKeyboardLayout } from "./phoneKeyboardLayout.js";
import { LIVE_CACHE_KEY, LIVE_CACHE_MAX_AGE_MS, readLiveCache, writeLiveCache } from "./liveSnippetsCache.js";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "..", "..", "..");

// ── keyboard geometry ───────────────────────────────────────────────────────
const rest = { h: 844, layout: 844 };
// Nothing focused: closed, whatever the viewport says.
assert.deepEqual(phoneKeyboardLayout({ editing: false, innerHeight: 508, vvHeight: 508, nativeInset: 336, nativeViewHeight: 844, rest }), { open: false, height: 0, top: 0, tight: false });
// Focused but no keyboard yet (the moment of the tap): closed, nothing moves.
assert.equal(phoneKeyboardLayout({ editing: true, innerHeight: 844, vvHeight: 844, rest }).open, false);
// iOS 26: WebKit shrank the layout viewport (resizes-content) and Swift reports the overlap.
{
  const kb = phoneKeyboardLayout({ editing: true, innerHeight: 508, vvHeight: 508, nativeInset: 336, nativeViewHeight: 844, rest });
  assert.deepEqual(kb, { open: true, height: 508, top: 0, tight: false }, "the page is the 508 pt above the keyboard, not taken off twice");
}
// Older iOS: full-height layout under the keyboard, only the Swift overlap tells.
assert.deepEqual(phoneKeyboardLayout({ editing: true, innerHeight: 844, vvHeight: 844, nativeInset: 336, nativeViewHeight: 844, rest }), { open: true, height: 508, top: 0, tight: false });
// Phone web / Safari: the visual viewport shrinks (and may pan).
{
  const kb = phoneKeyboardLayout({ editing: true, innerHeight: 844, vvHeight: 470, offsetTop: 40, rest });
  assert.equal(kb.open, true);
  assert.equal(kb.top, 40, "follows the pan");
  assert.ok(kb.height <= 470 && kb.height >= 430, `visible height ${kb.height}`);
}
// Android: the whole layout shrinks, no native report: still the keyboard layout.
assert.equal(phoneKeyboardLayout({ editing: true, innerHeight: 540, vvHeight: 540, rest: { h: 860, layout: 860 } }).open, true);
// A hardware keyboard bar (small shrink) is not a keyboard.
assert.equal(phoneKeyboardLayout({ editing: true, innerHeight: 790, vvHeight: 790, rest }).open, false);
// iPhone SE with the keyboard: tight, the sign-in buttons step aside.
{
  const kb = phoneKeyboardLayout({ editing: true, innerHeight: 407, vvHeight: 407, nativeInset: 260, nativeViewHeight: 667, rest: { h: 667, layout: 667 } });
  assert.equal(kb.open, true);
  assert.equal(kb.height, 407);
  assert.equal(kb.tight, true);
  assert.ok(KB_TIGHT_PX > 407 && KB_TIGHT_PX < 508, "390 x 844 keeps the Apple button, SE drops it");
}

// ── live counter cache ──────────────────────────────────────────────────────
function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}
{
  const s = memStorage();
  const now = 1_800_000_000_000;
  assert.equal(readLiveCache(s, now), null, "nothing cached");
  writeLiveCache({ servers: [{ slug: "a" }], platform: { online: 87 }, builtAt: "x" }, s, now);
  const back = readLiveCache(s, now + 5 * 60 * 1000);
  assert.equal(back.platform.online, 87, "last count back on the next launch");
  assert.equal(back.cached, true);
  assert.deepEqual(back.servers, [{ slug: "a" }]);
  assert.equal(readLiveCache(s, now + LIVE_CACHE_MAX_AGE_MS + 1), null, "a day old: not shown");
  s.setItem(LIVE_CACHE_KEY, JSON.stringify({ at: now + 10 * 60 * 1000, data: { platform: { online: 3 } } }));
  assert.equal(readLiveCache(s, now), null, "from the future (clock change): not shown");
  s.setItem(LIVE_CACHE_KEY, "{not json");
  assert.equal(readLiveCache(s, now), null, "garbage: not shown");
  s.setItem(LIVE_CACHE_KEY, JSON.stringify({ at: now, data: null }));
  assert.equal(readLiveCache(s, now), null, "no data: not shown");
  assert.doesNotThrow(() => writeLiveCache({ platform: {} }, { setItem() { throw new Error("quota"); } }, now));
  assert.equal(readLiveCache({ getItem() { throw new Error("blocked"); } }, now), null);
  assert.equal(readLiveCache(null, now), null);
}

// ── the page and the card ───────────────────────────────────────────────────
const shell = readFileSync(join(here, "AdaptiveAuthShell.jsx"), "utf8");
const card = readFileSync(join(here, "AdaptiveAuthCard.jsx"), "utf8");
const pill = readFileSync(join(here, "LiveSnippets.jsx"), "utf8");
const css = readFileSync(join(src, "styles", "adaptive-auth.css"), "utf8");
assert.match(shell, /<LiveLine data=\{live\} reserve=\{reserveLive\} phone=\{phone\} \/>/, "the live line's place is held on phones");
assert.match(pill, /asu-ll is-wait/, "still placeholder of the same size");
assert.doesNotMatch(css, /\.asu-ll\.is-wait \{[^}]*infinite/, "the placeholder does not loop");
assert.match(css, /\.asu-page\.is-phone \.asu-ptop \{\s*display: flex;/, "the top bar is always there on phones");
assert.match(shell, /<b>Descall<\/b>\s*<span className="asu-sp" \/>\s*<LanguagePill \/>/, "language picker in the top bar");
assert.doesNotMatch(shell, /asu-pfoot/, "no bottom strip (the count is in the live line, once)");
assert.match(css, /\.asu-page\.is-phone\.is-kb \.asu-head,\s*\.asu-page\.is-phone\.is-kb \.asu-legal,\s*\.asu-page\.is-phone\.is-kb \.asu-ll \{\s*display: none;/, "keyboard: title, legal line and live line step aside");
assert.match(css, /\.asu-root\.asu-page\.is-phone\.is-kb \{[^}]*position: fixed;[^}]*height: var\(--asu-vvh/, "keyboard: page pinned to the visible area");
assert.match(css, /\.asu-page\.is-phone\.is-kb \.asu-card \{[^}]*margin-top: auto/, "keyboard: the card sits on the keyboard");
assert.doesNotMatch(css, /:has\(\.asu-card\[data-typing\]\)/, "focus alone no longer swaps the layout (that was the jump)");
assert.match(css, /\.asu-page\.is-phone::-webkit-scrollbar \{\s*display: none;/, "no scroll indicator on the right edge");
// The submit row under the terms note: no sticky band (its scroller is the overflow-hidden
// card, so sticky only slid it over "... sıfır tolerans vardır." with a dark gradient).
assert.doesNotMatch(css, /\.asu-sticky \{[^}]*position: sticky/, "the sign-up submit row is not sticky");
assert.doesNotMatch(css, /\.asu-sticky \{[^}]*background:/, "the sign-up submit row paints no band over the card");
assert.match(card, /<TermsConsent[^\n]*\/>\s*<\/div>\s*\{alert\}\s*<div className="asu-sticky">/, "the submit row follows the terms note in the flow");
assert.doesNotMatch(card, /One card, no steps/, "no designer note under the card title");
for (const dir of [join(src, "i18n", "locales"), ...["de", "es", "fr", "pt-BR", "ru"].map((l) => join(src, "site", "i18n", l))]) {
  for (const f of readdirSync(dir).filter((n) => /\.js$/.test(n))) {
    assert.doesNotMatch(readFileSync(join(dir, f), "utf8"), /One card, no steps/, `${f}: the designer note's key is gone`);
  }
}

console.log("adaptiveAuthPhone selftest ok");
