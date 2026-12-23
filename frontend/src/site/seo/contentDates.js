/**
 * When the visible content of each public page last changed: the sitemap <lastmod>.
 *
 * Search engines only trust lastmod when it moves with the text. It used to come from
 * the git date of the page's source files, so every refactor, CSS fix or release bumped
 * it (128 of 208 URLs said "today" on 6 Nov 2026). Now it is editorial:
 *
 * - Blog posts use their own date / updated fields (content/discordSeoContent.js,
 *   seo/trMeta.js). Dated Turkish landings use their `updated` field.
 * - Every other page uses PAGE_UPDATED below. Change a page's date only when its copy
 *   (title, description, headings, body text, FAQ) changes, not for code or style work.
 * - Prefixed languages (/de, /pt-br, ...) follow their English page, but never before
 *   the day the language went live, plus TRANSLATION_UPDATED when a translation pass
 *   changes copy that the English page did not.
 */
import { BLOG_POSTS } from "../content/discordSeoContent.js";
import { TR_BLOG_META } from "./trMeta.js";
import { TR_LANDINGS, TR_LANDING_UPDATED } from "./trLandings.js";
import { TR_LANDINGS_NOV13, TR_NOV13_UPDATED } from "./trLandingsNov13.js";
import { prefixedLocaleFromPath, stripPrefixedLocale } from "../siteLocales.js";
import { SITE_OPERATOR } from "../siteIdentity.js";
import { DIRECTORY_COPY_UPDATED, directoryPagePaths } from "../directory/directoryPaths.js";

/** English and Turkish pages (path -> YYYY-MM-DD of the last copy change). */
export const PAGE_UPDATED = {
  // 2026-12-23: every page that named an Android app or APK now says Windows, iPhone and the web,
  // with the Android app "coming soon" (no signed APK has been published yet).
  // 2026-11-27: the hero's voice line says screen share in 1080p (was 720p).
  // 2026-11-13: title, description and first paragraph name Descall as a voice chat app.
  "/": "2026-12-23",
  "/features": "2026-12-23",
  // 2026-12-23: iPhone and iPad card (App Store), Android reads "Coming soon" (web app until then).
  // 2026-12-22: Microsoft Store button for Windows, setup file second.
  // 2026-12-15: title and description (Search Console click-through round).
  // 2026-12-13: "Download for Mac" (Apple Silicon and Intel). 2026-11-27: the download
  // started / direct link / all releases lines.
  "/download": "2026-12-23",
  "/faq": "2026-12-23",
  "/security": "2026-10-14",
  "/status": SITE_OPERATOR.statusReviewedIso,
  "/privacy": "2026-10-26",
  "/terms": "2026-10-10",
  "/copyright": "2026-10-10",
  "/about": "2026-10-19",
  "/contact": "2026-10-14",
  "/who-owns-descall": "2026-10-31",
  // 2026-11-07: Discord-in-Türkiye wording made dated and sourced, guide links added.
  "/discord-alternative": "2026-12-23",
  "/alternatives": "2026-12-23",
  // 2026-11-27: group screen share defaults read 1080p at 30 fps (were 720p at 20 fps);
  // /discord-alternative-for-friends: share up to 1440p.
  "/compare/discord": "2026-12-23",
  "/best-discord-alternative-for-gamers": "2026-11-07",
  "/discord-alternative-for-communities": "2026-12-23",
  "/discord-alternative-for-voice-chat": "2026-12-23",
  "/discord-alternative-for-friends": "2026-12-23",
  "/apps-like-discord": "2026-12-23",
  "/discord-replacement": "2026-12-23",
  "/blog": "2026-12-23",
  // 2026-11-13: the HTML sitemap lists the eight new Turkish pages.
  "/sitemap": "2026-11-13",
  // Turkish-only URLs (the /tr mirrors of English pages follow the English date).
  "/descall-sahibi": "2026-11-06",
  "/iletisim": "2026-10-14",
  "/gizlilik": "2026-10-26",
  "/kosullar": "2026-10-10",
  // 2026-11-13: /tr title and description, free / iPhone / VPN / safety / system requirements
  // answers; /tr/download the iPhone app, system requirements, safety and VPN answers;
  // /tr/blog lists the new landings.
  // 2026-11-27: /tr hero voice line (1080p); /tr/download as /download (27 Nov, 13 Dec).
  "/tr": "2026-12-23",
  // 2026-12-23: /tr/download as /download. 2026-12-15: its title and description.
  "/tr/download": "2026-12-23",
  "/tr/compare/discord": "2026-12-23",
  // 2026-12-20: the Turkish best-discord-alternatives-2026 and discord-competitors posts left
  // the list (merged into /tr/discord-alternatifleri).
  "/tr/blog": "2026-12-23",
  // Turkish landings whose title or copy changed after TR_LANDING_UPDATED.
  // 2026-12-20: discord-alternatifi, turk-sohbet-uygulamasi (H1 too), sesli-sohbet-uygulamasi
  // and discord-acildi-mi back on their pre-15 Dec titles and descriptions (seo/trMeta.js).
  // 2026-12-20 (second round): /tr/discord-acildi-mi sources re-reviewed (Milli Gazete
  // 14 Dec 2026, Habertürk 8 Jun 2026), DISCORD_TR_STATUS_CHECKED moved to the same day.
  // 2026-12-15: titles <= 55 characters for phones and descriptions matched to the Search
  // Console queries (yerli / Türk yapımı Discord, sesli sohbet uygulaması, Discord açıldı
  // mı); /tr/turk-sohbet-uygulamasi H1 and both alternatives' first sentence. The
  // /tr/discord-acildi-mi sources were not re-reviewed, so its page date
  // (DISCORD_TR_STATUS_CHECKED) stays; only the sitemap date follows the new snippet.
  // 2026-11-13: titles / H1 of /tr/sesli-sohbet-uygulamasi and /tr/turk-sohbet-uygulamasi match
  // their main query; the iPhone app named where only Android was; VPN, safety and system
  // requirements sections; links to the 13 Nov pages.
  // 2026-11-08: own-brand URL /tr/turk-sohbet-uygulamasi (was /tr/turk-discord), links to the
  // Nov 8 guides; /faq gained the Quick answers group, /blog and /tr/blog the four guides.
  // 2026-11-07: guide links added to their related lists (second content round).
  "/tr/discord-alternatifi": "2026-12-23",
  "/tr/turk-sohbet-uygulamasi": "2026-12-23",
  // 2026-12-20: /tr/discord-yerine-ne-kullanilir and the Turkish best-discord-alternatives-2026
  // and discord-competitors posts merged into /tr/discord-alternatifleri (their sections and
  // FAQ added); /tr/oyuncu-sohbet-uygulamasi merged into /tr/sesli-sohbet-programi (below).
  "/tr/discord-alternatifleri": "2026-12-23",
  "/tr/sesli-sohbet-uygulamasi": "2026-12-23",
  "/tr/discord-acildi-mi": "2026-12-23",
  // 2026-11-13: Turkish keyword-gap pages (seo/trLandingsNov13.js, docs/seo/keyword-map-tr.md).
  ...Object.fromEntries(Object.keys(TR_LANDINGS_NOV13).map((p) => [p, TR_NOV13_UPDATED])),
  // 2026-11-27: screen share numbers (1080p / 30 fps) in these keyword-gap pages.
  "/tr/ekran-paylasimi-programi": "2026-11-27",
  "/tr/ucretsiz-grup-sesli-arama": "2026-12-23",
  "/tr/minecraft-sesli-sohbet": "2026-12-23",
  "/tr/cs2-sesli-sohbet": "2026-11-27",
  "/tr/lol-sesli-sohbet": "2026-12-23",
  // 2026-12-20: /tr/oyuncu-sohbet-uygulamasi merged in (clan / team sections and FAQ).
  "/tr/sesli-sohbet-programi": "2026-12-23",
  "/tr/teamspeak-alternatifi": "2026-12-23",
  "/tr/pubg-mobile-sesli-sohbet": "2026-12-23",
  // Public server directory (item 8): the page copy, not the server list, sets the date.
  ...Object.fromEntries(directoryPagePaths().map((p) => [p, DIRECTORY_COPY_UPDATED])),
};

