// node src/components/admin/fun/funModel.selftest.mjs
// Eğlence Köşesi pure helpers + its own menu page (owner 18 Dec 2026: Genel Bakış unchanged) +
// the Genel Bakış cache rules (24 h expiry, sign-out key) + i18n parity of "afun" in 7 locales.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  celebrationLevel,
  confettiDecision,
  confettiPieces,
  heatColor,
  hourLabel,
  itemName,
  remainingMs,
  splitDuration,
  splitRich,
  thermoScale,
  weekdayNames,
} from "./funModel.js";
import { OVERVIEW_CACHE_KEY, OVERVIEW_CACHE_MAX_AGE_MS, readOverviewCache, writeOverviewCache } from "../adminOverviewCache.js";
import { ADMIN_FUN_I18N } from "../../../i18n/locales/adminFun.i18n.js";
import { FUN_SEEN_KEY } from "./funModel.js";
import { ADMIN_NAV_GROUPS, groupAdminTabs, initialTabFromQuery, menuSections, sectionOfTab } from "../adminNav.js";

const here = path.dirname(fileURLToPath(import.meta.url));

// ---- thermometer geometry: the record is the top, the goal below it
const thermo = {
  today: 31,
  goal: 50,
  milestones: [{ n: 10, at: "x" }, { n: 25, at: "y" }, { n: 50, goal: true, at: null }],
  record: { count: 65, day: "2026-11-17" },
};
const sc = thermoScale(thermo);
assert.equal(sc.max, 65);
assert.ok(Math.abs(sc.fill - 31 / 65) < 1e-9);
assert.equal(sc.recordAt, 1);
assert.deepEqual(sc.marks.map((m) => m.goal), [false, false, true]);
assert.equal(thermoScale({ today: 80, goal: 50, milestones: [], record: { count: 65 } }).fill, 1, "over the record fills the tube");
assert.equal(thermoScale(null).fill, 0);

