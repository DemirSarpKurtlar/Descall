// Site languages: URL prefixes, hreflang sets for all seven locales, locale resolution,
// marketing links, prerender copy for a prefixed locale (tiny fake catalog), the
// sitemap alternates and the staged page groups (blog, niche landings).
// Run: node src/site/siteLocales.selftest.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const imp = (rel) => import(pathToFileURL(path.join(root, rel)).href);

const registry = JSON.parse(fs.readFileSync(path.join(root, "src/i18n/locales.json"), "utf8"));
const sl = await imp("src/site/siteLocales.js");
const lp = await imp("src/site/localePaths.js");
const { SITE_DRAFT_LOCALES, SITE_DRAFT_PAGE_GROUPS } = await imp("src/site/siteDraftLocales.js");
const { resolveMarketingLocale, initialMarketingLocale } = await imp("src/site/resolveMarketingLocale.js");
const { marketingHref } = await imp("src/site/marketingHref.js");
const text = await imp("src/site/siteText.js");
const copy = await imp("src/site/seo/prerenderCopy.js");
const { corePageBody } = await imp("src/site/seo/corePageBodies.js");
const { pageExtrasHtml } = await imp("src/site/seo/pageExtras.js");
const seo = await imp("src/site/seoConfig.js");

const LIVE = registry.locales.filter((l) => l.status === "live").map((l) => l.id);
const PREFIXED = LIVE.filter((id) => id !== "en" && id !== "tr");
// Page groups staged for every prefixed locale, or live everywhere: the tests pass one of
// these explicitly so they do not depend on today's SITE_DRAFT_PAGE_GROUPS.
const STAGED = Object.fromEntries(Object.keys(sl.SITE_PAGE_GROUPS).map((g) => [g, PREFIXED]));
const GROUPS_LIVE = {};
const ALL = { locales: LIVE, pageDrafts: STAGED }; // every live locale served, as if no site drafts were left
const ALL_ON = { locales: LIVE, pageDrafts: GROUPS_LIVE }; // ... and every page group served

// --- registry and draft gating -------------------------------------------------
assert.deepEqual(sl.PREFIXABLE_LOCALES, LIVE.filter((id) => id !== "en" && id !== "tr"));
assert.deepEqual(sl.SITE_LOCALES, LIVE.filter((id) => !SITE_DRAFT_LOCALES.includes(id)));
assert.deepEqual(sl.PREFIXED_SITE_LOCALES, sl.SITE_LOCALES.filter((id) => id !== "en" && id !== "tr"));
assert.ok(sl.SITE_LOCALES.includes("en") && sl.SITE_LOCALES.includes("tr"), "en and tr are never drafts");
assert.deepEqual(sl.siteLocaleIds({ includeDrafts: true }), LIVE);
assert.deepEqual(sl.siteLocaleIds({ drafts: [] }), LIVE);
assert.equal(sl.localePrefix("de"), "/de");
assert.equal(sl.localePrefix("pt-BR"), "/pt-br", "prefix is the lowercase id");
assert.equal(sl.withLocalePrefix("/", "de"), "/de");
assert.equal(sl.withLocalePrefix("/compare/discord", "pt-BR"), "/pt-br/compare/discord");
assert.equal(sl.prefixedLocaleFromPath("/pt-br/faq", ["pt-BR"]), "pt-BR");
assert.equal(sl.prefixedLocaleFromPath("/PT-BR", ["pt-BR"]), "pt-BR");
assert.equal(sl.prefixedLocaleFromPath("/descall-sahibi", ["de"]), null, "/de is a segment, not a string prefix");
assert.equal(sl.prefixedLocaleFromPath("/download", ["de"]), null);
assert.equal(sl.stripPrefixedLocale("/de/faq/", ["de"]), "/faq");
assert.equal(sl.stripPrefixedLocale("/de", ["de"]), "/");
assert.equal(sl.ogLocaleTag("pt-BR"), "pt_BR");
assert.equal(sl.ogLocaleTag("en"), "en_US");
assert.equal(sl.localeNativeName("de"), "Deutsch");
assert.equal(sl.SITE_MIRROR_PATHS.length, 15);

