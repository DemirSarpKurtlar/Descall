/**
 * Message translation on the client (draft A "Yerinde çeviri"):
 *   - the on-device detector is the backend's twin (same answers on a corpus)
 *   - which messages get the toolbar button / the menu item / automatic translation
 *   - request bodies carry ids only (DM peer, group, server + channel)
 *   - store: loading -> translated / same / error / limited, "Orijinali göster" toggle,
 *     a translation of an older text reads as stale, concurrent calls run once
 *   - automatic queue: two at a time, nothing while the per-user limit runs
 *   - Turkish case words for the line under the bubble ("Rusçadan", "Türkçeye")
 *   - mtr.* strings: same keys and placeholders in all 7 locales, no emoji
 * Run: node frontend/src/lib/messageTranslate.selftest.mjs
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as D from "./langDetect.js";
import * as M from "./messageTranslate.js";

const require = createRequire(import.meta.url);
const backend = require("../../backend/lib/messageTranslate/langDetect.js");
const here = dirname(fileURLToPath(import.meta.url));

// ---- detector parity
const CORPUS = [
  ["Akşam kim var? Ben 21:00 gibi girerim, siz de gelin.", "tr"],
  ["Kann mir jemand helfen? Seit dem letzten Update erkennt die App mein Mikrofon nicht mehr.", "de"],
  ["That boss fight was insane, we finally cleared it, thanks for carrying", "en"],
  ["¿Alguien sabe a qué hora empieza el torneo del sábado?", "es"],
  ["Привет! Сегодня в 21:00 собираемся в голосовом канале, заходи.", "ru"],
  ["Bonjour, est-ce que quelqu'un sait comment activer le micro dans les paramètres ?", "fr"],
  ["Oi, alguém sabe se o torneio de hoje ainda está de pé? Não consigo entrar.", "pt"],
  ["Selam! Dün akşamki oyun için tekrar teşekkürler, gerçekten çok eğlenceliydi.", "tr"],
  ["Gerne! Ich schicke dir gleich den Link, warte kurz.", "de"],
  ["ok", null],
  ["lol <@u1> https://descall.com/x", null],
  ["", null],
];
for (const [text, want] of CORPUS) {
  assert.equal(D.detectLang(text), want, `client: ${text}`);
  assert.equal(backend.detectLang(text), D.detectLang(text), `parity: ${text}`);
}
assert.equal(D.baseLang("pt-BR"), "pt");
assert.equal(D.baseLang("EN-us"), "en");

// ---- which messages
const ru = { id: "m1", text: "Привет! Сегодня в 21:00 собираемся в голосовом канале, заходи." };
const tr = { id: "m2", text: "Akşam kim var? Ben 21:00 gibi girerim, siz de gelin." };
const on = { enabled: true, readerLocale: "tr", prefs: M.DEFAULT_PREFS };
assert.deepEqual(M.offerButton({ ...on, message: ru, isOwn: false }), { show: true, lang: "ru" });
assert.equal(M.offerButton({ ...on, message: tr, isOwn: false }).show, false, "already Turkish: no button");
assert.equal(M.offerButton({ ...on, message: ru, isOwn: true }).show, false, "own message");
assert.equal(M.offerButton({ ...on, enabled: false, message: ru, isOwn: false }).show, false, "kill switch");
assert.equal(M.offerButton({ ...on, prefs: { ...M.DEFAULT_PREFS, showButton: false }, message: ru, isOwn: false }).show, false);
assert.equal(M.offerButton({ ...on, prefs: { ...M.DEFAULT_PREFS, skip: ["ru"] }, message: ru, isOwn: false }).show, false, "skipped language");
assert.equal(M.offerButton({ ...on, readerLocale: "pt-BR", message: { id: "x", text: "Oi, alguém sabe se o torneio de hoje ainda está de pé? Não consigo entrar." }, isOwn: false }).show, false, "pt == pt-BR");
assert.equal(M.offerButton({ ...on, message: { ...ru, lang: "de" }, isOwn: false }).lang, "de", "server lang wins");
assert.equal(M.offerButton({ ...on, message: { ...ru, lang: null }, isOwn: false }).show, false, "server could not tell");
assert.equal(M.offerMenu({ enabled: true, message: tr, isOwn: false }), true, "menu: every text of someone else");
assert.equal(M.offerMenu({ enabled: true, message: tr, isOwn: true }), false);
assert.equal(M.offerMenu({ enabled: false, message: tr, isOwn: false }), false);
for (const m of [
  { id: "v", text: "__voice__:12" },
  { id: "p", text: "Selamlar herkese nasılsınız", pending: true },
  { id: "s", text: "<sticker:yay:123>" },
  { id: "d", text: ":ds-sticker-wave:" },
  { id: "e", text: "😂😂😂" },
  { id: "j", text: '{"type":"call_summary","duration":3}' },
  { id: "k", text: "Selamlar herkese", mediaType: "poke" },
  { id: "u", text: "<@u1> <#c2> https://x.y" },
  { text: "no id here at all" },
]) assert.equal(M.translatableText(m), "", JSON.stringify(m));
assert.equal(M.translatableText({ id: "a", text: "hi @Ayse <#c1> see this" }), "hi @Ayse <#c1> see this");

assert.equal(M.wantsAuto({ ...on, message: ru, isOwn: false }), false, "auto off by default");
assert.equal(M.wantsAuto({ ...on, prefs: { ...M.DEFAULT_PREFS, auto: true, showButton: false }, message: ru, isOwn: false }), true);
assert.equal(M.wantsAuto({ ...on, prefs: { ...M.DEFAULT_PREFS, auto: true }, message: tr, isOwn: false }), false);

// ---- prefs
assert.deepEqual(M.sanitizePrefs({ showButton: false, auto: "yes", skip: ["EN", "pt-BR", "xx", "en"] }), { showButton: false, auto: false, skip: ["en", "pt"] });
const mem = new Map();
const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
assert.deepEqual(M.readPrefs(storage), { showButton: true, auto: false, skip: [] });
M.writePrefs({ auto: true, skip: ["de"] }, storage);
assert.deepEqual(M.readPrefs(storage), { showButton: true, auto: true, skip: ["de"] });

// ---- request bodies: ids only
assert.deepEqual(M.requestBody({ conversationType: "dm", conversationId: "a::b", myId: "a", messageId: 5 }), { kind: "dm", peerId: "b", messageId: "5" });
assert.deepEqual(M.requestBody({ conversationType: "group", conversationId: "g1", messageId: "m" }), { kind: "group", groupId: "g1", messageId: "m" });
assert.deepEqual(M.requestBody({ conversationType: "server", conversationId: "c1", serverId: "s1", messageId: "m" }), { kind: "server", serverId: "s1", channelId: "c1", messageId: "m" });
assert.equal(M.requestBody({ conversationType: "server", conversationId: "c1", messageId: "m" }), null, "server needs its id");
assert.equal(M.requestBody({ conversationType: "dm", conversationId: "a::a", myId: "a", messageId: "m" }), null);
assert.equal(M.requestBody({ conversationType: "dm", conversationId: "a::b", myId: "a" }), null);

// ---- labels
assert.equal(M.markerCode("ru"), "RU");
assert.equal(M.markerCode("pt-BR"), "PT");
assert.equal(M.trAblativeWord("Rusça"), "Rusçadan");
assert.equal(M.trAblativeWord("Türkçe"), "Türkçeden");
assert.equal(M.trAblativeWord("İngilizce"), "İngilizceden");
assert.equal(M.trAblativeWord("Almanca"), "Almancadan");
assert.equal(M.trDativeWord("Türkçe"), "Türkçeye");
assert.equal(M.trDativeWord("İspanyolca"), "İspanyolcaya");
assert.equal(M.trDativeWord(""), "");

// ---- store + view
M.__resetForTests();
const key = "server:m1:tr";
assert.deepEqual(M.viewOf(null, ru.text), { mode: "idle" });
let calls = 0;
let release;
const fetcher = () => {
  calls += 1;
  return new Promise((r) => { release = r; });
};
let notified = 0;
const off = M.subscribe(() => { notified += 1; });
const p1 = M.requestTranslation({ key, text: ru.text, body: { kind: "server" }, fetcher });
const p2 = M.requestTranslation({ key, text: ru.text, body: { kind: "server" }, fetcher });
assert.equal(calls, 1, "one call for one key in flight");
assert.equal(await p2, null);
assert.equal(M.viewOf(M.getEntry(key), ru.text).mode, "loading");
release({ text: "Selam! Bugün 21:00'de sesli kanalda toplanıyoruz, gel.", source: "ru", truncated: false });
await p1;
let v = M.viewOf(M.getEntry(key), ru.text);
assert.equal(v.mode, "translated");
assert.equal(v.source, "ru");
M.toggleOriginal(key);
assert.equal(M.viewOf(M.getEntry(key), ru.text).mode, "original");
M.toggleOriginal(key);
assert.equal(M.viewOf(M.getEntry(key), ru.text).mode, "translated");
assert.equal(M.viewOf(M.getEntry(key), ru.text + " (edited)").mode, "stale", "edited original");
assert.ok(notified >= 3);
off();

await M.requestTranslation({ key: "k-same", text: "x", body: {}, fetcher: async () => ({ same: true, source: "tr", text: null }) });
assert.equal(M.viewOf(M.getEntry("k-same"), "x").mode, "same");

await M.requestTranslation({ key: "k-err", text: "x", body: {}, fetcher: async () => { throw Object.assign(new Error("x"), { code: "TRANSLATE_FAILED" }); } });
assert.deepEqual(M.viewOf(M.getEntry("k-err"), "x"), { mode: "error", code: "TRANSLATE_FAILED" });

const t0 = 1_000_000;
await M.requestTranslation({ key: "k-lim", text: "x", body: {}, now: () => t0, fetcher: async () => { throw Object.assign(new Error("x"), { code: "TRANSLATE_RATE_LIMITED", retryAfter: 20 }); } });
assert.deepEqual(M.viewOf(M.getEntry("k-lim"), "x", t0 + 1000), { mode: "limited", seconds: 19 });
assert.equal(M.viewOf(M.getEntry("k-lim"), "x", t0 + 21_000).mode, "error", "limit over: retry offered");
assert.equal(M.limitedSecondsLeft(t0), 20);

// ---- automatic queue
M.__resetForTests();
let running = 0;
let maxRunning = 0;
const done = [];
const resolvers = [];
const q = M.createAutoQueue({
  concurrency: 2,
  run: (job) => {
    running += 1;
    maxRunning = Math.max(maxRunning, running);
    return new Promise((r) => resolvers.push(() => { running -= 1; done.push(job.key); r(); }));
  },
});
assert.equal(q.push({ key: "a" }), true);
assert.equal(q.push({ key: "a" }), false, "queued once");
q.push({ key: "b" });
q.push({ key: "c" });
q.drop("c");
await new Promise((r) => setTimeout(r, 0));
assert.equal(maxRunning, 2);
while (resolvers.length) {
  resolvers.shift()();
  await new Promise((r) => setTimeout(r, 0));
}
assert.deepEqual(done.sort(), ["a", "b"]);
M.setEntry("have", { state: "done" });
assert.equal(q.push({ key: "have" }), false, "already has an entry");

// ---- availability
M.__resetForTests();
assert.equal(M.translateAvailable(), false);
let loads = 0;
await M.ensureAvailable(async () => { loads += 1; return { enabled: true }; });
assert.equal(M.translateAvailable(), true);
await M.ensureAvailable(async () => { loads += 1; return { enabled: false }; });
assert.equal(loads, 1, "cached for 10 minutes");

// ---- strings
const locDir = join(here, "../i18n/locales");
const files = readdirSync(locDir).filter((f) => /^mtr\.[\w-]+\.js$/.test(f));
assert.equal(files.length, 7, "7 locales");
const en = (await import(join(locDir, "mtr.en.js"))).MTR_EN;
const ph = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1].replace(/(Abl|Dat)$/, "")).sort().join(",");
const EMOJI = /\p{Extended_Pictographic}/u;
for (const f of files) {
  const mod = await import(join(locDir, f));
  const cat = Object.values(mod)[0];
  assert.deepEqual(Object.keys(cat).sort(), Object.keys(en).sort(), f);
  for (const [k, val] of Object.entries(cat)) {
    assert.ok(String(val).trim(), `${f} ${k} empty`);
    assert.ok(!EMOJI.test(val), `${f} ${k} has an emoji`);
    assert.equal(ph(val), ph(en[k]), `${f} ${k} placeholders`);
  }
  const root = readFileSync(join(locDir, f.replace(/^mtr\./, "")), "utf8");
  assert.ok(/mtr: MTR_|"mtr": MTR_/.test(root), `${f} registered in its root catalog`);
}

console.log("messageTranslate.selftest: ok");
