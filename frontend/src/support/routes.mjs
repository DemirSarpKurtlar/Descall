// Help center URLs (support.descall.com). Pure, shared by the page and its selftest; the
// Pages worker (public/_worker.js) keeps its own copy of the same table.
//
//   /<seg>                     home            /<seg>/c/<category>        category
//   /<seg>/articles/<slug>     article         /<seg>/search?q=           search
//   /<seg>/status              status          /<seg>/releases            release notes
//   /<seg>/request             new request     /<seg>/requests[/<id>]     my requests
//   /<seg>/signin              sign-in return (#code=) and guest sign-in
// <seg> = locale id in lower case ("pt-br"). The dev server serves the same paths under /__support.

export const LOCALES = ["en", "tr", "de", "es", "fr", "pt-BR", "ru"];
export const CATEGORIES = ["account", "calls", "servers", "plus", "descoin", "privacy", "apps"];
export const TOPICS = [...CATEGORIES, "other"];
/** Pages search engines must not index (forms, personal data, search results). */
export const NOINDEX = new Set(["request", "requests", "request-detail", "signin", "search", "notfound"]);

export const segmentOf = (loc) => String(loc || "en").toLowerCase();
export function localeOfSegment(seg) {
  const s = String(seg || "").toLowerCase();
  return LOCALES.find((l) => l.toLowerCase() === s) || null;
}

/** Best live locale from navigator.languages / Accept-Language style tags. */
export function pickLocale(tags) {
  for (const raw of Array.isArray(tags) ? tags : []) {
    const t = String(raw || "").toLowerCase();
    if (!t) continue;
    const exact = LOCALES.find((l) => l.toLowerCase() === t);
    if (exact) return exact;
    const base = t.split("-")[0];
    if (base === "pt") return "pt-BR";
    const byBase = LOCALES.find((l) => l.toLowerCase() === base);
    if (byBase) return byBase;
  }
  return "en";
}

const SLUG = /^[a-z0-9][a-z0-9-]{1,79}$/;
const ID = /^[0-9a-f-]{36}$/i;

/** { locale, page, param } for a path (without the dev base). page "root" = no locale yet. */
export function parsePath(pathname) {
  const parts = String(pathname || "/").split("?")[0].split("/").filter(Boolean);
  if (!parts.length) return { locale: null, page: "root", param: null };
  const locale = localeOfSegment(parts[0]);
  if (!locale) return { locale: null, page: "notfound", param: null };
  const [, a, b, ...rest] = parts;
  if (rest.length) return { locale, page: "notfound", param: null };
  if (!a) return { locale, page: "home", param: null };
  if (a === "c" && b && CATEGORIES.includes(b)) return { locale, page: "category", param: b };
  if (a === "articles" && b && SLUG.test(b)) return { locale, page: "article", param: b };
  if (!b && ["search", "status", "releases", "request", "requests", "signin"].includes(a)) return { locale, page: a, param: null };
  if (a === "requests" && b && ID.test(b)) return { locale, page: "request-detail", param: b.toLowerCase() };
  return { locale, page: "notfound", param: null };
}

/** The path of a page ("home", "category", "article", ... "request-detail"). */
export function pathFor(locale, page = "home", param = null) {
  const seg = `/${segmentOf(locale)}`;
  switch (page) {
    case "home": return seg;
    case "category": return `${seg}/c/${param}`;
    case "article": return `${seg}/articles/${param}`;
    case "request-detail": return `${seg}/requests/${param}`;
    case "search": return param ? `${seg}/search?q=${encodeURIComponent(param)}` : `${seg}/search`;
    default: return `${seg}/${page}`;
  }
}

/** The same page in another language (search keeps its query). */
export function switchLocalePath(route, locale, query = "") {
  if (!route || route.page === "root" || route.page === "notfound") return pathFor(locale, "home");
  if (route.page === "search") return pathFor(locale, "search", query || null);
  return pathFor(locale, route.page, route.param);
}

/** The code in "#code=..." of the sign-in return (letters, digits, JWT punctuation), else null. */
export function codeFromHash(hash) {
  const m = /(?:^#|&)code=([A-Za-z0-9._-]{20,2048})(?:&|$)/.exec(String(hash || ""));
  return m ? m[1] : null;
}