// --- page groups (blog, niche landings) -------------------------------------------------
const content = await imp("src/site/content/discordSeoContent.js");
const { NICHE_LANDINGS } = await imp("src/site/seo/nicheLandings.js");
// The blog is split in two groups: "blog" (served in every language) and "guides" (the
// Nov 8 2026 posts, staged until their translation lands); together they are BLOG_POSTS.
assert.deepEqual(
  [...sl.SITE_PAGE_GROUPS.blog, ...sl.SITE_PAGE_GROUPS.guides].sort(),
  ["/blog", ...content.BLOG_POSTS.map((p) => p.path)].sort(),
  "blog + guides groups = index + BLOG_POSTS"
);
assert.deepEqual(
  [...sl.SITE_PAGE_GROUPS.niche].sort(),
  ["/best-discord-alternative-for-gamers", ...Object.keys(NICHE_LANDINGS)].sort(),
  "niche group = gamers + NICHE_LANDINGS"
);
assert.equal(new Set(sl.ALL_MIRROR_PATHS).size, sl.ALL_MIRROR_PATHS.length, "no page in two lists");
// Every English page in PUBLIC_ROUTES is mirrored (Turkish pages excepted). The server
// directory (item 8, /communities) is English and Turkish only on purpose: its pages list
// servers by language, see src/site/directory/directoryPaths.js.
const enRoutes = seo.PUBLIC_ROUTES.filter((r) => !r.locale && r.lang !== "tr" && !r.path.startsWith("/tr") && !r.directory);
for (const r of enRoutes) assert.ok(sl.ALL_MIRROR_PATHS.includes(r.path), `${r.path} has no prefixed twin`);
for (const [group, ids] of Object.entries(SITE_DRAFT_PAGE_GROUPS)) {
  assert.ok(sl.SITE_PAGE_GROUPS[group], `SITE_DRAFT_PAGE_GROUPS names an unknown group: ${group}`);
  for (const id of ids) assert.ok(sl.PREFIXABLE_LOCALES.includes(id), `${group}: ${id} is not a prefixed locale`);
}
assert.equal(sl.pageGroupOf("/blog/discord-competitors/"), "blog");
assert.equal(sl.pageGroupOf("/apps-like-discord"), "niche");
assert.equal(sl.pageGroupOf("/faq"), null);
assert.equal(sl.isMirrorPath("/faq"), true);
assert.equal(sl.isMirrorPath("/blog"), false, "without a locale only SITE_MIRROR_PATHS count");
assert.equal(sl.isMirrorPath("/blog", "de", { pageDrafts: STAGED }), false);
assert.equal(sl.isMirrorPath("/blog", "de", { pageDrafts: GROUPS_LIVE }), true);
assert.equal(sl.isMirrorPath("/tr/blog", "de", { pageDrafts: GROUPS_LIVE }), false);
assert.deepEqual(sl.mirrorPathsFor("de", { pageDrafts: STAGED }), sl.SITE_MIRROR_PATHS);
assert.deepEqual(sl.mirrorPathsFor("de", { pageDrafts: GROUPS_LIVE }), sl.ALL_MIRROR_PATHS);
assert.deepEqual(
  sl.mirrorPathsFor("de", { pageDrafts: { blog: ["de"] } }),
  [...sl.SITE_MIRROR_PATHS, ...sl.SITE_PAGE_GROUPS.guides, ...sl.SITE_PAGE_GROUPS.niche],
  "one group staged, the others served"
);
sl.setPageGroupPreview(true);
assert.equal(sl.isMirrorPath("/blog", "de", { pageDrafts: STAGED }), true, "preview serves every group (tooling only)");
sl.setPageGroupPreview(false);
assert.equal(sl.isMirrorPath("/blog", "de", { pageDrafts: STAGED }), false);
// Today's served routes follow SITE_DRAFT_PAGE_GROUPS exactly.
for (const id of sl.PREFIXED_SITE_LOCALES) {
  for (const [group, paths] of Object.entries(sl.SITE_PAGE_GROUPS)) {
    const live = sl.isPageGroupLive(group, id);
    assert.equal(live, !(SITE_DRAFT_PAGE_GROUPS[group] || []).includes(id));
    for (const p of paths) {
      const routed = seo.PUBLIC_ROUTES.some((r) => r.path === sl.withLocalePrefix(p, id));
      assert.equal(routed, live, `${id} ${p}: public route exactly when the group is served`);
      assert.equal(Boolean(lp.localizedPathFor(p, id, { locales: LIVE })), live, `${id} ${p}: picker twin exactly when served`);
    }
  }
}
for (const id of SITE_DRAFT_LOCALES) {
  assert.ok(!sl.SITE_LOCALES.includes(id), `${id} is a draft and not served`);
  assert.ok(!seo.PUBLIC_ROUTES.some((r) => r.locale === id), `${id} draft routes are not public`);
}
// Served locale paths only: a draft prefix is not stripped (the URL is a 404 there).
if (SITE_DRAFT_LOCALES.includes("de")) assert.equal(lp.stripLocalePrefix("/de/faq"), "/de/faq");
assert.equal(lp.stripLocalePrefix("/tr/faq"), "/faq");

