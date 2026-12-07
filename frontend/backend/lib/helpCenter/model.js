"use strict";

/**
 * Yardım merkezi pure rules: categories, locales, article / translation validation,
 * the "stale translation" rule, support request validation and guest identity.
 * No database, no network (lib/helpCenter/store.js does the reads and writes).
 */

const crypto = require("crypto");
const { isOwnMediaUrl } = require("../userFeedback");
const { MAX_SOURCE } = require("./markdown");

/** Article categories in menu order; icon names are Phosphor icons (support site). */
const CATEGORIES = Object.freeze(["account", "calls", "servers", "plus", "descoin", "privacy", "apps"]);
/** Request topics = the categories plus "other". */
const TOPICS = Object.freeze([...CATEGORIES, "other"]);

/** Live UI languages, Turkish first (the source language of every article). */
const LOCALES = Object.freeze(["tr", "en", "de", "es", "fr", "pt-BR", "ru"]);
const SOURCE_LOCALE = "tr";
/** URL segment for a locale: "pt-BR" -> "pt-br". */
const urlSegment = (loc) => String(loc).toLowerCase();
function localeFromSegment(seg) {
  const s = String(seg || "").toLowerCase();
  return LOCALES.find((l) => l.toLowerCase() === s) || null;
}
/** First live locale named by an Accept-Language header, else English. */
function localeFromAcceptLanguage(header, fallback = "en") {
  for (const part of String(header || "").split(",")) {
    const tag = part.split(";")[0].trim().toLowerCase();
    if (!tag) continue;
    const exact = LOCALES.find((l) => l.toLowerCase() === tag);
    if (exact) return exact;
    const base = tag.split("-")[0];
    const byBase = LOCALES.find((l) => l.toLowerCase().split("-")[0] === base);
    if (byBase) return byBase;
  }
  return fallback;
}

const STATUSES = Object.freeze(["draft", "published"]);
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LIMITS = Object.freeze({
  slugMin: 3, slugMax: 80, titleMin: 3, titleMax: 140, summaryMax: 300, bodyMax: MAX_SOURCE,
  keywordsMax: 20, keywordMax: 40,
  subjectMin: 4, subjectMax: 120, descriptionMin: 20, descriptionMax: 4000, shotsMax: 3,
});

function clip(s, n) {
  return String(s == null ? "" : s).slice(0, n);
}

/** Article metadata from the admin editor. { value } or { error: code, field }. */
function validateArticle(input, { partial = false } = {}) {
  const b = input && typeof input === "object" ? input : {};
  const out = {};
  if (!partial || b.slug !== undefined) {
    const slug = String(b.slug || "").trim().toLowerCase();
    if (slug.length < LIMITS.slugMin || slug.length > LIMITS.slugMax || !SLUG_RE.test(slug)) return { error: "bad_slug", field: "slug" };
    out.slug = slug;
  }
  if (!partial || b.category !== undefined) {
    if (!CATEGORIES.includes(b.category)) return { error: "bad_category", field: "category" };
    out.category = b.category;
  }
  if (!partial || b.status !== undefined) {
    const status = b.status === undefined ? "draft" : b.status;
    if (!STATUSES.includes(status)) return { error: "bad_status", field: "status" };
    out.status = status;
  }
  if (b.sort !== undefined) {
    const n = Number(b.sort);
    if (!Number.isInteger(n) || n < 0 || n > 999) return { error: "bad_sort", field: "sort" };
    out.sort = n;
  }
  return { value: out };
}

/** One language version from the editor. { value } or { error, field }. */
function validateTranslation(input) {
  const b = input && typeof input === "object" ? input : {};
  const title = String(b.title || "").replace(/\s+/g, " ").trim();
  if (title.length < LIMITS.titleMin || title.length > LIMITS.titleMax) return { error: "bad_title", field: "title" };
  const summary = String(b.summary || "").replace(/\s+/g, " ").trim();
  if (summary.length > LIMITS.summaryMax) return { error: "bad_summary", field: "summary" };
  const body = String(b.body || "").replace(/\r\n?/g, "\n");
  if (!body.trim()) return { error: "bad_body", field: "body" };
  if (body.length > LIMITS.bodyMax) return { error: "body_too_long", field: "body" };
  const keywords = [...new Set((Array.isArray(b.keywords) ? b.keywords : String(b.keywords || "").split(","))
    .map((k) => String(k).replace(/\s+/g, " ").trim().slice(0, LIMITS.keywordMax)).filter(Boolean))].slice(0, LIMITS.keywordsMax);
  return { value: { title, summary, body, keywords } };
}

/**
 * A translation is stale when the Turkish source changed after it was written:
 * the article's source_rev moved past the rev the translation was saved against.
 */
function isStale(translation, article) {
  if (!translation || !article) return false;
  if (translation.locale === SOURCE_LOCALE) return false;
  return Number(translation.source_rev || 0) < Number(article.source_rev || 0);
}

