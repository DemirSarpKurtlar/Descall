"use strict";

/**
 * Yardım merkezi data: help_articles, help_article_translations, help_article_votes,
 * help_status_incidents (supabase/migrations/20261207a_help_center.sql, service role
 * only). Before the migration is applied every read falls back to the seed files in
 * backend/content/helpCenter (ready:false) and every write answers not_ready.
 *
 * Reads are cached 60 s per node and dropped on every write. Article views are
 * counted in memory and added to the row once a minute (approximate on purpose).
 */

const supabase = require("../../db/supabase");
const seed = require("../../content/helpCenter");
const md = require("./markdown");
const text = require("./text");
const model = require("./model");

const T = Object.freeze({
  articles: "help_articles",
  translations: "help_article_translations",
  votes: "help_article_votes",
  incidents: "help_status_incidents",
});

const CACHE_MS = 60 * 1000;
let cache = null; // { at, ready, articles }
const parsed = new Map(); // `${id}:${locale}:${updated_at}` -> parse result
const viewBuffer = new Map();
let flushTimer = null;

class StoreError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.name = "StoreError";
    this.code = code;
    this.status = status;
  }
}

function db() {
  return supabase;
}

function isMissing(err) {
  const msg = String(err?.message || err?.details || "");
  return err?.code === "42P01" || err?.code === "PGRST205" || err?.code === "42703" || err?.code === "PGRST204"
    || /help_(articles|article_translations|article_votes|status_incidents)/.test(msg) && /does not exist|not find/i.test(msg);
}

function seedCatalog() {
  const { articles, translations } = seed.seedRows();
  return assemble(articles, translations, false);
}

function assemble(articleRows, translationRows, ready) {
  const byId = new Map();
  for (const a of articleRows || []) {
    byId.set(a.id, {
      id: a.id,
      slug: a.slug,
      category: a.category,
      status: a.status,
      sort: Number(a.sort) || 0,
      related: Array.isArray(a.related) ? a.related.filter((s) => typeof s === "string") : [],
      source_rev: Number(a.source_rev) || 1,
      views: Number(a.views) || 0,
      helpful_yes: Number(a.helpful_yes) || 0,
      helpful_no: Number(a.helpful_no) || 0,
      created_at: a.created_at || null,
      updated_at: a.updated_at || null,
      t: {},
    });
  }
  for (const r of translationRows || []) {
    const a = byId.get(r.article_id);
    if (!a || !model.LOCALES.includes(r.locale)) continue;
    a.t[r.locale] = {
      locale: r.locale,
      title: String(r.title || ""),
      summary: String(r.summary || ""),
      body: String(r.body || ""),
      keywords: Array.isArray(r.keywords) ? r.keywords : [],
      source_rev: Number(r.source_rev) || 0,
      updated_at: r.updated_at || null,
      updated_by: r.updated_by || null,
    };
  }
  const articles = [...byId.values()].sort((x, y) =>
    model.CATEGORIES.indexOf(x.category) - model.CATEGORIES.indexOf(y.category) || x.sort - y.sort || x.slug.localeCompare(y.slug));
  return { ready, articles };
}

async function loadCatalog({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cache.at < CACHE_MS) return cache;
  let next;
  try {
    const [a, t] = await Promise.all([
      db().from(T.articles).select("*").limit(2000),
      db().from(T.translations).select("*").limit(20000),
    ]);
    if (a.error || t.error) {
      const err = a.error || t.error;
      if (isMissing(err)) next = seedCatalog();
      else throw err;
    } else {
      next = assemble(a.data, t.data, true);
    }
  } catch (err) {
    if (cache) return cache; // keep serving the last good copy
    console.warn("[helpCenter] catalog read failed:", err?.message || err);
    next = seedCatalog();
  }
  cache = { ...next, at: Date.now() };
  return cache;
}

function invalidate() {
  cache = null;
}

