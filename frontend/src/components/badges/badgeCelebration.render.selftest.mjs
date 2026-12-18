// "Rozet kazandın" popup (owner pick draft B "Kutlama"): server-render of every scene with a fake
// API (single, closed "Bir rozetin var", multi on desktop and phone, all open, share card, still
// mode, locked "Sıradaki" card), the chat badge card (owner check) and the Settings switches.
// Checks the real Descall mark, the copy in all 7 live locales and that nothing is an emoji.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "../..");
const out = mkdtempSync(join(tmpdir(), "bcel-"));
const entry = `
import { renderToString } from "react-dom/server";
import { createElement as h } from "react";
import ReactDOM from "react-dom";
ReactDOM.createPortal = (children) => children;
import { LocaleProvider } from ${JSON.stringify(join(src, "context/LocaleContext.jsx"))};
import { loadI18nCatalogs } from ${JSON.stringify(join(src, "i18n/index.js"))};
import * as store from ${JSON.stringify(join(src, "lib/specialBadges.js"))};
import BadgeCelebration from ${JSON.stringify(join(here, "BadgeCelebration.jsx"))};
import BadgeShareMessage from ${JSON.stringify(join(here, "BadgeShareMessage.jsx"))};
import BadgeSettingsTab from ${JSON.stringify(join(here, "BadgeSettingsTab.jsx"))};
import { BADGE_ART } from ${JSON.stringify(join(here, "specialBadgeArt.jsx"))};
import { useBadgeCopy } from ${JSON.stringify(join(here, "SpecialBadge.jsx"))};
import StoryShareWindow from ${JSON.stringify(join(src, "components/story/StoryShareWindow.jsx"))};
import { buildBadgeStory } from ${JSON.stringify(join(src, "components/story/storyScenes.js"))};
function BadgeStory({ item, me, phone }) {
  const copy = useBadgeCopy();
  const s = buildBadgeStory({ t: copy.t, locale: copy.locale, me, item, copy, holders: 7, tier: "nadir" });
  return h(StoryShareWindow, { scene: s.scene, meta: s.meta, phone, onShareChat: () => {} });
}
export { store, BADGE_ART, loadI18nCatalogs };
const wrap = (el, lang) => h(LocaleProvider, { meLanguage: lang || "tr" }, el);
export const render = {
  popup: (props, lang) => renderToString(wrap(h(BadgeCelebration, props), lang)),
  chat: (props, lang) => renderToString(wrap(h(BadgeShareMessage, props), lang)),
  settings: (props, lang) => renderToString(wrap(h(BadgeSettingsTab, props), lang)),
  story: (props, lang) => renderToString(wrap(h(BadgeStory, props), lang)),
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
      b.onResolve({ filter: /api\/specialBadges(\.js)?$/ }, () => ({ path: "fake-sb-api", namespace: "fakeapi" }));
      b.onLoad({ filter: /.*/, namespace: "fakeapi" }, () => ({
        loader: "js",
        contents: `
          const api = (name) => (...a) => globalThis.__sbApi[name](...a);
          export const getSpecialBadgeCatalog = api("catalog");
          export const getUserSpecialBadges = api("user");
          export const setEquippedSpecialBadge = api("equip");
          export const getEnabledAutoBadges = api("autoEnabled");
          export const getSpecialBadgeProgress = api("progress");
          export const sendSpecialBadgeSecret = api("secret");`,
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

const text = (html) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const has = (html, re, msg) => { if (!re.test(html)) assert.fail(`${msg || re}: not found in ${text(html).slice(0, 700)}`); };
const hasNot = (html, re, msg) => { if (re.test(html)) assert.fail(`${msg || re}: unexpectedly found`); };
const m = await import(pathToFileURL(file).href);
const { store, render } = m;
await m.loadI18nCatalogs?.();

const ME = "11111111-1111-4111-8111-111111111111";
const FRIEND = "22222222-2222-4222-8222-222222222222";
const catalogRows = m.BADGE_ART.map((b, i) => ({ id: b.id, no: i + 1, name: b.id, tier: b.tier, description: "", holders: b.id === "ekim29" ? 1284 : 40 + i, maxHolders: null }));
globalThis.__sbApi = {
  catalog: async () => ({ badges: catalogRows }),
  user: async (id) => (id === FRIEND
    ? { equipped: null, badges: [{ id: "ekim29", serial: 12, grantedAt: "2026-10-29T10:00:00.000Z", via: "auto", equipped: false }] }
    : { equipped: null, badges: [] }),
  equip: async () => ({ ok: true }),
  autoEnabled: async () => ({ enabled: ["ekim29", "gece", "yil1"] }),
  progress: async () => ({ progress: {} }),
  secret: async () => ({ ok: true }),
};
await store.loadCatalog();

const MARK = "M67.58 62.5A27.25 27.25 0 1 1 37.5 32.42";
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}]/u;
const me = { id: ME, username: "Deniz", displayName: "Deniz", createdAt: new Date(Date.now() - 100 * 86_400_000).toISOString() };
const now = new Date().toISOString();
const ekim = { id: "ekim29", serial: 12, via: "auto", reason: { key: "badges.auto.ekim29", vars: {} }, grantedAt: now, away: false };
const gece = { id: "gece", serial: 3, via: "auto", reason: { key: "badges.auto.gece", vars: {} }, grantedAt: now, away: false };
const ilk = { id: "ilkarama", serial: 101, via: "auto", reason: { key: "badges.auto.ilkarama", vars: {} }, grantedAt: now, away: false };
const noop = () => {};
const base = { me, onClose: noop, onWear: noop, onProfile: noop, onShareChat: noop, onFlip: noop, onShown: noop };

// ---- single (desktop) ------------------------------------------------------------------------------
const single = render.popup({ ...base, items: [ekim], enabledAuto: ["gece", "yil1"], owned: [] });
has(single, /data-testid="badge-celebration"/);
has(single, /class="bcel-scrim"/, "scrim from the overlay.css list");
has(single, /role="dialog"/);
has(single, /class="bcel-card is-flip"/, "card flips from back to front");
has(single, /Rozet kazandın/);
has(single, /Otomatik verildi|otomatik/i, "auto chip");
has(single, /Hemen tak/);
has(single, /Sonra/);
has(single, /Profilde gör/);
has(single, /Paylaş/);
has(single, /#012/, "formatSerial");
has(single, /NADİR|EPİK|EFSANEVİ|TEKİL/, "tier ribbon in Turkish upper case");
has(single, /1\.284/, "holder count grouped for the locale");
has(single, /class="bcel-next"/, "locked Sıradaki card");
has(single, /Sıradaki/);
has(single, /class="bcel-spk"/, "sparkles");
has(single, new RegExp(MARK.replace(/\./g, "\\.")), "real Descall mark");
has(single, /fill="#393C4D"/, "real Descall tile");
hasNot(single, EMOJI, "no emoji");
hasNot(single, /class="bcel[^"]*is-still/);

// ---- closed card ("Bir rozetin var") --------------------------------------------------------------
const closed = render.popup({ ...base, items: [{ ...ekim, away: true, grantedAt: new Date(Date.now() - 3 * 3600e3).toISOString() }] });
has(closed, /class="bcel-card is-down is-wobble"/, "closed card waits");
has(closed, /Bir rozetin var/);
has(closed, /Kartı çevir/);
hasNot(closed, /Hemen tak/, "nothing to wear before it is flipped");

// ---- multi (desktop): closed row, flip next / open all ---------------------------------------------
const multi = render.popup({ ...base, items: [ekim, gece, ilk] });
has(multi, /class="bcel is-multi/);
has(multi, /3 rozet seni bekliyordu/);
has(multi, /Sonrakini çevir/);
has(multi, /Hepsini aç/);
assert.equal((multi.match(/class="bcel-card is-down/g) || []).length, 3, "three closed cards");
has(text(multi), /0 \/ 3 açıldı/, "progress");

// ---- multi, all open (pick one to wear) ------------------------------------------------------------
const multiOpen = render.popup({ ...base, items: [ekim, gece, ilk], initialOpened: ["ekim29", "gece", "ilkarama"] });
hasNot(multiOpen, /class="bcel-card is-down/);
has(multiOpen, /Bunu tak|taktı|tak/i);

// ---- phone carousel + sheet --------------------------------------------------------------------------
const phone = render.popup({ ...base, items: [ekim, gece], phone: true });
has(phone, /class="bcel is-phone is-multi/);
has(phone, /class="bcel-car"/);
has(phone, /class="bcel-dots"/);
hasNot(phone, /class="bcel-next"/, "no locked card on the phone");
const phoneSingle = render.popup({ ...base, items: [ekim], phone: true });
has(phoneSingle, /class="bcel-pact"/);
has(phoneSingle, /Hemen tak/);

// ---- share: Paylaş opens the story window (components/story, draft A "Gece camı") --------------------
const share = render.popup({ ...base, items: [ekim], initialView: "share" });
hasNot(share, /class="bcel /, "the popup steps aside for the story window");
const story = render.story({ item: ekim, me: base.me });
has(story, /class="sts-win"/, "story window (frost.css surface)");
has(story, /Rozetini paylaş/);
has(story, /descall\.com\/r\/deniz/, "public profile link");
has(story, /Instagram Hikâyesi/);
has(story, /TikTok/);
has(story, /Kaydet/);
has(story, /Sohbete gönder/, "chat card stays");
has(story, /Kartta yalnızca adın, fotoğrafın ve davet bağlantın var/);
hasNot(story, /@|e-?posta|email/i, "no personal details beyond the profile link");
const storyPhone = render.story({ item: ekim, me: base.me, phone: true });
has(storyPhone, /class="sts-win is-phone"/, "bottom sheet on phones");
has(storyPhone, /Rozeti paylaş/);

// ---- still mode (reduced motion / effects off) -------------------------------------------------------
const still = render.popup({ ...base, items: [ekim], reducedMotion: true });
has(still, /class="bcel is-still/);
has(still, /class="bcel-card"/, "card at rest (no flip animation)");
hasNot(still, /class="bcel-spk"/, "no sparkles");
const off = render.popup({ ...base, items: [ekim], prefs: { celebrate: true, effects: false, sound: false, desktop: true } });
has(off, /is-still/, "effects switch = still view");

// ---- every live locale has its copy ------------------------------------------------------------------
for (const lang of ["en", "de", "es", "fr", "pt-BR", "ru"]) {
  const html = render.popup({ ...base, items: [ekim] }, lang);
  hasNot(html, /bcel\./, `${lang}: no raw keys`);
  hasNot(html, /Rozet kazandın|Hemen tak/, `${lang}: translated`);
  hasNot(html, EMOJI, `${lang}: no emoji`);
}
const en = render.popup({ ...base, items: [ekim] }, "en");
has(en, /1,284/, "English grouping");

// ---- chat badge card --------------------------------------------------------------------------------
await store.loadUserBadges(FRIEND);
const card = render.chat({ text: ":ds-badge-ekim29-12:", authorId: FRIEND, fallback: "PLAIN" });
has(card, /data-testid="badge-share-card"/, "owner holds the badge: card");
has(card, /Yeni rozet:/);
has(card, /#012/);
const fake = render.chat({ text: ":ds-badge-ekim29-99:", authorId: FRIEND, fallback: "PLAIN" });
has(fake, /^PLAIN$/, "wrong serial: plain text");
const notOwner = render.chat({ text: ":ds-badge-gece-3:", authorId: FRIEND, fallback: "PLAIN" });
has(notOwner, /^PLAIN$/, "not owned: plain text");

// ---- Settings switches -----------------------------------------------------------------------------
const settings = render.settings({ me: { id: ME, username: "deniz" } });
has(settings, /data-testid="badge-celebration-prefs"/);
has(settings, /Rozet kutlaması/);
has(settings, /Kutlama efektleri/);
has(settings, /Masaüstü bildirimi/);
assert.ok((settings.match(/role="switch"/g) || []).length >= 4, "four switches");

// ---- sources ---------------------------------------------------------------------------------------
{
  const host = readFileSync(join(here, "SpecialBadgeHost.jsx"), "utf8");
  assert.match(host, /celebrationItem\(/, "host uses the single switch");
  assert.match(host, /showBadgeToast\(/, "promo / admin grants keep the toast");
  const popup = readFileSync(join(here, "BadgeCelebration.jsx"), "utf8");
  assert.match(popup, /OverlayPortal/, "renders through the portal");
}

console.log("badgeCelebration render selftest ok");
