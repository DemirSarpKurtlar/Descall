/**
 * Yönetici Paneli › Yardım Merkezi: pure helpers for HelpCenterTab.jsx (tested by
 * helpCenter.selftest.mjs). Rules match the backend (lib/helpCenter/model.js,
 * routes/adminHelpCenter.js); the server checks everything again.
 */

export const LOCALES = ["tr", "en", "de", "es", "fr", "pt-BR", "ru"];
export const SOURCE_LOCALE = "tr";
export const CATEGORIES = ["account", "calls", "servers", "plus", "descoin", "privacy", "apps"];
export const TOPICS = [...CATEGORIES, "other"];
export const STATUSES = ["draft", "published"];
export const LIST_FILTERS = ["all", "published", "draft", "stale"];
export const LEVELS = ["minor", "major", "maint"];
export const SERVICES = ["messaging", "voice", "login", "notifications", "web", "desktop"];
export const LIMITS = { slugMin: 3, slugMax: 80, titleMin: 3, titleMax: 140, summaryMax: 300, bodyMax: 20000, keywordsMax: 20, keywordMax: 40 };
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const SUPPORT_SITE = "https://support.descall.com";

// Turkish letters as escapes (c-cedilla, g-breve, dotless i, dotted capital I, o/u umlaut, s-cedilla, circumflex vowels).
const TR_FOLD = { "\u00e7": "c", "\u011f": "g", "\u0131": "i", "\u00f6": "o", "\u015f": "s", "\u00fc": "u", "\u00e2": "a", "\u00ee": "i", "\u00fb": "u" };

/** Lower case without Turkish marks, so a search without them still finds the title. */
export function fold(s) {
  return String(s || "")
    .replace(/\u0130/g, "i")
    .replace(/I/g, "\u0131")
    .toLowerCase()
    .replace(/[\u00e7\u011f\u0131\u00f6\u015f\u00fc\u00e2\u00ee\u00fb]/g, (c) => TR_FOLD[c] || c)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/** Languages of an article that need work: { stale: [...], missing: [...] } (never the source). */
export function localeGaps(article) {
  const out = { stale: [], missing: [] };
  for (const l of LOCALES) {
    if (l === SOURCE_LOCALE) continue;
    const s = article?.locales?.[l];
    if (!s || !s.present) out.missing.push(l);
    else if (s.stale) out.stale.push(l);
  }
  return out;
}

export function filterArticles(list, { q = "", filter = "all", category = "" } = {}) {
  const needle = fold(q).trim();
  return (Array.isArray(list) ? list : [])
    .filter((a) => {
      if (category && a.category !== category) return false;
      if (filter === "published" && a.status !== "published") return false;
      if (filter === "draft" && a.status !== "draft") return false;
      if (filter === "stale") {
        const g = localeGaps(a);
        if (!g.stale.length && !g.missing.length) return false;
      }
      if (!needle) return true;
      return fold(`${a.title} ${a.slug}`).includes(needle);
    })
    .sort((a, b) => (a.category === b.category ? (a.sort ?? 100) - (b.sort ?? 100) || String(a.title).localeCompare(String(b.title)) : CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category)));
}

/** "Helpful" share in percent, or null without votes. */
export function helpfulShare(yes, no) {
  const y = Number(yes) || 0;
  const n = Number(no) || 0;
  return y + n ? Math.round((y / (y + n)) * 100) : null;
}

/** A slug suggestion from a title (Turkish letters folded). */
export function slugify(title) {
  return fold(title)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, LIMITS.slugMax)
    .replace(/-+$/g, "");
}

export function parseKeywords(text) {
  return [...new Set(String(text || "").split(",").map((k) => k.replace(/\s+/g, " ").trim().slice(0, LIMITS.keywordMax)).filter(Boolean))].slice(0, LIMITS.keywordsMax);
}

