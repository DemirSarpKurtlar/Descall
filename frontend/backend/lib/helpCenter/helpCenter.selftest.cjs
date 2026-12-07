"use strict";

// node backend/lib/helpCenter/helpCenter.selftest.cjs
// Yardım Merkezi: Turkish-insensitive search, the markdown sanitizer, request / article
// validation, the status model, guest + handoff sign-in and the seed content.

process.env.JWT_SECRET = process.env.JWT_SECRET || "selftest-secret-help-center";
process.env.NODE_ENV = "test";
process.env.SUPABASE_URL = process.env.SUPABASE_URL || "https://selftest.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "selftest-key";

const assert = require("assert");
const text = require("./text");
const md = require("./markdown");
const model = require("./model");
const status = require("./status");
const seed = require("../../content/helpCenter");

/* ---------------- fold + search ---------------- */

assert.equal(text.fold("İSTANBUL Işık ŞÇĞÜÖ"), text.fold("istanbul isik scguo"));
assert.equal(text.fold("Şifremi Unuttum"), "sifremi unuttum");
assert.equal(text.cleanQuery("  a "), "", "one letter is not a query");
assert.equal(text.cleanQuery("x".repeat(300)).length, 100, "long queries are clipped");

const docs = [
  { id: 1, title: "Mikrofonum duyulmuyor", summary: "Ses ayarları", body: "Ayarlar > Ses ve Görüntü bölümünden girişi seç.", keywords: ["mikrofon", "ses"] },
  { id: 2, title: "Şifremi unuttum", summary: "Giriş ekranından sıfırla", body: "E-posta ile kod gelir.", keywords: ["parola"] },
  { id: 3, title: "İki adımlı doğrulama", summary: "Hesabını koru", body: "Doğrulama uygulaması ile kod.", keywords: ["2fa"] },
];
const ids = (q) => text.search(docs, q).map((h) => h.doc.id);
assert.deepEqual(ids("sifre"), [2], "dotless / cedilla folding finds Şifre");
assert.deepEqual(ids("MİKROFON"), [1], "capital dotted I");
assert.deepEqual(ids("iki adimli"), [3], "every token must hit");
assert.deepEqual(ids("dogrulama")[0], 3, "title beats body");
assert.deepEqual(ids("zzzz"), []);
assert.deepEqual(ids("parola"), [2], "keywords count");
const sn = text.snippet("Bu yazı mikrofon ayarlarını anlatır ve çok uzun bir metindir.", "mikrofon");
assert.ok(sn.text.includes("mikrofon") && sn.end > sn.start, "snippet marks the hit");
assert.equal(text.slugify("Şifremi Unuttum!"), "sifremi-unuttum");
assert.ok(text.readMinutes("kelime ".repeat(400)) >= 2);

/* ---------------- markdown sanitizer ---------------- */