// --- locale of a URL, English page behind it, counterparts -------------------------
assert.equal(lp.forcedLocaleForPath("/de/faq", ALL), "de");
assert.equal(lp.forcedLocaleForPath("/pt-br", ALL), "pt-BR");
assert.equal(lp.forcedLocaleForPath("/tr/features", ALL), "tr");
assert.equal(lp.forcedLocaleForPath("/gizlilik", ALL), "tr");
assert.equal(lp.forcedLocaleForPath("/features", ALL), null);
assert.equal(lp.englishPathFor("/ru/privacy", ALL), "/privacy");
assert.equal(lp.englishPathFor("/iletisim", ALL), "/contact");
assert.equal(lp.englishPathFor("/tr/discord-acildi-mi", ALL), null, "Turkish-only page");
assert.equal(lp.localizedPathFor("/features", "de", ALL), "/de/features");
assert.equal(lp.localizedPathFor("/privacy", "tr", ALL), "/gizlilik");
assert.equal(lp.localizedPathFor("/blog", "de", ALL), null, "a staged blog has no prefixed twin");
assert.equal(lp.localizedPathFor("/blog", "de", ALL_ON), "/de/blog", "a served blog has one");
assert.equal(lp.localizedPathFor("/blog/discord-competitors", "pt-BR", ALL_ON), "/pt-br/blog/discord-competitors", "English slug kept");
assert.equal(lp.localizedPathFor("/apps-like-discord", "ru", ALL_ON), "/ru/apps-like-discord");
assert.equal(lp.localizedPathFor("/apps-like-discord", "tr", ALL_ON), null, "niche pages have no Turkish twin");
assert.equal(lp.localizedPathFor("/de/blog/leave-nitro-keep-voice-chat", "tr", ALL_ON), "/tr/blog/leave-nitro-keep-voice-chat");
// Dec 2026: the Turkish discord-competitors post was merged into /tr/discord-alternatifleri.
assert.equal(lp.localizedPathFor("/de/blog/discord-competitors", "tr", ALL_ON), null, "merged Turkish post: no twin");
assert.equal(
  lp.localizedPathFor("/blog", "de", { locales: LIVE, pageDrafts: { blog: ["de"] } }),
  null,
  "a group can be staged for one locale"
);
assert.equal(lp.localizedPathFor("/blog", "es", { locales: LIVE, pageDrafts: { blog: ["de"] } }), "/es/blog", "and served for another");
assert.equal(lp.localizedPathFor("/de/status", "es", ALL), "/es/status");
assert.equal(lp.localizedPathFor("/features", "de", { locales: ["en", "tr"] }), null, "a draft has no twin");
assert.equal(lp.localeHomePath("fr"), "/fr");
assert.equal(lp.localeHomePath("tr"), "/tr");
assert.equal(lp.localeHomePath("en"), "/");