/** The text shown for a locale: own language, else English, else Turkish. */
function pickText(article, locale) {
  const order = [locale, "en", model.SOURCE_LOCALE].filter((l, i, arr) => l && arr.indexOf(l) === i);
  for (const l of order) {
    const t = article.t[l];
    if (t && t.title && t.body) return t;
  }
  return null;
}

function parseCached(article, t) {
  const key = `${article.id}:${t.locale}:${t.updated_at || ""}:${t.body.length}`;
  let p = parsed.get(key);
  if (!p) {
    p = md.parse(t.body);
    if (parsed.size > 600) parsed.clear();
    parsed.set(key, p);
  }
  return p;
}

/** Card fields of a published article in one language (lists, search). */
function card(article, locale) {
  const t = pickText(article, locale);
  if (!t) return null;
  const p = parseCached(article, t);
  return {
    id: article.id,
    slug: article.slug,
    category: article.category,
    title: t.title,
    summary: t.summary,
    locale: t.locale,
    fallback: t.locale !== locale,
    readMin: text.readMinutes(p.plain),
    updatedAt: t.updated_at || article.updated_at,
    views: article.views,
    helpful: article.helpful_yes,
  };
}

async function publishedArticles() {
  const cat = await loadCatalog();
  return { ready: cat.ready, articles: cat.articles.filter((a) => a.status === "published") };
}

async function list(locale, { category = null } = {}) {
  const { ready, articles } = await publishedArticles();
  const items = articles.filter((a) => !category || a.category === category).map((a) => card(a, locale)).filter(Boolean);
  return { ready, items };
}

async function categories(locale) {
  const { ready, articles } = await publishedArticles();
  const counts = Object.fromEntries(model.CATEGORIES.map((c) => [c, 0]));
  for (const a of articles) if (pickText(a, locale)) counts[a.category] = (counts[a.category] || 0) + 1;
  return { ready, categories: model.CATEGORIES.map((id) => ({ id, count: counts[id] || 0 })), total: articles.length };
}

async function popular(locale, limit = 6) {
  const { ready, articles } = await publishedArticles();
  const items = [...articles]
    .sort((x, y) => y.views - x.views || y.helpful_yes - x.helpful_yes || model.CATEGORIES.indexOf(x.category) - model.CATEGORIES.indexOf(y.category) || x.sort - y.sort)
    .map((a) => card(a, locale)).filter(Boolean).slice(0, limit);
  return { ready, items };
}

async function search(locale, query, { limit = 20 } = {}) {
  const q = text.cleanQuery(query);
  const { ready, articles } = await publishedArticles();
  if (!q) return { ready, query: "", items: [] };
  const docs = [];
  for (const a of articles) {
    // Search the reader's language and, so a Turkish word still finds the article, Turkish too.
    for (const loc of [...new Set([locale, model.SOURCE_LOCALE])]) {
      const t = a.t[loc];
      if (!t) continue;
      const p = parseCached(a, t);
      docs.push({ article: a, loc, title: t.title, summary: t.summary, body: p.plain, keywords: t.keywords, views: a.views });
    }
  }
  const hits = text.search(docs, q, { limit: limit * 2 });
  const seen = new Set();
  const items = [];
  for (const h of hits) {
    if (seen.has(h.doc.article.id)) continue;
    seen.add(h.doc.article.id);
    const c = card(h.doc.article, locale);
    if (!c) continue;
    const t = pickText(h.doc.article, locale);
    const p = parseCached(h.doc.article, t);
    c.snippet = text.snippet(`${t.summary}\n${p.plain}`, q);
    items.push(c);
    if (items.length >= limit) break;
  }
  return { ready, query: q, items };
}

