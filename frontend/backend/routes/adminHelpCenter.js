"use strict";

/**
 * Yardım Merkezi (section helpCenter, owner grants it), mounted inside routes/admin.js
 * after requireAuth, requireAdmin, 2FA, step-up and the section check.
 *
 *   GET    /help-center/articles                    list + per-language state (stale, missing)
 *   GET    /help-center/articles/:id                every language's text
 *   POST   /help-center/articles                    { slug, category, status, sort, title, summary, body, keywords }
 *   PATCH  /help-center/articles/:id                { slug?, category?, status?, sort?, related? }
 *   PUT    /help-center/articles/:id/text/:locale   { title, summary, body, keywords }
 *   DELETE /help-center/articles/:id/text/:locale   (never the Turkish source)
 *   DELETE /help-center/articles/:id                { reason }
 *   POST   /help-center/preview                     { body } -> html (same sanitizer as the site)
 *   GET    /help-center/stats                       views / votes / requests by topic
 *   GET|POST|PATCH|DELETE /help-center/incidents    status page incidents (per-language title / body)
 *
 * Every write lands in İşlem kaydı (help_article_*, help_incident_*); the article text never does.
 */

const express = require("express");
const supabase = require("../db/supabase");
const state = require("../runtime/sharedState");
const model = require("../lib/helpCenter/model");
const store = require("../lib/helpCenter/store");
const md = require("../lib/helpCenter/markdown");
const { SERVICES, LEVELS } = require("../lib/helpCenter/status");

const router = express.Router();

function audit(req, action, target, meta = {}) {
  state.appendAudit(req.user.id, req.user.username, action, String(target || "").slice(0, 120), meta);
}

function fail(res, err, what) {
  if (err && err.name === "StoreError") return res.status(err.status || 400).json({ error: err.message, code: err.message });
  console.error(`[admin/help-center] ${what} failed:`, err?.message || err);
  return res.status(500).json({ error: "Something went wrong.", code: "SERVER_ERROR" });
}

function validId(id) {
  return /^[0-9a-f-]{36}$/i.test(String(id || ""));
}

router.get("/help-center/articles", async (_req, res) => {
  try {
    res.set("Cache-Control", "no-store");
    res.json(await store.adminList());
  } catch (err) {
    fail(res, err, "list");
  }
});

router.get("/help-center/articles/:id", async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).json({ error: "not_found", code: "not_found" });
  try {
    const out = await store.adminGet(req.params.id);
    if (!out.article) return res.status(404).json({ error: "not_found", code: "not_found", ready: out.ready });
    res.set("Cache-Control", "no-store");
    res.json(out);
  } catch (err) {
    fail(res, err, "get");
  }
});

router.post("/help-center/articles", async (req, res) => {
  const meta = model.validateArticle(req.body);
  if (meta.error) return res.status(400).json({ error: meta.error, code: meta.error, field: meta.field });
  const text = model.validateTranslation(req.body);
  if (text.error) return res.status(400).json({ error: text.error, code: text.error, field: text.field });
  try {
    const id = await store.createArticle(meta.value, text.value, req.user.id);
    audit(req, "help_article_create", id, { slug: meta.value.slug, category: meta.value.category, status: meta.value.status });
    res.json(await store.adminGet(id));
  } catch (err) {
    fail(res, err, "create");
  }
});

router.patch("/help-center/articles/:id", async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).json({ error: "not_found", code: "not_found" });
  const meta = model.validateArticle(req.body, { partial: true });
  if (meta.error) return res.status(400).json({ error: meta.error, code: meta.error, field: meta.field });
  const value = { ...meta.value };
  if (Array.isArray(req.body?.related)) value.related = req.body.related.map(String);
  if (!Object.keys(value).length) return res.status(400).json({ error: "no_change", code: "no_change" });
  try {
    const out = await store.updateArticle(req.params.id, value, req.user.id);
    const changed = Object.fromEntries(Object.keys(value).filter((k) => k !== "related").map((k) => [k, { from: out.before[k] ?? null, to: value[k] }]));
    const action = value.status && value.status !== out.before.status
      ? (value.status === "published" ? "help_article_publish" : "help_article_unpublish")
      : "help_article_update";
    audit(req, action, req.params.id, { slug: value.slug || out.before.slug, changed, related: Array.isArray(value.related) ? value.related.length : undefined });
    res.json(await store.adminGet(req.params.id));
  } catch (err) {
    fail(res, err, "update");
  }
});