// Language picker destinations.
assert.equal(lp.destinationForLocale("/features", "de", ALL), "/de/features");
assert.equal(lp.destinationForLocale("/blog/discord-competitors", "de", ALL), "/de", "no twin -> that language's home");
assert.equal(lp.destinationForLocale("/blog/discord-competitors", "de", ALL_ON), "/de/blog/discord-competitors", "picker twin once served");
assert.equal(lp.destinationForLocale("/de/apps-like-discord", "fr", ALL_ON), "/fr/apps-like-discord");
assert.equal(lp.destinationForLocale("/de/blog/leave-nitro-keep-voice-chat", "tr", ALL_ON), "/tr/blog/leave-nitro-keep-voice-chat");
assert.equal(lp.destinationForLocale("/de/blog/discord-competitors", "tr", ALL_ON), "/blog/discord-competitors", "merged Turkish post: English page, Turkish chrome");
assert.equal(lp.destinationForLocale("/de/apps-like-discord", "en", ALL_ON), "/apps-like-discord");
assert.equal(lp.destinationForLocale("/tr/discord-acildi-mi", "fr", ALL), "/fr");
assert.equal(lp.destinationForLocale("/de/features", "en", ALL), "/features");
assert.equal(lp.destinationForLocale("/de/privacy", "tr", ALL), "/gizlilik");
assert.equal(lp.destinationForLocale("/de/status", "tr", ALL), "/status", "no Turkish twin -> English page, Turkish chrome");
assert.equal(lp.destinationForLocale("/apps-like-discord", "tr", ALL), "/apps-like-discord", "Turkish keeps its old rule");
assert.equal(lp.destinationForLocale("/tr/discord-acildi-mi", "en", ALL), "/");
assert.equal(lp.destinationForLocale("/tr/features", "en", ALL), "/features");

// --- hreflang sets ----------------------------------------------------------------
const set = (p, opts = ALL) => Object.fromEntries(lp.hreflangAlternates(p, opts).map((a) => [a.hreflang, a.path]));
assert.deepEqual(set("/features"), {
  en: "/features",
  tr: "/tr/features",
  de: "/de/features",
  es: "/es/features",
  fr: "/fr/features",
  "pt-BR": "/pt-br/features",
  ru: "/ru/features",
  "x-default": "/features",
});
assert.deepEqual(set("/"), { en: "/", tr: "/tr", de: "/de", es: "/es", fr: "/fr", "pt-BR": "/pt-br", ru: "/ru", "x-default": "/" });
assert.equal(set("/contact").tr, "/iletisim", "Turkish pairs keep their Turkish URLs");
assert.equal(set("/de/privacy").tr, "/gizlilik");
assert.equal(set("/who-owns-descall").tr, "/descall-sahibi");
assert.equal(set("/es/discord-alternative").tr, "/tr/discord-alternatifi");
assert.equal(set("/ru/status").tr, undefined, "/status has no Turkish twin");
assert.equal(set("/ru/status")["x-default"], "/status");
assert.deepEqual(set("/blog"), { en: "/blog", tr: "/tr/blog", "x-default": "/blog" }, "staged blog: en/tr only");
assert.deepEqual(set("/apps-like-discord"), {}, "staged niche: English only");
// Served page groups: prefixed twins with English slugs; Turkish only where hreflangPair pairs.
assert.deepEqual(set("/blog/discord-competitors", ALL_ON), {
  // No tr: the Turkish post was merged into /tr/discord-alternatifleri (Dec 2026).
  en: "/blog/discord-competitors",
  de: "/de/blog/discord-competitors",
  es: "/es/blog/discord-competitors",
  fr: "/fr/blog/discord-competitors",
  "pt-BR": "/pt-br/blog/discord-competitors",
  ru: "/ru/blog/discord-competitors",
  "x-default": "/blog/discord-competitors",
});
assert.equal(set("/de/blog", ALL_ON).tr, "/tr/blog");
assert.deepEqual(set("/apps-like-discord", ALL_ON), {
  en: "/apps-like-discord",
  de: "/de/apps-like-discord",
  es: "/es/apps-like-discord",
  fr: "/fr/apps-like-discord",
  "pt-BR": "/pt-br/apps-like-discord",
  ru: "/ru/apps-like-discord",
  "x-default": "/apps-like-discord",
}, "niche: no Turkish twin");
assert.equal(set("/tr/blog/leave-nitro-keep-voice-chat", ALL_ON).de, "/de/blog/leave-nitro-keep-voice-chat", "Turkish post lists the new twins");
assert.equal(set("/blog/leave-nitro-keep-voice-chat", ALL_ON).tr, "/tr/blog/leave-nitro-keep-voice-chat");
assert.deepEqual(set("/de/apps-like-discord", ALL), {}, "a staged twin is not a page");
for (const p of sl.ALL_MIRROR_PATHS) {
  const alts = lp.hreflangAlternates(p, ALL_ON);
  assert.ok(alts.length >= 7, `${p}: every prefixed locale + en + x-default`);
  for (const a of alts) {
    if (a.hreflang === "x-default") continue;
    assert.deepEqual(lp.hreflangAlternates(a.path, ALL_ON), alts, `reciprocal set for ${a.path} (groups served)`);
  }
}
assert.deepEqual(set("/tr/discord-acildi-mi"), {}, "Turkish-only landing");
for (const p of sl.SITE_MIRROR_PATHS) {
  const alts = lp.hreflangAlternates(p, ALL);
  for (const a of alts) {
    if (a.hreflang === "x-default") continue;
    assert.deepEqual(lp.hreflangAlternates(a.path, ALL), alts, `reciprocal set for ${a.path}`);
  }
}
// Today's set (drafts and SITE_NOINDEX_LOCALES excluded, Dec 2026) is the en/tr pair: the
// served de / es / fr / pt-BR / ru pages are noindex,follow and in no hreflang set.
assert.deepEqual(
  lp.hreflangAlternates("/features").map((a) => a.hreflang),
  ["en", ...sl.INDEXED_SITE_LOCALES.filter((id) => id !== "en"), "x-default"]
);
assert.deepEqual(lp.hreflangAlternates("/features").map((a) => a.hreflang), ["en", "tr", "x-default"]);
for (const id of sl.SITE_NOINDEX_LOCALES) {
  assert.ok(sl.isSiteLocale(id) && sl.isNoindexLocale(id), `${id} is served but not indexed`);
  assert.deepEqual(lp.hreflangAlternates(sl.withLocalePrefix("/features", id)), [], `${id} page: no hreflang set`);
  assert.equal(lp.destinationForLocale("/features", id), sl.withLocalePrefix("/features", id), `the picker still links ${id}`);
}

