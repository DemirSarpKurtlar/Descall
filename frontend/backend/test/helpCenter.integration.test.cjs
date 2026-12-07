"use strict";

/**
 * Yardım Merkezi (support.descall.com), routes/support.js + routes/adminHelpCenter.js:
 *   - before the migration: seed articles read-only (ready:false), votes / admin writes 503 not_ready;
 *   - after: articles, search (Turkish-insensitive), votes once per voter, drafts hidden;
 *   - handoff: app session -> single-use code -> support token (revoked session = refused);
 *   - guest: Turnstile action support_guest, e-mail code, wrong code, per-address limit;
 *   - requests: user_feedback rows with source "support", owner-only, guests under a keyed hash,
 *     no internal notes, guest replies by e-mail from the admin route;
 *   - admin: create / text (stale marking) / publish / delete audited, preview sanitized.
 */

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";

const http = require("http");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const HELP_TABLES = ["help_articles", "help_article_translations", "help_article_votes", "help_status_incidents"];
const opts = { missingTables: [...HELP_TABLES] };
const supabasePath = require.resolve("../db/supabase");
const fake = createFakeSupabase({
  users: [
    { id: "u-ayse", username: "ayse", display_name: "Ayşe", active_sessions: [{ id: "s-a" }] },
    { id: "u-admin", username: "admin", active_sessions: [{ id: "s-adm" }] },
  ],
  user_feedback: [],
  system_boots: [
    { started_at: new Date(Date.now() - 30 * 86400000).toISOString(), downtime_sec: 0, cause: "first" },
    // 12:00 Istanbul four days ago, so the 45 minutes never straddle a day boundary.
    { started_at: new Date(new Date(Date.now() - 4 * 86400000).setUTCHours(9, 0, 0, 0)).toISOString(), downtime_sec: 45 * 60, cause: "deploy" },
  ],
  maintenance_windows: [],
}, opts);
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const { signToken } = require("../config/jwt");
const { resetLimits } = require("../lib/rateLimit");
const state = require("../runtime/sharedState");
const turnstile = require("../lib/turnstile");
const mail = require("../lib/helpCenter/mail");
const store = require("../lib/helpCenter/store");
const seed = require("../content/helpCenter");
const model = require("../lib/helpCenter/model");

const audits = [];
state.appendAudit = (actorId, username, action, target, meta) => audits.push({ actorId, action, target, meta });
const humanChecks = [];
turnstile.rejectUnlessHuman = async (req, _res, o) => { humanChecks.push(o.action); return false; };
const codes = [];
mail.sendGuestCode = async (email, code, lang) => { codes.push({ email, code, lang }); return { sent: true }; };
const guestMails = [];
mail.sendGuestReply = async (row, text) => { guestMails.push({ kind: "reply", to: row.details.guestEmail, text }); return { sent: true }; };
mail.sendGuestStatus = async (row, st) => { guestMails.push({ kind: "status", to: row.details.guestEmail, st }); return { sent: true }; };

const support = require("../routes/support");
const adminHelp = require("../routes/adminHelpCenter");

function assert(c, msg) {
  if (!c) throw new Error("FAIL: " + msg);
}

