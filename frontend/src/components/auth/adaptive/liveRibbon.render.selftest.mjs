// Sign-up screen live strip (owner report, 29 Nov 2026): with only platform totals (no public
// server live) the ribbon repeated "11 online · 3 joined today" side by side and a lone
// "joined today" card sat on one side. Now the ribbon needs a server item, the side columns
// need a server, and today's sign-ups move next to the "here" pill under the title.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "../../..");
const out = mkdtempSync(join(tmpdir(), "lrb-"));
const entry = `
import { renderToString } from "react-dom/server";
import { createElement as h, Fragment } from "react";
import { LocaleProvider } from ${JSON.stringify(join(src, "context/LocaleContext.jsx"))};
import { loadI18nCatalogs } from ${JSON.stringify(join(src, "i18n/index.js"))};
import { LiveRibbon, HerePill, liveSides, ribbonItems } from ${JSON.stringify(join(here, "LiveSnippets.jsx"))};
export { loadI18nCatalogs, ribbonItems };
const t = (k, v) => String(k).replace(/\\{(\\w+)\\}/g, (_, n) => (v && v[n] != null ? v[n] : ""));
export const render = (node, lang) => renderToString(h(LocaleProvider, { meLanguage: lang || "tr" }, node));
export const ribbon = (data, lang) => render(h(LiveRibbon, { data }), lang);
export const pill = (data, props, lang) => render(h(HerePill, { data, ...props }), lang);
export const sides = (data, lang) => liveSides(data, t).map((c) => (c ? render(h(Fragment, null, c), lang) : ""));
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
    name: "stub-assets",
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
globalThis.navigator ??= { userAgent: "node" };
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
globalThis.location ??= { hostname: "descall.com", href: "https://descall.com/", pathname: "/", search: "", hash: "", origin: "https://descall.com", protocol: "https:" };
globalThis.addEventListener ??= () => {};
globalThis.removeEventListener ??= () => {};
globalThis.dispatchEvent ??= () => true;
const el = () => ({ style: {}, classList: { add() {}, remove() {}, contains: () => false, toggle() {} }, setAttribute() {}, getAttribute: () => null, removeAttribute() {}, appendChild() {}, addEventListener() {}, removeEventListener() {}, dataset: {} });
globalThis.document ??= { documentElement: el(), body: el(), head: el(), createElement: el, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener() {}, removeEventListener() {}, visibilityState: "visible", hidden: false, cookie: "" };
for (const k of ["CustomEvent", "Event"]) globalThis[k] ??= class {};

const m = await import(pathToFileURL(file).href);
await m.loadI18nCatalogs?.();
const t = (k, v) => String(k).replace(/\{(\w+)\}/g, (_, n) => (v && v[n] != null ? v[n] : ""));

// The owner's screen: platform totals only.
const platformOnly = { platform: { online: 11, joinedToday: 3, countries: ["TR"] }, servers: [] };
assert.deepEqual(m.ribbonItems(platformOnly, t, "tr"), [], "platform totals alone do not make a ribbon");
assert.equal(m.ribbon(platformOnly), "", "no ribbon without a live public server");
assert.deepEqual(m.sides(platformOnly), ["", ""], "no lone side card without a public server");
const pillHtml = m.pill(platformOnly, { withJoined: true });
assert.match(pillHtml, /asu-joined-pill/, "today's sign-ups sit next to the here pill");
assert.match(pillHtml, /11/, "here pill keeps the online count");
assert.match(pillHtml, />3\b|\b3 /, "joined pill shows today's count");
assert.doesNotMatch(m.pill(platformOnly, {}), /asu-joined-pill/, "without withJoined the pill is unchanged");
assert.doesNotMatch(m.pill(platformOnly, { short: true, withJoined: true }), /asu-joined-pill/, "short pill never grows");

// With a live public server the ribbon runs, each copy in its own wide sequence.
const withServer = {
  platform: { online: 87, joinedToday: 31, countries: ["TR", "BR"] },
  servers: [{ slug: "oyun", name: "Oyun Gecesi", url: "/s/oyun", members: 120, online: 14, voice: { name: "Lobi", count: 4 } }],
};
const items = m.ribbonItems(withServer, t, "tr");
assert.ok(items.some((it) => it.name === "Oyun Gecesi"), "server item in the ribbon");
const rb = m.ribbon(withServer);
assert.equal((rb.match(/class="asu-ribbon-seq"/g) || []).length, 2, "two loop copies");
assert.equal((rb.match(/aria-hidden="true"/g) || []).filter(Boolean).length >= 1, true, "second copy hidden from screen readers");
const [left, right] = m.sides(withServer);
assert.match(left, /Oyun Gecesi/, "server snippet on the left");
assert.match(right, /31/, "joined-today card next to real snippets");

// A server with nothing live and no platform totals: still no ribbon (needs two items).
assert.deepEqual(m.ribbonItems({ platform: {}, servers: [{ slug: "a", name: "A", online: 2 }] }, t, "tr"), [], "one item alone is not a ribbon");

rmSync(out, { recursive: true, force: true });
console.log("liveRibbon.render.selftest ok");
