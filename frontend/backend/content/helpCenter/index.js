"use strict";

/**
 * Yardım merkezi seed: metadata + the text in every live language. Used by the
 * seed migration generator and, before the migration is applied, served read-only.
 */

const crypto = require("crypto");
const META = require("./meta");

const LOCALES = ["tr", "en", "de", "es", "fr", "pt-BR", "ru"];
const TEXT = Object.freeze(Object.fromEntries(LOCALES.map((l) => [l, require(`./${l}`)])));

/** Stable uuid per slug (same id in the migration and in the read-only fallback). */
function seedId(slug) {
  const h = crypto.createHash("sha1").update(`descall-help-article:${slug}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h.slice(16, 18), 16) & 0x3f) | 0x80).toString(16)}${h.slice(18, 20)}-${h.slice(20, 32)}`;
}

/** Rows shaped like the database tables. */
function seedRows(now = "2026-12-07T00:00:00.000Z") {
  const articles = [];
  const translations = [];
  for (const m of META) {
    const id = seedId(m.slug);
    articles.push({
      id, slug: m.slug, category: m.category, status: "published", sort: m.sort, related: m.related || [],
      source_rev: 1, views: 0, helpful_yes: 0, helpful_no: 0, created_at: now, updated_at: now,
    });
    for (const loc of LOCALES) {
      const t = TEXT[loc][m.slug];
      if (!t) continue;
      translations.push({
        article_id: id, locale: loc, title: t.title, summary: t.summary, body: t.body,
        keywords: t.keywords || [], source_rev: 1, updated_at: now,
      });
    }
  }
  return { articles, translations };
}

module.exports = { META, TEXT, LOCALES, seedId, seedRows };
