"use strict";

/**
 * Help center API for support.descall.com, mounted at /api/support.
 *
 * Public (per-IP limits): config, home, articles, article, search, vote, status, sitemap.
 * Sign-in: handoff (requireAuth, app side) -> session (help site); guest/code (Turnstile
 * "support_guest", per IP + per address) -> guest/verify.
 * Requests (support or guest token): upload, create, list, get, reply. They are
 * user_feedback rows with details.source = "support"; an account's requests also show in
 * the app's "Geri bildirimlerim", a guest's live under a keyed hash of the address.
 *
 * Before supabase/migrations/20261207a_help_center.sql the articles come from the seed
 * content (ready:false), votes answer 503 not_ready, and the status page has no incidents.
 */

const express = require("express");
const crypto = require("crypto");
const multer = require("multer");
const supabase = require("../db/supabase");
const { requireAuth } = require("../middleware/auth");
const { recordFailure, peek, rejectIfLimited } = require("../lib/rateLimit");
const turnstile = require("../lib/turnstile");
const uf = require("../lib/userFeedback");
const model = require("../lib/helpCenter/model");
const store = require("../lib/helpCenter/store");
const status = require("../lib/helpCenter/status");
const session = require("../lib/helpCenter/session");
const mail = require("../lib/helpCenter/mail");

const router = express.Router();
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const L = {
  read: { windowMs: MIN, max: 120 },
  search: { windowMs: MIN, max: 40 },
  vote: { windowMs: 10 * MIN, max: 30 },
  session: { windowMs: 10 * MIN, max: 20 },
  handoff: { windowMs: 10 * MIN, max: 20 },
  codeIp: { windowMs: HOUR, max: 10 },
  codeEmail: { windowMs: HOUR, max: 5 },
  verifyIp: { windowMs: 10 * MIN, max: 30 },
  verifyEmail: { windowMs: HOUR, max: 10 },
  upload: { windowMs: 10 * MIN, max: 12 },
  create: { windowMs: HOUR, max: 6 },
  createGuestIp: { windowMs: HOUR, max: 8 },
  reply: { windowMs: 10 * MIN, max: 20 },
};
const LIST_COLS = "id, user_id, kind, category, status, subject, message, rating, details, attachments, platform, app_version, admin_replies, user_last_read_at, created_at, updated_at";

/** English fallback per code (API consumers); the help site shows its own text per code (sup.err.*). */
const ERR = Object.freeze({
  CHALLENGE_INVALID: "Ask for a new code.",
  CHALLENGE_USED: "Ask for a new code.",
  CODE_WRONG: "The code is not right.",
  EMAIL_FAILED: "We could not send the code. Try again.",
  EMAIL_INVALID: "Enter a valid email address.",
  EMAIL_UNAVAILABLE: "Email is not available right now. Try again later.",
  FEEDBACK_CLOSED: "This request was closed. You can open a new one.",
  HANDOFF_INVALID: "This sign-in link is not valid any more. Try again.",
  HANDOFF_USED: "This sign-in link was already used. Try again.",
  SERVER_ERROR: "Something went wrong. Try again.",
  SESSION_CHECK_FAILED: "Could not verify your session. Try again.",
  SESSION_REQUIRED: "Sign in again.",
  SESSION_REVOKED: "This session was signed out. Sign in again.",
  SUPPORT_AUTH_REQUIRED: "Sign in to continue.",
  TOO_MANY_TRIES: "Too many wrong codes. Ask for a new code.",
  bad_file: "The image must be a PNG, JPEG or WebP under 5 MB.",
  bad_shot: "Upload the screenshots here first.",
  bad_topic: "Pick a topic.",
  bad_vote: "Answer yes or no.",
  description_long: "The description is too long.",
  description_short: "Describe the problem in a few more words.",
  empty: "The reply can't be empty.",
  not_found: "Not found.",
  not_ready: "This is not available yet.",
  status_unavailable: "Status is not available right now.",
  subject_long: "The subject is too long.",
  subject_short: "The subject is too short.",
  too_many_shots: "Add at most 3 screenshots.",
  upload_failed: "The image could not be uploaded.",
});

