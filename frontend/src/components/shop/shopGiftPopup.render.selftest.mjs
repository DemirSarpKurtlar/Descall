// Gift popups (admin shop gift + DesCoin gift): server-render in several languages. The item
// category line comes from shop2.cat.* so every category reads in the user's language (the old
// English phrase map left Country / Name Effect / Avatar Effect / Chat Bubble Skin untranslated
// and showed "Item" for voice tiles and join sounds).
// Run: node src/components/shop/shopGiftPopup.render.selftest.mjs
import assert from "node:assert/strict";
import { build } from "esbuild";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "../..");
const out = mkdtempSync(join(tmpdir(), "sgp-"));
const entry = `
import { renderToString } from "react-dom/server";
import { createElement as h } from "react";
import ReactDOM from "react-dom";
ReactDOM.createPortal = (children) => children;
import { LocaleProvider } from ${JSON.stringify(join(src, "context/LocaleContext.jsx"))};
import { loadI18nCatalogs, ensureLocaleLoaded } from ${JSON.stringify(join(src, "i18n/index.js"))};
import ShopGiftPopup from ${JSON.stringify(join(here, "ShopGiftPopup.jsx"))};
export { loadI18nCatalogs, ensureLocaleLoaded };
const wrap = (el, lang) => h(LocaleProvider, { meLanguage: lang || "tr" }, el);
export const render = (props, lang) => renderToString(wrap(h(ShopGiftPopup, props), lang));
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
await m.loadI18nCatalogs?.();
const LOCALES = ["tr", "en", "de", "es", "fr", "pt-BR", "ru"];
for (const id of LOCALES) await m.ensureLocaleLoaded(id);
const text = (html) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const catLine = (html) => (html.match(/class="shop-gift-item-category">([^<]*)</) || [])[1];

const CATS = ["banner", "avatar_frame", "theme", "countries", "name_effect", "avatar_effect", "chat_bubble", "presence_flare", "profile_aura", "typing_flare", "reaction_burst", "call_overlay", "profile_color", "voice_tile", "join_sound"];
const EN_ONLY = ["Country", "Name Effect", "Avatar Effect", "Chat Bubble Skin"];
const { render } = m;
const lines = {};
for (const lang of LOCALES) {
  lines[lang] = {};
  const other = catLine(render({ gift: { item: { id: "x", name: "X", category: "mystery" } }, onDismiss() {} }, lang));
  assert.ok(other && !/shop2\.cat/.test(other), `${lang}: unknown category falls back to the generic word`);
  for (const cat of CATS) {
    const html = render({ gift: { item: { id: `i-${cat}`, name: "Aurora", category: cat }, from: { username: "admin" } }, onDismiss() {} }, lang);
    const line = catLine(html);
    assert.ok(line && line.trim(), `${lang} ${cat}: category line rendered`);
    assert.doesNotMatch(line, /shop2\.cat/, `${lang} ${cat}: no raw key`);
    assert.notEqual(line, other, `${lang} ${cat}: its own word, not the generic "${other}"`);
    if (lang !== "en") assert.ok(!EN_ONLY.includes(line), `${lang} ${cat}: translated, not "${line}"`);
    lines[lang][cat] = line;
    assert.match(text(html), /admin/, `${lang}: sender shown`);
  }
}
assert.equal(lines.tr.countries, "Ülke bayrağı");
assert.equal(lines.de.voice_tile.length > 0, true);
assert.deepEqual(reactErrors, [], "no React errors");
rmSync(out, { recursive: true, force: true });
console.log("shopGiftPopup.render.selftest ok");