/** One article with its body tree, table of contents, related and prev / next. */
async function getArticle(slug, locale, { includeDrafts = false } = {}) {
  const cat = await loadCatalog();
  const pool = cat.articles.filter((a) => includeDrafts || a.status === "published");
  const idx = pool.findIndex((a) => a.slug === slug);
  if (idx < 0) return { ready: cat.ready, article: null };
  const a = pool[idx];
  const t = pickText(a, locale);
  if (!t) return { ready: cat.ready, article: null };
  const p = parseCached(a, t);
  const relatedSlugs = [...a.related, ...pool.filter((x) => x.category === a.category && x.id !== a.id).map((x) => x.slug)];
  const related = [];
  for (const s of relatedSlugs) {
    if (related.length >= 4) break;
    if (s === a.slug || related.some((r) => r.slug === s)) continue;
    const r = pool.find((x) => x.slug === s);
    const c = r && card(r, locale);
    if (c) related.push(c);
  }
  const prev = idx > 0 ? card(pool[idx - 1], locale) : null;
  const next = idx < pool.length - 1 ? card(pool[idx + 1], locale) : null;
  return {
    ready: cat.ready,
    article: {
      ...card(a, locale),
      status: a.status,
      blocks: p.blocks,
      headings: p.headings.filter((h) => h.level === 2),
      html: md.toHtml(p.blocks),
      keywords: t.keywords,
      helpfulYes: a.helpful_yes,
      helpfulNo: a.helpful_no,
      locales: model.LOCALES.filter((l) => a.t[l]),
      related,
      prev: prev ? { slug: prev.slug, title: prev.title } : null,
      next: next ? { slug: next.slug, title: next.title } : null,
    },
  };
}

/* ---------------- views and votes ---------------- */

function recordView(id) {
  if (!id) return;
  viewBuffer.set(id, (viewBuffer.get(id) || 0) + 1);
  if (!flushTimer && process.env.NODE_ENV !== "test") {
    flushTimer = setTimeout(() => {
      flushTimer = null;
      flushViews().catch(() => {});
    }, 60 * 1000);
    if (flushTimer.unref) flushTimer.unref();
  }
}

async function flushViews() {
  if (!viewBuffer.size) return 0;
  const cat = await loadCatalog();
  if (!cat.ready) { viewBuffer.clear(); return 0; }
  const pending = [...viewBuffer.entries()];
  viewBuffer.clear();
  let n = 0;
  for (const [id, add] of pending) {
    const { data, error } = await db().from(T.articles).select("id, views").eq("id", id).maybeSingle();
    if (error || !data) continue;
    const views = (Number(data.views) || 0) + add;
    const res = await db().from(T.articles).update({ views }).eq("id", id);
    if (!res.error) {
      n += 1;
      const a = cat.articles.find((x) => x.id === id);
      if (a) a.views = views;
    }
  }
  return n;
}

/**
 * One vote per article per voter (a keyed hash of the account or the browser).
 * Changing the answer moves the vote; the same answer twice changes nothing.
 */
async function vote(articleId, voter, helpful) {
  const cat = await loadCatalog();
  if (!cat.ready) throw new StoreError("not_ready", 503);
  const a = cat.articles.find((x) => x.id === articleId && x.status === "published");
  if (!a) throw new StoreError("not_found", 404);
  const { data: prev, error: readErr } = await db().from(T.votes).select("helpful").eq("article_id", articleId).eq("voter", voter).maybeSingle();
  if (readErr) throw readErr;
  const was = prev ? Boolean(prev.helpful) : null; // read before the upsert
  if (was === Boolean(helpful)) return { yes: a.helpful_yes, no: a.helpful_no, changed: false };
  const now = new Date().toISOString();
  const up = await db().from(T.votes).upsert({ article_id: articleId, voter, helpful: Boolean(helpful), created_at: now }, { onConflict: "article_id,voter" });
  if (up.error) throw up.error;
  const { data: row, error } = await db().from(T.articles).select("helpful_yes, helpful_no").eq("id", articleId).maybeSingle();
  if (error || !row) throw error || new StoreError("not_found", 404);
  let yes = Number(row.helpful_yes) || 0;
  let no = Number(row.helpful_no) || 0;
  if (was !== null) { if (was) yes = Math.max(0, yes - 1); else no = Math.max(0, no - 1); }
  if (helpful) yes += 1; else no += 1;
  const res = await db().from(T.articles).update({ helpful_yes: yes, helpful_no: no }).eq("id", articleId);
  if (res.error) throw res.error;
  a.helpful_yes = yes;
  a.helpful_no = no;
  return { yes, no, changed: true };
}