router.put("/help-center/articles/:id/text/:locale", async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).json({ error: "not_found", code: "not_found" });
  const locale = model.LOCALES.includes(req.params.locale) ? req.params.locale : null;
  if (!locale) return res.status(400).json({ error: "bad_locale", code: "bad_locale" });
  const text = model.validateTranslation(req.body);
  if (text.error) return res.status(400).json({ error: text.error, code: text.error, field: text.field });
  try {
    const out = await store.saveTranslation(req.params.id, locale, text.value, req.user.id);
    audit(req, "help_article_text", req.params.id, { locale, created: out.created, sourceChanged: out.sourceChanged, sourceRev: out.sourceRev, length: text.value.body.length });
    res.json(await store.adminGet(req.params.id));
  } catch (err) {
    fail(res, err, "text");
  }
});

router.delete("/help-center/articles/:id/text/:locale", async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).json({ error: "not_found", code: "not_found" });
  const locale = model.LOCALES.includes(req.params.locale) ? req.params.locale : null;
  if (!locale) return res.status(400).json({ error: "bad_locale", code: "bad_locale" });
  try {
    await store.deleteTranslation(req.params.id, locale);
    audit(req, "help_article_text_delete", req.params.id, { locale });
    res.json(await store.adminGet(req.params.id));
  } catch (err) {
    fail(res, err, "text delete");
  }
});

router.delete("/help-center/articles/:id", async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).json({ error: "not_found", code: "not_found" });
  const reason = String(req.body?.reason ?? req.query?.reason ?? "").trim().slice(0, 300);
  if (reason.length < 3) return res.status(400).json({ error: "reason_required", code: "reason_required" });
  try {
    const out = await store.deleteArticle(req.params.id);
    audit(req, "help_article_delete", req.params.id, { slug: out.slug, reason });
    res.json({ ok: true });
  } catch (err) {
    fail(res, err, "delete");
  }
});

router.post("/help-center/preview", (req, res) => {
  const body = String(req.body?.body || "").slice(0, md.MAX_SOURCE);
  const p = md.parse(body);
  res.json({ html: md.toHtml(p.blocks), headings: p.headings, words: p.plain.split(/\s+/).filter(Boolean).length });
});

router.get("/help-center/stats", async (_req, res) => {
  try {
    const list = await store.adminList();
    const topics = Object.fromEntries(model.TOPICS.map((t) => [t, 0]));
    const statuses = { new: 0, in_progress: 0, resolved: 0, closed: 0 };
    let requests = 0;
    let guests = 0;
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    const { data, error } = await supabase.from("user_feedback").select("user_id, status, details, created_at").gte("created_at", since).limit(5000);
    if (!error) {
      for (const r of data || []) {
        if (r.details?.source !== "support") continue;
        requests += 1;
        if (model.isGuestOwner(r.user_id)) guests += 1;
        if (topics[r.details.topic] != null) topics[r.details.topic] += 1;
        if (statuses[r.status] != null) statuses[r.status] += 1;
      }
    }
    const arts = list.articles;
    res.set("Cache-Control", "no-store");
    res.json({
      ready: list.ready,
      articles: arts.length,
      published: arts.filter((a) => a.status === "published").length,
      views: arts.reduce((n, a) => n + (a.views || 0), 0),
      helpfulYes: arts.reduce((n, a) => n + (a.helpfulYes || 0), 0),
      helpfulNo: arts.reduce((n, a) => n + (a.helpfulNo || 0), 0),
      stale: arts.reduce((n, a) => n + Object.values(a.locales).filter((l) => l.stale).length, 0),
      missing: arts.reduce((n, a) => n + Object.values(a.locales).filter((l) => !l.present).length, 0),
      requests30d: { total: requests, guests, topics, statuses },
    });
  } catch (err) {
    fail(res, err, "stats");
  }
});