function body(code, extra = {}) {
  return { error: ERR[code] || String(code || "error"), code, ...extra };
}

function ipOf(req) {
  return String(req.ip || req.socket?.remoteAddress || "unknown");
}

function langOf(req) {
  const q = String(req.query?.lang || req.body?.lang || "");
  if (model.LOCALES.includes(q)) return q;
  const seg = model.localeFromSegment(q);
  if (seg) return seg;
  return model.localeFromAcceptLanguage(req.get("accept-language"), "en");
}

function limitIp(name) {
  return (req, res, next) => {
    const key = `support:${name}:${ipOf(req)}`;
    if (rejectIfLimited(res, [recordFailure(key, L[name])])) return;
    next();
  };
}

function storeError(res, err, what) {
  if (err && err.name === "StoreError") return res.status(err.status || 400).json(body(err.message));
  console.error(`[support] ${what} failed:`, err?.message || err);
  return res.status(500).json(body("SERVER_ERROR"));
}

function noStore(res) {
  res.set("Cache-Control", "no-store");
}

function publicCache(res, sec = 60) {
  res.set("Cache-Control", `public, max-age=${sec}, stale-while-revalidate=${sec * 5}`);
}

/* ---------------- public reading ---------------- */

router.get("/config", limitIp("read"), async (_req, res) => {
  let human = { enabled: false };
  try { human = await turnstile.publicConfig(); } catch { /* optional */ }
  noStore(res);
  res.json({ locales: model.LOCALES, categories: model.CATEGORIES, topics: model.TOPICS, limits: model.LIMITS, turnstile: human });
});

router.get("/home", limitIp("read"), async (req, res) => {
  try {
    const lang = langOf(req);
    const [cats, pop] = await Promise.all([store.categories(lang), store.popular(lang, 6)]);
    publicCache(res);
    res.json({ ready: cats.ready, lang, categories: cats.categories, total: cats.total, popular: pop.items });
  } catch (err) {
    storeError(res, err, "home");
  }
});

router.get("/articles", limitIp("read"), async (req, res) => {
  try {
    const lang = langOf(req);
    const category = model.CATEGORIES.includes(req.query.category) ? req.query.category : null;
    const out = await store.list(lang, { category });
    publicCache(res);
    res.json({ ...out, lang, category });
  } catch (err) {
    storeError(res, err, "list");
  }
});

router.get("/articles/:slug", limitIp("read"), async (req, res) => {
  const slug = String(req.params.slug || "");
  if (!model.SLUG_RE.test(slug)) return res.status(404).json(body("not_found"));
  try {
    const lang = langOf(req);
    const out = await store.getArticle(slug, lang);
    if (!out.article) return res.status(404).json(body("not_found", { ready: out.ready }));
    // The Pages worker reads the article for the server-rendered first paint (view=0): only the page counts.
    if (req.query.view !== "0") store.recordView(out.article.id);
    publicCache(res);
    res.json({ ready: out.ready, lang, article: out.article });
  } catch (err) {
    storeError(res, err, "article");
  }
});

router.get("/search", limitIp("search"), async (req, res) => {
  try {
    const lang = langOf(req);
    const out = await store.search(lang, req.query.q, { limit: 20 });
    publicCache(res, 30);
    res.json({ ...out, lang });
  } catch (err) {
    storeError(res, err, "search");
  }
});

function voterKey(req, auth) {
  const secret = String(process.env.JWT_SECRET || "descall-support");
  const raw = auth?.kind === "user" ? `u:${auth.userId}` : auth?.kind === "guest" ? `g:${auth.email}` : `ip:${ipOf(req)}:${String(req.get("user-agent") || "").slice(0, 120)}`;
  return crypto.createHmac("sha256", secret).update(`helpvote:${raw}`).digest("hex").slice(0, 40);
}

