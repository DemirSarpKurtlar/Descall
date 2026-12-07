// Yönetici Paneli › Yardım Merkezi: pure rules (helpCenterModel.js), parity with the backend
// rules, the menu / permission wiring and the strings. Run: node src/components/admin/helpCenter/helpCenter.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as m from "./helpCenterModel.js";
import { ADMIN_NAV_GROUPS } from "../adminNav.js";

const here = dirname(fileURLToPath(import.meta.url));
const front = join(here, "..", "..", "..", "..");
const require = createRequire(import.meta.url);
const model = require(join(front, "backend/lib/helpCenter/model.js"));
const status = require(join(front, "backend/lib/helpCenter/status.js"));
const perms = require(join(front, "backend/lib/adminPermissions.js"));

// Same rules as the server.
assert.deepEqual([...m.CATEGORIES], [...model.CATEGORIES]);
assert.deepEqual([...m.TOPICS], [...model.TOPICS]);
assert.deepEqual([...m.STATUSES], [...model.STATUSES]);
assert.deepEqual([...m.LOCALES].sort(), [...model.LOCALES].sort());
assert.equal(m.SOURCE_LOCALE, model.SOURCE_LOCALE);
assert.deepEqual([...m.LEVELS], [...status.LEVELS]);
assert.deepEqual([...m.SERVICES], [...status.SERVICES]);
for (const k of ["slugMin", "slugMax", "titleMin", "titleMax", "summaryMax", "keywordsMax", "keywordMax"]) assert.equal(m.LIMITS[k], model.LIMITS[k], k);
assert.equal(m.LIMITS.bodyMax, model.LIMITS.bodyMax);
assert.equal(String(m.SLUG_RE), String(model.SLUG_RE));

// Turkish-insensitive search and slugs.
assert.equal(m.fold("ŞİFRE IŞIK"), "sifre isik");
assert.equal(m.slugify("Şifremi unuttum, ne yapmalıyım?"), "sifremi-unuttum-ne-yapmaliyim");
assert.ok(m.SLUG_RE.test(m.slugify("Ekran paylaşımında ses yok")));

const list = [
  { id: "1", slug: "forgot-password", title: "Şifremi unuttum", category: "account", status: "published", sort: 10, locales: Object.fromEntries(m.LOCALES.map((l) => [l, { present: true, stale: false }])) },
  { id: "2", slug: "mic", title: "Mikrofon", category: "calls", status: "draft", sort: 5, locales: { tr: { present: true }, en: { present: true, stale: true } } },
];
assert.deepEqual(m.filterArticles(list, { q: "sifre" }).map((a) => a.id), ["1"]);
assert.deepEqual(m.filterArticles(list, { filter: "draft" }).map((a) => a.id), ["2"]);
assert.deepEqual(m.filterArticles(list, { filter: "stale" }).map((a) => a.id), ["2"]);
assert.deepEqual(m.filterArticles(list, { category: "calls" }).map((a) => a.id), ["2"]);
assert.deepEqual(m.filterArticles(list).map((a) => a.id), ["1", "2"], "category order");
const gaps = m.localeGaps(list[1]);
assert.deepEqual(gaps.stale, ["en"]);
assert.ok(gaps.missing.includes("de") && !gaps.missing.includes("tr"));
assert.equal(m.helpfulShare(3, 1), 75);
assert.equal(m.helpfulShare(0, 0), null);

// Forms.
assert.deepEqual(m.parseKeywords("ses,  ses , mikrofon,,"), ["ses", "mikrofon"]);
assert.equal(m.textBody({ title: "ab", body: "" }).body, null);
const ok = m.newArticleBody({ title: "Mikrofon çalışmıyor", slug: "mic-not-working", category: "calls", status: "published", summary: "", body: "Metin", keywords: "mic" });
assert.ok(ok.body);
assert.equal(model.validateArticle(ok.body).error, undefined, "server accepts the meta");
assert.equal(model.validateTranslation(ok.body).error, undefined, "server accepts the text");
assert.equal(m.newArticleBody({ title: "Bir başlık", slug: "Bad Slug", category: "calls", body: "x" }).errors.slug, "hlpa.err.slug");
assert.ok(m.sameText({ title: "a", summary: "", body: "b", keywords: ["x", "y"] }, { title: "a", summary: "", body: "b", keywords: "x, y" }));

const inc = m.incidentBody({ level: "major", services: ["voice", "voice", "nope"], started: "2026-12-01T10:00", resolved: "", title: { tr: "Ses sorunu" }, body: {} });
assert.ok(inc.body);
assert.deepEqual(inc.body.services, ["voice"]);
assert.equal(inc.body.resolved_at, null);
assert.equal(m.incidentBody({ level: "major", services: ["voice"], started: "2026-12-01T10:00", resolved: "2026-12-01T09:00", title: { en: "x" } }).errors.resolved, "hlpa.err.resolvedBefore");
assert.equal(m.incidentBody({ level: "x", services: [], started: "", title: {} }).body, null);
const back = m.incidentFormOf({ level: "maint", services: ["web"], started_at: "2026-12-01T10:00:00.000Z", resolved_at: null, title: { en: "E" } });
assert.equal(back.level, "maint");
assert.equal(m.incidentTitle({ title: { en: "E", tr: "T" } }, "de"), "E");
assert.equal(m.articleUrl("pt-BR", "x"), "https://support.descall.com/pt-br/articles/x");

// Menu + permission wiring.
assert.ok(ADMIN_NAV_GROUPS.some(([, ids]) => ids.includes("helpCenter")), "menu lists helpCenter");
assert.ok(perms.GRANTABLE_SECTIONS.includes("helpCenter"));
assert.ok(perms.SENSITIVE_SECTIONS.includes("helpCenter"), "only the owner grants it");
assert.equal(perms.sectionForPath("/help-center/articles"), "helpCenter");
const panel = readFileSync(join(front, "src/components/admin/AdminPanel.jsx"), "utf8");
assert.match(panel, /id: "helpCenter", label: "hlpa\.nav"/);
assert.match(panel, /tab === "helpCenter" && <HelpCenterTab \/>/);

// Strings: every hlpa.* key the tab reads exists in all 7 catalogs.
const tab = readFileSync(join(here, "HelpCenterTab.jsx"), "utf8") + readFileSync(join(here, "helpCenterModel.js"), "utf8");
const keys = new Set([...tab.matchAll(/"(hlpa\.[\w.]+)"/g)].map((x) => x[1]));
for (const fam of [["cat", m.TOPICS], ["status", m.STATUSES], ["filter", m.LIST_FILTERS], ["lstate", ["ok", "stale", "missing"]], ["level", m.LEVELS], ["svc", m.SERVICES], ["tab", ["articles", "incidents", "stats"]], ["rstatus", ["new", "in_progress", "resolved", "closed"]]]) {
  for (const id of fam[1]) keys.add(`hlpa.${fam[0]}.${id}`);
}
const get = (obj, path) => path.split(".").reduce((o, k) => (o == null ? o : o[k]), obj);
for (const [loc, name] of [["en", "EN"], ["tr", "TR"], ["de", "DE"], ["es", "ES"], ["fr", "FR"], ["pt-BR", "PT_BR"], ["ru", "RU"]]) {
  const cat = (await import(`../../../i18n/locales/hlpa.${loc}.js`))[`HLPA_${name}`];
  for (const k of keys) assert.equal(typeof get({ hlpa: cat }, k), "string", `${loc} ${k}`);
  assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(JSON.stringify(cat)), `${loc} no emoji`);
}

console.log(`helpCenter.selftest: ok (${keys.size} keys)`);