// --- resolveMarketingLocale ---------------------------------------------------------
assert.equal(resolveMarketingLocale({ pathname: "/de/faq", stored: "en", ...ALL }), "de", "a prefix forces its locale");
assert.equal(resolveMarketingLocale({ pathname: "/features", stored: "de", ...ALL }), "de");
assert.equal(resolveMarketingLocale({ pathname: "/tr", stored: "de", ...ALL }), "tr");
assert.equal(resolveMarketingLocale({ pathname: "/", stored: "en", ...ALL }), "en");
assert.equal(resolveMarketingLocale({ pathname: "/", stored: "de", locales: ["en", "tr"] }), null, "a site draft is not used");
assert.equal(initialMarketingLocale({ pathname: "/", stored: null, detected: "de-AT", ...ALL }), "de");
assert.equal(initialMarketingLocale({ pathname: "/", stored: null, detected: "de", locales: ["en", "tr"] }), "en");
assert.equal(initialMarketingLocale({ pathname: "/pt-br/about", stored: "tr", detected: "en", ...ALL }), "pt-BR");

// --- marketingHref -----------------------------------------------------------------------
const href = (to, locale, pathname = "/", locales = ["de", "pt-BR"]) => marketingHref(to, { locale, pathname, locales });
assert.equal(href("/features", "de"), "/de/features");
assert.equal(href("/", "de"), "/de");
assert.equal(href("/?auth=register", "de"), "/de?auth=register");
assert.equal(href("/privacy#rights", "pt-BR"), "/pt-br/privacy#rights");
assert.equal(href("/blog", "de"), sl.isPageGroupLive("blog", "de") ? "/de/blog" : "/blog", "no twin: English URL");
const hrefOn = (to, locale, pathname = "/") => marketingHref(to, { locale, pathname, locales: ["de", "pt-BR"], pageDrafts: GROUPS_LIVE });
const hrefStaged = (to, locale, pathname = "/") => marketingHref(to, { locale, pathname, locales: ["de", "pt-BR"], pageDrafts: STAGED });
assert.equal(hrefStaged("/blog/discord-competitors", "de"), "/blog/discord-competitors", "staged: English URL");
assert.equal(hrefOn("/blog/discord-competitors", "de"), "/de/blog/discord-competitors", "served: the twin");
assert.equal(hrefOn("/apps-like-discord", "pt-BR"), "/pt-br/apps-like-discord");
assert.equal(hrefOn("/blog/leave-nitro-keep-voice-chat", "tr"), "/tr/blog/leave-nitro-keep-voice-chat", "Turkish unchanged");
assert.equal(hrefOn("/blog/discord-competitors", "tr"), "/blog/discord-competitors", "merged Turkish post: the English URL");
assert.equal(href("/de/faq", "de"), "/de/faq", "already localized");
assert.equal(href("/features", "en", "/de/faq"), "/de/features", "the URL locale wins");
assert.equal(href("/features", "es"), "/features", "es is not served in this call");
assert.equal(href("https://example.com", "de"), "https://example.com");
assert.equal(marketingHref("/contact", { locale: "tr", pathname: "/" }), "/iletisim", "Turkish unchanged");
assert.equal(marketingHref("/features", { locale: "en", pathname: "/tr/faq" }), "/tr/features", "Turkish URL unchanged");
assert.equal(marketingHref("/features", { locale: "en", pathname: "/" }), "/features");

