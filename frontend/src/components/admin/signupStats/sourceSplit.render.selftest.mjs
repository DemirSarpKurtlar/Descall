// Kayıt İstatistikleri › Kaynaklar: model helpers, catalog keys in all 7 locales, and a
// server render of SourceSplitCard in tr and de with a split shaped like prod
// (backend lib/signupDirectSplit.js aggregateSourceSplit). Bundled with esbuild, no network.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import * as model from "./sourceSplitModel.js";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "../../..");
const { DIRECT_SUBS, aggregateSourceSplit } = require("../../../../backend/lib/signupDirectSplit.js");

// --- catalog: every key the card can ask for, in every locale -----------------------------
const LOCALES = [["en", "EN"], ["tr", "TR"], ["de", "DE"], ["es", "ES"], ["fr", "FR"], ["pt-BR", "PT_BR"], ["ru", "RU"]];
const en = (await import("../../../i18n/locales/srcx.en.js")).SRCX_EN;
const leaves = (o, p = "", out = new Map()) => {
  for (const [k, v] of Object.entries(o)) {
    const key = p ? `${p}.${k}` : k;
    if (typeof v === "string") out.set(key, v);
    else leaves(v, key, out);
  }
  return out;
};
const enLeaves = leaves(en);
for (const [id, c] of LOCALES) {
  const cat = (await import(`../../../i18n/locales/srcx.${id}.js`))[`SRCX_${c}`];
  const got = leaves(cat);
  assert.deepEqual([...got.keys()].sort(), [...enLeaves.keys()].sort(), `srcx.${id} has exactly the English keys`);
  for (const [k, v] of got) {
    const ph = (s) => [...new Set([...s.matchAll(/\{(\w+)/g)].map((x) => x[1]))].sort().join(",");
    assert.equal(ph(v), ph(enLeaves.get(k)), `srcx.${id}.${k} placeholders`);
    assert.ok(!/\p{Extended_Pictographic}/u.test(v), `no emoji in srcx.${id}.${k}`);
  }
  for (const [family, subs] of Object.entries(DIRECT_SUBS)) {
    assert.ok(cat.family[family] && cat.familyDesc[family], `${id}: family ${family}`);
    for (const s of subs) if (!s.startsWith("said_")) assert.ok(cat.sub[s], `${id}: sub ${s}`);
  }
}

// --- model ----------------------------------------------------------------------------------
const row = (o) => ({ first_touch_source: "direct", last_touch_source: "direct", ...o });
const rows = [
  ...Array(6).fill(row({ first_touch_landing_page: "/index.html", signup_platform: "electron_windows", signup_os: "windows", heard_about: "ai_assistant" })),
  ...Array(3).fill(row({ first_touch_landing_page: "/", signup_platform: "ios_app", signup_os: "ios" })),
  ...Array(2).fill(row({ first_touch_landing_page: "https://descall.com/tr", joined_via_invite_code: "server:abcd1234" })),
  row({ first_touch_landing_page: "https://descall.com/tr", first_touch_referrer: "https://descall.com/" }),
  row({ first_touch_landing_page: "https://descall.com/" }),
  ...Array(5).fill({ first_touch_source: "google_organic", first_touch_referrer: "https://google.com/", first_touch_landing_page: "https://descall.com/tr" }),
  { first_touch_source: "other", first_touch_referrer: "https://steamcommunity.com/", first_touch_landing_page: "https://descall.com/tr" },
  { first_touch_source: "chatgptcom", first_touch_landing_page: "https://descall.com/tr?utm_source=chatgpt.com" },
];
const split = { first: aggregateSourceSplit(rows), last: aggregateSourceSplit(rows, { touch: "last" }) };
const direct = split.first.sources.find((s) => s.key === "direct");
const fams = model.groupByFamily(direct.subs, direct.count);
assert.deepEqual(fams.map((f) => f.family), ["app", "invite", "landing", "none"], "families by size, no signal last");
assert.equal(fams[0].count, 9);
assert.equal(model.captureGap(split.first), 1);
assert.equal(model.defaultSelection(split.first), "direct:app_windows");
assert.equal(model.resolveSelection(split.first, "src:other").source.hosts[0].key, "steamcommunity.com");
assert.equal(model.resolveSelection(split.first, "direct:nope"), null);
const seg = model.mixSegments(split.first);
assert.ok(Math.abs(seg.reduce((n, s) => n + s.pct, 0) - 100) < 1e-6, "mix adds up to 100 %");
assert.ok(seg.some((s) => s.key === "direct:app"), "direct broken into families in the bar");
assert.equal(model.sourcesCsvPath({ granularity: "day", from: "2026-11-01", to: "2026-11-28" }, "last"), "/admin/signup-stats/sources.csv?granularity=day&touch=last&from=2026-11-01&to=2026-11-28");
const tEcho = (k, v) => (v ? `${k}|${JSON.stringify(v)}` : k);
assert.equal(model.sourceName("newsletter_x", tEcho), 'srcx.src.campaignSlug|{"slug":"newsletter_x"}');
assert.equal(model.subName("said_tiktok", tEcho), 'srcx.said|{"answer":"sgx.heard.option.tiktok"}');

// --- render -----------------------------------------------------------------------------------
const out = mkdtempSync(join(tmpdir(), "ssr-"));
const entry = `
import { renderToString } from "react-dom/server";
import { createElement as h } from "react";
import { LocaleProvider } from ${JSON.stringify(join(src, "context/LocaleContext.jsx"))};
import { loadI18nCatalogs, ensureLocaleLoaded } from ${JSON.stringify(join(src, "i18n/index.js"))};
import SourceSplitCard from ${JSON.stringify(join(here, "SourceSplitCard.jsx"))};
export { loadI18nCatalogs, ensureLocaleLoaded };
export const render = (props, lang) => renderToString(h(LocaleProvider, { meLanguage: lang || "tr" }, h(SourceSplitCard, props)));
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
    name: "stub",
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
await m.ensureLocaleLoaded("de");
rmSync(out, { recursive: true, force: true });
const text = (html) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

const props = { split, cap: "son 30 gün", onCsv() {}, csvBusy: false, narrow: false };
const tr = text(m.render(props, "tr"));
assert.match(tr, /Kaynaklar/);
assert.match(tr, /Doğrudan görünen 13/);
assert.match(tr, /Açıklanan doğrudan %84,6/, "11 of 13 direct sign-ups explained");
assert.match(tr, /Uygulamalar 9/);
assert.match(tr, /Windows uygulaması 6/);
assert.match(tr, /iOS uygulaması \(App Store\) 3/);
assert.match(tr, /Sunucu daveti 2/);
assert.match(tr, /Site içinden, ilk sayfa kaydedilmedi/);
assert.match(tr, /Adresi yazdı ya da yer imi 1/);
assert.match(tr, /1 kayıt, kaynağı kaydedilmemiş başka bir Descall sayfasında başladı\./, "capture gap warning");
assert.match(tr, /Google \(organik\)/);
assert.match(tr, /ChatGPT/);
assert.match(tr, /Diğer web siteleri/);
// Side panel opens on the largest explained bucket.
assert.match(tr, /Öncesinde web ziyareti olmadan uygulamada kayıt oldu/);
assert.match(tr, /Nereden kayıt oldular Windows uygulaması 6/);
assert.match(tr, /Sorulunca ne dediler/);
assert.ok(!/srcx\.|sgx\.|undefined|NaN/.test(tr), "no raw keys or broken numbers in tr");

const de = text(m.render({ ...props, cap: "letzte 30 Tage" }, "de"));
assert.match(de, /Quellen/);
assert.match(de, /Als direkt angezeigt 13/);
assert.match(de, /Windows-App 6/);
assert.match(de, /Servereinladung 2/);
assert.ok(!/srcx\.|sgx\.|undefined|NaN/.test(de), "no raw keys or broken numbers in de");

const empty = text(m.render({ ...props, split: { first: aggregateSourceSplit([]), last: aggregateSourceSplit([]) } }, "tr"));
assert.match(empty, /Bu aralıkta kayıt yok\./);

console.log("sourceSplit.render.selftest.mjs: ok");
