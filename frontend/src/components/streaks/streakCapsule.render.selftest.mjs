// DM serisi list surfaces (owner pick B + C): the capsule in DM / friend rows (alive, risk,
// broken-but-restorable, tier colours, progress ring, ember days), "En uzun seri" and the
// Settings card. Bundled with esbuild, rendered with react-dom/server; no network, no emoji.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "../..");
const out = mkdtempSync(join(tmpdir(), "dmsx-"));
const entry = `
import { renderToString } from "react-dom/server";
import { createElement as h } from "react";
import { LocaleProvider } from ${JSON.stringify(join(src, "context/LocaleContext.jsx"))};
import { loadI18nCatalogs } from ${JSON.stringify(join(src, "i18n/index.js"))};
import StreakCapsule, { StreakCapsuleView, restoreLeftText } from ${JSON.stringify(join(here, "StreakCapsule.jsx"))};
import { StreakBestView, bestMedals } from ${JSON.stringify(join(here, "StreakBest.jsx"))};
import { DmStreakSettingsView, activeStreakCount } from ${JSON.stringify(join(here, "DmStreakSettingsCard.jsx"))};
import * as store from ${JSON.stringify(join(src, "lib/dmStreakStore.js"))};
import { TIERS } from ${JSON.stringify(join(src, "lib/dmStreakModel.js"))};
export { store, TIERS, loadI18nCatalogs, restoreLeftText, bestMedals, activeStreakCount };
const wrap = (el, lang) => h(LocaleProvider, { meLanguage: lang || "tr" }, el);
export const render = {
  cap: (props, lang) => renderToString(wrap(h(StreakCapsuleView, props), lang)),
  live: (props, lang) => renderToString(wrap(h(StreakCapsule, props), lang)),
  best: (props, lang) => renderToString(wrap(h(StreakBestView, props), lang)),
  settings: (props, lang) => renderToString(wrap(h(DmStreakSettingsView, props), lang)),
};
`;
const file = join(out, "bundle.mjs");
await build({
  stdin: { contents: entry, resolveDir: src, loader: "jsx" },
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: file,
  jsx: "automatic",
  logLevel: "silent",
  plugins: [{
    name: "fake-api",
    setup(b) {
      b.onResolve({ filter: /\?(url|raw|worker|inline|worker&url)$/ }, (args) => ({ path: args.path, namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export default 'stub';", loader: "js" }));
      b.onResolve({ filter: /api\/dmStreaks(\.js)?$/ }, () => ({ path: "fake-dmstreak-api", namespace: "fakeapi" }));
      b.onLoad({ filter: /.*/, namespace: "fakeapi" }, () => ({
        loader: "js",
        contents: `
          export const listDmStreaks = async () => ({ ready: true, streaks: [], best: 0, settings: {} });
          export const restoreDmStreak = async () => ({});
          export const getDmStreakSettings = async () => ({ ready: true });
          export const saveDmStreakSettings = async (p) => p;
          export const getDmStreakBest = async () => ({ best: 0 });`,
      }));
    },
  }],
  loader: { ".css": "empty", ".png": "empty", ".svg": "empty", ".mp3": "empty", ".webp": "empty", ".gif": "empty", ".woff2": "empty" },
  define: { "import.meta.env": JSON.stringify({ MODE: "test", DEV: false, PROD: true }) },
  banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
});

const mem = new Map();
globalThis.window ??= globalThis;
globalThis.localStorage ??= { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.navigator ??= { userAgent: "node", vibrate() {} };
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
globalThis.location ??= { hostname: "descall.com", href: "https://descall.com/", pathname: "/", search: "", hash: "", origin: "https://descall.com", protocol: "https:" };
globalThis.addEventListener ??= () => {};
globalThis.removeEventListener ??= () => {};
globalThis.dispatchEvent ??= () => true;
const el = () => ({ style: {}, classList: { add() {}, remove() {}, contains: () => false, toggle() {} }, setAttribute() {}, getAttribute: () => null, removeAttribute() {}, appendChild() {}, addEventListener() {}, removeEventListener() {}, dataset: {} });
globalThis.document ??= { documentElement: el(), body: el(), head: el(), createElement: el, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener() {}, removeEventListener() {}, visibilityState: "visible", hidden: false, cookie: "" };
for (const k of ["HTMLElement", "SVGElement", "Element", "Node", "Event", "CustomEvent", "Image", "ResizeObserver", "IntersectionObserver", "MutationObserver"]) globalThis[k] ??= class { observe() {} disconnect() {} unobserve() {} addEventListener() {} };
globalThis.requestAnimationFrame ??= (cb) => setTimeout(cb, 0);
globalThis.cancelAnimationFrame ??= (id) => clearTimeout(id);

const text = (html) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const has = (html, re, msg) => { if (!re.test(html)) assert.fail(`${msg || re}: not found in ${text(html).slice(0, 600)}`); };
const hasNot = (html, re, msg) => { if (re.test(html)) assert.fail(`${msg || re}: unexpectedly found`); };
const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}]/u;
const noEmoji = (html, what) => assert.ok(!EMOJI.test(text(html)), `${what}: emoji in UI text`);

const m = await import(pathToFileURL(file).href);
const { render, TIERS, store } = m;
await m.loadI18nCatalogs?.();
for (const lang of ["en", "de", "es", "fr", "pt-BR", "ru"]) await m.loadI18nCatalogs(lang);

// ---- alive: tier colours, count, ring --------------------------------------------------------
const alive = render.cap({ badge: { count: 12, tier: 3, risk: false, broken: false }, ring: true });
has(alive, /class="dmsx-cap is-md has-ring"/, "alive classes");
hasNot(alive, /is-risk|is-broken/, "alive is not risk / broken");
has(alive, new RegExp(`--a:${TIERS[3].c[0]};--b:${TIERS[3].c[1]}`), "tier colours on the capsule");
has(alive, /<b class="dmsx-cap-n">12<\/b>/, "day count");
has(alive, /dmsx-cap-ring/, "progress ring");
has(alive, /class="fg"/, "ring has progress toward the next milestone");
has(alive, /aria-label="Seri: 12 gün"/, "Turkish label");
has(alive, /role="img"/, "labelled image (rows are the buttons)");
noEmoji(alive, "alive");
const tierA = render.cap({ badge: { count: 50, tier: 5, risk: false, broken: false } });
const tierB = render.cap({ badge: { count: 300, tier: 8, risk: false, broken: false } });
assert.notEqual(tierA.match(/--a:[^;]+/)[0], tierB.match(/--a:[^;]+/)[0], "different tiers tint differently");
hasNot(tierA, /dmsx-cap-ring/, "no ring unless asked (friends list)");

// ---- ember days (1-2): small "kor" flame ------------------------------------------------------
const ember = render.cap({ badge: { count: 1, tier: 0, risk: false, broken: false }, ring: true });
has(ember, /is-ember/, "days 1-2 are the ember flame");
has(ember, /<b class="dmsx-cap-n">1<\/b>/, "ember count");

// ---- risk: orange capsule + hourglass ---------------------------------------------------------
const risk = render.cap({ badge: { count: 12, tier: 3, risk: true, broken: false }, ring: true });
has(risk, /is-risk/, "risk class");
has(risk, /--a:#ffbf5a;--b:#ff7a2e/, "risk = orange capsule");
has(risk, /dmsx-cap-hg/, "hourglass");
has(risk, /aria-label="Seri: 12 gün, bitmek üzere"/, "risk label");
noEmoji(risk, "risk");

// ---- broken but restorable: grey burnt flame + restore hint -----------------------------------
const broken = render.cap({ badge: { count: 30, tier: 4, risk: false, broken: true }, restoreMs: 26 * 3600000 + 5 * 60000, ring: true });
has(broken, /is-broken/, "broken class");
hasNot(broken, /dmsx-cap-n/, "no count on a broken chain (it is in the label)");
has(broken, /--a:#7b8199;--b:#4a4f66/, "grey");
hasNot(broken, /dmsx-cap-ring/, "no ring on a broken chain");
has(broken, /Kurtar · 26 sa/, "restore hint with hours left");
has(broken, /30 günlük seri bitti\. 26 sa içinde kurtarabilirsin\./, "broken label");
noEmoji(broken, "broken");
assert.equal(text(render.cap({ badge: { count: 30, tier: 4, risk: false, broken: true }, restoreMs: 40 * 60000 })).includes("Kurtar · 40 dk"), true, "minutes under an hour");
const brokenEn = render.cap({ badge: { count: 30, tier: 4, risk: false, broken: true }, restoreMs: 26 * 3600000 }, "en");
has(brokenEn, /Restore/, "English restore");
noEmoji(brokenEn, "broken en");
assert.equal(render.cap({ badge: null }), "", "no badge, nothing");

// ---- store-fed: dm vs friend variant ------------------------------------------------------------
const now = Date.now();
const ALIVE = "a1111111-1111-4111-8111-111111111111";
const BROKEN = "b2222222-2222-4222-8222-222222222222";
const ZERO = "c3333333-3333-4333-8333-333333333333";
store.setStreakView(ALIVE, { peerId: ALIVE, count: 47, tier: 5, status: "alive", doneToday: true, endsAt: new Date(now + 30 * 3600000).toISOString() });
store.setStreakView(BROKEN, { peerId: BROKEN, count: 0, status: "broken", restore: { count: 9, until: new Date(now + 20 * 3600000).toISOString() } });
store.setStreakView(ZERO, { peerId: ZERO, count: 0, status: "alive", doneToday: true, endsAt: new Date(now + 30 * 3600000).toISOString() });
has(render.live({ peerId: ALIVE, variant: "dm" }), /<b class="dmsx-cap-n">47<\/b>/, "dm row shows a live chain");
has(render.live({ peerId: ALIVE, variant: "dm" }), /has-ring/, "dm row has the ring");
has(render.live({ peerId: ALIVE, variant: "friend" }), /is-sm/, "friend row is the small capsule");
hasNot(render.live({ peerId: ALIVE, variant: "friend" }), /has-ring/, "friend row has no ring");
has(render.live({ peerId: BROKEN, variant: "dm" }), /is-broken/, "dm row shows a restorable chain");
assert.equal(render.live({ peerId: BROKEN, variant: "friend" }), "", "friends list never shows a broken chain");
assert.equal(render.live({ peerId: ZERO, variant: "dm" }), "", "zero count shows nothing");
assert.equal(render.live({ peerId: "nobody", variant: "dm" }), "", "no streak, nothing");
assert.equal(m.activeStreakCount(store.dmStreakSnapshot().byPeer, now), 1, "one active chain");

// ---- "En uzun seri" ---------------------------------------------------------------------------
const best = render.best({ best: 186 });
has(best, /En uzun seri/, "label");
has(best, /186 gün/, "value");
has(best, /dms-medal/, "100-day medal");
noEmoji(best, "best");
assert.deepEqual(m.bestMedals(612), [100, 500], "medals reached");
assert.equal(render.best({ best: 0 }), "", "0 shows nothing");
assert.equal(render.best({ best: null }), "", "hidden shows nothing");
has(render.best({ best: 3 }, "de"), /3 Tage/, "German plural");
has(render.best({ best: 21 }, "ru"), /21 день/, "Russian one");
has(render.best({ best: 5 }, "ru"), /5 дней/, "Russian many");

// ---- Settings card -------------------------------------------------------------------------------
const set = render.settings({ settings: { showBest: true, notifyRisk: false, notifyBreak: true }, best: 42, active: 3 });
has(set, /DM serisi/, "title");
has(set, /42 gün/, "own best");
has(set, /3 aktif seri/, "active count");
has(set, /En uzun serimi profilimde göster/, "show best switch");
has(set, /Serim bitmek üzereyken haber ver/, "risk switch");
has(set, /Serim koptuğunda haber ver/, "break switch");
assert.equal((set.match(/role="switch"/g) || []).length, 3, "three switches");
has(set, /aria-checked="false"[^>]*data-testid="dm-streak-setting-notifyRisk"/, "risk switch is off");
has(set, /aria-checked="true"[^>]*data-testid="dm-streak-setting-showBest"/, "show best is on");
noEmoji(set, "settings");
const none = render.settings({ settings: {}, best: 0, active: 0, ready: false });
has(none, /Henüz serin yok/, "no best yet");
has(none, /Seriler henüz açılmadı\./, "not ready note");
assert.equal((none.match(/disabled=""/g) || []).length, 3, "switches read-only before the migration");
for (const lang of ["en", "de", "es", "fr", "pt-BR", "ru"]) {
  const html = render.settings({ settings: {}, best: 12, active: 2 }, lang);
  hasNot(html, /dmsx\./, `${lang}: no raw keys`);
  noEmoji(html, `settings ${lang}`);
}

// ---- CSS: nothing animates at rest ----------------------------------------------------------------
const css = readFileSync(join(src, "styles/dm-streak-list.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
assert.ok(!/infinite/.test(css), "no infinite animation in dm-streak-list.css");
assert.ok(!/@keyframes/.test(css), "list capsule has no keyframes of its own");

console.log("streakCapsule.render.selftest ok");
