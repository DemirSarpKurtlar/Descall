// node src/lib/yearRecap/model.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as M from "./model.js";
import { YEAR_RECAP_EN as EN } from "../../i18n/locales/dyr.en.js";
import { YEAR_RECAP_TR as TR } from "../../i18n/locales/dyr.tr.js";
import { NAMES as ICON_NAMES } from "../../../scripts/gen-year-icons.mjs";

// Turkish suffixes
assert.equal(M.trAbl("3 Mart"), "3 Mart'tan");
assert.equal(M.trAbl("1 Haziran"), "1 Haziran'dan");
assert.equal(M.trDat("28 Mayıs"), "28 Mayıs'a");
assert.equal(M.trDat("100"), "100'e");
assert.equal(M.trDat("2026"), "2026'ya");
assert.equal(M.trDat("50"), "50'ye");
assert.equal(M.trWas("18 Mayıs"), "18 Mayıs'tı");
assert.equal(M.trWas("3 Ekim"), "3 Ekim'di");
assert.equal(M.trWas("9 Eylül"), "9 Eylül'dü");
assert.equal(M.trWas("1 Temmuz"), "1 Temmuz'du");
assert.equal(M.trPctPoss(41), "%41'i");
assert.equal(M.trPctPoss(30), "%30'u");
assert.equal(M.trPctPoss(40), "%40'ı");
assert.equal(M.trPctPoss(50), "%50'si");
assert.equal(M.trPctIn(3), "ündesin");
assert.equal(M.trPctIn(6), "sındasın");
assert.equal(M.trPctIn(10), "undasın");
assert.equal(M.trPctIn(2), "sindesin");
assert.equal(M.trNumberWord(100), "yüz");
assert.equal(M.trNumberWord(2000), "bin");

assert.deepEqual(M.clockSeq("00:03"), ["23:58", "23:59", "00:00", "00:01", "00:02", "00:03"]);
assert.equal(M.partOfDay(23), "night");
assert.equal(M.partOfDay(19), "evening");
assert.deepEqual(M.normalise([5, 10, 0], 3), [50, 100, 0]);
assert.equal(M.esc(`<b x="1">'&`), "&lt;b x=&quot;1&quot;&gt;'&amp;");

// a translator over the real catalogs (nested dyr + badges names stub)
const fill = (s, v) => String(s).replace(/\{(\w+)(?:,[^{}]*(?:\{[^{}]*\}[^{}]*)*)?\}/g, (m, k) => (v[k] != null ? String(v[k]) : m));
const get = (cat, key) => key.split(".").slice(1).reduce((o, k) => (o ? o[k] : undefined), cat);
const tFor = (cat) => (key, vars = {}) => {
  if (key.startsWith("badges.names.")) return key.slice(13).toUpperCase();
  const v = get(cat, key);
  assert.ok(typeof v === "string", `missing ${key}`);
  return fill(v, vars);
};

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const view = {
  ready: true, available: true, until: "2027-01-31T21:00:00.000Z", year: 2026,
  name: "Ayşe <x>", username: "ayse",
  slides: M.SLIDE_KEYS.slice(),
  recap: {
    activeDays: 200, voice: { minutes: 18432, months: Array(12).fill(1500) }, msg: { total: 24816, months: Array(12).fill(2000), busyDay: "2026-05-18", busyCount: 612 },
    hours: Array.from({ length: 24 }, (_, i) => (i === 23 ? 100 : 10)), week: [52, 48, 55, 61, 100, 86, 58], peakHour: 23, peakDay: 4, nightPct: 41,
    reactions: [{ e: "😂", n: 1204 }, { e: "❤️", n: 812 }, { e: "🔥", n: 530 }], badges: ["ilkarama", "ekim29", "gece", "hergun"], coins: 8640,
    stories: { count: 42, bestViews: 31, bestDay: "2026-10-31" }, ranks: { voicePct: 3 },
  },
  friends: [{ id: U(2), name: "Mert", minutes: 4210, dm: 900, longestMin: 192 }, { id: null, hidden: true, name: null, minutes: 2980, dm: 10, longestMin: 0 }, { id: U(4), name: "Can", minutes: 1645, dm: 300, longestMin: 0 }],
  first: { at: "2026-01-01T00:03", kind: "dm", to: { id: U(2), name: "Mert" } },
  streak: { days: 87, with: { id: U(2), name: "Mert" }, from: "2026-03-03", to: "2026-05-28", next: { at: 100, left: 13 } },
  servers: { joined: 9, tiles: [{ letter: "A", hue: 190 }], top: { name: "Akşam Ekibi", hours: 112 } },
  persona: { key: "night", vars: { pct: 41 }, runnerUp: "talker" },
  seen: false, dismissed: false,
};
const tTr = tFor(TR);
const d = M.buildDeck(view, { t: tTr, locale: "tr" });
assert.equal(d.slides.length, 12);
assert.equal(d.totalMs, 69800);
assert.equal(M.bannerNumbers(d).playMinutes, 2); // "12 kare, 2 dakika" (draft): rounded up
assert.equal(d.name, "Ayşe &lt;x&gt;");
assert.equal(d.L.introHello, "Bu yıl seninle çok güzeldi, Ayşe &lt;x&gt;.");
assert.equal(d.L.firstTitle, "Yılın ilk mesajı Mert'e gitti.");
assert.equal(d.L.firstLine, "2026'ya gireli henüz 3 dakika olmuştu.");
assert.equal(d.L.voiceChip1, "Bu, tam <b>12,8 gün</b> eder. Kesintisiz.");
assert.equal(d.L.voiceChip2, "Descall'da en çok konuşanların <b>%3</b>'ündesin.");
assert.equal(d.L.msgBusy, "En hareketli günün <b>18 Mayıs</b>'tı: tek günde <b>612 mesaj</b>.");
assert.equal(d.L.streakLine, "En uzun serin Mert ile. 3 Mart'tan 28 Mayıs'a kadar tek bir gün bile kaçırmadınız.");
assert.equal(d.L.streakNext, "100'e yalnızca 13 gün kalmıştı.");
assert.equal(d.L.hourLine, "Sinyalin en çok gece 23:00'te güçlüydü. En sevdiğin gün ise cuma.");
assert.equal(d.L.rxLine, "Sohbetlerin bu yıl epey güldü.");
assert.equal(d.L.svTitle, "9 sunucuya katıldın.");
assert.equal(d.L.svTop, "En çok vakit geçirdiğin yer: 112 saat sesli sohbet");
assert.equal(d.L.perName, "Gece Kuşu");
assert.equal(d.L.perLine, "Konuşmalarının %41'i saat 22:00'den sonra. Herkes uyurken sen en iyi sohbetleri yapıyordun.");
assert.equal(d.L.perCard, "Konuşmalarımın %41'i 22:00'den sonra.");
assert.deepEqual(d.L.perChips, ["23:00", "Cuma", "Sohbet Ustası'na yakın"]);
assert.equal(d.friends[0].sub, "87 günlük serin de onunla");
assert.equal(d.friends[1].name, "Bir arkadaşın");
assert.equal(d.friends[1].avatarUrl, null);
assert.equal(d.L.moStories, "hikâye paylaştın · en çok izlenen 31 Ekim");