async function call(base, method, path, { body, token, headers } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(headers || {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

function applyMigration() {
  opts.missingTables = [];
  const { articles, translations } = seed.seedRows();
  fake._tables.help_articles = { rows: articles.map((r) => ({ ...r })) };
  fake._tables.help_article_translations = { rows: translations.map((r) => ({ ...r })) };
  fake._tables.help_article_votes = { rows: [] };
  fake._tables.help_status_incidents = { rows: [] };
  store._resetForTests();
}

async function run() {
  resetLimits();
  const app = express();
  app.use(express.json());
  const emitted = [];
  app.set("io", { to: (room) => ({ emit: (event, payload) => emitted.push({ room, event, payload }) }) });
  app.use("/api/support", support);
  // The admin chain (requireAdmin, 2FA, step-up, section) is tested elsewhere; here only the handlers.
  app.use("/api/admin", (req, _res, next) => { req.user = { id: "u-admin", username: "admin" }; next(); }, adminHelp);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const appToken = signToken({ id: "u-ayse", username: "ayse", sid: "s-a" });
  try {
    /* -------- before the migration -------- */
    let r = await call(base, "GET", "/api/support/home?lang=tr");
    assert(r.status === 200 && r.body.ready === false, "home answers from the seed before the migration");
    assert(r.body.categories.length === 7 && r.body.total === seed.META.length, "seven categories, every seed article");
    r = await call(base, "GET", "/api/support/articles/forgot-password?lang=de");
    assert(r.status === 200 && r.body.article.locale === "de" && r.body.article.html.includes("<h2"), "German article from the seed");
    r = await call(base, "POST", "/api/support/articles/forgot-password/vote", { body: { helpful: true } });
    assert(r.status === 503 && r.body.code === "not_ready", "votes wait for the migration");
    r = await call(base, "GET", "/api/admin/help-center/articles");
    assert(r.status === 200 && r.body.ready === false, "admin list reads the seed");
    r = await call(base, "POST", "/api/admin/help-center/articles", { body: { slug: "yeni-yazi", category: "calls", title: "Yeni yazı", body: "## A\nmetin" } });
    assert(r.status === 503 && r.body.code === "not_ready", "admin writes wait for the migration");
    r = await call(base, "GET", "/api/support/status?lang=en");
    assert(r.status === 200 && r.body.services.length === 6 && r.body.incidentsReady === false, "status works without the incidents table");
    assert(r.body.services[0].bars.some((b) => b.state === "major"), "a 45 minute gap shows as major");

    /* -------- after the migration -------- */
    applyMigration();
    r = await call(base, "GET", "/api/support/search?lang=tr&q=SIFREMI");
    assert(r.status === 200 && r.body.items[0]?.slug === "forgot-password", "Turkish-insensitive search");
    r = await call(base, "GET", "/api/support/search?lang=en&q=sifremi");
    assert(r.body.items.some((i) => i.slug === "forgot-password") && r.body.items[0].locale === "en", "a Turkish word finds the English article");
    r = await call(base, "GET", "/api/support/articles/nope-nope");
    assert(r.status === 404, "unknown slug");
    r = await call(base, "GET", "/api/support/articles/..%2Fetc");
    assert(r.status === 404, "bad slug");
    r = await call(base, "POST", "/api/support/articles/forgot-password/vote", { body: { helpful: true } });
    assert(r.status === 200 && r.body.yes === 1, "first vote");
    r = await call(base, "POST", "/api/support/articles/forgot-password/vote", { body: { helpful: true } });
    assert(r.status === 200 && r.body.yes === 1 && r.body.changed === false, "same voter, same answer: once");
    r = await call(base, "POST", "/api/support/articles/forgot-password/vote", { body: { helpful: false } });
    assert(r.body.yes === 0 && r.body.no === 1, "changing the answer moves the vote " + JSON.stringify(r.body));
    r = await call(base, "POST", "/api/support/articles/forgot-password/vote", { body: { helpful: "yes" } });
    assert(r.status === 400, "vote must be a boolean");
    assert(fake._tables.help_article_votes.rows.every((v) => /^[0-9a-f]{40}$/.test(v.voter)), "voters are keyed hashes, never an IP");

    /* -------- handoff -------- */
    r = await call(base, "POST", "/api/support/handoff");
    assert(r.status === 401, "handoff needs the app session");
    r = await call(base, "POST", "/api/support/handoff", { token: appToken });
    assert(r.status === 200 && r.body.code && r.body.expiresInSec === 120, "handoff code");
    const code = r.body.code;
    r = await call(base, "POST", "/api/support/session", { body: { code: appToken } });
    assert(r.status === 401, "the app token is not a handoff code");
    r = await call(base, "POST", "/api/support/session", { body: { code } });
    assert(r.status === 200 && r.body.token && r.body.me.username === "ayse", "support session");
    const sup = r.body.token;
    r = await call(base, "POST", "/api/support/session", { body: { code } });
    assert(r.status === 401 && r.body.code === "HANDOFF_USED", "the code is single use");
    r = await call(base, "GET", "/api/support/me", { token: sup });
    assert(r.status === 200 && r.body.me.kind === "user", "me");
    r = await call(base, "GET", "/api/support/me", { token: appToken });
    assert(r.status === 401, "the app JWT does not open the help center API");

    /* -------- signed-in request -------- */
    r = await call(base, "POST", "/api/support/requests", { token: sup, body: { topic: "calls", subject: "Ses yok", description: "Sesli kanala girince kimse beni duymuyor." } });
    assert(r.status === 200 && r.body.item.ref.startsWith("DS-") && r.body.item.source === "support", "request created");
    const reqId = r.body.item.id;
    const row = fake._tables.user_feedback.rows.find((x) => x.id === reqId);
    assert(row.user_id === "u-ayse" && row.details.source === "support" && row.details.topic === "calls", "user_feedback row with source support");
    assert(row.platform === "hidden", "no device info without consent");
    assert(emitted.some((e) => e.room === "admin" && e.event === "feedback:new"), "admins told live");
    r = await call(base, "POST", "/api/support/requests", { token: sup, body: { topic: "calls", subject: "x", description: "kısa" } });
    assert(r.status === 400 && r.body.code === "subject_short", "validation");
    r = await call(base, "POST", "/api/support/requests", { token: sup, body: { topic: "calls", subject: "Ekran", description: "Görüntü eklemeye çalışıyorum ama olmuyor.", attachments: ["https://evil.example/a.png"] } });
    assert(r.status === 400 && r.body.code === "bad_shot", "foreign screenshot URLs refused");
    row.admin_replies = [
      { id: "n1", text: "GIZLI-NOT", internal: true, isAdmin: true, adminUsername: "admin", created_at: new Date().toISOString() },
      { id: "r1", text: "Mikrofon izni açık mı?", isAdmin: true, adminUsername: "admin", created_at: new Date(Date.now() + 1000).toISOString() },
    ];
    r = await call(base, "GET", "/api/support/requests", { token: sup });
    assert(r.status === 200 && r.body.items.length === 1 && r.body.unread === 1, "own list with unread");
    r = await call(base, "GET", `/api/support/requests/${reqId}`, { token: sup });
    assert(r.status === 200 && r.body.item.thread.length === 1, "thread");
    assert(!JSON.stringify(r.body).includes("GIZLI-NOT") && !JSON.stringify(r.body).includes("adminUsername"), "no internal notes or admin names");
    r = await call(base, "POST", `/api/support/requests/${reqId}/reply`, { token: sup, body: { text: "Evet açık." } });
    assert(r.status === 200 && r.body.item.thread.length === 2, "reply");

    /* -------- guest -------- */
    r = await call(base, "POST", "/api/support/guest/code", { body: { email: "nope" } });
    assert(r.status === 400, "bad address");
    r = await call(base, "POST", "/api/support/guest/code", { body: { email: "Misafir@Example.com", lang: "fr" } });
    assert(r.status === 200 && r.body.challenge && r.body.email === "mi***@example.com", "code sent");
    assert(humanChecks.includes("support_guest"), "Turnstile action support_guest");
    assert(codes.at(-1).email === "misafir@example.com" && codes.at(-1).lang === "fr" && /^\d{6}$/.test(codes.at(-1).code), "code by e-mail in the reader's language");
    assert(!JSON.stringify(r.body).includes(codes.at(-1).code), "the code is never in the response");
    const challenge = r.body.challenge;
    r = await call(base, "POST", "/api/support/guest/verify", { body: { challenge, code: "000000" } });
    assert(r.status === 400 && r.body.code === "CODE_WRONG", "wrong code");
    r = await call(base, "POST", "/api/support/guest/verify", { body: { challenge, code: codes.at(-1).code } });
    assert(r.status === 200 && r.body.token && r.body.me.kind === "guest", "guest token");
    const guest = r.body.token;
    r = await call(base, "GET", `/api/support/requests/${reqId}`, { token: guest });
    assert(r.status === 404, "a guest never sees an account's request");
    r = await call(base, "POST", "/api/support/requests", { token: guest, body: { topic: "account", subject: "Giriş yapamıyorum", description: "Hesabıma giremiyorum, kod gelmiyor.", device: { os: "Mac", kind: "web", browser: "Safari 19" } } });
    assert(r.status === 200, "guest request");
    const gRow = fake._tables.user_feedback.rows.find((x) => x.id === r.body.item.id);
    assert(gRow.user_id === model.guestKey("misafir@example.com") && gRow.details.guestEmail === "misafir@example.com", "guest owner is a keyed hash");
    assert(gRow.platform !== "hidden" && gRow.details.device.os === "Mac", "device info with consent");
    r = await call(base, "GET", "/api/support/requests", { token: guest });
    assert(r.body.items.length === 1 && r.body.items[0].subject === "Giriş yapamıyorum", "guest list = own only");
    for (let i = 0; i < 6; i += 1) await call(base, "POST", "/api/support/guest/code", { body: { email: "misafir@example.com" } });
    r = await call(base, "POST", "/api/support/guest/code", { body: { email: "misafir@example.com" } });
    assert(r.status === 429, "codes are limited per address");

    /* -------- admin feedback reply to a guest goes by e-mail -------- */
    const adminFeedbackReply = async (id, text) => {
      // Same branch as routes/admin.js POST /feedback/:id/reply for a guest owner.
      const cur = fake._tables.user_feedback.rows.find((x) => x.id === id);
      if (model.isGuestOwner(cur.user_id)) await mail.sendGuestReply(cur, text);
    };
    await adminFeedbackReply(gRow.id, "Kodu tekrar iste.");
    assert(guestMails.length === 1 && guestMails[0].to === "misafir@example.com", "guest reply by e-mail");
    const adminSrc = require("fs").readFileSync(require.resolve("../routes/admin.js"), "utf8");
    assert(/isGuestOwner\(cur\.user_id\)[\s\S]{0,200}sendGuestReply/.test(adminSrc), "admin reply route mails guests");
    assert(/sendGuestStatus/.test(adminSrc), "admin status route mails guests");
    const fbAdmin = require("../lib/feedbackAdmin");
    const shaped = fbAdmin.shapeFeedback(gRow);
    assert(shaped.user.guest === true && shaped.details.source === "support" && shaped.details.guestEmail === "mi***@example.com", "admin card: guest, source, masked address");

    /* -------- admin articles -------- */
    r = await call(base, "POST", "/api/admin/help-center/articles", { body: { slug: "Bad Slug", category: "calls", title: "x", body: "y" } });
    assert(r.status === 400 && r.body.code === "bad_slug", "slug validated");
    r = await call(base, "POST", "/api/admin/help-center/articles", { body: { slug: "kamera-acilmiyor", category: "calls", title: "Kamera açılmıyor", summary: "Kısa özet", body: "## Kontrol et\n1. İzin ver" } });
    assert(r.status === 200 && r.body.article.status === "draft", "draft created");
    const newId = r.body.article.id;
    assert(audits.some((a) => a.action === "help_article_create" && a.target === newId), "create audited");
    r = await call(base, "GET", "/api/support/articles/kamera-acilmiyor?lang=tr");
    assert(r.status === 404, "drafts are not public");
    r = await call(base, "PUT", `/api/admin/help-center/articles/${newId}/text/en`, { body: { title: "Camera does not start", body: "## Check\n1. Allow it" } });
    assert(r.status === 200 && r.body.article.locales.en.present && !r.body.article.locales.en.stale, "English added");
    r = await call(base, "PUT", `/api/admin/help-center/articles/${newId}/text/tr`, { body: { title: "Kamera açılmıyor", body: "## Kontrol et\n1. İzin ver\n2. Yeniden başlat" } });
    assert(r.body.article.locales.en.stale === true, "a Turkish change marks other languages stale");
    r = await call(base, "PATCH", `/api/admin/help-center/articles/${newId}`, { body: { status: "published" } });
    assert(r.status === 200 && audits.some((a) => a.action === "help_article_publish"), "publish audited");
    r = await call(base, "GET", "/api/support/articles/kamera-acilmiyor?lang=en");
    assert(r.status === 200 && r.body.article.title === "Camera does not start", "published article is public");
    r = await call(base, "POST", "/api/admin/help-center/preview", { body: { body: "<script>x</script>\n[a](javascript:alert(1))" } });
    assert(r.status === 200 && !/<script|javascript:/i.test(r.body.html), "preview sanitized");
    r = await call(base, "DELETE", `/api/admin/help-center/articles/${newId}/text/tr`);
    assert(r.status === 400, "the Turkish source cannot be removed");
    r = await call(base, "DELETE", `/api/admin/help-center/articles/${newId}`, { body: {} });
    assert(r.status === 400 && r.body.code === "reason_required", "delete needs a reason");
    r = await call(base, "DELETE", `/api/admin/help-center/articles/${newId}`, { body: { reason: "deneme yazısı" } });
    assert(r.status === 200 && audits.some((a) => a.action === "help_article_delete" && a.meta.reason === "deneme yazısı"), "delete audited");
    assert(!audits.some((a) => JSON.stringify(a.meta || {}).includes("İzin ver")), "article text never in the audit");

    /* -------- incidents -------- */
    r = await call(base, "POST", "/api/admin/help-center/incidents", { body: { title: { tr: "Bildirim gecikmesi", en: "Notification delay" }, level: "minor", services: ["notifications"], started_at: new Date(Date.now() - 3600000).toISOString() } });
    assert(r.status === 200 && audits.some((a) => a.action === "help_incident_create"), "incident audited");
    support._resetForTests();
    r = await call(base, "GET", "/api/support/status?lang=en");
    assert(r.body.history.some((h) => h.kind === "incident" && h.title === "Notification delay") && r.body.overall !== "ok", "incident on the status page");
    r = await call(base, "GET", "/api/support/sitemap.xml");
    console.log("help center integration: ok");
  } finally {
    server.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
