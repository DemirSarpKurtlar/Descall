// node src/lib/birthdays/model.selftest.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  cardAnchor,
  cardOf,
  celebratedLine,
  dateIn,
  dayKey,
  dayMonthLabel,
  groupIncoming,
  insertAfterIndex,
  isBirthdayCard,
  msUntilNextDay,
  nameVars,
  rowLine,
  sectionRows,
  seeded,
  shouldGreet,
} from "./model.js";

const here = path.dirname(fileURLToPath(import.meta.url));
let passed = 0;
const check = (name, fn) => {
  fn();
  passed += 1;
};

const mem = () => {
  const m = new Map();
  return { get: (k) => (m.has(k) ? m.get(k) : null), set: (k, v) => m.set(k, String(v)), m };
};

check("Istanbul day boundary", () => {
  // 20:59 UTC = 23:59 Istanbul, 21:00 UTC = next day.
  assert.equal(dayKey(Date.parse("2026-12-18T20:59:00Z")), "2026-12-18");
  assert.equal(dayKey(Date.parse("2026-12-18T21:00:00Z")), "2026-12-19");
  const ms = msUntilNextDay(Date.parse("2026-12-18T20:00:00Z"));
  assert.ok(ms > 3600000 && ms < 3600000 + 5000);
});

check("29 February on 28 February outside leap years", () => {
  assert.equal(dateIn({ month: 2, day: 29 }, 2027).toISOString().slice(0, 10), "2027-02-28");
  assert.equal(dateIn({ month: 2, day: 29 }, 2028).toISOString().slice(0, 10), "2028-02-29");
});

check("day + month label never shows a year", () => {
  const fmt = (d, loc, opts) => new Intl.DateTimeFormat(loc, opts).format(d);
  assert.equal(dayMonthLabel({ month: 12, day: 19, date: "2026-12-19" }, "tr", fmt), "19 Aralık");
  assert.equal(dayMonthLabel({ month: 12, day: 19 }, "en", fmt), "December 19");
  assert.ok(!/\d{4}/.test(dayMonthLabel({ month: 3, day: 14, year: 1999 }, "de", fmt)));
  assert.equal(dayMonthLabel(null, "tr", fmt), "");
});

check("row lines", () => {
  assert.deepEqual(rowLine({ today: true }, { celebrated: 6 }), ["bday.row.today", { n: 6 }]);
  assert.deepEqual(rowLine({ today: true }), ["bday.row.todayFirst", {}]);
  assert.deepEqual(rowLine({ daysUntil: 1 }, { date: "20 Aralık" }), ["bday.row.tomorrow", { date: "20 Aralık" }]);
  assert.deepEqual(rowLine({ daysUntil: 3 }, { date: "22 Aralık" }), ["bday.row.inDays", { n: 3, date: "22 Aralık" }]);
  assert.deepEqual(rowLine({ daysUntil: 15 }, { date: "3 Ocak" }), [null, { date: "3 Ocak" }]);
});

check("who celebrated", () => {
  assert.deepEqual(celebratedLine([], 0), ["bday.card.none", {}]);
  assert.deepEqual(celebratedLine([], 6), ["bday.card.count", { n: 6 }]);
  assert.deepEqual(celebratedLine(["Mert"], 1), ["bday.card.one", { a: "Mert" }]);
  assert.deepEqual(celebratedLine(["Mert"], 3), ["bday.card.oneMore", { a: "Mert", n: 2 }]);
  assert.deepEqual(celebratedLine(["Mert", "Zeynep"], 2), ["bday.card.two", { a: "Mert", b: "Zeynep" }]);
  assert.deepEqual(celebratedLine(["Mert", "Zeynep"], 6), ["bday.card.more", { a: "Mert", b: "Zeynep", n: 4 }]);
  // A named list never yields a smaller count than the names.
  assert.deepEqual(celebratedLine(["Mert", "Zeynep", "Can"], 0), ["bday.card.more", { a: "Mert", b: "Zeynep", n: 1 }]);
});

check("section rows: 3 unless expanded", () => {
  const f = (i) => ({ user: { id: String(i) }, birthday: { daysUntil: i } });
  const list = [f(0), f(1), f(2), f(3), { user: null }];
  assert.equal(sectionRows(list).length, 3);
  assert.equal(sectionRows(list, { expanded: true }).length, 4);
  assert.deepEqual(sectionRows(null), []);
});