/** Does a Turkish edit change the text translators work from (title, summary or body)? */
function sourceChanged(before, after) {
  if (!before) return true;
  return ["title", "summary", "body"].some((k) => String(before[k] || "") !== String(after[k] || ""));
}

/* ---------------- support requests ---------------- */

const EMAIL_RE = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[a-z]{2,24}$/i;

function normalizeEmail(raw) {
  const e = String(raw || "").trim().toLowerCase();
  return e.length <= 254 && EMAIL_RE.test(e) ? e : "";
}

/** "de***@ornek.com" for lists and the admin card. */
function maskEmail(email) {
  const e = String(email || "");
  const at = e.indexOf("@");
  if (at < 1) return "";
  const name = e.slice(0, at);
  return `${name.slice(0, Math.min(2, name.length))}***${e.slice(at)}`;
}

/** Stable, non-reversible owner id for a guest's requests (user_feedback.user_id). */
function guestKey(email, secret = process.env.JWT_SECRET || "") {
  const h = crypto.createHmac("sha256", `support-guest:${secret}`).update(normalizeEmail(email)).digest("hex");
  return `guest:${h.slice(0, 40)}`;
}

function isGuestOwner(userId) {
  return /^guest:[0-9a-f]{40}$/.test(String(userId || ""));
}

/** Topic -> legacy user_feedback category / kind (CHECK constraints of that table). */
const CATEGORY_OF_TOPIC = Object.freeze({
  account: "security", privacy: "security", calls: "bug", apps: "bug",
  servers: "other", plus: "other", descoin: "other", other: "other",
});
const KIND_OF_TOPIC = Object.freeze({
  account: "suggestion", privacy: "suggestion", calls: "bug", apps: "bug",
  servers: "suggestion", plus: "suggestion", descoin: "suggestion", other: "suggestion",
});

function cleanDevice(d) {
  if (!d || typeof d !== "object" || d.include === false) return null;
  const pick = (v, n) => clip(String(v || "").replace(/[\u0000-\u001f<>]/g, " ").trim(), n);
  const out = { os: pick(d.os, 40), app: pick(d.app, 60), browser: pick(d.browser, 40), kind: pick(d.kind, 20) };
  return Object.values(out).some(Boolean) ? out : null;
}

/**
 * The request form. Returns { value: row } (user_feedback columns, without user_id /
 * username) or { error: code, field }.
 */
function validateRequest(input, { lang = "tr", userAgent = "", env = process.env } = {}) {
  const b = input && typeof input === "object" ? input : {};
  const topic = TOPICS.includes(b.topic) ? b.topic : null;
  if (!topic) return { error: "bad_topic", field: "topic" };
  const subject = String(b.subject || "").replace(/\s+/g, " ").trim();
  if (subject.length < LIMITS.subjectMin) return { error: "subject_short", field: "subject" };
  if (subject.length > LIMITS.subjectMax) return { error: "subject_long", field: "subject" };
  const description = String(b.description || "").replace(/\r\n?/g, "\n").trim();
  if (description.length < LIMITS.descriptionMin) return { error: "description_short", field: "description" };
  if (description.length > LIMITS.descriptionMax) return { error: "description_long", field: "description" };
  const shots = Array.isArray(b.attachments) ? b.attachments : [];
  if (shots.length > LIMITS.shotsMax) return { error: "too_many_shots", field: "attachments" };
  if (shots.some((u) => !isOwnMediaUrl(u, env))) return { error: "bad_shot", field: "attachments" };
  const device = cleanDevice(b.device);
  const ua = String(userAgent || "").slice(0, 300);
  const loc = LOCALES.includes(lang) ? lang : "tr";
  const platformLabel = device ? [device.os, device.kind].filter(Boolean).join(" ") || "web" : "hidden";
  return {
    value: {
      kind: KIND_OF_TOPIC[topic],
      category: CATEGORY_OF_TOPIC[topic],
      priority: "medium",
      subject,
      message: description,
      attachments: shots.slice(0, LIMITS.shotsMax),
      details: {
        source: "support",
        topic,
        lang: loc,
        ...(device ? { device, client: { ua } } : {}),
      },
      platform: device ? clip(`${platformLabel} ${ua}`.trim(), 160) : "hidden",
      app_version: device ? clip(device.app || "web", 80) : "hidden",
    },
  };
}

/** "DS-1A2B3C" style reference shown to the person (from the row id, no counter). */
function requestRef(id) {
  const hex = String(id || "").replace(/[^0-9a-f]/gi, "").toUpperCase();
  return hex ? `DS-${hex.slice(0, 6)}` : "DS-";
}

module.exports = {
  CATEGORIES, TOPICS, LOCALES, SOURCE_LOCALE, STATUSES, LIMITS, SLUG_RE,
  urlSegment, localeFromSegment, localeFromAcceptLanguage,
  validateArticle, validateTranslation, isStale, sourceChanged,
  normalizeEmail, maskEmail, guestKey, isGuestOwner, validateRequest, requestRef, cleanDevice,
};
