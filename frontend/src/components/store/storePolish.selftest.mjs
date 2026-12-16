// Store scan before 4.6.0 (owner report, 16 Dec 2026): the Tauri store's misaligned parts, the
// Envanter that could not be scrolled inside the main-page store, and sound items that could not
// be heard in the main-page store. Server-renders the store dialog (join sound player), checks the
// 7-day row is 7 consecutive days, and pins the CSS fixes so they don't quietly come back.
// Run: node src/components/store/storePolish.selftest.mjs
import assert from "node:assert/strict";
import { build } from "esbuild";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "../..");
const out = mkdtempSync(join(tmpdir(), "store-polish-"));
const J = (p) => JSON.stringify(join(src, p));
const entry = `
import { renderToString } from "react-dom/server";
import { createElement as h } from "react";
import ReactDOM from "react-dom";
ReactDOM.createPortal = (children) => children;
import { LocaleProvider } from ${J("context/LocaleContext.jsx")};
import DeskStoreDialog from ${J("components/store/DeskStoreDialog.jsx")};
import { StoreCard } from ${J("components/store/DeskStoreParts.jsx")};
export { lastDays } from ${J("lib/shop2Logic.js")};
export function dialog(props) {
  return renderToString(h(LocaleProvider, { meLanguage: "tr" }, h(DeskStoreDialog, props)));
}
export function card(props) {
  return renderToString(h(LocaleProvider, { meLanguage: "tr" }, h(StoreCard, props)));
}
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
    name: "stubs",
    setup(b) {
      b.onResolve({ filter: /\?(url|raw|worker|inline|worker&url)$/ }, (args) => ({ path: args.path, namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export default 'stub';", loader: "js" }));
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
const reactErrors = [];
const origError = console.error;
console.error = (...a) => {
  if (/useLayoutEffect does nothing on the server/.test(String(a[0]))) return;
  reactErrors.push(String(a[0]));
  origError(...a);
};

const m = await import(pathToFileURL(file).href);

// ---- 1. Sound items can be heard in the main-page store ----
const js = { id: "s2-join_sound-derin-isilti", category: "join_sound", effect_key: "js-derin-isilti", price_descoin: 600, rarity: "epic", name: { tr: "Derin Çağrı" } };
const frame = { id: "s2-avatar_frame-derin-isilti", category: "avatar_frame", price_descoin: 500, rarity: "rare", name: { tr: "Halka" } };
const noop = () => {};
const base = { me: { id: "u1", username: "demir" }, balance: 4000, busy: false, onClose: noop, onBuy: noop, onEquip: noop, onGift: noop, onEarn: noop };
const hasPlayer = (html, id) => html.includes(`data-store-sound="${id}"`) && /class="js2-play[" ]/.test(html);
assert.ok(hasPlayer(m.dialog({ ...base, target: { kind: "item", entry: { item: js, owned: false, price: 600, base: 600 }, mode: "preview" } }), js.id), "join sound buy dialog has a player");
assert.ok(hasPlayer(m.dialog({ ...base, target: { kind: "item", entry: { item: js, owned: true, price: 600, base: 600 }, mode: "preview" } }), js.id), "owned join sound dialog has a player");
assert.ok(
  hasPlayer(m.dialog({ ...base, target: { kind: "set", slide: { key: "derin-isilti", name: { tr: "Derin Işıltı" }, cover: frame, pay: 3000, sum: 4000, pieceCount: 9, ownedCount: 0 }, detail: { pieces: [{ item: frame }, { item: js }] } } }), js.id),
  "set dialog plays the set's join sound",
);
assert.ok(!/js2-play/.test(m.dialog({ ...base, target: { kind: "item", entry: { item: frame, owned: false, price: 500, base: 500 }, mode: "buy" } })), "no player for items without sound");
// The card's hover action for a sound is "Dinle" (plays it right there), not a silent preview.
const card = (item) => m.card({ entry: { id: item.id, item, owned: false, price: item.price_descoin, base: item.price_descoin, source: "today" }, me: base.me, onOpen: noop, onEquip: noop, index: 0 });
assert.ok(card(js).includes(`data-store-listen="${js.id}"`), "join sound card has a listen button");
assert.ok(!card(frame).includes("data-store-listen"), "other cards keep Önizle");

// ---- 2. Son 7 günün vitrini: 7 consecutive days, gaps are empty cells ----
const slots = [{ item: frame, owned: false }];
const days = m.lastDays([
  { day: "2026-12-01", items: [{ item: frame, bought: false }] }, // older than 6 days: dropped
  { day: "2026-12-13", items: [{ item: js, bought: true }] },
  { day: "2026-12-15", items: [{ item: frame, bought: false }] },
], slots, "2026-12-16");
assert.deepEqual(days.map((d) => d.day), ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15", "today"]);
assert.equal(days[3].items.length, 1, "a stored day keeps its items");
assert.equal(days[0].items.length, 0, "a day the store wasn't opened is an empty cell");
assert.equal(m.lastDays([{ day: "x", items: [] }], slots).length, 2, "no date: stored days as before");

// ---- 3. CSS fixes ----
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");
const shop = strip(readFileSync(join(src, "styles/shop2-ui.css"), "utf8"));
const desk = strip(readFileSync(join(src, "styles/desk-store.css"), "utf8"));
const rule = (css, sel) => {
  const i = css.lastIndexOf(`${sel} {`);
  assert.ok(i >= 0, `rule ${sel} missing`);
  return css.slice(i, css.indexOf("}", i));
};
// Envanter / Gece pazarı inside the main-page store: the market panel is no scroll box there.
const mk = rule(desk, ".dst-market .shop-panel.is-shop2");
assert.match(mk, /overflow-y:\s*visible/);
assert.match(mk, /overscroll-behavior:\s*auto/);
// Gift item art is not stretched by the text-column rule.
assert.ok(!/\.s2-gitem > span \{/.test(shop), ".s2-gitem > span must skip the art");
assert.ok(shop.includes(".s2-gitem > span:not(.s2-art) {"));
assert.ok(!/\.s2-gwish-item span \{/.test(shop), ".s2-gwish-item span must skip the art");
// Market scroll boxes keep the slim scrollbar (inherited scrollbar-color turned it off).
assert.match(shop, /@supports selector\(::-webkit-scrollbar\) \{\s*\.s2-root \{\s*scrollbar-color: auto;/);
// Dialogs fit under the desktop title bar.
assert.match(rule(shop, "body.electron-app .s2-layer-panel"), /--electron-titlebar-h/);
assert.match(rule(desk, ".dst-dlg"), /max-height/);
// 7-day dots and yesterday / wishlist thumbs: one fixed tile, clipped.
assert.match(rule(shop, ".s2-week-dot > .s2-art.is-tile.is-fit"), /clip-path/);
assert.match(rule(shop, ".s2-strip-item > .s2-art"), /clip-path/);
assert.ok(!shop.includes(".s2-week-dot .s2-art.is-chip"), "old category-sized week dots are gone");
// Inventory slot names may wrap in the narrow rail instead of "Katılma …".
assert.match(rule(shop, ".s2-iv.is-split .s2-iv-slot-t b"), /white-space:\s*normal/);
// Desk dialog footer wraps instead of cutting off "Satın al".
assert.match(rule(desk, ".dst-dlg-f"), /flex-wrap:\s*wrap/);
// JSX wiring
const vit = readFileSync(join(src, "components/shop2/Shop2Vitrin.jsx"), "utf8");
assert.ok(!/size="chip"/.test(vit), "Vitrin: no chip-size art in the 7-day row");
assert.ok(vit.includes("lastDays(storefront.history7d, storefront.slots, storefront.day)"));
assert.ok(readFileSync(join(src, "components/shop2/Shop2Gifts.jsx"), "utf8").includes("s2-gto-filters"));

assert.deepEqual(reactErrors, [], "no React errors");
rmSync(out, { recursive: true, force: true });
console.log("storePolish selftest ok");