/* ---------------- admin ---------------- */

function adminShape(a) {
  const src = a.t[model.SOURCE_LOCALE] || null;
  return {
    id: a.id,
    slug: a.slug,
    category: a.category,
    status: a.status,
    sort: a.sort,
    related: a.related,
    sourceRev: a.source_rev,
    views: a.views,
    helpfulYes: a.helpful_yes,
    helpfulNo: a.helpful_no,
    updatedAt: a.updated_at,
    title: (src || pickText(a, "en") || {}).title || a.slug,
    locales: Object.fromEntries(model.LOCALES.map((l) => {
      const t = a.t[l];
      return [l, t ? { present: true, stale: model.isStale(t, a), updatedAt: t.updated_at } : { present: false, stale: false, updatedAt: null }];
    })),
  };
}

async function adminList() {
  const cat = await loadCatalog({ fresh: true });
  return { ready: cat.ready, articles: cat.articles.map(adminShape) };
}

async function adminGet(id) {
  const cat = await loadCatalog({ fresh: true });
  const a = cat.articles.find((x) => x.id === id);
  if (!a) return { ready: cat.ready, article: null };
  return {
    ready: cat.ready,
    article: {
      ...adminShape(a),
      translations: Object.fromEntries(Object.entries(a.t).map(([l, t]) => [l, {
        title: t.title, summary: t.summary, body: t.body, keywords: t.keywords, sourceRev: t.source_rev,
        stale: model.isStale(t, a), updatedAt: t.updated_at,
      }])),
    },
  };
}

async function requireReady() {
  const cat = await loadCatalog({ fresh: true });
  if (!cat.ready) throw new StoreError("not_ready", 503);
  return cat;
}

async function createArticle(meta, sourceText, actorId) {
  const cat = await requireReady();
  if (cat.articles.some((a) => a.slug === meta.slug)) throw new StoreError("slug_taken", 409);
  const now = new Date().toISOString();
  const ins = await db().from(T.articles).insert({
    slug: meta.slug, category: meta.category, status: meta.status || "draft", sort: meta.sort ?? 100,
    related: [], source_rev: 1, views: 0, helpful_yes: 0, helpful_no: 0, created_at: now, updated_at: now, updated_by: actorId || null,
  }).select("*").single();
  if (ins.error) {
    if (ins.error.code === "23505") throw new StoreError("slug_taken", 409);
    throw ins.error;
  }
  const id = ins.data.id;
  const tr = await db().from(T.translations).insert({
    article_id: id, locale: model.SOURCE_LOCALE, ...sourceText, source_rev: 1, updated_at: now, updated_by: actorId || null,
  });
  if (tr.error) throw tr.error;
  invalidate();
  return id;
}

async function updateArticle(id, meta, actorId) {
  const cat = await requireReady();
  const a = cat.articles.find((x) => x.id === id);
  if (!a) throw new StoreError("not_found", 404);
  if (meta.slug && meta.slug !== a.slug && cat.articles.some((x) => x.slug === meta.slug)) throw new StoreError("slug_taken", 409);
  const patch = { ...meta, updated_at: new Date().toISOString(), updated_by: actorId || null };
  if (Array.isArray(meta.related)) patch.related = meta.related.filter((s) => model.SLUG_RE.test(s) && s !== a.slug).slice(0, 6);
  const res = await db().from(T.articles).update(patch).eq("id", id);
  if (res.error) throw res.error;
  invalidate();
  return { before: { slug: a.slug, category: a.category, status: a.status, sort: a.sort } };
}

