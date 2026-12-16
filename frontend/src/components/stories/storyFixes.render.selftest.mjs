// node src/components/stories/storyFixes.render.selftest.mjs
// Server render of the story pieces behind three owner reports (Dec 2026):
//  1. "yazı ekleyip hareket ettirilmiyor": a text story's text sits at body.pos in the viewer,
//     with exactly the box style the composer's movable editor uses; no pos = the centre.
//  2. "hikâye ekleme tuşu nerde": the strip's own balloon carries a real "+" button (not inside
//     the balloon button) with or without a story; no stories at all = a "Hikâye ekle" button.
//  3. "arka plan temayla uyumsuz sarı": the desktop viewer backdrop of every card kind is the
//     theme scene (.stv-bg-theme), never the card's own amber / red.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "../..");
const out = mkdtempSync(join(tmpdir(), "stofix-"));
const entry = `
import { renderToString } from "react-dom/server";
import { createElement as h } from "react";
import { LocaleProvider } from ${JSON.stringify(join(src, "context/LocaleContext.jsx"))};
import { loadI18nCatalogs } from ${JSON.stringify(join(src, "i18n/index.js"))};
import * as store from ${JSON.stringify(join(src, "lib/stories/store.js"))};
import StoryStrip from ${JSON.stringify(join(here, "StoryStrip.jsx"))};
import { TextStory, StoryBackdrop, textPosStyle } from ${JSON.stringify(join(here, "StoryCards.jsx"))};
import { TextEditor } from ${JSON.stringify(join(here, "StoryComposerParts.jsx"))};
export { store, loadI18nCatalogs, textPosStyle };
const wrap = (el, lang) => h(LocaleProvider, { meLanguage: lang || "tr" }, el);
const t = (k) => k;
export const render = {
  strip: (props, lang) => renderToString(wrap(h(StoryStrip, props), lang)),
  text: (body) => renderToString(h(TextStory, { body, t })),
  editor: (pos) => renderToString(h(TextEditor, { value: "Moda", onChange() {}, font: "bold", t, pos, onPos() {}, canvasRef: { current: null } })),
  backdrop: (story) => renderToString(h(StoryBackdrop, { story })),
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
      b.onResolve({ filter: /api\/stories(\.js)?$/ }, () => ({ path: "fake-stories-api", namespace: "fakeapi" }));
      b.onLoad({ filter: /.*/, namespace: "fakeapi" }, () => ({
        loader: "js",
        contents: `
          export const getStoryFeed = async () => globalThis.__feed;
          const none = async () => ({});
          export const muteStoryUser = none, unmuteStoryUser = none, viewStory = none;`,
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
const origError = console.error;
console.error = (...a) => { if (/useLayoutEffect does nothing on the server/.test(String(a[0]))) return; origError(...a); };

const m = await import(pathToFileURL(file).href);
const { store, render } = m;
await m.loadI18nCatalogs?.();

const ME = { id: "00000000-0000-4000-8000-0000000000f1", username: "demir", displayName: "Demir" };
const CAN = { id: "00000000-0000-4000-8000-00000000c001", username: "can", displayName: "Can" };
const later = new Date(Date.now() + 6 * 3600e3).toISOString();
const story = (id, userId, kind = "text") => ({ id, userId, kind, body: { text: "x" }, createdAt: new Date().toISOString(), expiresAt: later, seen: false });
async function feedOf(meStories, people) {
  globalThis.__feed = { ready: true, me: { stories: meStories }, people };
  store.setStoriesMe(ME.id);
  await store.refreshStories({ force: true });
}

// ---- 2. add-story button ------------------------------------------------------------------------
const plusBtn = /<button[^>]*class="sto-plus is-btn"[^>]*aria-label="Hikâye ekle"/;
// The "+" is not inside the balloon <button> (a button can not hold a button).
const notNested = (html) => {
  const i = html.indexOf('data-testid="sto-strip-own"');
  const own = html.slice(html.lastIndexOf("<button", i), html.indexOf("</button>", i));
  assert.ok(!/sto-plus/.test(own), "the + sits outside the balloon button");
};

// No story anywhere: + button on Hikâyen and a "Hikâye ekle" button next to "Henüz hikâye yok".
await feedOf([], []);
for (const variant of ["desk", "phone"]) {
  const html = render.strip({ variant, me: ME });
  assert.match(html, plusBtn, `${variant}: + button`);
  notNested(html);
  assert.match(html, /data-testid="sto-strip-add-cta"[^>]*>.*Hikâye ekle/, `${variant}: Hikâye ekle CTA`);
  assert.match(html, /Henüz hikâye yok/);
  assert.doesNotMatch(html, /Arkadaşların paylaşınca/, `${variant}: the empty line invites instead`);
}
assert.match(render.strip({ variant: "desk", me: ME }, "en"), /aria-label="Add story"/, "English label");

// I already have a story: the balloon opens it, the + is still there to add another.
await feedOf([story("s-own", ME.id)], []);
{
  const html = render.strip({ variant: "desk", me: ME });
  assert.match(html, /data-testid="sto-strip-own"[^>]*data-story-ring="own"|data-story-ring="own"[^>]*data-testid="sto-strip-own"/);
  assert.match(html, plusBtn, "+ with a story");
  notNested(html);
  assert.doesNotMatch(html, /sto-strip-add-cta/);
  assert.match(html, /Arkadaşların paylaşınca burada görünür\./);
}

// Friends have stories, I have none: + on Hikâyen, the friends listed, no empty line.
await feedOf([], [{ user: CAN, stories: [story("s-can", CAN.id)] }]);
{
  const html = render.strip({ variant: "phone", me: ME });
  assert.match(html, plusBtn);
  assert.match(html, new RegExp(`sto-strip-${CAN.id}`));
  assert.doesNotMatch(html, /sto-strip-add-cta|Henüz hikâye yok/);
}

// ---- 1. text story position --------------------------------------------------------------------
const styleOf = (html) => (/class="stv-tbox[^"]*" style="([^"]*)"/.exec(html) || [])[1] || "";
const moved = { x: 0.25, y: 0.8, scale: 1.4, rotation: -10 };
const viewMoved = styleOf(render.text({ text: "Moda", bg: "mint", pos: moved }));
assert.match(viewMoved, /left:25%;top:80%;transform:translate\(-50%, -50%\) rotate\(-10deg\) scale\(1\.4\)/, viewMoved);
// The composer's editor box has the same style for the same place (what you place is what friends see).
assert.equal(styleOf(render.editor(moved)), viewMoved);
// Old stories (no pos) and unmoved text: the centre.
const centre = "left:50%;top:50%;transform:translate(-50%, -50%) rotate(0deg) scale(1)";
assert.equal(styleOf(render.text({ text: "eski", bg: "aurora" })), centre);
assert.equal(styleOf(render.editor(undefined)), centre);
// Garbage from an old / odd client still draws inside the story.
assert.match(styleOf(render.text({ text: "a", pos: { x: 9, y: -3, scale: 99, rotation: 1000 } })), /left:100%;top:0%;.*rotate\(-80deg\) scale\(3\)/);
// The editor can be dragged: box + frame + textarea, handles on desktop.
{
  const html = render.editor(moved);
  assert.match(html, /class="stv-tbox is-edit"/);
  assert.match(html, /stv-tframe/);
  assert.match(html, /<textarea[^>]*data-testid="stv-text-input"/);
  assert.match(html, /stv-handle br/);
}

// ---- 3. viewer backdrop follows the theme ------------------------------------------------------
for (const kind of ["badge", "streak", "now", "text"]) {
  const html = render.backdrop({ id: "b", kind, body: { badgeId: "ekim29", type: "music", bg: "amber" } });
  assert.match(html, /class="stv-bg-theme"/, kind);
  assert.doesNotMatch(html, /c98a1b|cf1f48|style=/i, `${kind}: no colour of its own`);
}
assert.match(render.backdrop({ id: "p", kind: "photo", mediaUrl: "https://x/p.webp", thumbUrl: "https://x/t.webp" }), /<img[^>]*src="https:\/\/x\/t\.webp"/);
assert.match(render.backdrop({ id: "v", kind: "video" }), /stv-bg-theme/, "a video without a poster yet");

const css = readFileSync(join(src, "styles/story-viewer.css"), "utf8");
assert.match(css, /\.stv-bg > \.stv-bg-theme \{ background: var\(--stv-scene\); \}/);
assert.match(css, /--stv-scene: var\(--gd-aurora,/, "the theme's own window aurora first");
assert.match(css, /html:is\(\[data-theme="light"\], \.theme-light\) \.stv-view:not\(\.is-phone\) \{/, "light theme branch");
assert.match(css, /\.stv-dim \{[^}]*background: var\(--stv-dim\)/);
const cards = readFileSync(join(here, "StoryCards.jsx"), "utf8");
assert.doesNotMatch(cards.slice(cards.indexOf("export function StoryBackdrop")), /#[0-9a-f]{6}/i, "no hard-coded backdrop colour");

console.log("storyFixes.render selftest ok");
process.exit(0);