const src = [
  "## Başla",
  "Bir **kalın** ve `kod` ve [bağlantı](https://descall.com/app).",
  "",
  "<script>alert(1)</script> <img src=x onerror=alert(1)>",
  "",
  "1. İlk adım",
  "2. İkinci adım",
  "",
  "> Bilgi notu",
  "",
  "> [!warn] Dikkat",
  "",
  "- madde",
  "![ekran](https://descall.com/x.png)",
  "[kötü](javascript:alert(1)) [kötü2](//evil.example) [data](data:text/html,x) [iç](/tr/articles/forgot-password)",
  "## Başla",
].join("\n");
const p = md.parse(src);
const html = md.toHtml(p.blocks);
assert.ok(!/<script|<img src=x/i.test(html), "raw HTML is escaped, never rendered");
assert.ok(html.includes("&lt;script&gt;"), "escaped text stays visible");
assert.ok(!/javascript:|href="\/\/evil|data:text/i.test(html), "unsafe links are dropped");
assert.ok(html.includes('href="https://descall.com/app"') && html.includes('href="/tr/articles/forgot-password"'));
assert.ok(html.includes("<strong>kalın</strong>") && html.includes("<code>kod</code>"));
assert.ok(html.includes('class="steps"') && html.includes('class="call info"') && html.includes('class="call warn"'));
assert.ok(html.includes('<figure class="shot">'));
assert.deepEqual(p.headings.map((h) => h.id), ["basla", "basla-2"], "duplicate heading ids are made unique");
assert.ok(!md.safeHref("JavaScript:alert(1)"));
assert.equal(md.safeHref("mailto:destek@descall.com"), "mailto:destek@descall.com");
assert.ok(!md.safeImage("http://descall.com/x.png"), "images need https");
assert.ok(md.parse("x".repeat(md.MAX_SOURCE + 500)).plain.length <= md.MAX_SOURCE, "source is capped");

/* ---------------- validation ---------------- */

const ok = model.validateRequest({ topic: "calls", subject: "Mikrofon", description: "Sesli kanalda kimse beni duymuyor, ne yapmalıyım?", device: { os: "Windows", kind: "desktop", app: "4.3.4", browser: "Chrome 156" } }, { lang: "tr", userAgent: "UA" });
assert.ok(ok.value, "valid request");
assert.equal(ok.value.details.source, "support");
assert.equal(ok.value.details.topic, "calls");
assert.ok(["bug", "feature", "improvement", "security", "other"].includes(ok.value.category), "user_feedback category check");
assert.ok(["suggestion", "bug", "praise"].includes(ok.value.kind), "user_feedback kind check");
assert.equal(model.validateRequest({ topic: "nope", subject: "abcd", description: "x".repeat(30) }).error, "bad_topic");
assert.equal(model.validateRequest({ topic: "other", subject: "ab", description: "x".repeat(30) }).error, "subject_short");
assert.equal(model.validateRequest({ topic: "other", subject: "abcd", description: "kısa" }).error, "description_short");
assert.equal(model.validateRequest({ topic: "other", subject: "abcd", description: "x".repeat(30), attachments: ["https://evil.example/a.png"] }).error, "bad_shot");
assert.equal(model.validateRequest({ topic: "other", subject: "abcd", description: "x".repeat(30), attachments: [1, 2, 3, 4] }).error, "too_many_shots");
const hidden = model.validateRequest({ topic: "other", subject: "abcd", description: "x".repeat(30) }, { userAgent: "UA" });
assert.equal(hidden.value.platform, "hidden", "no device info unless the switch is on");
assert.ok(!("client" in hidden.value.details), "no user agent without consent");

assert.equal(model.normalizeEmail(" Demir@Example.COM "), "demir@example.com");
assert.ok(!model.normalizeEmail("not-an-email"));
assert.equal(model.maskEmail("demir@example.com"), "de***@example.com");
const g = model.guestKey("demir@example.com");
assert.ok(model.isGuestOwner(g) && !model.isGuestOwner("8f0c6c5e-1111-4111-8111-111111111111"));
assert.equal(g, model.guestKey("DEMIR@example.com".toLowerCase()), "stable per address");
assert.match(model.requestRef("7d6f4a1e-0000-4000-8000-000000000000"), /^DS-[0-9A-Z]{6}$/);

assert.equal(model.validateArticle({ slug: "Bad Slug", category: "calls" }).error, "bad_slug");
assert.equal(model.validateArticle({ slug: "good-slug", category: "games" }).error, "bad_category");
assert.deepEqual(model.validateArticle({ slug: "good-slug", category: "calls" }).value, { slug: "good-slug", category: "calls", status: "draft" });
assert.equal(model.validateTranslation({ title: "ab", body: "x" }).error, "bad_title");
assert.deepEqual(model.validateTranslation({ title: "Başlık", body: "x", keywords: "a, b ,a" }).value.keywords, ["a", "b"]);
assert.equal(model.isStale({ locale: "en", source_rev: 1 }, { source_rev: 2 }), true);
assert.equal(model.isStale({ locale: "tr", source_rev: 1 }, { source_rev: 2 }), false, "the source is never stale");
assert.equal(model.urlSegment("pt-BR"), "pt-br");
assert.equal(model.localeFromSegment("pt-br"), "pt-BR");
assert.equal(model.localeFromAcceptLanguage("de-DE,de;q=0.9"), "de");
assert.equal(model.localeFromAcceptLanguage("ja-JP", "en"), "en");

/* ---------------- status model ---------------- */

const NOW = Date.parse("2026-12-07T12:00:00Z");
const DAY = 86400000;
const st = status.buildStatus({
  boots: [
    { started_at: new Date(NOW - 20 * DAY).toISOString(), downtime_sec: 0, cause: "first" },
    { started_at: new Date(NOW - 10 * DAY).toISOString(), downtime_sec: 40 * 60, cause: "deploy" },
    { started_at: new Date(NOW - 5 * DAY).toISOString(), downtime_sec: 60, cause: "deploy" },
  ],
  maintenance: [{ starts_at: new Date(NOW - 3 * DAY).toISOString(), ends_at: new Date(NOW - 3 * DAY + 3600000).toISOString(), ended_at: new Date(NOW - 3 * DAY + 3600000).toISOString(), cancelled_at: null, title: "Bakım" }],
  incidents: [{ id: "i1", level: "minor", services: ["desktop"], started_at: new Date(NOW - 2 * DAY).toISOString(), resolved_at: new Date(NOW - 2 * DAY + 600000).toISOString(), title: { tr: "Güncelleme gecikti", en: "Update delayed" }, body: {} }],
  now: NOW,
  locale: "en",
});
assert.equal(st.services.length, 6);
const bars = (id) => st.services.find((s) => s.id === id).bars;
assert.equal(bars("messaging").length, 90);
assert.equal(bars("messaging")[0].state, "none", "no data before the first boot, never invented green");
assert.equal(bars("messaging").find((b) => b.day === status.dayKey(NOW - 10 * DAY)).state, "major", "40 min down = major");
assert.equal(bars("messaging").find((b) => b.day === status.dayKey(NOW - 5 * DAY)).state, "ok", "a one minute deploy gap is not an outage");
assert.equal(bars("voice").find((b) => b.day === status.dayKey(NOW - 3 * DAY)).state, "maint");
assert.equal(bars("desktop").find((b) => b.day === status.dayKey(NOW - 2 * DAY)).state, "minor");
assert.equal(bars("messaging").find((b) => b.day === status.dayKey(NOW - 2 * DAY)).state, "ok", "a desktop incident stays on desktop");
assert.ok(st.history.some((h) => h.kind === "incident" && h.title === "Update delayed"), "incident title in the reader's language");
assert.ok(st.history.some((h) => h.kind === "outage" && h.level === "major"));
assert.equal(st.overall, "ok");
const older = status.buildStatus({ boots: [{ started_at: new Date(NOW - DAY).toISOString(), downtime_sec: 0 }], firstBootAt: new Date(NOW - 400 * DAY).toISOString(), now: NOW });
assert.equal(older.services[0].bars[0].state, "ok", "an older first boot covers the whole window");

/* ---------------- sign-in: guest code + handoff ---------------- */

const session = require("./session");
const start = session.startGuest("Guest@Example.com", { code: "123456" });
assert.ok(!start.challenge.includes("123456"), "the code is never in the challenge");
assert.equal(session.verifyGuest(start.challenge, "000000").code, "CODE_WRONG");
const good = session.verifyGuest(start.challenge, "123 456");
assert.ok(good.ok && good.email === "guest@example.com" && good.token);
assert.equal(session.verifyGuest(start.challenge, "123456").code, "CHALLENGE_USED", "single use");
const s2 = session.startGuest("a@b.co", { code: "111111" });
for (let i = 0; i < session.MAX_CODE_TRIES; i += 1) session.verifyGuest(s2.challenge, "222222");
assert.equal(session.verifyGuest(s2.challenge, "111111").code, "TOO_MANY_TRIES", "tries are capped per challenge");
assert.equal(session.verifyGuest("garbage", "111111").code, "CHALLENGE_INVALID");
const jwtCfg = require("../../config/jwt");
const appToken = jwtCfg.signToken({ id: "u1", username: "x", sid: "s1" });
assert.equal(session.verifyGuest(appToken, "111111").code, "CHALLENGE_INVALID", "an app token is not a challenge");

(async () => {
  const handed = await session.exchangeHandoff(appToken);
  assert.equal(handed.code, "HANDOFF_INVALID", "an app session token is not a handoff code");
  const guestAuth = await session.readAuth({ get: (h) => (h === "authorization" ? `Bearer ${good.token}` : "") });
  assert.equal(guestAuth.auth.kind, "guest");
  assert.equal(guestAuth.auth.ownerId, model.guestKey("guest@example.com"));
  const appAuth = await session.readAuth({ get: () => `Bearer ${appToken}` });
  assert.ok(!appAuth.auth && appAuth.invalid, "the app JWT does not open the help center API");
  // Scoped support tokens never pass the app's own requireAuth (decoded.scope is refused there).
  const supportTok = jwtCfg.signSupportToken({ id: "u1", sid: "s1" });
  assert.equal(jwtCfg.verifyToken(supportTok).scope, "support");

  /* ---------------- seed content ---------------- */
  const BANNED = new RegExp(["val" + "orant", "r" + "iot", "lea" + "gue of", "fort" + "nite"].join("|"), "i");
  const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  const slugs = new Set(seed.META.map((m) => m.slug));
  assert.ok(seed.META.length >= 15, "about 15 starter articles");
  for (const m of seed.META) {
    assert.ok(model.CATEGORIES.includes(m.category), `${m.slug} category`);
    for (const r of m.related || []) assert.ok(slugs.has(r), `${m.slug} related ${r} exists`);
    for (const loc of seed.LOCALES) {
      const t = seed.TEXT[loc][m.slug];
      assert.ok(t, `${m.slug} has ${loc}`);
      assert.ok(model.validateTranslation(t).value, `${m.slug}/${loc} is valid`);
      const all = `${t.title}\n${t.summary}\n${t.body}\n${(t.keywords || []).join(" ")}`;
      assert.ok(!BANNED.test(all), `${m.slug}/${loc} names no third-party game`);
      assert.ok(!EMOJI.test(all), `${m.slug}/${loc} has no emoji`);
      const parsed = md.parse(t.body);
      assert.ok(parsed.blocks.length > 0 && parsed.headings.length > 0, `${m.slug}/${loc} has sections`);
      for (const link of t.body.matchAll(/\]\((\/[^)]+)\)/g)) {
        const mm = link[1].match(/^\/([a-z-]+)\/articles\/([a-z0-9-]+)$/);
        if (!mm) continue;
        assert.equal(mm[1], model.urlSegment(loc), `${m.slug}/${loc} links stay in ${loc}`);
        assert.ok(slugs.has(mm[2]), `${m.slug}/${loc} links to an existing article (${mm[2]})`);
      }
    }
  }
  for (const loc of seed.LOCALES) {
    assert.deepEqual(Object.keys(seed.TEXT[loc]).sort(), [...slugs].sort(), `${loc} has exactly the seed articles`);
  }
  const gen = require("../../scripts/genHelpCenterSeed.cjs");
  const fs = require("fs");
  assert.equal(fs.readFileSync(gen.OUT, "utf8"), gen.build(), "seed migration is up to date (node backend/scripts/genHelpCenterSeed.cjs)");
  const migration = fs.readFileSync(require("path").resolve(__dirname, "../../../../supabase/migrations/20261207a_help_center.sql"), "utf8");
  assert.ok(!/grant[^;]*\bto (anon|authenticated)/i.test(migration), "no anon / authenticated grants");
  assert.equal((migration.match(/enable row level security/g) || []).length, 4, "RLS on every table");
  assert.ok(!/\b(drop|alter table [^;]* drop|truncate|delete from)\b/i.test(migration.replace(/^--.*$/gm, "")), "additive only");

  console.log("helpCenter.selftest ok");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
