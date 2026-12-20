import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import {
  absoluteUrl,
  routeMetaForLocale,
  SITE_NAME,
  DEFAULT_ORIGIN,
} from "./seoConfig";
import { useLocale } from "../context/localeContextInstance";
import {
  isTrPath,
  hreflangAlternates,
  stripLocalePrefix,
} from "./localePaths";
import { ogLocaleTag } from "./siteLocales.js";
import { ogImageFor } from "./ogImages.js";
import { SITE_OPERATOR } from "./siteIdentity";
import { isNoindexFollowPath, prerenderedNoindexPath, robotsContent } from "./seo/indexPolicy.js";

function upsertMeta(attr, key, content) {
  if (content == null) return;
  let el = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function upsertLink(rel, href, extra = {}) {
  const hreflang = extra.hreflang;
  const selector = hreflang
    ? `link[rel="${rel}"][hreflang="${hreflang}"]`
    : `link[rel="${rel}"]:not([hreflang])`;
  let el = document.head.querySelector(selector);
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", rel);
    if (hreflang) el.setAttribute("hreflang", hreflang);
    document.head.appendChild(el);
  }
  el.setAttribute("href", href);
  if (extra.type) el.setAttribute("type", extra.type);
  if (extra.title) el.setAttribute("title", extra.title);
}

/**
 * Per-route title / description / canonical / OG / Twitter / hreflang / robots.
 * Pass `forceNoindex` for the authenticated app shell.
 */
export default function SeoHead({ forceNoindex = false, title, description, path, image }) {
  const location = useLocation();
  const { locale, t } = useLocale();
  const rawPath = path || location.pathname || "/";
  const pathname = stripLocalePrefix(rawPath);
  const meta = routeMetaForLocale(rawPath, locale);
  // Prefixed-locale routes (/de/...) carry their locale; the site catalog has their copy.
  const pageTitle = title || (meta.locale ? t(meta.title) : meta.title);
  const pageDesc = description || (meta.locale ? t(meta.description) : meta.description);
  const cleanPath = rawPath.replace(/\/+$/, "") || "/";
  // isNoindexFollowPath: the pages of seo/indexPolicy.js and every page of a
  // SITE_NOINDEX_LOCALES language (de, es, fr, pt-BR, ru since Dec 2026).
  const noindexFollow = Boolean(meta.noindexFollow) || isNoindexFollowPath(cleanPath) || prerenderedNoindexPath() === cleanPath;
  const robots = robotsContent({ forceNoindex, metaNoindex: meta.noindex, noindexFollow });
  const noindex = forceNoindex || meta.noindex || noindexFollow;
  const tr = !meta.locale && (locale === "tr" || isTrPath(rawPath) || meta.lang === "tr");
  const canonicalPath = meta.locale
    ? meta.path
    : tr
      ? rawPath === "/tr" || rawPath === "/tr/"
        ? "/tr"
        : rawPath.replace(/\/+$/, "")
      : meta.path === "/" || pathname === "/"
        ? "/"
        : pathname;
  const pageLocale = meta.locale || (tr ? "tr" : "en");
  const canonical = absoluteUrl(canonicalPath === "/tr" ? "/tr" : canonicalPath);
  // PNG for social crawlers; each language has its own default image (ogImages.js).
  const ogImage = absoluteUrl(ogImageFor(image || meta.image, pageLocale));

  useEffect(() => {
    document.title = pageTitle;
    upsertMeta("name", "description", pageDesc);
    upsertMeta("name", "robots", robots);
    if (meta.keywords) {
      upsertMeta("name", "keywords", meta.keywords);
    } else {
      document.head.querySelector('meta[name="keywords"]')?.remove();
    }
    upsertLink("canonical", canonical);
    upsertLink("describedby", `${DEFAULT_ORIGIN.replace(/\/$/, "")}/llms.txt`, {
      type: "text/plain",
      title: "Facts for language models",
    });
    upsertLink("author", `${DEFAULT_ORIGIN.replace(/\/$/, "")}${SITE_OPERATOR.personPath}`);
    upsertMeta("name", "author", SITE_OPERATOR.operatorName);
    upsertMeta("name", "citation_author", SITE_OPERATOR.operatorName);

    const origin = DEFAULT_ORIGIN.replace(/\/$/, "");
    document.head.querySelectorAll('link[rel="alternate"][hreflang]').forEach((el) => el.remove());
    const alternates = hreflangAlternates(rawPath);
    if (!noindex) {
      for (const alt of alternates) upsertLink("alternate", `${origin}${alt.path}`, { hreflang: alt.hreflang });
    }

    upsertMeta("property", "og:type", meta.ogType || "website");
    upsertMeta("property", "og:site_name", SITE_NAME);
    upsertMeta("property", "og:locale", ogLocaleTag(pageLocale));
    document.head.querySelectorAll('meta[property="og:locale:alternate"]').forEach((el) => el.remove());
    for (const alt of alternates) {
      if (alt.hreflang === "x-default" || alt.hreflang === pageLocale) continue;
      const el = document.createElement("meta");
      el.setAttribute("property", "og:locale:alternate");
      el.setAttribute("content", ogLocaleTag(alt.hreflang));
      document.head.appendChild(el);
    }
    upsertMeta("property", "og:title", pageTitle);
    upsertMeta("property", "og:description", pageDesc);
    upsertMeta("property", "og:url", canonical);
    upsertMeta("property", "og:image", ogImage);
    upsertMeta("property", "og:image:type", "image/png");
    upsertMeta("property", "og:image:width", "1200");
    upsertMeta("property", "og:image:height", "630");
    upsertMeta("property", "og:image:alt", pageTitle);
    // Hint for clients that understand webp (not all social crawlers).
    upsertMeta("property", "og:image:secure_url", ogImage);

    upsertMeta("name", "twitter:card", "summary_large_image");
    upsertMeta("name", "twitter:title", pageTitle);
    upsertMeta("name", "twitter:description", pageDesc);
    upsertMeta("name", "twitter:image", ogImage);
  }, [pageTitle, pageDesc, noindex, robots, canonical, ogImage, meta.ogType, meta.keywords, rawPath, pageLocale]);

  return null;
}