// English renders without Turkish suffixes
const dEn = M.buildDeck(view, { t: tFor(EN), locale: "en" });
assert.equal(dEn.L.firstTitle, "Your first message of the year went to Mert.");
assert.ok(!/'(e|a|ya|tı|tan)\b/.test(dEn.L.streakLine), dEn.L.streakLine);

// card scene: names toggle, servers off by default, never more than 6 tiles
const sc = M.cardScene(d, { t: tTr, inviteUrl: "https://descall.com/r/ayse" });
assert.equal(sc.kind, "year");
assert.equal(sc.seconds, 6);
assert.equal(sc.tiles.length, 6);
assert.equal(sc.tiles[2].label, "en uzun seri · Mert ile");
assert.equal(sc.invite.label, "descall.com/r/ayse");
assert.ok(!JSON.stringify(sc).includes("Akşam Ekibi"));
const hid = M.cardScene(d, { t: tTr, showNames: false });
assert.ok(!JSON.stringify(hid).includes("Mert"));
assert.equal(hid.tiles[2].label, "en uzun seri");

// skipped numbers: a recap without streak / reactions keeps those slides out
const lean = M.buildDeck({ ...view, slides: ["intro", "voice", "persona", "summary"], streak: null, recap: { ...view.recap, reactions: [] } }, { t: tTr, locale: "tr" });
assert.deepEqual(lean.slides, ["intro", "voice", "persona", "summary"]);
assert.equal(lean.L.streakLine, undefined);
assert.equal(M.cardScene(lean, { t: tTr }).tiles.some((x) => x.kind === "streak" || x.kind === "rx"), false);

// entry points
const now = Date.parse("2026-12-20T00:00:00Z");
assert.deepEqual(M.entryState(view, { now }), { banner: true, ring: true, ringSeen: false, notice: true });
assert.equal(M.entryState({ ...view, dismissed: true }, { now }).banner, false);
assert.equal(M.entryState({ ...view, seen: true }, { now }).notice, false);
assert.equal(M.entryState(view, { now: Date.parse("2027-02-01T00:00:00Z") }).ring, false);
assert.equal(M.entryState({ ready: false }, { now }).ring, false);

// every persona key has its copy and its icon, every icon the player draws is generated
for (const k of Object.keys(M.PERSONA_ICON)) {
  for (const cat of [TR, EN]) for (const f of ["name", "line", "card"]) assert.ok(cat.per[k][f], `${k}.${f}`);
  assert.ok(ICON_NAMES.includes(M.PERSONA_ICON[k]), M.PERSONA_ICON[k]);
}
const engine = readFileSync(new URL("../../components/yearRecap/yearEngine.js", import.meta.url), "utf8");
for (const m of engine.matchAll(/\bic\("([A-Za-z]+)"/g)) assert.ok(ICON_NAMES.includes(m[1]), `icon ${m[1]} not generated`);
// no emoji in UI copy (reaction emoji are user content and never in the catalogs)
for (const cat of [TR, EN]) assert.ok(!/\p{Extended_Pictographic}/u.test(JSON.stringify(cat)));

assert.equal(M.trCompoundDat("Gece Kuşu"), "Gece Kuşu'na");
assert.equal(M.trCompoundDat("Sadık Dost"), "Sadık Dost'a");
assert.equal(M.trCompoundDat("Erkenci"), "Erkenci'ye");
assert.equal(M.trCompoundDat("Kaşif"), "Kaşif'e");
console.log("yearRecap model selftest ok");
