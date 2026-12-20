/**
 * Pages merged into a stronger page (SEO audit, Nov 2026). Each pair targeted the same
 * search intent, so the two URLs competed with each other. The weaker URL now answers
 * with a 301 to the page that was kept, in every site language, and is gone from the
 * routes, sitemaps and hreflang sets. The useful sections of each merged blog post live
 * on as long-form copy of the kept page (seo/mergedGuides.js).
 *
 * Keep the hosting rules in sync (selftest: src/site/pagesWorkerRoutes.selftest.mjs):
 * public/_redirects, public/_worker.js (PERMANENT_REDIRECTS), vercel.json, backend/server.js.
 */
import { PREFIXED_SITE_LOCALES, localePrefix } from "../siteLocales.js";

/** English URL that was removed -> English URL that was kept. */
export const MERGED_PAGES = Object.freeze({
  "/blog/discord-vs-descall": "/compare/discord",
  "/blog/apps-like-discord": "/apps-like-discord",
  "/blog/voice-chat-alternative-to-discord": "/discord-alternative-for-voice-chat",
  "/blog/discord-alternative-for-communities-guide": "/discord-alternative-for-communities",
  "/blog/migrate-from-discord-to-descall": "/discord-replacement",
});

/**
 * Turkish pages consolidated on 20 Dec 2026 (SEO round 2, Search Console 16 Nov - 19 Dec,
 * public.seo_search_console_daily). Each group answered the same query; the page with the
 * most clicks, then impressions, then the better position was kept, and the unique sections
 * of the others now live on it (seo/trLandings.js, seo/trLandingsNov13.js):
 *
 * - "Discord alternatifleri / Discord benzeri uygulamalar / Discord yerine ne kullanılır":
 *   kept /tr/discord-alternatifleri (0 clicks, 48 impressions, position 37.9); merged
 *   /tr/discord-yerine-ne-kullanilir (0, 32, 47.7), /tr/blog/best-discord-alternatives-2026
 *   (no impressions) and /tr/blog/discord-competitors (0, 1, a brand query). Both landings
 *   were shown for "discord benzeri uygulamalar", "discord alternatifi" and "discord yerine
 *   kullanılabilecek uygulamalar". The English posts stay; they have no Turkish twin any
 *   more, so no en / tr hreflang pair (localePaths.js hreflangPair).
 * - "Oyun oynarken konuşma programı / oyuncu sohbet uygulaması": kept
 *   /tr/sesli-sohbet-programi (0 clicks, 248 impressions, 33 of them non-brand over 15
 *   gaming queries, position 4.3); merged /tr/oyuncu-sohbet-uygulamasi (0 clicks, 257
 *   impressions, all but 1 for "descall" / "descall indir"). On the raw totals the merged
 *   page led by 9 brand impressions; brand queries are answered by the home and download
 *   pages whichever landing exists, so the cluster's own (non-brand) queries decided.
 */
export const TR_CONSOLIDATED_PAGES = Object.freeze({
  "/tr/discord-yerine-ne-kullanilir": "/tr/discord-alternatifleri",
  "/tr/blog/best-discord-alternatives-2026": "/tr/discord-alternatifleri",
  "/tr/blog/discord-competitors": "/tr/discord-alternatifleri",
  "/tr/oyuncu-sohbet-uygulamasi": "/tr/sesli-sohbet-programi",
});

/**
 * Turkish adaptations of the merged posts -> the Turkish page with the same intent.
 * The kept English niche pages have no Turkish twin, so each post goes to the Turkish
 * hub that answers the same question. Plus the Dec 2026 consolidation above.
 */
export const TR_MERGED_PAGES = Object.freeze({
  "/tr/blog/discord-vs-descall": "/tr/compare/discord",
  // Was /tr/discord-yerine-ne-kullanilir until that page was merged too (Dec 2026): straight
  // to the final page, never a 301 chain.
  "/tr/blog/apps-like-discord": "/tr/discord-alternatifleri",
  "/tr/blog/voice-chat-alternative-to-discord": "/tr/sesli-sohbet-uygulamasi",
  "/tr/blog/discord-alternative-for-communities-guide": "/tr/discord-alternatifi",
  "/tr/blog/migrate-from-discord-to-descall": "/tr/discord-alternatifi",
  ...TR_CONSOLIDATED_PAGES,
});

/** Slugs of Turkish blog posts that were merged away ("discord-competitors", ...). */
export const TR_MERGED_BLOG_SLUGS = Object.freeze(
  Object.keys(TR_MERGED_PAGES)
    .filter((p) => p.startsWith("/tr/blog/"))
    .map((p) => p.slice("/tr/blog/".length))
);

/** URL prefixes of the other site languages (/de, /es, /fr, /pt-br, /ru). */
export const MERGED_PAGE_PREFIXES = Object.freeze(PREFIXED_SITE_LOCALES.map(localePrefix));

/** Blog slug of a merged English post ("discord-vs-descall"), for its old body / FAQ. */
export function mergedSlug(enPath) {
  return String(enPath).replace(/^\/blog\//, "");
}

/** Every [from, to] 301 pair: English, Turkish, then each prefixed language. */
export function mergedPageRedirects(prefixes = MERGED_PAGE_PREFIXES) {
  const out = [...Object.entries(MERGED_PAGES), ...Object.entries(TR_MERGED_PAGES)];
  for (const pre of prefixes) {
    for (const [from, to] of Object.entries(MERGED_PAGES)) out.push([`${pre}${from}`, `${pre}${to}`]);
  }
  return out;
}

/** Target of a removed URL (any language), or null. */
export function mergedTarget(pathname) {
  const p = String(pathname || "/").split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  for (const [from, to] of mergedPageRedirects()) if (from === p) return to;
  return null;
}