router.post("/articles/:slug/vote", limitIp("vote"), async (req, res) => {
  const slug = String(req.params.slug || "");
  if (!model.SLUG_RE.test(slug)) return res.status(404).json(body("not_found"));
  if (typeof req.body?.helpful !== "boolean") return res.status(400).json(body("bad_vote"));
  try {
    const { auth } = await session.readAuth(req);
    const out = await store.getArticle(slug, "tr");
    if (!out.article) return res.status(404).json(body("not_found"));
    const r = await store.vote(out.article.id, voterKey(req, auth), req.body.helpful);
    noStore(res);
    res.json({ ok: true, ...r });
  } catch (err) {
    storeError(res, err, "vote");
  }
});

/* ---------------- status ---------------- */

let statusCache = null; // { at, lang -> payload }
const STATUS_TTL_MS = 60 * 1000;

function isMissingTable(err) {
  const c = String(err?.code || "");
  return c === "42P01" || c === "PGRST205" || /does not exist|Could not find the table/i.test(String(err?.message || ""));
}

async function loadStatusInputs(now) {
  const since = new Date(now - 91 * 24 * HOUR).toISOString();
  const [boots, maint, incidents] = await Promise.all([
    supabase.from("system_boots").select("started_at, downtime_sec, cause").gte("started_at", since).order("started_at", { ascending: true }).limit(5000),
    supabase.from("maintenance_windows").select("id, title, message, kind, platforms, starts_at, ends_at, ended_at, cancelled_at").gte("ends_at", since).order("starts_at", { ascending: false }).limit(200),
    store.listIncidents({ sinceDays: 90, limit: 100 }).catch(() => ({ ready: false, items: [] })),
  ]);
  const firstBoot = boots.error ? null : await supabase.from("system_boots").select("started_at").order("started_at", { ascending: true }).limit(1);
  return {
    boots: boots.error ? (isMissingTable(boots.error) ? [] : null) : boots.data || [],
    firstBootAt: firstBoot && !firstBoot.error && firstBoot.data?.[0] ? firstBoot.data[0].started_at : null,
    maintenance: maint.error ? [] : maint.data || [],
    incidents: incidents.incidents || [],
    incidentsReady: Boolean(incidents.ready),
  };
}

router.get("/status", limitIp("read"), async (req, res) => {
  const lang = langOf(req);
  const now = Date.now();
  try {
    if (!statusCache || now - statusCache.at > STATUS_TTL_MS) {
      statusCache = { at: now, inputs: await loadStatusInputs(now), byLang: new Map() };
    }
    let payload = statusCache.byLang.get(lang);
    if (!payload) {
      const i = statusCache.inputs;
      payload = {
        ...status.buildStatus({ boots: i.boots || [], firstBootAt: i.firstBootAt, maintenance: i.maintenance, incidents: i.incidents, now: statusCache.at, locale: lang }),
        sourceOk: i.boots !== null,
        incidentsReady: i.incidentsReady,
      };
      statusCache.byLang.set(lang, payload);
    }
    publicCache(res, 60);
    res.json(payload);
  } catch (err) {
    console.error("[support] status failed:", err?.message || err);
    res.status(503).json(body("status_unavailable"));
  }
});

/* ---------------- sign-in ---------------- */

router.post("/handoff", requireAuth, (req, res) => {
  const key = `support:handoff:${req.user.id}`;
  if (rejectIfLimited(res, [recordFailure(key, L.handoff)])) return;
  const out = session.issueHandoff(req.user);
  if (!out) return res.status(401).json(body("SUPPORT_AUTH_REQUIRED"));
  noStore(res);
  res.json(out);
});

async function profileOf(userId) {
  const { data } = await supabase.from("users").select("id, username, display_name, avatar_url").eq("id", userId).maybeSingle();
  if (!data) return { id: String(userId), username: null, displayName: null, avatarUrl: null };
  const avatar = typeof data.avatar_url === "string" && /^https:\/\//.test(data.avatar_url) ? data.avatar_url : null;
  return { id: String(data.id), username: data.username || null, displayName: data.display_name || null, avatarUrl: avatar };
}