// --- prerender copy with a tiny fake catalog ------------------------------------------
text.resetSiteCatalogs();
text.registerSiteCatalog("de", {
  site: {
    Features: "Funktionen (site)",
    "Start free": "Kostenlos starten (site)",
    "Descall: voice chat, servers and screen sharing for friends": "Gemeinsam reden",
    "Optional analytics only. Essentials stay on.": "Nur optionale Analyse.",
    "Features of a modern Discord alternative": "Descall Funktionen",
    "{name} is the founder, owner, and CEO of Descall.": "{name} hat Descall gegründet.",
    "Why people look for a Discord alternative": "Warum eine Discord-Alternative",
  },
  app: { Features: "Funktionen (app)", FAQ: "Häufige Fragen", Download: "Herunterladen" },
});
assert.equal(text.siteText("Features", "de"), "Funktionen (site)", "site catalog first");
assert.equal(text.siteText("FAQ", "de"), "Häufige Fragen", "then the app catalog");
assert.equal(text.siteText("Untranslated", "de"), "Untranslated", "then English");
assert.equal(text.siteLookupSource("FAQ", "de"), "app");

assert.equal(copy.trCopy("Features", false), "Features");
assert.equal(copy.trCopy("Features", true), "Özellikler", "boolean true still means Turkish");
assert.equal(copy.trCopy("Features", "tr"), "Özellikler");
assert.equal(copy.trCopy("Features", "de"), "Funktionen (site)");
assert.equal(copy.newCopy("Features", "tr"), "Features", "newCopy leaves Turkish alone");
assert.equal(copy.navLabels("de").features, "Funktionen (site)");
assert.equal(copy.navLabels("de").faq, "Häufige Fragen");
assert.equal(copy.navLabels("de").turkish, "Türkçe", "native names are not translated");
assert.deepEqual(copy.navLabels(true), copy.navLabels("tr"));
assert.deepEqual(copy.navLabels(false), copy.navLabels("en"));
assert.equal(copy.homeHero("de").h1, "Gemeinsam reden");
assert.equal(copy.homeHero("tr").h1, "Descall: arkadaşlarınla sesli sohbet, sunucular ve ekran paylaşımı");
assert.equal(copy.cookieCopy("de").body, "Nur optionale Analyse.");
assert.equal(copy.prefixHref("/features", "de"), "/de/features");
assert.equal(copy.prefixHref("/blog", "de"), sl.isPageGroupLive("blog", "de") ? "/de/blog" : "/blog");
assert.equal(copy.prefixHref("/contact", true), "/iletisim");
assert.equal(copy.authHref("de", "register"), "/de?auth=register");
assert.match(copy.cookieBannerHtml("de"), /href="\/de\/privacy">Datenschutz|href="\/de\/privacy">Privacy/);
assert.match(copy.cookieBannerHtml("de"), /Nur optionale Analyse\./);
assert.match(copy.cookieBannerHtml(true), /href="\/gizlilik"/);
const nav = copy.seoSiteNavHtml("de");
assert.match(nav, /href="\/de\/features">Funktionen \(site\)</);
assert.match(nav, /href="\/de\/who-owns-descall"/);
assert.match(
  nav,
  sl.isPageGroupLive("niche", "de") ? /href="\/de\/apps-like-discord"/ : /href="\/apps-like-discord"/,
  "staged pages keep English URLs, served ones link to the twin"
);
assert.match(nav, /href="\/de\?auth=register"[^>]*>Kostenlos starten \(site\)</);
assert.match(copy.noscriptNavHtml("de"), /<a href="\/de">Descall<\/a>/);