/** Text form check: { body, errors } where errors are hlpa.* keys per field. */
export function textBody(form) {
  const errors = {};
  const title = String(form?.title || "").trim();
  const summary = String(form?.summary || "").trim();
  const body = String(form?.body || "").replace(/\r\n/g, "\n");
  if (title.length < LIMITS.titleMin || title.length > LIMITS.titleMax) errors.title = "hlpa.err.title";
  if (summary.length > LIMITS.summaryMax) errors.summary = "hlpa.err.summary";
  if (!body.trim()) errors.body = "hlpa.err.body";
  else if (body.length > LIMITS.bodyMax) errors.body = "hlpa.err.bodyLong";
  return Object.keys(errors).length ? { body: null, errors } : { body: { title, summary, body, keywords: parseKeywords(form.keywords) }, errors };
}

/** New article form: meta + the Turkish source. */
export function newArticleBody(form) {
  const text = textBody(form);
  const errors = { ...text.errors };
  const slug = String(form?.slug || "").trim();
  if (slug.length < LIMITS.slugMin || slug.length > LIMITS.slugMax || !SLUG_RE.test(slug)) errors.slug = "hlpa.err.slug";
  if (!CATEGORIES.includes(form?.category)) errors.category = "hlpa.err.category";
  if (Object.keys(errors).length) return { body: null, errors };
  return { body: { slug, category: form.category, status: STATUSES.includes(form.status) ? form.status : "draft", sort: 100, ...text.body }, errors };
}

export function textFormOf(t) {
  return { title: t?.title || "", summary: t?.summary || "", body: t?.body || "", keywords: Array.isArray(t?.keywords) ? t.keywords.join(", ") : "" };
}

export function sameText(a, b) {
  const x = textFormOf(a);
  const y = b || {};
  return x.title === (y.title || "") && x.summary === (y.summary || "") && x.body === (y.body || "") && x.keywords === (y.keywords || "");
}

/** ISO -> value of <input type="datetime-local"> in local time. */
export function toLocalInput(iso) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function fromLocalInput(v) {
  if (!v) return null;
  const d = new Date(v);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

export function blankIncident(now = new Date()) {
  return { level: "minor", services: [], started: toLocalInput(now.toISOString()), resolved: "", title: {}, body: {} };
}

export function incidentFormOf(inc) {
  return {
    level: inc?.level || "minor",
    services: Array.isArray(inc?.services) ? [...inc.services] : [],
    started: toLocalInput(inc?.started_at || inc?.startedAt),
    resolved: inc?.resolved_at || inc?.resolvedAt ? toLocalInput(inc.resolved_at || inc.resolvedAt) : "",
    title: { ...(inc?.title || {}) },
    body: { ...(inc?.body || {}) },
  };
}

/** Incident form -> request body, or errors (hlpa.* keys). */
export function incidentBody(form) {
  const errors = {};
  const title = {};
  const body = {};
  for (const l of LOCALES) {
    const tt = String(form?.title?.[l] || "").trim().slice(0, 160);
    const bb = String(form?.body?.[l] || "").trim().slice(0, 1200);
    if (tt) title[l] = tt;
    if (bb) body[l] = bb;
  }
  if (!title.tr && !title.en) errors.title = "hlpa.err.incTitle";
  if (!LEVELS.includes(form?.level)) errors.level = "hlpa.err.level";
  const services = (Array.isArray(form?.services) ? form.services : []).filter((s) => SERVICES.includes(s));
  if (!services.length) errors.services = "hlpa.err.services";
  const started = fromLocalInput(form?.started);
  if (!started) errors.started = "hlpa.err.started";
  const resolved = form?.resolved ? fromLocalInput(form.resolved) : null;
  if (form?.resolved && !resolved) errors.resolved = "hlpa.err.resolved";
  if (started && resolved && resolved < started) errors.resolved = "hlpa.err.resolvedBefore";
  if (Object.keys(errors).length) return { body: null, errors };
  return { body: { level: form.level, services: [...new Set(services)], started_at: started, resolved_at: resolved, title, body }, errors };
}

export function incidentTitle(inc, locale) {
  const t = inc?.title || {};
  return t[locale] || t.en || t.tr || Object.values(t)[0] || "";
}

export function articleUrl(locale, slug) {
  return `${SUPPORT_SITE}/${String(locale).toLowerCase()}/articles/${slug}`;
}