router.post("/session", limitIp("session"), async (req, res) => {
  try {
    const out = await session.exchangeHandoff(req.body?.code);
    if (!out.ok) return res.status(out.status).json(body(out.code));
    const me = await profileOf(out.userId).catch(() => ({ id: out.userId }));
    noStore(res);
    res.json({ token: out.token, me: { kind: "user", ...me } });
  } catch (err) {
    console.error("[support] session failed:", err?.message || err);
    res.status(500).json(body("SERVER_ERROR"));
  }
});

router.get("/me", session.requireSupportAuth, async (req, res) => {
  noStore(res);
  if (req.support.kind === "guest") return res.json({ me: { kind: "guest", email: model.maskEmail(req.support.email) } });
  const me = await profileOf(req.support.userId).catch(() => ({ id: req.support.userId }));
  res.json({ me: { kind: "user", ...me } });
});

router.post("/guest/code", async (req, res) => {
  const email = model.normalizeEmail(req.body?.email);
  if (!email) return res.status(400).json(body("EMAIL_INVALID"));
  const ip = ipOf(req);
  const ipKey = `support:code:ip:${ip}`;
  const mailKey = `support:code:mail:${model.guestKey(email)}`;
  if (rejectIfLimited(res, [peek(ipKey, L.codeIp), peek(mailKey, L.codeEmail)])) return;
  if (await turnstile.rejectUnlessHuman(req, res, { action: "support_guest", ip })) return;
  recordFailure(ipKey, L.codeIp);
  recordFailure(mailKey, L.codeEmail);
  const start = session.startGuest(email);
  try {
    const delivery = await mail.sendGuestCode(email, start.code, langOf(req));
    if (!delivery?.sent && !delivery?.skipped) throw new Error(delivery?.error || "send failed");
    if (delivery?.skipped && process.env.NODE_ENV === "production") {
      return res.status(503).json(body("EMAIL_UNAVAILABLE"));
    }
  } catch (err) {
    console.error("[support] guest code mail failed:", err?.message || err);
    return res.status(502).json(body("EMAIL_FAILED"));
  }
  noStore(res);
  res.json({ challenge: start.challenge, expiresInSec: start.expiresInSec, email: model.maskEmail(email) });
});

router.post("/guest/verify", limitIp("verifyIp"), (req, res) => {
  const out = session.verifyGuest(req.body?.challenge, req.body?.code);
  if (out.email) {
    const key = `support:verify:mail:${model.guestKey(out.email)}`;
    if (rejectIfLimited(res, [peek(key, L.verifyEmail)])) return;
    if (!out.ok) recordFailure(key, L.verifyEmail);
  }
  if (!out.ok) return res.status(out.status).json(body(out.code, { left: out.left }));
  noStore(res);
  res.json({ token: out.token, me: { kind: "guest", email: model.maskEmail(out.email) } });
});

/* ---------------- requests ---------------- */

function ownerOf(auth) {
  return auth.kind === "user" ? String(auth.userId) : auth.ownerId;
}

async function selectOwn(auth, { id = null, limit = 50 } = {}) {
  let q = supabase.from("user_feedback").select(LIST_COLS).eq("user_id", ownerOf(auth));
  q = id ? q.eq("id", id).maybeSingle() : q.order("updated_at", { ascending: false }).limit(limit);
  const { data, error } = await q;
  if (error) throw error;
  return data;
}

function shape(row, withThread) {
  const item = uf.shapeForUser(row, { withThread });
  return {
    ...item,
    ref: model.requestRef(row.id),
    topic: row.details?.topic && model.TOPICS.includes(row.details.topic) ? row.details.topic : null,
    source: row.details?.source === "support" ? "support" : "app",
  };
}

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const SHOT_EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