/* ---------------- incidents ---------------- */

function cleanLangText(obj, max) {
  const out = {};
  if (obj && typeof obj === "object") {
    for (const l of model.LOCALES) {
      const v = String(obj[l] || "").replace(/\s+$/g, "").trim().slice(0, max);
      if (v) out[l] = v;
    }
  }
  return out;
}

function cleanIncident(body, { partial = false } = {}) {
  const b = body && typeof body === "object" ? body : {};
  const out = {};
  if (!partial || "title" in b) {
    out.title = cleanLangText(b.title, 160);
    if (!out.title.tr && !out.title.en) return { error: "title_required" };
  }
  if (!partial || "body" in b) out.body = cleanLangText(b.body, 1200);
  if (!partial || "level" in b) {
    if (!LEVELS.includes(b.level)) return { error: "bad_level" };
    out.level = b.level;
  }
  if (!partial || "services" in b) {
    const s = (Array.isArray(b.services) ? b.services : []).filter((x) => SERVICES.includes(x));
    if (!s.length) return { error: "services_required" };
    out.services = [...new Set(s)];
  }
  for (const k of ["started_at", "resolved_at"]) {
    if (!partial && k === "started_at" && !b[k]) return { error: "started_required" };
    if (k in b) {
      if (b[k] == null || b[k] === "") { if (k === "resolved_at") out[k] = null; continue; }
      const ms = new Date(b[k]).getTime();
      if (!Number.isFinite(ms)) return { error: `bad_${k}` };
      out[k] = new Date(ms).toISOString();
    }
  }
  if (out.started_at && out.resolved_at && out.resolved_at < out.started_at) return { error: "resolved_before_start" };
  return { value: out };
}

router.get("/help-center/incidents", async (_req, res) => {
  try {
    const out = await store.listIncidents({ sinceDays: 365, limit: 200 });
    res.set("Cache-Control", "no-store");
    res.json(out);
  } catch (err) {
    fail(res, err, "incidents");
  }
});

router.post("/help-center/incidents", async (req, res) => {
  const v = cleanIncident(req.body);
  if (v.error) return res.status(400).json({ error: v.error, code: v.error });
  try {
    const row = await store.createIncident(v.value, req.user.id);
    audit(req, "help_incident_create", row.id, { level: row.level, services: row.services });
    res.json({ incident: row });
  } catch (err) {
    fail(res, err, "incident create");
  }
});

router.patch("/help-center/incidents/:id", async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).json({ error: "not_found", code: "not_found" });
  const v = cleanIncident(req.body, { partial: true });
  if (v.error) return res.status(400).json({ error: v.error, code: v.error });
  if (!Object.keys(v.value).length) return res.status(400).json({ error: "no_change", code: "no_change" });
  try {
    const row = await store.updateIncident(req.params.id, v.value);
    audit(req, v.value.resolved_at ? "help_incident_resolve" : "help_incident_update", row.id, { fields: Object.keys(v.value) });
    res.json({ incident: row });
  } catch (err) {
    fail(res, err, "incident update");
  }
});

router.delete("/help-center/incidents/:id", async (req, res) => {
  if (!validId(req.params.id)) return res.status(404).json({ error: "not_found", code: "not_found" });
  try {
    await store.deleteIncident(req.params.id);
    audit(req, "help_incident_delete", req.params.id, {});
    res.json({ ok: true });
  } catch (err) {
    fail(res, err, "incident delete");
  }
});

module.exports = router;
module.exports._cleanIncident = cleanIncident;