const features = corePageBody("/de/features");
assert.match(features, /<h1>Descall Funktionen<\/h1>/);
assert.match(features, /href="\/de"/, "brand links to the locale home");
// The ownership record twin (seo/infoTwins.js) puts the name into the translated sentence.
const owner = corePageBody("/de/who-owns-descall");
assert.match(owner, /<strong class="ownership-name">Demir Sarp Kurtlar<\/strong> hat Descall gegründet\./);
assert.match(corePageBody("/de/privacy"), /<h1>Datenschutz/, "legal pages use the translated legal document");
assert.equal(corePageBody("/de/descall-sahibi"), null, "only mirrored pages exist under a prefix");
assert.equal(corePageBody("/de/blog"), null);
assert.match(pageExtrasHtml("/de/discord-alternative"), /<h2>Warum eine Discord-Alternative<\/h2>/);
assert.match(pageExtrasHtml("/de/discord-alternative"), /href="\/de\/compare\/discord"/);
if (!sl.isPageGroupLive("niche", "de")) assert.equal(pageExtrasHtml("/de/apps-like-discord"), "", "staged: not a mirror yet");
// English and Turkish bodies do not change with a catalog registered.
assert.match(corePageBody("/features"), /<h1>Features of a modern Discord alternative<\/h1>/);
assert.match(corePageBody("/tr/features"), /<h1>Modern bir Discord alternatifinin özellikleri<\/h1>/);

// Routes and the prerendered shell of a prefixed locale.
const deRoutes = seo.localeMirrorRoutes("de");
assert.deepEqual(deRoutes.map((r) => r.enPath), sl.mirrorPathsFor("de"));
const deAll = seo.localeMirrorRoutes("de", { paths: sl.ALL_MIRROR_PATHS });
assert.equal(deAll.find((r) => r.enPath === "/blog/discord-competitors").path, "/de/blog/discord-competitors");
assert.equal(deAll.find((r) => r.enPath === "/blog/discord-competitors").ogType, "article");
const deFeatures = deRoutes.find((r) => r.enPath === "/features");
assert.equal(deFeatures.path, "/de/features");
assert.equal(deFeatures.lang, "de");
assert.equal(deFeatures.keywords, undefined, "English keywords are dropped");
assert.equal(seo.localizeRouteMeta(deFeatures, (s) => `[de] ${s}`).title, `[de] ${deFeatures.title}`);
const { injectMeta } = await imp("scripts/prerender-seo.mjs");
const shell = injectMeta(fs.readFileSync(path.join(root, "index.html"), "utf8"), deFeatures);
assert.match(shell, /<html lang="de"/);
assert.match(shell, /<link rel="canonical" href="https:\/\/descall\.com\/de\/features" \/>/);
assert.match(shell, /<meta property="og:locale" content="de_DE" \/>/);
assert.match(shell, /<h1>Descall Funktionen<\/h1>/);
assert.match(shell, /<div id="mkt-consent-static"[^>]*>\s*<p>\s*Nur optionale Analyse\./);

