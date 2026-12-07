// <head> for client-side navigation: title, description, canonical, hreflang, robots and
// <html lang>. The first load gets the same tags from the Pages worker (public/_worker.js).
import { tx } from "./i18n.js";
import { LOCALES, pathFor } from "./routes.mjs";

export const SITE_ORIGIN = "https://support.descall.com";

const PAGE_TITLE = {
  status: "status.title",
  releases: "rel.title",
  request: "req.title",
  requests: "mine.title",
  "request-detail": "mine.title",
  signin: "signin.howTitle",
  search: "search.title",
  notfound: "nf.title",
};

function meta(selector, create) {
  let el = document.head.querySelector(selector);
  if (!el) {
    el = create();
    document.head.appendChild(el);
  }
  return el;
}

function setMeta(name, content, attr = "name") {
  const el = meta(`meta[${attr}="${name}"]`, () => {
    const m = document.createElement("meta");
    m.setAttribute(attr, name);
    return m;
  });
  el.setAttribute("content", content);
}

export function applyHead({ route, locale, noindex = false, title, description }) {
  document.documentElement.lang = locale;
  const base = tx("meta.title");
  const pageTitle = title || (PAGE_TITLE[route.page] ? tx(PAGE_TITLE[route.page]) : null);
  document.title = pageTitle ? `${pageTitle} | ${base}` : base;
  const desc = description || tx("meta.description");
  setMeta("description", desc);
  setMeta("og:title", document.title, "property");
  setMeta("og:description", desc, "property");
  setMeta("robots", noindex ? "noindex, follow" : "index, follow");

  for (const el of document.head.querySelectorAll('link[rel="alternate"][hreflang], link[rel="canonical"]')) el.remove();
  if (noindex || route.page === "root") return;
  const canonical = document.createElement("link");
  canonical.rel = "canonical";
  canonical.href = `${SITE_ORIGIN}${pathFor(locale, route.page, route.param)}`;
  document.head.appendChild(canonical);
  for (const l of [...LOCALES, "x-default"]) {
    const link = document.createElement("link");
    link.rel = "alternate";
    link.hreflang = l;
    link.href = `${SITE_ORIGIN}${pathFor(l === "x-default" ? "en" : l, route.page, route.param)}`;
    document.head.appendChild(link);
  }
}