/**
 * Save one language. A Turkish change to the title, summary or body moves the
 * article's source_rev, which marks every other language stale.
 */
async function saveTranslation(id, locale, value, actorId) {
  const cat = await requireReady();
  const a = cat.articles.find((x) => x.id === id);
  if (!a) throw new StoreError("not_found", 404);
  if (!model.LOCALES.includes(locale)) throw new StoreError("bad_locale", 400);
  const now = new Date().toISOString();
  let rev = a.source_rev;
  const before = a.t[locale] || null;
  if (locale === model.SOURCE_LOCALE && model.sourceChanged(before, value)) rev = before ? a.source_rev + 1 : a.source_rev;
  const row = {
    article_id: id, locale, title: value.title, summary: value.summary, body: value.body, keywords: value.keywords,
    source_rev: rev, updated_at: now, updated_by: actorId || null,
  };
  const up = await db().from(T.translations).upsert(row, { onConflict: "article_id,locale" });
  if (up.error) throw up.error;
  if (rev !== a.source_rev || locale === model.SOURCE_LOCALE) {
    const res = await db().from(T.articles).update({ source_rev: rev, updated_at: now, updated_by: actorId || null }).eq("id", id);
    if (res.error) throw res.error;
  }
  invalidate();
  return { sourceRev: rev, created: !before, sourceChanged: rev !== a.source_rev };
}

async function deleteTranslation(id, locale) {
  await requireReady();
  if (locale === model.SOURCE_LOCALE) throw new StoreError("source_locale", 400);
  const res = await db().from(T.translations).delete().eq("article_id", id).eq("locale", locale);
  if (res.error) throw res.error;
  invalidate();
}

async function deleteArticle(id) {
  const cat = await requireReady();
  const a = cat.articles.find((x) => x.id === id);
  if (!a) throw new StoreError("not_found", 404);
  await db().from(T.translations).delete().eq("article_id", id);
  await db().from(T.votes).delete().eq("article_id", id);
  const res = await db().from(T.articles).delete().eq("id", id);
  if (res.error) throw res.error;
  invalidate();
  return { slug: a.slug };
}

/* ---------------- status incidents ---------------- */

async function listIncidents({ sinceDays = 90, limit = 100 } = {}) {
  const since = new Date(Date.now() - sinceDays * 86400000).toISOString();
  const { data, error } = await db().from(T.incidents).select("*").gte("started_at", since).order("started_at", { ascending: false }).limit(limit);
  if (error) {
    if (isMissing(error)) return { ready: false, incidents: [] };
    throw error;
  }
  return { ready: true, incidents: data || [] };
}

async function createIncident(row, actorId) {
  const ins = await db().from(T.incidents).insert({ ...row, created_by: actorId || null, created_at: new Date().toISOString() }).select("*").single();
  if (ins.error) {
    if (isMissing(ins.error)) throw new StoreError("not_ready", 503);
    throw ins.error;
  }
  return ins.data;
}

async function updateIncident(id, patch) {
  const res = await db().from(T.incidents).update(patch).eq("id", id).select("*").maybeSingle();
  if (res.error) {
    if (isMissing(res.error)) throw new StoreError("not_ready", 503);
    throw res.error;
  }
  if (!res.data) throw new StoreError("not_found", 404);
  return res.data;
}

async function deleteIncident(id) {
  const res = await db().from(T.incidents).delete().eq("id", id);
  if (res.error) {
    if (isMissing(res.error)) throw new StoreError("not_ready", 503);
    throw res.error;
  }
}

function _resetForTests() {
  cache = null;
  parsed.clear();
  viewBuffer.clear();
}

module.exports = {
  T, StoreError, isMissing, loadCatalog, invalidate, pickText,
  list, categories, popular, search, getArticle, recordView, flushViews, vote,
  adminList, adminGet, createArticle, updateArticle, saveTranslation, deleteTranslation, deleteArticle,
  listIncidents, createIncident, updateIncident, deleteIncident,
  _resetForTests,
};
