// Sign-in page live line (owner pick draft A "Odak", 18 Dec 2026): replaces the ribbon and the
// side cards (owner reports 29 Nov and 17 Dec 2026: "karışık ve orantısız", the same numbers
// 2-3 times, cards stretching with the window). One line under the card, each fact once:
// online count, the busiest public server (rotating), "+N today". Nothing live: not drawn.
// node src/components/auth/adaptive/liveLine.render.selftest.mjs
import assert from "node:assert/strict";
import { build } from "esbuild";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "../../..");
const out = mkdtempSync(join(tmpdir(), "lln-"));
const entry = `
import { renderToString } from "react-dom/server";
import { createElement as h } from "react";
import { LocaleProvider } from ${JSON.stringify(join(src, "context/LocaleContext.jsx"))};
import { loadI18nCatalogs } from ${JSON.stringify(join(src, "i18n/index.js"))};
import { LiveLine, HerePill } from ${JSON.stringify(join(here, "LiveSnippets.jsx"))};
export { loadI18nCatalogs };
export const render = (node, lang) => renderToString(h(LocaleProvider, { meLanguage: lang || "tr" }, node));
export const line = (data, props, lang) => render(h(LiveLine, { data, ...props }), lang);
export const pill = (data, props, lang) => render(h(HerePill, { data, ...props }), lang);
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
await m.loadI18nCatalogs?.("tr");
await m.loadI18nCatalogs?.("ru");
const { liveLineModel, liveLineItems, nextLiveIndex, LIVE_LINE_ROTATE_MS } = await import(pathToFileURL(join(here, "liveLine.js")).href);
const count = (html, re) => (html.match(re) || []).length;
const text = (html) => html.replace(/<\/?div[^>]*>/g, " ").replace(/<[^>]+>/g, "").replace(/&#x27;|&#39;/g, "'").replace(/\s+/g, " ").trim();

// ── model ───────────────────────────────────────────────────────────────────
assert.equal(LIVE_LINE_ROTATE_MS, 6000);
assert.equal(liveLineModel(null).empty, true, "no answer yet: nothing");
assert.equal(liveLineModel({ platform: { online: 0, joinedToday: 0 }, servers: [] }).empty, true, "nothing live: not drawn");
const three = {
  platform: { online: 87, joinedToday: 31 },
  servers: [
    { slug: "kahve", name: "Yazılım Kahvesi", members: 268, online: 11 },
    { slug: "gece", name: "Gece Sohbeti", members: 412, online: 23, voice: { name: "Sohbet", count: 5 } },
    { slug: "turnuva", name: "Turnuva", members: 90, online: 2, event: { title: "Kupa", startsAt: "2026-12-18T20:00:00Z" } },
    { slug: "sessiz", name: "Sessiz", members: 40, online: 0 },
  ],
};
const mod = liveLineModel(three);
assert.deepEqual(mod.items.map((i) => i.kind), ["voice", "event", "online", "members"], "busiest first: voice, event, online, members");
assert.equal(mod.items[0].name, "Gece Sohbeti");
assert.deepEqual(mod.icons.map((s) => s.slug), ["gece", "turnuva", "kahve"], "at most 3 icons, in the line's order");
assert.equal(liveLineItems([{ slug: "x", name: "X" }]).length, 0, "a server with nothing at all is skipped");
assert.equal(nextLiveIndex(0, 3), 1);
assert.equal(nextLiveIndex(2, 3), 0, "wraps");
assert.equal(nextLiveIndex(4, 1), 0, "one item never rotates");

// ── render: 0 / 1 / 3 servers, each fact once ───────────────────────────────
assert.equal(m.line(null), "", "no answer and no reserve: nothing");
assert.match(m.line(null, { reserve: true }), /asu-live-wait/, "phone: the place is held until the first answer");
assert.equal(m.line({ platform: { online: 0 }, servers: [] }), "", "nothing live: not drawn");

// Platform totals only (the owner's screen on a quiet day).
{
  const html = m.line({ platform: { online: 11, joinedToday: 3 }, servers: [] });
  const tx = text(html);
  assert.match(tx, /11 kişi şu an çevrimiçi/, tx);
  assert.match(tx, /\+3 bugün/, tx);
  assert.match(html, /asu-ll-solo/, "no server: a people glyph instead of icons");
  assert.doesNotMatch(html, /asu-live-item/, "no second line without a server");
}
// One server (today's real data: Truva Online, 1 in voice, 11 online, 21 today).
{
  const html = m.line({ platform: { online: 11, joinedToday: 21 }, servers: [{ slug: "truva", name: "Truva Online", members: 4, online: 1, voice: { name: "Lobi", count: 1 } }] });
  const tx = text(html);
  assert.equal(count(tx, /11 kişi/g), 1, `online count once: ${tx}`);
  assert.equal(count(tx, /Truva Online/g), 1, "server named once");
  assert.equal(count(tx, /21/g), 1, "today's sign-ups once");
  assert.match(tx, /Seste 1 kişi/, tx);
  assert.equal(count(html, /class="asu-sv"/g), 1, "one icon");
  assert.match(html, /asu-dot is-twice/, "the dot pulses twice, never forever");
}
// Three servers: three icons, the busiest on the second line, still each fact once.
{
  const html = m.line(three);
  const tx = text(html);
  assert.equal(count(html, /class="asu-sv"/g), 3, "three icons");
  assert.match(tx, /Gece Sohbeti · Seste 5 kişi/, tx);
  assert.doesNotMatch(tx, /Yazılım Kahvesi/, "only one server line at a time");
  assert.equal(count(tx, /87 kişi/g), 1);
  assert.equal(count(tx, /\+31 bugün/g), 1);
}
// Phone: one icon, the server the second line names (room for the text).
{
  const html = m.line(three, { phone: true });
  assert.equal(count(html, /class="asu-sv"/g), 1, "phone: one icon");
  assert.match(html, /aria-hidden="true">GS</, "phone: the icon of the named server");
}
// Servers but nobody online and no sign-ups: the server line is the main line.
{
  const html = m.line({ platform: {}, servers: [{ slug: "a", name: "A", members: 12, online: 2 }] });
  assert.match(html, /asu-ll-l2 is-main/);
  assert.doesNotMatch(html, /asu-ll-today/);
}
// English and Russian plurals.
assert.match(text(m.line({ platform: { online: 1 }, servers: [] }, {}, "en")), /1 person online right now/);
assert.match(text(m.line({ platform: { online: 5 }, servers: [] }, {}, "en")), /5 people online right now/);
assert.match(text(m.line({ platform: { online: 3 }, servers: [] }, {}, "ru")), /3 человека сейчас в сети/);
// The web site modal's pill keeps working (MarketingAuthModal).
assert.match(m.pill({ platform: { online: 11 } }, {}), /11/);

// ── page rules: no ribbon, no side columns, no infinite loop ────────────────
const shell = readFileSync(join(here, "AdaptiveAuthShell.jsx"), "utf8");
const css = readFileSync(join(src, "styles", "adaptive-auth.css"), "utf8");
assert.doesNotMatch(shell, /LiveRibbon|liveSides|asu-side/, "ribbon and side cards are gone");
assert.equal(count(shell, /<LiveLine /g), 1, "one live line on the page");
assert.doesNotMatch(shell, /<HerePill/, "no second online count under the title or in a strip");
assert.match(css, /\.asu-center \{[^}]*max-width: 420px/, "fixed 420 px column");
assert.doesNotMatch(css, /minmax\(0, 1fr\)/, "no columns that grow with the window");
assert.doesNotMatch(css, /asu-tick|asu-ribbon/, "the scrolling ribbon is gone");
const loops = [...css.matchAll(/animation:[^;]*infinite/g)].map((x) => x[0]);
assert.deepEqual(loops, ["animation: asu-spin 0.8s linear infinite"], `only the busy spinner loops: ${loops}`);

rmSync(out, { recursive: true, force: true });
console.log("liveLine.render.selftest ok");
