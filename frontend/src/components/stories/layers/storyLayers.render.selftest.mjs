// node src/components/stories/layers/storyLayers.render.selftest.mjs
// Server render of the story editor draft A pieces: every layer kind draws with the same
// component in the viewer and the editor, interactive stickers show their controls only when
// they can be answered, older stories (no layers) still draw their caption / centred text,
// photo edits reach the <img> style, and the composer opens on the right start screen
// (desktop drop zone + right rail, phone camera + its rail) with the strings of the locale.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const stories = join(here, "..");
const src = join(here, "../../..");
const out = mkdtempSync(join(tmpdir(), "stelay-"));
const entry = `
import { renderToString } from "react-dom/server";
import { createElement as h } from "react";
import { LocaleProvider, useLocale } from ${JSON.stringify(join(src, "context/LocaleContext.jsx"))};
import { loadI18nCatalogs } from ${JSON.stringify(join(src, "i18n/index.js"))};
import StoryLayers from ${JSON.stringify(join(here, "StoryLayers.jsx"))};
import MediaFrame from ${JSON.stringify(join(here, "MediaFrame.jsx"))};
import { StoryContent } from ${JSON.stringify(join(stories, "StoryCards.jsx"))};
import StoryComposer from ${JSON.stringify(join(stories, "StoryComposer.jsx"))};
import * as P from ${JSON.stringify(join(stories, "editor/EditorPanels.jsx"))};
export { loadI18nCatalogs };
const wrap = (el, lang) => h(LocaleProvider, { meLanguage: lang || "tr" }, el);
function WithT({ C, props }) {
  const { t } = useLocale();
  return h(C, { ...props, t });
}
export const render = {
  layers: (props, lang) => renderToString(wrap(h(StoryLayers, props), lang)),
  content: (story, lang) => renderToString(wrap(h(StoryContent, { story, owner: { id: "o", username: "ali" }, still: true }), lang)),
  media: (props) => renderToString(h(MediaFrame, props)),
  composer: (detail, lang) => renderToString(wrap(h(StoryComposer, { detail, me: { id: "00000000-0000-4000-8000-0000000000f1", username: "demir" }, friends: [], onClose() {}, onNavigate() {} }), lang)),
  panel: (name, props, lang) => renderToString(wrap(h(WithT, { C: P[name], props }), lang)),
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
    name: "stubs",
    setup(b) {
      b.onResolve({ filter: /\?(url|raw|worker|inline|worker&url)$/ }, (args) => ({ path: args.path, namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export default 'stub';", loader: "js" }));
      // A portal can not render on the server: draw the overlay in place.
      b.onResolve({ filter: /ui\/OverlayPortal(\.jsx)?$/ }, () => ({ path: "overlay-portal", namespace: "portal" }));
      b.onLoad({ filter: /.*/, namespace: "portal" }, () => ({ contents: "export default function OverlayPortal({ children }) { return children; }", loader: "js" }));
    },
  }],
  loader: { ".css": "empty", ".png": "empty", ".svg": "empty", ".mp3": "empty", ".webp": "empty", ".gif": "empty", ".woff2": "empty" },
  define: { "import.meta.env": JSON.stringify({ MODE: "test", DEV: false, PROD: true }) },
  banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
});

const mem = new Map();
globalThis.window ??= globalThis;
globalThis.innerWidth = 1440;
globalThis.innerHeight = 900;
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
globalThis.getComputedStyle ??= () => ({ getPropertyValue: () => "" });
globalThis.requestAnimationFrame ??= (cb) => setTimeout(cb, 0);
globalThis.cancelAnimationFrame ??= (id) => clearTimeout(id);
const origError = console.error;
console.error = (...a) => {
  if (/useLayoutEffect does nothing on the server/.test(String(a[0]))) return;
  origError(...a);
};

const m = await import(pathToFileURL(file).href);
const { render } = m;
await m.loadI18nCatalogs?.();

/** The opening tag of the element with this data-testid ("" when missing). */
const tagOf = (html, id) => (new RegExp(`<[a-z]+\\b[^>]*data-testid="${id}"[^>]*>`).exec(html) || [""])[0];
const isDisabled = (html, id) => /\sdisabled=""/.test(tagOf(html, id));

const UID = "11111111-2222-4333-8444-555555555555";
const later = new Date(Date.now() + 26 * 3600e3).toISOString();
const layers = [
  { id: "t1", type: "text", text: "Oyun gecesi", x: 0.3, y: 0.2, scale: 1.4, rotation: -8, font: "neon", color: "#2FC1FF", bg: "solid", align: "left", size: 9 },
  { id: "p1", type: "sticker", kind: "poll", x: 0.5, y: 0.4, scale: 1, rotation: 0, style: "white", question: "Geliyor musun?", options: ["Evet", "Hayır"] },
  { id: "s1", type: "sticker", kind: "slider", x: 0.5, y: 0.5, scale: 1, rotation: 0, style: "color", question: "Ne kadar?", icon: "heart" },
  { id: "q1", type: "sticker", kind: "question", x: 0.5, y: 0.6, scale: 1, rotation: 0, style: "dark", prompt: "Sor bana" },
  { id: "v1", type: "sticker", kind: "voice", x: 0.5, y: 0.7, scale: 1, rotation: 0, title: "Oyun gecesi", at: "21:00" },
  { id: "c1", type: "sticker", kind: "countdown", x: 0.5, y: 0.8, scale: 1, rotation: 0, style: "color", title: "Cuma", endsAt: later },
  { id: "m1", type: "sticker", kind: "mention", x: 0.2, y: 0.9, scale: 1, rotation: 0, style: "color", userId: UID, name: "Ece" },
  { id: "n1", type: "sticker", kind: "now", x: 0.8, y: 0.9, scale: 1, rotation: 0, act: "game", title: "Valorant", subtitle: "" },
  { id: "w1", type: "sticker", kind: "word", x: 0.2, y: 0.1, scale: 1, rotation: 10, text: "VAY", color: "#FFD75A" },
  { id: "k1", type: "sticker", kind: "deco", x: 0.8, y: 0.1, scale: 1.2, rotation: 0, icon: "crown", color: "#FFD36B" },
  { id: "d1", type: "draw", x: 0.5, y: 0.5, scale: 1, rotation: 0, strokes: [{ brush: "neon", color: "#FF4FA3", size: 14, pts: [100, 100, 200, 250, 300, 400] }, { brush: "eraser", color: "#FFFFFF", size: 20, pts: [150, 150, 250, 300] }] },
  { id: "x1", type: "video", src: "https://evil.example/x.mp4" },
];

// ---- every kind draws, in order, placed by its own x / y / scale / rotation -------------------
{
  const html = render.layers({ layers });
  for (const id of ["t1", "p1", "s1", "q1", "v1", "c1", "m1", "n1", "w1", "k1"]) assert.match(html, new RegExp(`data-layer="${id}"`), `${id} drawn`);
  assert.doesNotMatch(html, /evil\.example|data-layer="x1"/, "unknown layer types are dropped");
  assert.ok(html.indexOf('data-layer="t1"') < html.indexOf('data-layer="p1"'), "order kept (bottom to top)");
  assert.match(html, /left:30%;top:20%;transform:translate\(-50%, -50%\) rotate\(-8deg\) scale\(1\.4\)/, "text placed");
  assert.match(html, /Oyun gecesi/);
  assert.match(html, /class="ste-tx[^"]*f-neon/, "font class");
  assert.match(html, /Geliyor musun\?/);
  assert.match(html, /<b>Ece<\/b>/, "mention");
  assert.match(html, /Valorant/);
  assert.match(html, /VAY/);
  assert.match(html, /<svg[^>]*viewBox="0 0 1000 1778"/, "drawing");
  assert.match(html, /<mask/, "the eraser is a mask over the drawing only");
  // Not answerable (no interact): no live controls in an editor / preview.
  assert.doesNotMatch(html, /data-testid="ste-poll-0"[^>]*>[^<]*<\/button>.*disabled/, "no disabled noise");
  assert.doesNotMatch(html, /data-testid="ste-question-input"/);
}
// Interactive: poll buttons, slider, question box, join; the owner sees results instead.
{
  const interact = { own: false, ready: true, busy: null, results: {}, onAnswer() {}, onTyping() {} };
  const html = render.layers({ layers, interact });
  assert.match(html, /data-testid="ste-poll-0"/);
  assert.match(html, /data-testid="ste-poll-1"/);
  assert.match(html, /data-testid="ste-slider"/);
  assert.match(html, /data-testid="ste-question-open"/);
  assert.match(html, /data-testid="ste-voice-join"[^>]*>.*Katıl/);
  const voted = render.layers({ layers, interact: { ...interact, results: { p1: { kind: "poll", total: 3, counts: [1, 2], mine: 1 } } } });
  // Percentages count up from 0 on screen; the labels / live region carry the real numbers.
  assert.match(voted, /Evet: yüzde 33/);
  assert.match(voted, /Hayır: yüzde 67/);
  assert.match(voted, /class="ste-bar" style="transform:scaleX\(0\)"/, "bars start empty and grow (transform only)");
  assert.match(voted, /3 oy · oyunu değiştirebilirsin/);
  const en = render.layers({ layers, interact }, "en");
  assert.match(en, /Join/, "English");
  // Before the totals arrive (the viewer answers at once, it never waits for them).
  const early = render.layers({ layers, interact: { ...interact, loaded: false } });
  assert.match(early, /data-testid="ste-poll-0"/, "poll answerable before its totals load");
  // Own story: every answerable sticker is one button that opens the results (Instagram); no
  // controls to answer one's own sticker; a slider with no answers says so.
  const own = render.layers({ layers, interact: { ...interact, own: true, loaded: true, onOpenResults() {}, results: { s1: { kind: "slider", total: 0, average: null } } } });
  assert.match(own, /data-testid="ste-own-open"/, "own sticker opens the results");
  assert.doesNotMatch(own, /data-testid="ste-poll-0"|data-testid="ste-slider"|data-testid="ste-voice-join"/, "no answering one's own story");
  assert.match(own, /Henüz yanıt yok\./, "own slider without answers says so");
  assert.match(own, /--v:50%/, "own slider knob in the middle before any answer");
  const ownAvg = render.layers({ layers, interact: { ...interact, own: true, loaded: true, onOpenResults() {}, results: { s1: { kind: "slider", total: 2, average: 30 } } } });
  assert.match(ownAvg, /--v:30%/, "own slider knob on the average");
  const noOpen = render.layers({ layers });
  assert.doesNotMatch(noOpen, /ste-own-open/, "editor / preview: no results button");
  assert.doesNotMatch(noOpen, /is-hit/, "editor / preview: taps go to the editor, not the sticker");
  assert.match(html, /data-layer="p1"[^>]*>|class="ste-ly t-sticker k-poll is-hit"/, "viewer: an interactive sticker owns its taps");
  assert.doesNotMatch(html, /k-word is-hit|k-deco is-hit/, "decorative stickers still let a tap turn the page");
}

// ---- stickers polish (18 Dec 2026): voice invite states, slider, badge, mention, countdown -----
{
  const now = Date.now();
  const iso = (ms) => new Date(now + ms).toISOString();
  const base = { own: false, ready: true, results: {}, pending: {}, features: { leave: true, remind: true }, onAnswer() {}, onLeave() {}, onTyping() {} };
  const voice = (extra, result, inter = {}) => render.layers({ layers: [{ id: "v1", type: "sticker", kind: "voice", x: 0.5, y: 0.5, title: "Oyun gecesi", at: "21:00", ...extra }], story: { id: "s", createdAt: iso(-3600e3) }, interact: { ...base, ...inter, results: result ? { v1: result } : {} } });
  const ahead = { startsAt: iso(2 * 3600e3) };
  let h = voice(ahead, { kind: "voice", total: 2, faces: [{ id: "u1", username: "ayse", displayName: "Ayşe" }] });
  assert.match(h, /data-state="idle"/);
  assert.match(h, /data-testid="ste-voice-join"[^>]*>Katıl/);
  assert.match(h, /2 kişi/);
  assert.match(h, /class="ste-face"/, "faces");
  h = voice(ahead, { kind: "voice", total: 3, mine: true, remind: true, faces: [] });
  assert.match(h, /data-state="joined"/);
  assert.match(h, /Katılıyorsun/);
  assert.match(h, /data-testid="ste-voice-leave"[^>]*>Vazgeç/, "never stuck: Vazgeç");
  assert.match(h, /&#x27;d[ae] hatırlatacağız|'d[ae] hatırlatacağız/, "reminder line with the Turkish locative");
  h = voice(ahead, { kind: "voice", total: 3, mine: true }, { features: null });
  assert.doesNotMatch(h, /ste-voice-leave/, "an older backend (no DELETE route): no Vazgeç");
  h = voice({ startsAt: iso(-10 * 60e3) }, { kind: "voice", total: 3, mine: true });
  assert.match(h, /data-state="live"/);
  assert.match(h, /Şimdi canlı/);
  assert.match(h, /data-testid="ste-voice-enter"[^>]*>.*Sese gir/);
  h = voice({ startsAt: iso(-10 * 60e3) }, { kind: "voice", total: 3 });
  assert.match(h, /data-testid="ste-voice-enter"/, "live: someone who has not joined can go straight in");
  h = voice({ startsAt: iso(-3 * 3600e3) }, { kind: "voice", total: 3, mine: true });
  assert.match(h, /data-state="ended"/);
  assert.match(h, /sona erdi/);
  assert.doesNotMatch(h, /<button/, "ended: nothing to press");
  h = voice(ahead, { kind: "voice", total: 4, people: [{ user: { id: "u1", username: "ayse" } }] }, { own: true, onOpenResults() {} });
  assert.match(h, /data-state="owner"/);
  assert.match(h, /4 kişi katılıyor/);
  assert.match(h, /data-testid="ste-voice-see"[^>]*>Gör/);
  assert.doesNotMatch(h, /ste-voice-join/);
  h = voice(ahead, null, { pending: { v1: "answer" } });
  assert.match(h, /aria-busy="true"/, "pressed: busy, only this sticker");
  h = voice({ title: "x".repeat(40) }, null);
  assert.match(h, /class="ste-vh"/, "long titles are cut with an ellipsis (ste-vh)");

  const slider = (result, inter = {}) => render.layers({ layers: [{ id: "s1", type: "sticker", kind: "slider", x: 0.5, y: 0.5, question: "Ne kadar?", icon: "fire" }], interact: { ...base, ...inter, results: result ? { s1: result } : {} } });
  h = slider(null);
  assert.match(h, /--v:50%/, "starts in the middle (not a random 62)");
  assert.match(h, /Kaydır ve bırak/);
  h = slider({ kind: "slider", total: 9, average: 62, mine: 82 });
  assert.match(h, /Sen %82 · ortalama %62 · 9 kişi/);
  assert.match(h, /class="ste-rng-avg"/);

  const badge = render.layers({ layers: [{ id: "b1", type: "sticker", kind: "badge", x: 0.5, y: 0.5, badgeId: "no001", name: "#001", tier: "tekil", serial: 1 }] });
  assert.doesNotMatch(badge, /<b>#001<\/b>/, "the name is not written under art that already says it");
  assert.match(badge, /TEKİL · #0001/, "tier + serial instead");

  const ment = render.layers({ layers: [{ id: "m1", type: "sticker", kind: "mention", x: 0.5, y: 0.5, userId: UID, name: "Ece" }], interact: { ...base, onMention() {} } });
  assert.match(ment, /<button[^>]*class="ste-sk-men is-btn"[^>]*aria-label="Ece profilini aç"/, "mention opens the profile");

  const cd = (result, inter = {}) => render.layers({ layers: [{ id: "c1", type: "sticker", kind: "countdown", x: 0.5, y: 0.5, title: "Cuma", endsAt: iso(86400e3) }], interact: { ...base, ...inter, results: result ? { c1: result } : {} } });
  assert.match(cd(null), /data-testid="ste-countdown-remind"[^>]*>.*Hatırlat/);
  assert.match(cd({ kind: "countdown", mine: true }), /Hatırlatıcı açık/);
  assert.doesNotMatch(cd(null, { features: { leave: true, remind: false } }), /ste-countdown-remind/, "no reminders table: no button");
  assert.doesNotMatch(cd(null, { own: true }), /ste-countdown-remind/, "not on your own story");

  const entering = render.layers({ layers, story: { id: "s9" }, enter: true });
  assert.match(entering, /class="ste-layers is-enter"/);
  assert.match(entering, /--i:1/, "stagger index per layer");
}

// ---- viewer: layers on a text story replace the centred text; old stories keep it --------------
{
  const base = { id: "a", userId: "o", createdAt: new Date().toISOString(), expiresAt: later };
  const withLayers = render.content({ ...base, kind: "text", body: { text: "Oyun gecesi", bg: "night", font: "bold", layers } });
  assert.match(withLayers, /data-layer="t1"/);
  assert.doesNotMatch(withLayers, /class="stv-tbox/, "no second copy of the text in the middle");
  assert.doesNotMatch(withLayers, /stv-tsig/, "no \"Aa Yazı\" mark on an editor story");
  const old = render.content({ ...base, kind: "text", body: { text: "eski hikâye", bg: "aurora", font: "plain" } });
  assert.match(old, /eski hikâye/);
  assert.match(old, /stv-tbox/);
  assert.match(old, /stv-tsig/, "old text stories keep their mark");
  assert.doesNotMatch(old, /data-layer=/);
  const oldPhoto = render.content({ ...base, kind: "photo", mediaUrl: "https://x/p.webp", body: { caption: { text: "Kadıköy", x: 0.4, y: 0.7, style: "accent", color: "pink" } } });
  assert.match(oldPhoto, /Kadıköy/, "old caption still drawn");
  const newPhoto = render.content({ ...base, kind: "photo", mediaUrl: "https://x/p.webp", body: { caption: { text: "Kadıköy", x: 0.4, y: 0.7 }, layers: [{ ...layers[0], text: "Kadıköy" }], media: { filter: "bw", intensity: 100, adjust: {}, crop: { zoom: 1, x: 0, y: 0, rot: 90, angle: 0, mirror: false }, fit: "fill", bg: "blur" } } });
  assert.equal((newPhoto.match(/Kadıköy/g) || []).length, 1, "the caption fallback is not drawn twice");
  assert.match(newPhoto, /grayscale\(1\)/, "filter on the picture");
  assert.match(newPhoto, /rotate\(90deg\)/);
}

// ---- media frame ------------------------------------------------------------------------------
{
  const html = render.media({ kind: "photo", src: "https://x/p.webp", edit: { filter: "warm", intensity: 50, adjust: { vignette: 60 }, crop: { zoom: 2, x: 0, y: 0, rot: 0, angle: 0, mirror: true }, fit: "fit", bg: "#141826" } });
  assert.match(html, /scale\(-2, 2\)/, "mirror + zoom");
  assert.match(html, /ste-vig/, "vignette");
  assert.match(html, /ste-mbg/, "fit background");
  assert.match(html, /#141826|rgb\(20, 24, 38\)/i, "chosen background colour");
  const plain = render.media({ kind: "photo", src: "https://x/p.webp" });
  assert.doesNotMatch(plain, /ste-vig|ste-mbg/);
}

// ---- composer: desktop start screen -----------------------------------------------------------
{
  globalThis.innerWidth = 1440;
  const html = render.composer({ kind: "media" });
  assert.match(html, /data-testid="stv-pick-file"/, "Bilgisayardan seç");
  assert.match(html, /Bilgisayardan seç/);
  assert.match(html, /Ctrl|⌘/, "paste hint with key caps");
  for (const k of ["text", "stk", "draw", "filter", "crop", "preview", "save"]) assert.match(html, new RegExp(`data-testid="ste-tool-${k}"`), `rail ${k}`);
  assert.ok(isDisabled(html, "ste-tool-filter"), "media-only tools wait for a photo");
  assert.ok(isDisabled(html, "ste-tool-crop"));
  assert.ok(isDisabled(html, "ste-undo"), "nothing to undo yet");
  for (const k of ["text", "streak", "badge", "now", "voice"]) assert.match(html, new RegExp(`data-testid="ste-quick-${k}"`), `quick start ${k}`);
  assert.match(html, /data-testid="stv-mode-media"/);
  assert.match(html, /data-testid="stv-mode-text"/);
  assert.match(html, /data-testid="stv-mode-card"/);
  assert.match(html, /data-testid="ste-audience"/);
  assert.ok(isDisabled(html, "stv-share"), "nothing to share yet");
  const en = render.composer({ kind: "media" }, "en");
  assert.match(en, /Choose from computer/);
}
// Text mode opens on the text panel.
{
  const html = render.composer({ kind: "text" });
  assert.match(html, /data-testid="stv-panel"/);
  assert.match(html, /data-testid="ste-add-text"/);
  assert.match(html, /data-testid="ste-ground-/, "story background dots");
}
// ---- composer: phone camera first --------------------------------------------------------------
{
  globalThis.innerWidth = 390;
  globalThis.innerHeight = 844;
  const html = render.composer({ kind: "media" });
  for (const k of ["text", "card", "timer", "flash"]) assert.match(html, new RegExp(`data-testid="ste-tool-${k}"`), `phone rail ${k}`);
  assert.match(html, /stv-pcam/, "camera screen");
  assert.doesNotMatch(html, /data-testid="ste-tool-preview"/, "no desktop rail on the phone");
  globalThis.innerWidth = 1440;
  globalThis.innerHeight = 900;
}

// ---- panels ------------------------------------------------------------------------------------
{
  const shelf = render.panel("StickerShelf", { onAdd() {}, avail: { now: false, streak: false, badge: true } });
  for (const k of ["mention", "question", "poll", "slider", "countdown", "voice", "now", "streak", "badge", "clock", "date", "word"]) assert.match(shelf, new RegExp(`data-testid="ste-stk-${k}"`), `tile ${k}`);
  assert.ok(isDisabled(shelf, "ste-stk-now"), "nothing playing");
  assert.match(shelf, /data-testid="ste-deco-heart"/);
  for (const c of ["Hepsi", "Etkileşim", "Descall", "Süs"]) assert.match(shelf, new RegExp(c), `category ${c}`);
  const brush = render.panel("BrushPick", { value: "pen", onPick() {} });
  for (const b of ["pen", "marker", "neon", "eraser"]) assert.match(brush, new RegExp(`data-testid="ste-brush-${b}"`));
  const filters = render.panel("FilterPanel", { media: { filter: "normal", intensity: 100, adjust: { brightness: 0, contrast: 0, saturation: 0, warmth: 0, vignette: 0 }, crop: { zoom: 1, x: 0, y: 0, rot: 0, angle: 0, mirror: false }, fit: "fill", bg: "blur" }, onLive() {}, onCommit() {}, onPick() {}, thumb: null });
  for (const f of ["normal", "sunset", "cool", "warm", "bw", "fade", "vivid"]) assert.match(filters, new RegExp(`data-testid="ste-filter-${f}"`));
  for (const a of ["Parlaklık", "Kontrast", "Doygunluk", "Sıcaklık", "Vinyet"]) assert.match(filters, new RegExp(a), a);
}

console.log("storyLayers.render selftest ok");
process.exit(0);