// Prerendered shells of the page groups (served through the preview switch).
const base = fs.readFileSync(path.join(root, "index.html"), "utf8");
text.registerSiteCatalog("de", {
  site: {
    "Discord competitors in 2026 | who actually competes": "Discord-Konkurrenten 2026",
    "What it takes to compete with Discord": "Was es braucht",
    "Who actually competes with Discord in 2026?": "Wer konkurriert 2026 mit Discord?",
    Published: "Veroeffentlicht",
    Author: "Autor",
    "Descall and Other Apps Like Discord (2026)": "Apps wie Discord (2026)",
  },
  app: {},
});
const enPostRoute = seo.PUBLIC_ROUTES.find((r) => r.path === "/blog/discord-competitors");
const enPost = injectMeta(base, enPostRoute);
sl.setPageGroupPreview(true);
try {
  const post = deAll.find((r) => r.enPath === "/blog/discord-competitors");
  const postShell = injectMeta(base, post);
  assert.match(postShell, /<html lang="de"/);
  assert.match(postShell, /<link rel="canonical" href="https:\/\/descall\.com\/de\/blog\/discord-competitors" \/>/);
  // Dec 2026: de is a SITE_NOINDEX_LOCALES language, so its shells are noindex,follow and
  // carry no hreflang set.
  assert.match(postShell, /<meta name="robots" content="noindex,follow" data-noindex-path="\/de\/blog\/discord-competitors"/);
  assert.doesNotMatch(postShell, /hreflang=/, "a noindex page is in no hreflang set");
  assert.match(postShell, /<h1>Discord-Konkurrenten 2026<\/h1>/);
  assert.match(postShell, /<h2>Was es braucht<\/h2>/);
  assert.match(postShell, /Veroeffentlicht: <time datetime="2026-08-11">11\. August 2026<\/time>/, "dates are written with Intl in the page language");
  const ld = [...postShell.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const article = ld.find((g) => g["@type"] === "BlogPosting");
  assert.equal(article.inLanguage, "de");
  assert.equal(article.headline, "Discord-Konkurrenten 2026");
  assert.equal(article.mainEntityOfPage, "https://descall.com/de/blog/discord-competitors");
  const faqLd = ld.find((g) => g["@type"] === "FAQPage");
  assert.equal(faqLd.mainEntity[0].name, "Wer konkurriert 2026 mit Discord?");
  const crumbsLd = ld.find((g) => g["@type"] === "BreadcrumbList");
  assert.equal(crumbsLd.itemListElement[1].item, "https://descall.com/de/blog");
  const index = injectMeta(base, deAll.find((r) => r.enPath === "/blog"));
  assert.match(index, /<h2><a href="\/de\/blog\/discord-competitors">Discord-Konkurrenten 2026<\/a><\/h2>/, "blog index twin card");
  const niche = injectMeta(base, deAll.find((r) => r.enPath === "/apps-like-discord"));
  assert.match(niche, /<title>Apps wie Discord \(2026\)<\/title>/);
  assert.match(niche, /<link rel="canonical" href="https:\/\/descall\.com\/de\/apps-like-discord" \/>/);
  assert.doesNotMatch(niche, /hreflang="tr"/, "niche pages have no Turkish twin");
  assert.match(niche, /"@type":"FAQPage"/);
  assert.match(pageExtrasHtml("/de/apps-like-discord"), /<section class="seo-extra">/, "served niche twins carry their extras");
  assert.match(copy.seoSiteNavHtml("de"), /href="\/de\/blog"/, "footer links the served blog twin");
} finally {
  sl.setPageGroupPreview(false);
}
// The English shell does not change with a catalog registered; since the SEO audit
// (Nov 2026) it carries inLanguage "en" and visible publish dates like every language.
assert.equal(injectMeta(base, enPostRoute), enPost);
assert.match(enPost, /"inLanguage":"en"/);
assert.match(enPost, /Published: <time datetime="2026-08-11">11 August 2026<\/time>/);

// --- sitemap alternates -------------------------------------------------------------------
const { alternateLinks } = await imp("scripts/generate-seo-files.mjs");
const xml = alternateLinks("https://descall.com/features", ALL);
assert.equal((xml.match(/<xhtml:link /g) || []).length, 8, "7 languages + x-default");
assert.match(xml, /hreflang="pt-BR" href="https:\/\/descall\.com\/pt-br\/features"/);
assert.match(xml, /hreflang="x-default" href="https:\/\/descall\.com\/features"/);
assert.match(alternateLinks("https://descall.com/de/contact", ALL), /hreflang="tr" href="https:\/\/descall\.com\/iletisim"/);
assert.equal(alternateLinks("https://descall.com/apps-like-discord", ALL), "", "staged niche: no alternates");
assert.match(
  alternateLinks("https://descall.com/apps-like-discord", ALL_ON),
  /hreflang="ru" href="https:\/\/descall\.com\/ru\/apps-like-discord"/,
  "served niche: prefixed alternates"
);
assert.doesNotMatch(alternateLinks("https://descall.com/apps-like-discord", ALL_ON), /hreflang="tr"/);
assert.match(alternateLinks("https://descall.com/blog/leave-nitro-keep-voice-chat", ALL_ON), /hreflang="tr" href="https:\/\/descall\.com\/tr\/blog\/leave-nitro-keep-voice-chat"/);
assert.doesNotMatch(alternateLinks("https://descall.com/blog/discord-competitors", ALL_ON), /hreflang="tr"/, "merged Turkish post");
const served = alternateLinks("https://descall.com/features");
assert.equal((served.match(/<xhtml:link /g) || []).length, sl.INDEXED_SITE_LOCALES.length + 1, "indexed set only");
assert.doesNotMatch(served, /hreflang="(de|es|fr|pt-BR|ru)"/, "no sitemap alternate points to a noindex language");

text.resetSiteCatalogs();
console.log("siteLocales.selftest ok");