/** First day each prefixed language was served (3.7.23 / 3.7.24). */
export const LOCALE_LIVE_SINCE = "2026-11-01";

/**
 * Translation passes that changed copy in a prefixed language beyond its English page.
 * 2026-11-06: titles and descriptions shortened to 60 / 160 characters in every language.
 */
export const TRANSLATION_UPDATED = {
  de: "2026-11-06",
  es: "2026-11-06",
  fr: "2026-11-06",
  "pt-BR": "2026-11-06",
  ru: "2026-11-06",
};

function laterOf(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return a > b ? a : b;
}

/** YYYY-MM-DD of an English or Turkish page, or null when unknown. */
function baseDate(path) {
  const en = BLOG_POSTS.find((p) => p.path === path);
  if (en) return en.updated || en.date;
  const tr = TR_BLOG_META.find((p) => p.path === path);
  if (tr) return tr.updated || tr.date;
  if (PAGE_UPDATED[path]) return PAGE_UPDATED[path];
  const landing = TR_LANDINGS[path];
  if (landing) return landing.updated || TR_LANDING_UPDATED;
  // /tr/features, /tr/faq, ... follow their English page.
  if (path.startsWith("/tr/")) return PAGE_UPDATED[path.slice(3)] || null;
  return null;
}

/** Content date (YYYY-MM-DD) of any public path, prefixed languages included. */
export function contentUpdated(path) {
  const loc = prefixedLocaleFromPath(path);
  if (!loc) return baseDate(path);
  const en = baseDate(stripPrefixedLocale(path, [loc]));
  return laterOf(laterOf(en, LOCALE_LIVE_SINCE), TRANSLATION_UPDATED[loc]);
}

/** Sitemap lastmod (ISO 8601) of a path, or null so the caller can fall back. */
export function contentLastmod(path) {
  const day = contentUpdated(path);
  return day ? `${day}T00:00:00.000Z` : null;
}