// ---- heat colours
assert.match(heatColor(0, 10), /0\.06/);
assert.equal(heatColor(9, 10), "#ff8a3d");
assert.match(heatColor(6, 10), /^rgba\(124, 92, 255/);
assert.match(heatColor(2, 10), /^rgba\(var\(--adm-brand\)/);
assert.equal(hourLabel(5), "05:00");
const tr = weekdayNames("tr");
assert.equal(tr.length, 7);
assert.equal(tr[0], "Pzt", "Monday first, Turkish short");
assert.equal(weekdayNames("en")[6], "Sun");

// ---- streak countdown
assert.equal(remainingMs(3600000, 1000, 61000), 3540000);
assert.equal(remainingMs(1000, 1, 5000), 0);
assert.equal(remainingMs(1000, 0, 5000), 1000, "unknown fetch time: as sent");
assert.equal(remainingMs(null, 0), null);
assert.deepEqual(splitDuration(2 * 3600000 + 46 * 60000 + 59000), { h: 2, m: 46 });

// ---- confetti: once per milestone per day
assert.equal(celebrationLevel(thermo), 25);
assert.equal(celebrationLevel({ ...thermo, record: { count: 70, today: true }, goal: 50 }), 100050);
let d = confettiDecision(thermo, "", "2026-12-18");
assert.deepEqual([d.fire, d.store], [true, "2026-12-18:25"]);
d = confettiDecision(thermo, "2026-12-18:25", "2026-12-18");
assert.equal(d.fire, false, "same milestone again: no burst");
d = confettiDecision(thermo, "2026-12-17:100050", "2026-12-18");
assert.equal(d.fire, true, "a new day starts over");
assert.equal(confettiDecision({ milestones: [{ n: 10, at: null }] }, "", "2026-12-18").fire, false);
assert.equal(confettiPieces().length, 22);
assert.deepEqual(confettiPieces(), confettiPieces(), "deterministic");

// ---- rich text + item names
assert.deepEqual(splitRich("Bu hızla gün sonunda §n§.", ["n"]), [{ text: "Bu hızla gün sonunda " }, { key: "n" }, { text: "." }]);
assert.deepEqual(splitRich("x §z§", ["n"]), [{ text: "x " }, { text: "§z§" }]);
assert.equal(itemName({ name: "Jellyfish", names: { tr: "Denizanası", en: "Jellyfish" } }, "tr"), "Denizanası");
assert.equal(itemName({ name: "Jellyfish", names: { en: "Jellyfish" } }, "pt-BR"), "Jellyfish");
assert.equal(itemName(null, "tr"), "");

// ---- Genel Bakış cache: expires after 24 h, wrong dates dropped
function mem() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}
const s = mem();
const NOW = Date.parse("2026-12-18T18:00:00Z");
writeOverviewCache({ live: { connected: 3 } }, { now: NOW - 3600000, storage: s });
assert.equal(readOverviewCache({ now: NOW, storage: s }).data.live.connected, 3);
assert.equal(readOverviewCache({ now: NOW + OVERVIEW_CACHE_MAX_AGE_MS, storage: s }), null, "older than 24 h: dropped");
assert.equal(s.m.has(OVERVIEW_CACHE_KEY), false, "and removed from the device");
s.setItem(OVERVIEW_CACHE_KEY, JSON.stringify({ data: { live: {} } }));
assert.equal(readOverviewCache({ now: NOW, storage: s }), null, "no date: dropped");
s.setItem(OVERVIEW_CACHE_KEY, JSON.stringify({ at: new Date(NOW + 3600000).toISOString(), data: { live: {} } }));
assert.equal(readOverviewCache({ now: NOW, storage: s }), null, "future date: dropped");

// sign-out removes the same key (lib/storage.js clearUser)
const storageSrc = fs.readFileSync(path.join(here, "../../../lib/storage.js"), "utf8");
assert.match(storageSrc, /ADMIN_PRIVATE_CACHE_KEYS = Object\.freeze\(\["descall:admin-overview"\]\)/);
assert.match(storageSrc, /for \(const key of ADMIN_PRIVATE_CACHE_KEYS\)/);
assert.equal(OVERVIEW_CACHE_KEY, "descall:admin-overview");
const overviewSrc = fs.readFileSync(path.join(here, "../AdminOverview.jsx"), "utf8");
assert.doesNotMatch(overviewSrc, /localStorage\.setItem\(OVERVIEW_CACHE_KEY/, "the overview writes only through adminOverviewCache.js");

// ---- i18n: same keys in all seven locales, tokens kept
function flat(o, p = "") {
  return Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? flat(v, `${p}${k}.`) : [[`${p}${k}`, v]]));
}
const base = flat(ADMIN_FUN_I18N.tr);
const baseKeys = base.map(([k]) => k).sort();
assert.deepEqual(Object.keys(ADMIN_FUN_I18N).sort(), ["de", "en", "es", "fr", "pt-BR", "ru", "tr"]);
for (const [loc, cat] of Object.entries(ADMIN_FUN_I18N)) {
  const f = flat(cat);
  assert.deepEqual(f.map(([k]) => k).sort(), baseKeys, `${loc}: same keys`);
  const map = Object.fromEntries(f);
  for (const [k, v] of base) {
    const want = (String(v).match(/§\w+§/g) || []).sort().join(",");
    const got = (String(map[k]).match(/§\w+§/g) || []).sort().join(",");
    assert.equal(got, want, `${loc} ${k}: rich tokens`);
    assert.ok(String(map[k]).trim(), `${loc} ${k}: not empty`);
  }
}
for (const loc of ["tr", "en", "de", "es", "fr", "pt-BR", "ru"]) {
  const src = fs.readFileSync(path.join(here, `../../../i18n/locales/${loc}.js`), "utf8");
  assert.match(src, /afun"?: ADMIN_FUN_I18N/, `${loc}.js registers afun`);
}

// ---- its own admin page: menu entry, same gate as Genel Bakış, deep link, "Bölüm ara"
const panelSrc = fs.readFileSync(path.join(here, "../AdminPanel.jsx"), "utf8");
const tabsBlock = panelSrc.match(/const TABS = \[([\s\S]*?)\n\];/)[1];
const tabIds = [...tabsBlock.matchAll(/id: "([^"]+)"/g)].map((m) => m[1]);
assert.deepEqual(tabIds.slice(0, 3), ["overview", "maintenance", "fun"], "Eğlence Köşesi follows Genel Bakış and Bakım");
assert.match(tabsBlock, /\{ id: "fun", label: "afun\.nav", icon: Confetti, newLabel: "afun\.isNew" \}/);
assert.deepEqual(ADMIN_NAV_GROUPS[0][1].slice(0, 3), ["overview", "maintenance", "fun"], "menu group order");
assert.equal(sectionOfTab("fun"), "overview", "same permission as Genel Bakış, no new section");
assert.equal(menuSections().includes("fun"), false, "Yöneticiler shows no separate grant for it");
assert.equal(initialTabFromQuery("?tab=fun"), "fun", "deep link /admin/panel?tab=fun");
assert.match(panelSrc, /\{tab === "fun" && \(\s*<Suspense fallback=\{null\}>\s*<AdminFunCorner \/>/, "the page renders");
assert.match(panelSrc, /localStorage\.setItem\(FUN_SEEN_KEY, "1"\)/, "Yeni goes once opened");
assert.match(panelSrc, /tabs=\{menuTabs\}/, "the shell gets the menu with the Yeni state");
assert.equal(FUN_SEEN_KEY, "descall:afun-seen");
const tNav = (k) => (k === "afun.nav" ? ADMIN_FUN_I18N.tr.nav : k === "admin.overview" ? "Genel Bakış" : k);
const found = groupAdminTabs([{ id: "overview", label: "admin.overview" }, { id: "fun", label: "afun.nav" }], tNav, "eglence");
assert.deepEqual(found.flatMap((g) => g.items.map((x) => x.id)), ["fun"], "Bölüm ara finds it without Turkish letters");
assert.deepEqual(groupAdminTabs([{ id: "fun", label: "afun.nav" }], tNav, "köşe").flatMap((g) => g.items.map((x) => x.id)), ["fun"]);
// Genel Bakış is back to its 4.7.0 look: no tab bar, no fun component inside it.
assert.doesNotMatch(overviewSrc, /aov-tabs|AdminFunCorner|afun\./, "Genel Bakış has no Eğlence Köşesi tab");
const funCss = fs.readFileSync(path.join(here, "../../../styles/admin-fun.css"), "utf8");
assert.doesNotMatch(funCss.replace(/\/\*[\s\S]*?\*\//g, ""), /\.aov/, "fun styles never restyle Genel Bakış");
const cornerSrc = fs.readFileSync(path.join(here, "AdminFunCorner.jsx"), "utf8");
assert.match(cornerSrc, /<h1>\{t\("afun\.nav"\)\}<\/h1>/, "the page has its own title");

console.log("funModel.selftest ok");