check("sent card parsing", () => {
  const msg = { mediaType: "birthday_card", replyTo: JSON.stringify({ birthday: { ownerId: 7, day: "2026-12-19", name: "Ayşe" } }) };
  assert.ok(isBirthdayCard(msg));
  assert.ok(isBirthdayCard({ media_type: "birthday_card" }));
  assert.ok(!isBirthdayCard({ mediaType: "poke" }));
  assert.deepEqual(cardOf(msg), { ownerId: "7", day: "2026-12-19", name: "Ayşe" });
  assert.equal(cardOf({ replyTo: "{bad" }), null);
  assert.equal(cardOf({ replyTo: { forwarded: true } }), null);
});

check("card anchor: once per chat per day", () => {
  const s = mem();
  const a = cardAnchor("p1", "2026-12-19", 1000, s);
  assert.equal(a, 1000);
  assert.equal(cardAnchor("p1", "2026-12-19", 5000, s), 1000);
  assert.equal(cardAnchor("p1", "2026-12-20", 9000, s), 9000);
  assert.equal(cardAnchor("p2", "2026-12-20", 9500, s), 9500);
  assert.equal(insertAfterIndex([100, 900, 1000, 1200], 1000), 2);
  assert.equal(insertAfterIndex([1200], 1000), -1);
  assert.equal(insertAfterIndex([], 1000), -1);
});

check("owner greeting once per day per account", () => {
  const s = mem();
  assert.equal(shouldGreet("me", "2026-12-19", s), true);
  assert.equal(shouldGreet("me", "2026-12-19", s), false);
  assert.equal(shouldGreet("other", "2026-12-19", s), true);
  assert.equal(shouldGreet("me", "2026-12-20", s), true);
});

check("incoming grouping", () => {
  const u = (id) => ({ id, displayName: id });
  const rows = groupIncoming([
    { kind: "gift", from: u("m"), id: "1" },
    { kind: "message", from: u("s") },
    { kind: "card", from: u("z"), id: "2" },
    { kind: "message", from: u("k") },
    { kind: "message", from: u("s") },
    { kind: "card" },
  ]);
  assert.deepEqual(rows.map((r) => r.kind), ["gift", "card", "messages"]);
  assert.deepEqual(rows[2].people.map((p) => p.id), ["s", "k"]);
});

check("seeded confetti is stable", () => {
  const a = seeded(7);
  const b = seeded(7);
  for (let i = 0; i < 20; i += 1) assert.equal(a(), b());
});

check("Turkish case forms", () => {
  assert.deepEqual(nameVars("Ayşe", "tr"), { name: "Ayşe", nameGen: "Ayşe'nin", nameDat: "Ayşe'ye" });
  assert.deepEqual(nameVars("Ayşe", "en"), { name: "Ayşe", nameGen: "Ayşe", nameDat: "Ayşe" });
});

check("every bday.* key used in the components exists in every locale", () => {
  const comp = path.join(here, "../../components/birthdays");
  const extra = [path.join(here, "../listPreview.js"), path.join(here, "../../components/settings/v4/PrivacyTab.jsx")];
  const files = [...fs.readdirSync(comp).map((f) => path.join(comp, f)), ...extra];
  const used = new Set();
  for (const f of files) {
    const src = fs.readFileSync(f, "utf8");
    for (const m of src.matchAll(/["'`](bday\.[a-zA-Z0-9_.]+)["'`]/g)) used.add(m[1]);
  }
  for (const k of Object.values({ a: "bday.cat.banner", b: "bday.cat.avatar_effect", c: "bday.cat.profile_color" })) used.add(k);
  const locales = ["tr", "en", "de", "es", "fr", "pt-BR", "ru"];
  for (const loc of locales) {
    const src = fs.readFileSync(path.join(here, `../../i18n/locales/bday.${loc}.js`), "utf8");
    const json = src.slice(src.indexOf("{"), src.lastIndexOf("}") + 1);
    const tree = JSON.parse(json);
    for (const key of used) {
      const val = key.split(".").slice(1).reduce((o, p) => (o && typeof o === "object" ? o[p] : undefined), tree);
      assert.equal(typeof val, "string", `${loc}: missing ${key}`);
    }
  }
});

check("no emoji in birthday components or copy", () => {
  const re = /\p{Extended_Pictographic}/u;
  const comp = path.join(here, "../../components/birthdays");
  for (const f of fs.readdirSync(comp)) assert.ok(!re.test(fs.readFileSync(path.join(comp, f), "utf8")), f);
  for (const loc of ["tr", "en", "de", "es", "fr", "pt-BR", "ru"]) {
    assert.ok(!re.test(fs.readFileSync(path.join(here, `../../i18n/locales/bday.${loc}.js`), "utf8")), loc);
  }
});

console.log(`birthdays model selftest: ${passed} passed`);