router.post("/upload", session.requireSupportAuth, (req, res, next) => {
  const key = `support:upload:${ownerOf(req.support)}`;
  if (rejectIfLimited(res, [recordFailure(key, L.upload)])) return;
  upload.single("file")(req, res, (err) => {
    if (err) return res.status(400).json(body("bad_file"));
    return next();
  });
}, async (req, res) => {
  const f = req.file;
  const type = f ? require("../lib/imageVariants").sniffImageType(f.buffer) : null;
  if (!f || !type || !SHOT_EXT[type]) return res.status(400).json(body("bad_file"));
  try {
    // Medya güvenliği: screenshots are checked before they are stored (lib/mediaSafety).
    const mediaSafety = require("../lib/mediaSafety");
    const scan = await mediaSafety.screen(f.buffer, { mime: type, userId: req.support.kind === "user" ? String(req.support.userId) : null, purpose: "support" });
    if (scan.status === "block") return mediaSafety.sendBlocked(res);
    const month = new Date().toISOString().slice(0, 7);
    const path = `support/${month}/${Date.now()}-${crypto.randomBytes(8).toString("hex")}.${SHOT_EXT[type]}`;
    const { error } = await supabase.storage.from("media").upload(path, f.buffer, { contentType: type, upsert: false, cacheControl: "31536000" });
    if (error) throw error;
    const { data } = supabase.storage.from("media").getPublicUrl(path);
    mediaSafety.noteStored(scan, { bucket: "media", path, url: data.publicUrl });
    noStore(res);
    res.json({ url: data.publicUrl });
  } catch (err) {
    console.error("[support] upload failed:", err?.message || err);
    res.status(500).json(body("upload_failed"));
  }
});

function adminPing(req, event, payload) {
  try { req.app?.get?.("io")?.to?.("admin")?.emit?.(event, payload); } catch { /* best effort */ }
  try { require("../lib/adminNotify").emit("feedbackNew", { ref: payload.id }); } catch { /* optional */ }
}

router.post("/requests", session.requireSupportAuth, async (req, res) => {
  const auth = req.support;
  const key = `support:create:${ownerOf(auth)}`;
  const ipKey = `support:create:ip:${ipOf(req)}`;
  const checks = [peek(key, L.create)];
  if (auth.kind === "guest") checks.push(peek(ipKey, L.createGuestIp));
  if (rejectIfLimited(res, checks)) return;
  const lang = langOf(req);
  const v = model.validateRequest(req.body, { lang, userAgent: req.get("user-agent") || "" });
  if (v.error) return res.status(400).json(body(v.error, { field: v.field }));
  recordFailure(key, L.create);
  if (auth.kind === "guest") recordFailure(ipKey, L.createGuestIp);
  const now = new Date().toISOString();
  let username = "Guest";
  if (auth.kind === "user") {
    const me = await profileOf(auth.userId).catch(() => null);
    username = me?.username || "Anonymous";
  }
  const row = {
    ...v.value,
    user_id: ownerOf(auth),
    username,
    status: "new",
    viewed: false,
    admin_replies: [],
    details: { ...v.value.details, ...(auth.kind === "guest" ? { guestEmail: auth.email } : {}) },
    user_last_read_at: now,
    created_at: now,
    updated_at: now,
  };
  try {
    const { data, error } = await supabase.from("user_feedback").insert(row).select().single();
    if (error) {
      if (/details|kind|user_last_read_at/.test(error.message || "")) {
        return res.status(503).json(body("not_ready"));
      }
      throw error;
    }
    adminPing(req, "feedback:new", { id: data.id });
    noStore(res);
    res.json({ item: shape(data, true) });
  } catch (err) {
    console.error("[support] create failed:", err?.message || err);
    res.status(500).json(body("SERVER_ERROR"));
  }
});

router.get("/requests", session.requireSupportAuth, async (req, res) => {
  try {
    const rows = (await selectOwn(req.support)) || [];
    noStore(res);
    const items = rows.map((r) => shape(r, false));
    res.json({ items, unread: items.reduce((n, i) => n + i.unread, 0) });
  } catch (err) {
    console.error("[support] list failed:", err?.message || err);
    res.status(500).json(body("SERVER_ERROR"));
  }
});

