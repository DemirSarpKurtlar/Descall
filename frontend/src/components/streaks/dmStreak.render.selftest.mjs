// DM serisi + Dürt chat surfaces (owner pick: draft B + C merge): header chip, risk strip,
// "Bugünün kartı", the streak card, the restore screen, the milestone celebration, the poke card
// (incoming / outgoing) and the ChatPanel glue (friends only, Dürt only on day 0). Bundled with
// esbuild, rendered with react-dom/server (createPortal stubbed); no network, no emoji.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "../..");
const out = mkdtempSync(join(tmpdir(), "dms-"));
const imp = (p) => JSON.stringify(join(here, p));
const entry = `
import ReactDOM from "react-dom";
ReactDOM.createPortal = (children) => children;
import { renderToString } from "react-dom/server";
import { createElement as h, Fragment } from "react";
import { LocaleProvider } from ${JSON.stringify(join(src, "context/LocaleContext.jsx"))};
import { loadI18nCatalogs } from ${JSON.stringify(join(src, "i18n/index.js"))};
import * as store from ${JSON.stringify(join(src, "lib/dmStreakStore.js"))};
import StreakHeaderChip from ${imp("StreakHeaderChip.jsx")};
import StreakRiskStrip from ${imp("StreakRiskStrip.jsx")};
import TodayCard from ${imp("TodayCard.jsx")};
import StreakCardPanel from ${imp("StreakCardPanel.jsx")};
import StreakRestoreSheet from ${imp("StreakRestoreSheet.jsx")};
import StreakCelebration from ${imp("StreakCelebration.jsx")};
import StreakSheet from ${imp("StreakSheet.jsx")};
import PokeBubble from ${imp("PokeBubble.jsx")};
import MilestoneCollection from ${imp("MilestoneCollection.jsx")};
import { useDmStreakChat } from ${imp("DmStreakChat.jsx")};
export { store, loadI18nCatalogs };
const wrap = (el, lang) => h(LocaleProvider, { meLanguage: lang || "tr" }, el);
function Glue(props) {
  const s = useDmStreakChat(props);
  return h("div", { "data-active": String(s.active) }, h("header", null, s.chip, s.poke), h("section", null, s.today), h("footer", null, s.risk));
}
const C = { chip: StreakHeaderChip, risk: StreakRiskStrip, today: TodayCard, card: StreakCardPanel, restore: StreakRestoreSheet, cel: StreakCelebration, poke: PokeBubble, coll: MilestoneCollection, glue: Glue };
export const render = Object.fromEntries(Object.entries(C).map(([k, Comp]) => [k, (props, lang) => renderToString(wrap(h(Comp, props), lang))]));
render.sheet = (props, lang) => renderToString(wrap(h(StreakSheet, props, h("p", null, "body")), lang));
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
          export const restoreDmStreak = async () => ({ ok: true, count: 12 });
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

const text = (html) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/\s+/g, " ");
const has = (html, re, msg) => { if (!re.test(text(html)) && !re.test(html)) assert.fail(`${msg || re}: not found in ${text(html).slice(0, 700)}`); };
const hasNot = (html, re, msg) => { if (re.test(html) || re.test(text(html))) assert.fail(`${msg || re}: unexpectedly found`); };
const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}]/u;
const noEmoji = (html, what) => assert.ok(!EMOJI.test(text(html)) && !EMOJI.test(html.match(/aria-label="[^"]*"|title="[^"]*"/g)?.join(" ") || ""), `${what}: emoji in UI text`);
const noKeys = (html, what) => hasNot(html, /\bdms\.[a-z]/, `${what}: raw catalog key`);

const m = await import(pathToFileURL(file).href);
const { render, store } = m;
await m.loadI18nCatalogs?.();
const LANGS = ["en", "de", "es", "fr", "pt-BR", "ru"];
for (const lang of LANGS) await m.loadI18nCatalogs(lang);

const H = 3600000;
const now = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const peer = { id: "p1", username: "elif", displayName: "Elif" };
const me = { id: "me1", username: "deniz", displayName: "Deniz", descoinBalance: 340 };
const sock = { emit() {}, on() {}, off() {} };
const alive = { peerId: "p1", count: 12, best: 20, tier: 2, status: "alive", doneToday: false, meToday: true, peerToday: false, startedOn: "2026-11-22", lastDay: "2026-12-03", nextMilestone: 14, toNext: 2, endsAt: iso(now + 5 * H) };
const risk = { ...alive, status: "risk", atRisk: true, meToday: false, endsAt: iso(now + 2 * H + 20 * 60000 + 30000) };
const broken = { peerId: "p1", count: 0, best: 20, tier: 0, status: "broken", lastDay: "2026-12-02", restore: { count: 12, until: iso(now + 26 * H + 5 * 60000), price: 100, freeLeft: 1 } };
const all = [];
const check = (html, what) => { noEmoji(html, what); noKeys(html, what); all.push(html); return html; };

// ---- header chip (draft C) ---------------------------------------------------------------------
const chip = check(render.chip({ view: { ...alive, count: 10, toNext: 4 }, peerName: "Elif", now }), "chip");
has(chip, /dms-hchip/, "chip class");
has(chip, /10 gün/, "count");
has(chip, /14'e 4 gün/, "to next milestone, Turkish dative");
hasNot(chip, /dms-sticker/, "4 days left: no sticker");
has(chip, /aria-label="Elif ile seri: 10 gün\. Seri kartını aç"/, "chip label");
has(render.chip({ view: alive, peerName: "Elif", now }), /14 güne 2 gün!/, "2 days left: sticker");
assert.equal((chip.match(/<i class="(is-lit|is-today|)"/g) || []).length, 7, "7 segments from 7 to 14");
has(chip, /dms-ring/, "flame in a progress ring");
const sticker = check(render.chip({ view: { ...alive, count: 97, tier: 5, nextMilestone: 100, toNext: 3 }, peerName: "Elif", now }), "sticker");
has(sticker, /dms-sticker/, "sticker in the last 3 days");
has(sticker, /100 güne 3 gün!/, "sticker copy");
has(render.chip({ view: { ...alive, count: 97, tier: 5, nextMilestone: 100, toNext: 3 }, peerName: "Elif", now }, "en"), /3 days to 100!/, "English sticker");
const chipRisk = check(render.chip({ view: risk, peerName: "Elif", now }), "chip risk");
has(chipRisk, /dms-hchip is-risk/, "risk chip");
has(chipRisk, /dms-ring-hg/, "hourglass on the ring");
const chipBroken = check(render.chip({ view: broken, peerName: "Elif", now }), "chip broken");
has(chipBroken, /is-broken/, "broken chip");
has(chipBroken, /Kurtar · 26 sa/, "restore hours");
has(chipBroken, /is-struck/, "struck count");
const chipPhone = check(render.chip({ view: alive, peerName: "Elif", compact: true, now }), "chip phone");
hasNot(chipPhone, /dms-seg/, "phone chip: ring and count only");

// ---- risk strip (draft B) ------------------------------------------------------------------------
const strip = check(render.risk({ view: risk, peerName: "Elif", timeLeft: "2 sa 20 dk", socket: sock, peerId: "p1", minute: 3 }), "risk strip");
has(strip, /Elif ile 12 günlük serin bitmek üzere/, "risk title");
has(strip, /Bugün ikiniz de yazmadınız/, "who still has to write");
has(strip, /2 sa 20 dk kaldı/, "time left");
has(strip, /Elif'i dürt/, "big Dürt button");
has(strip, /dms-risk shake-a/, "nudge restarts with the minute");
has(strip, /dms-hg is-anim|dms-risk-hg/, "hourglass");
assert.equal(render.risk({ view: alive, peerName: "Elif", socket: sock, peerId: "p1" }), "", "no strip before 20:00");
has(check(render.risk({ view: risk, peerName: "Elif", timeLeft: "2 h 20 min", socket: sock, peerId: "p1" }, "en"), "risk en"), /Your 12-day streak with Elif is about to end/, "English risk");
has(check(render.risk({ view: risk, peerName: "Elif", timeLeft: "2 ч 20 мин", socket: sock, peerId: "p1" }, "ru"), "risk ru"), /12 дней/, "Russian plural");

// ---- Bugünün kartı (draft C) -------------------------------------------------------------------
// Fixed clock (13:00 Istanbul, peer wrote at 10:00) so the ruler layout does not depend on when the test runs.
const noonIst = Date.UTC(2026, 11, 4, 10);
const firsts = { me: null, peer: noonIst - 3 * H };
const today = check(render.today({ view: alive, peerName: "Elif", meName: "Deniz", firsts, now: noonIst, timeLeft: "5 sa", socket: sock, peerId: "p1" }), "today");
has(today, /Bugünün kartı/, "title");
has(today, /Sıra sende: bugün yaz/, "my turn");
has(today, /00:00/, "day start");
has(today, /20:00/, "risk zone label");
has(today, /24:00/, "day end");
has(today, /dms-today-zone/, "risk zone");
has(today, /dms-today-mk is-peer/, "peer mark");
has(today, /Bugün için gizle/, "hide for today");
has(today, /Elif · 10:00/, "peer's first write on the ruler");
assert.ok(!/translateX/.test(today), "ruler labels are placed in px, no centring transform");
// Early writes (01:18) used to sit on top of "00:00": the clashing fixed label is left out.
const early = check(render.today({ view: alive, peerName: "Elif", meName: "Deniz", firsts: { me: null, peer: Date.UTC(2026, 11, 3, 22, 18) }, now: noonIst, socket: sock, peerId: "p1" }), "today early");
has(early, /Elif · 01:18/, "early write label");
hasNot(early, />00:00</, "00:00 dropped under an early write");
has(early, />24:00</, "24:00 kept");
const todayPhone = check(render.today({ view: risk, peerName: "Elif", firsts: { me: null, peer: null }, now, timeLeft: "2 sa 20 dk", compact: true, socket: sock, peerId: "p1" }), "today phone");
has(todayPhone, /is-compact/, "one line on phones");
has(todayPhone, /Bugün 2 sa 20 dk kaldı/, "time left");
has(todayPhone, /aria-label="Elif(&#x27;|')i dürt"/, "Dürt while the friend has not written (named for screen readers)");
has(todayPhone, /dms-poke-btn-l">Dürt</, "phone today card: the bare Dürt, a long name squeezed the text");
const stripPhone = check(render.risk({ view: risk, peerName: "Maximiliane", timeLeft: "2 sa 20 dk", socket: sock, peerId: "p1", minute: 3, compact: true }), "risk strip phone");
has(stripPhone, /dms-risk[^"]*is-compact/, "compact strip");
has(stripPhone, /Bugün 2 sa 20 dk kaldı/, "phone strip: the time left is the whole line (draft B)");
hasNot(stripPhone, /00:00'da bitiyor/, "no long desktop line that was cut before the time on phones");
has(stripPhone, /dms-poke-btn-l">Dürt</, "phone strip: bare Dürt");
has(stripPhone, /aria-label="Maximiliane(&#x27;|')yi dürt"/, "accessible name keeps the friend");

// ---- streak card (draft C dashboard) -------------------------------------------------------------
const card = check(render.card({ view: { ...alive, meToday: true, peerToday: true, doneToday: true }, peer, me, firsts: { me: now - 2 * H, peer: now - 3 * H }, freeRestoresLeft: 1, socket: sock, now }), "card");
has(card, /Elif ile seri/, "kicker");
has(card, /12 gün/, "big count");
has(card, /Bugün tamam/, "today done chip");
has(card, /dms-bridge-fl/, "fire bridge lit when both wrote");
has(card, /İkiniz de bugün yazdınız, alev yandı/, "bridge label");
has(card, /Kilometre taşları/, "milestone track");
has(card, /Son 30 gün/, "last 30 days");
assert.equal((card.match(/<i class="is-(none|done|today|todayDone|broken|restore)"/g) || []).length, 30, "30 day cells");
has(card, /En iyi/, "best stat");
has(card, /20 gün/, "best value");
has(card, /Sıradaki ödül/, "next reward stat");
has(card, /\+30/, "14-day reward");
has(card, /Elif'i dürt/, "Dürt in the card");
has(card, /Kilometre taşı koleksiyonu/, "collection toggle");
const cardWait = check(render.card({ view: alive, peer, me, firsts: { me: null, peer: null }, now }), "card waiting");
hasNot(cardWait, /dms-bridge-fl/, "no fire before both wrote");
has(cardWait, /Henüz değil/, "peer still waiting");
const cardBroken = check(render.card({ view: broken, peer, me, now, onRestore() {} }), "card broken");
has(cardBroken, /12 günlük serin söndü/, "broken note");
has(cardBroken, />Kurtar</, "restore button");
hasNot(cardBroken, /Elif'i dürt/, "no Dürt on a broken chain card");
const coll = check(render.card({ view: alive, peer, me, now, initialCollection: true }), "card + collection");
assert.equal((coll.match(/class="dms-tc /g) || []).length, 15, "15 milestone cards");
has(coll, /dms-tc is-next/, "next card");
has(coll, /20 \/ 30/, "next card progress (from the best, 20)");
has(coll, /dms-tc is-open/, "unlocked cards (best 20)");
has(coll, /dms-tc is-locked is-legend/, "1000 is the legend card");
assert.equal((coll.match(/dms-tc-badge/g) || []).length, 3, "medals on 100, 500, 1000");
has(check(render.card({ view: alive, peer, me, now }, "en"), "card en"), /Streak with Elif/, "English card");

// ---- restore screen (draft B) --------------------------------------------------------------------
const rest = check(render.restore({ view: broken, peerName: "Elif", peerId: "p1", freeLeft: 1, balance: 340, now }), "restore");
has(rest, /Alev söndü/, "title");
has(rest, /Elif ile 12 günlük serin 3 Aralık günü koptu\./, "break date");
has(rest, /<b>26<\/b>/, "hours tile");
has(rest, /<b>05<\/b>/, "minutes tile");
has(rest, /Ücretsiz kurtarma/, "free option");
has(rest, /1 hak/, "free restores left");
has(rest, /100 DesCoin/, "coin price");
has(rest, /Bakiye: 340/, "balance");
has(rest, /Seriyi geri yak · 12 gün/, "CTA");
has(rest, /aria-checked="true"[^>]*class="dms-opt is-sel"[\s\S]*Ücretsiz/, "free picked first");
has(rest, /dms-smoke/, "smoking flame");
const restPaid = check(render.restore({ view: broken, peerName: "Elif", peerId: "p1", freeLeft: 0, balance: 40, now }), "restore paid");
has(restPaid, /Bu ayki hakkın bitti/, "no free restore left");
has(restPaid, /class="is-bad"/, "low balance marked");
has(restPaid, /disabled=""[^>]*>[\s\S]*Seriyi geri yak/, "CTA disabled with too few coins");
has(check(render.restore({ view: broken, peerName: "Elif", peerId: "p1", freeLeft: 1, now }, "de"), "restore de"), /Die Flamme ist erloschen/, "German restore");

// ---- milestone celebration (draft B) -----------------------------------------------------------
const cel = check(render.cel({ item: { id: "c1", peerId: "p1", milestone: 100, count: 100, reward: 150, badge: "seri100" }, peerName: "Elif", onEquipBadge() {}, onClose() {} }), "celebration");
has(cel, /dms-conf/, "confetti");
has(cel, /dms-cel-big[^>]*>100</, "giant number");
has(cel, /Elif ile 100 gün!/, "headline");
has(cel, /\+150 DesCoin/, "coins");
has(cel, /İkinize de/, "for both");
has(cel, /100 gün rozeti/, "badge");
has(cel, /Rozeti tak/, "wear the badge");
has(cel, /Sohbete dön/, "back to the chat");
has(cel, /Sıradaki: 200 gün, Gece alevi/, "next milestone");
const cel7 = check(render.cel({ item: { id: "c2", peerId: "p1", milestone: 7, count: 7, reward: 20 }, peerName: "Elif", onClose() {} }), "celebration 7");
hasNot(cel7, /rozeti/, "no badge below 100");
has(cel7, /\+20 DesCoin/, "7-day coins");
for (const lang of LANGS) check(render.cel({ item: { id: "c1", peerId: "p1", milestone: 500, count: 500, reward: 400, badge: "seri500" }, peerName: "Elif", onEquipBadge() {}, onClose() {} }, lang), `celebration ${lang}`);

// ---- sheet shell: portal, scrim, dialog -------------------------------------------------------------
const sheet = check(render.sheet({ onClose() {}, label: "Elif ile seri", className: "is-card" }), "sheet");
has(sheet, /class="modal-backdrop dms-scrim"/, "window scrim (overlay.css list)");
has(sheet, /role="dialog"[^>]*aria-modal="true"|aria-modal="true"[^>]*role="dialog"/, "modal dialog");
has(sheet, /aria-label="Kapat"/, "close button");
has(sheet, /<div class="dms-sheet-body"><p>body<\/p><\/div>/, "content scrolls in its own body, the close button stays put");

// ---- poke card (draft B + C reply) --------------------------------------------------------------
const pokeIn = check(render.poke({ message: { id: "m1", mediaType: "poke", from: peer }, isOwn: false, peer, socket: sock }), "poke in");
has(pokeIn, /Elif seni dürttü/, "incoming title");
has(pokeIn, /DÜRT/, "stamp");
has(pokeIn, /Sen de dürt/, "reply button");
has(pokeIn, /Dürtmek de bugünün serisine sayılır/, "sub line");
const pokeOut = check(render.poke({ message: { id: "m2", mediaType: "poke", from: me }, isOwn: true, peer, socket: sock }), "poke out");
has(pokeOut, /Elif'i dürttün/, "outgoing title");
has(pokeOut, /dms-pokecard is-own/, "own card");
hasNot(pokeOut, /Sen de dürt/, "no reply on my own poke");
has(check(render.poke({ message: { id: "m1", mediaType: "poke", from: peer }, isOwn: false, peer, socket: sock }, "en"), "poke en"), /Elif poked you/, "English incoming");
has(check(render.poke({ message: { id: "m1", mediaType: "poke", from: peer }, isOwn: false, peer, socket: sock }, "en"), "poke en"), /POKE/, "English stamp");

// ---- ChatPanel glue: friends only, day 0 = Dürt only ----------------------------------------------
store.resetDmStreaks?.();
const friends = [peer];
const none = check(render.glue({ peer: { id: "x9", displayName: "Yabancı" }, me, friends, messages: [], socket: sock }), "glue stranger");
has(none, /data-active="false"/, "no streak UI for non-friends");
hasNot(none, /dms-/, "not even Dürt for a stranger");
const zero = check(render.glue({ peer, me, friends, messages: [], socket: sock }), "glue day 0");
has(zero, /dms-poke-icon/, "Dürt for a friend without a streak");
hasNot(zero, /dms-hchip|dms-today|dms-risk/, "nothing else on day 0");
store.setStreakView("p1", alive);
const live = check(render.glue({ peer, me, friends, messages: [], socket: sock }), "glue alive");
has(live, /dms-hchip/, "chip from the store");
has(live, /dms-today/, "today card while today is open");
assert.equal(render.glue({ peer: null, me, friends, messages: [], socket: sock }).includes("dms-"), false, "groups / channels pass no peer");
// Done today = lastDay is today (Istanbul); a view whose lastDay is yesterday is open again (liveView rollover).
store.setStreakView("p1", { ...alive, doneToday: true, meToday: true, peerToday: true, lastDay: new Date(now + 3 * H).toISOString().slice(0, 10) });
hasNot(render.glue({ peer, me, friends, messages: [], socket: sock }), /dms-today/, "no today card once today is done");

// ---- no emoji anywhere, no infinite animation ----------------------------------------------------
for (const [i, html] of all.entries()) noEmoji(html, `render ${i}`);
const css = readFileSync(join(src, "styles/dm-streak-surfaces.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
assert.ok(!/infinite/.test(css), "no infinite animation in dm-streak-surfaces.css");
assert.ok(/prefers-reduced-motion/.test(css), "reduced motion handled");
// Owner report "kart yamuluyo": the poke card stays straight, the stamp sits in the grid and the burst stays inside.
const stampRule = css.match(/\.dms-stamp \{[^}]*\}/)?.[0] || "";
assert.ok(stampRule && !/rotate|position:\s*absolute/.test(stampRule), "poke stamp is upright and in flow");
// Since the frameless media pass (Dec 2026) the card has no bubble around it, so the burst
// opens inside the card's own corner, never past its edge.
{
  const left = Number((css.match(/\.dms-pokecard-burst \{[^}]*left:\s*(\d+)%/) || [])[1]);
  assert.ok(left > 50 && left < 100, "poke burst opens inside the card corner, not past the card edge");
}
assert.ok(!/\.dms-pokecard(?!-burst)[^{]*\{[^}]*(rotate|skew)/.test(css), "no poke card part is tilted (burst rays excepted)");
assert.ok(/html\.a11y-solid/.test(css) && /prefers-reduced-transparency/.test(css), "opaque fallbacks");
for (const f of ["StreakSheet.jsx"]) assert.ok(/OverlayPortal/.test(readFileSync(join(here, f), "utf8")), `${f} renders through the portal`);

console.log("dmStreak.render.selftest ok");