function validId(id) {
  return /^[0-9a-f-]{36}$/i.test(String(id || ""));
}

router.get("/requests/:id", session.requireSupportAuth, async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).json(body("not_found"));
  try {
    const row = await selectOwn(req.support, { id: req.params.id });
    if (!row) return res.status(404).json(body("not_found"));
    await supabase.from("user_feedback").update({ user_last_read_at: new Date().toISOString() }).eq("id", row.id).eq("user_id", ownerOf(req.support));
    noStore(res);
    res.json({ item: { ...shape(row, true), unread: 0 } });
  } catch (err) {
    console.error("[support] get failed:", err?.message || err);
    res.status(500).json(body("SERVER_ERROR"));
  }
});

router.post("/requests/:id/reply", session.requireSupportAuth, async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).json(body("not_found"));
  const key = `support:reply:${ownerOf(req.support)}`;
  if (rejectIfLimited(res, [peek(key, L.reply)])) return;
  try {
    const row = await selectOwn(req.support, { id: req.params.id });
    if (!row) return res.status(404).json(body("not_found"));
    const out = uf.appendUserReply(row, req.body?.text, req.body?.attachments);
    if (out.error === "closed") return res.status(409).json(body("FEEDBACK_CLOSED"));
    if (out.error) return res.status(400).json(body("empty"));
    recordFailure(key, L.reply);
    const { error } = await supabase.from("user_feedback").update(out.update).eq("id", row.id).eq("user_id", ownerOf(req.support));
    if (error) throw error;
    try { req.app?.get?.("io")?.to?.("admin")?.emit?.("feedback:user_reply", { feedbackId: row.id }); } catch { /* best effort */ }
    noStore(res);
    res.json({ item: { ...shape({ ...row, ...out.update }, true), unread: 0 } });
  } catch (err) {
    console.error("[support] reply failed:", err?.message || err);
    res.status(500).json(body("SERVER_ERROR"));
  }
});

/* ---------------- sitemap (served by the Pages worker at support.descall.com/sitemap.xml) ---------------- */

router.get("/sitemap.xml", limitIp("read"), async (_req, res) => {
  try {
    const base = String(process.env.SUPPORT_PUBLIC_URL || "https://support.descall.com").replace(/\/+$/, "");
    const all = await store.loadCatalog();
    const pages = ["", "/status", "/releases", ...model.CATEGORIES.map((c) => `/c/${c}`)];
    const urls = [];
    const alt = (path, langs = model.LOCALES) => {
      const def = langs.includes("en") ? "en" : langs[0];
      return langs.map((l) => `<xhtml:link rel="alternate" hreflang="${l}" href="${base}/${model.urlSegment(l)}${path}"/>`).join("")
        + `<xhtml:link rel="alternate" hreflang="x-default" href="${base}/${model.urlSegment(def)}${path}"/>`;
    };
    for (const l of model.LOCALES) {
      for (const p of pages) urls.push(`<url><loc>${base}/${model.urlSegment(l)}${p}</loc>${alt(p)}</url>`);
    }
    for (const a of all.articles.filter((x) => x.status === "published")) {
      const p = `/articles/${a.slug}`;
      const last = String(a.updated_at || "").slice(0, 10);
      const langs = model.LOCALES.filter((x) => a.t[x]);
      for (const l of langs) {
        urls.push(`<url><loc>${base}/${model.urlSegment(l)}${p}</loc>${last ? `<lastmod>${last}</lastmod>` : ""}${alt(p, langs)}</url>`);
      }
    }
    res.type("application/xml");
    publicCache(res, 600);
    res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls.join("")}</urlset>\n`);
  } catch (err) {
    console.error("[support] sitemap failed:", err?.message || err);
    res.status(500).type("text/plain").send("sitemap unavailable");
  }
});

function _resetForTests() {
  statusCache = null;
}

module.exports = router;
module.exports._resetForTests = _resetForTests;
