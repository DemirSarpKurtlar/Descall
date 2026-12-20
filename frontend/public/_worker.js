/**
 * Cloudflare Pages advanced-mode worker.
 *
 * A `_redirects` rewrite to `/index.html` is not a rewrite here: Pages pretty-URLs
 * `/index.html` to `/`, so `/groups` was 308'd onto the marketing homepage.
 * Fetch the shell from the asset store instead, and serve 404.html for real misses.
 * Marketing pages stay normal files: dist/<route>.html, which Pages serves at
 * /<route> with 200 (no trailing-slash redirect).
 *
 * This worker owns every response, so security headers are set here. `_headers`
 * is the backup when a request is not handled by the worker.
 *
 * Only the default export is allowed. Pages registers every named export as
 * a handler, and a string export fails the deployment.
 */

import { applySecurityHeaders, canonicalRedirect } from "./security-policy.js";
import {
  BOT_TIMEOUT_MS,
  VISITOR_TIMEOUT_MS,
  bannerArgumentFor,
  fetchInvitePreviewResult,
  invalidInviteHeadHtml,
  inviteHeadHtml,
  inviteImageUrl,
  inviteTarget,
  inviteUrl,
  isPreviewBot,
  previewLang,
  rewriteShell,
} from "./invite-preview.js";
import {
  PAGE_BOT_TIMEOUT_MS,
  PAGE_VISITOR_TIMEOUT_MS,
  fetchServerPage,
  langForRequest,
  renderServerPage,
} from "./server-page.js";
import { handleSupport, isSupportHost } from "./support-site.js";

const SPA_PREFIXES = [
  "/direct",
  "/groups",
  "/servers",
  "/friends",
  "/calls",
  "/activity",
  "/store",
  "/settings",
  "/shop/look",
  "/admin",
  "/invite",
  "/app",
  "/login",
  "/register",
  // Turkish auth entry points (MarketingApp opens the same login/register dialog).
  "/tr/login",
  "/tr/register",
  "/i",
  "/s",
  // Davet Merkezi: personal invite landing /r/<username>.
  "/r",
  // İlk gün planı: team link /d/<handle>-<code>.
  "/d",
  // Doğrudan ses linki: /v/<code> (components/servers/voiceLink/VoiceLinkLanding.jsx).
  "/v",
  // Desktop passkey handoff page (components/passkeys/PasskeyDesktopPage.jsx).
  "/passkey/desktop",
  // "Ben degildim" link of passkey security e-mails (components/passkeys/PasskeyReportPage.jsx).
  "/passkey/report",
];

/** Permanent marketing moves (kept in sync with _redirects). */
const PERMANENT_REDIRECTS = {
  "/discord-alternative-turkey": "/tr/discord-alternatifi",
  "/tr/discord-alternative": "/tr/discord-alternatifi",
  "/tr/contact": "/iletisim",
  "/tr/turk-discord": "/tr/turk-sohbet-uygulamasi",
  "/founder": "/who-owns-descall",
  "/owner": "/who-owns-descall",
  "/kurucu": "/descall-sahibi",
  "/sahip": "/descall-sahibi",
  "/tr/who-owns-descall": "/descall-sahibi",
  // Help center lives on its own host (support-site.js); the page shell is not served here.
  "/support": "https://support.descall.com/",
  "/support.html": "https://support.descall.com/",
  "/help": "https://support.descall.com/",
  "/yardim": "https://support.descall.com/",
  // Merged pages (SEO audit, Nov 2026), source: src/site/seo/mergedPages.js.
  "/blog/discord-vs-descall": "/compare/discord",
  "/blog/apps-like-discord": "/apps-like-discord",
  "/blog/voice-chat-alternative-to-discord": "/discord-alternative-for-voice-chat",
  "/blog/discord-alternative-for-communities-guide": "/discord-alternative-for-communities",
  "/blog/migrate-from-discord-to-descall": "/discord-replacement",
  "/tr/blog/discord-vs-descall": "/tr/compare/discord",
  "/tr/blog/apps-like-discord": "/tr/discord-alternatifleri",
  "/tr/blog/voice-chat-alternative-to-discord": "/tr/sesli-sohbet-uygulamasi",
  "/tr/blog/discord-alternative-for-communities-guide": "/tr/discord-alternatifi",
  "/tr/blog/migrate-from-discord-to-descall": "/tr/discord-alternatifi",
  // Turkish pages consolidated on 20 Dec 2026 (TR_CONSOLIDATED_PAGES in mergedPages.js).
  "/tr/discord-yerine-ne-kullanilir": "/tr/discord-alternatifleri",
  "/tr/blog/best-discord-alternatives-2026": "/tr/discord-alternatifleri",
  "/tr/blog/discord-competitors": "/tr/discord-alternatifleri",
  "/tr/oyuncu-sohbet-uygulamasi": "/tr/sesli-sohbet-programi",
  "/de/blog/discord-vs-descall": "/de/compare/discord",
  "/de/blog/apps-like-discord": "/de/apps-like-discord",
  "/de/blog/voice-chat-alternative-to-discord": "/de/discord-alternative-for-voice-chat",
  "/de/blog/discord-alternative-for-communities-guide": "/de/discord-alternative-for-communities",
  "/de/blog/migrate-from-discord-to-descall": "/de/discord-replacement",
  "/es/blog/discord-vs-descall": "/es/compare/discord",
  "/es/blog/apps-like-discord": "/es/apps-like-discord",
  "/es/blog/voice-chat-alternative-to-discord": "/es/discord-alternative-for-voice-chat",
  "/es/blog/discord-alternative-for-communities-guide": "/es/discord-alternative-for-communities",
  "/es/blog/migrate-from-discord-to-descall": "/es/discord-replacement",
  "/fr/blog/discord-vs-descall": "/fr/compare/discord",
  "/fr/blog/apps-like-discord": "/fr/apps-like-discord",
  "/fr/blog/voice-chat-alternative-to-discord": "/fr/discord-alternative-for-voice-chat",
  "/fr/blog/discord-alternative-for-communities-guide": "/fr/discord-alternative-for-communities",
  "/fr/blog/migrate-from-discord-to-descall": "/fr/discord-replacement",
  "/pt-br/blog/discord-vs-descall": "/pt-br/compare/discord",
  "/pt-br/blog/apps-like-discord": "/pt-br/apps-like-discord",
  "/pt-br/blog/voice-chat-alternative-to-discord": "/pt-br/discord-alternative-for-voice-chat",
  "/pt-br/blog/discord-alternative-for-communities-guide": "/pt-br/discord-alternative-for-communities",
  "/pt-br/blog/migrate-from-discord-to-descall": "/pt-br/discord-replacement",
  "/ru/blog/discord-vs-descall": "/ru/compare/discord",
  "/ru/blog/apps-like-discord": "/ru/apps-like-discord",
  "/ru/blog/voice-chat-alternative-to-discord": "/ru/discord-alternative-for-voice-chat",
  "/ru/blog/discord-alternative-for-communities-guide": "/ru/discord-alternative-for-communities",
  "/ru/blog/migrate-from-discord-to-descall": "/ru/discord-replacement",
};

/**
 * Site languages served but kept out of the search index (SEO round 2, Dec 2026). Same list
 * as SITE_NOINDEX_LOCALES in src/site/siteDraftLocales.js (pagesWorkerRoutes.selftest.mjs
 * keeps them equal). The prerendered pages carry the noindex meta too; the header also
 * covers crawlers that read only the response headers.
 */
const NOINDEX_LOCALE_PREFIXES = ["/de", "/es", "/fr", "/pt-br", "/ru"];

function isNoindexLocalePath(path) {
  const p = String(path || "/").toLowerCase();
  return NOINDEX_LOCALE_PREFIXES.some((prefix) => p === prefix || p.startsWith(`${prefix}/`));
}

/** Removed surfaces: old links land on the home page (kept in sync with _redirects). */
const RETIRED_TO_HOME = ["/dimaai", "/play", "/lfg", "/valorant", "/riot", "/discord-alternative-for-lfg", "/blog/best-discord-alternative-for-lfg"];

function barePath(pathname) {
  const path = String(pathname || "/").split("?")[0];
  if (path.length > 1 && path.endsWith("/")) return path.slice(0, -1);
  return path || "/";
}

function isSpaPath(pathname) {
  const path = barePath(pathname);
  return SPA_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

/** Vite content-hashes every file under /assets, so a URL never changes content. */
const IMMUTABLE_CACHE = "public, max-age=31536000, immutable";

function isHashedAsset(pathname) {
  return pathname.startsWith("/assets/");
}

function withSecurity(response, { immutable = false } = {}) {
  const headers = new Headers(response.headers);
  // Pages answered /assets/* with max-age=14400, must-revalidate (SEO audit, Nov 2026).
  if (immutable && response.status === 200) headers.set("cache-control", IMMUTABLE_CACHE);
  // Asset responses sometimes carry a wildcard CORS header. The site is not an API.
  headers.delete("access-control-allow-origin");
  headers.delete("access-control-allow-credentials");
  applySecurityHeaders(headers);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function readAsset(env, request, pathname) {
  const target = new URL(request.url);
  target.pathname = pathname;
  target.search = "";
  let res = await env.ASSETS.fetch(new Request(target.toString(), { method: "GET", redirect: "manual" }));
  // /index.html and /404.html pretty-redirect (308, empty body) to / and /404.
  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get("location");
    if (loc) {
      const next = new URL(loc, target);
      next.search = "";
      res = await env.ASSETS.fetch(new Request(next.toString(), { method: "GET", redirect: "manual" }));
    }
  }
  return res;
}

function htmlResponse(source, status, cacheControl) {
  const headers = new Headers();
  const type = source.headers.get("content-type") || "text/html; charset=utf-8";
  headers.set("content-type", type);
  headers.set("cache-control", cacheControl);
  applySecurityHeaders(headers);
  return new Response(source.body, { status, headers });
}

/**
 * Invite links (WhatsApp, Instagram, Telegram, X, iMessage previews): the shell gets the
 * invite's own title, description, Open Graph / Twitter card and Smart App Banner.
 * Other app paths lose the Smart App Banner (marketing pages only). Any failure: the plain shell.
 */
function edgeCache() {
  try {
    return typeof caches !== "undefined" && caches.default ? caches.default : null;
  } catch {
    return null;
  }
}

async function appShellResponse(response, request, env, ctx, path) {
  const target = inviteTarget(path);
  if (!target) return rewriteShell(response);
  const url = inviteUrl(path);
  const cache = edgeCache();
  const ua = request.headers.get("user-agent") || "";
  const { preview, missing } = await fetchInvitePreviewResult(target, {
    apiOrigin: env?.API_ORIGIN || undefined,
    cache,
    timeoutMs: isPreviewBot(ua) ? BOT_TIMEOUT_MS : VISITOR_TIMEOUT_MS,
    clientIp: request.headers.get("cf-connecting-ip") || "",
    waitUntil: ctx && typeof ctx.waitUntil === "function" ? (p) => ctx.waitUntil(p) : null,
  });
  const appArgument = bannerArgumentFor(target, url);
  const lang = previewLang(request.headers.get("accept-language"));
  if (!preview) {
    // Unknown / expired code: the neutral card, never the server's or group's name or image.
    if (missing) {
      response.headers.append("vary", "accept-language");
      return rewriteShell(response, { headHtml: invalidInviteHeadHtml({ lang, url }) });
    }
    return rewriteShell(response, { banner: appArgument || true });
  }
  response.headers.append("vary", "accept-language");
  const image = inviteImageUrl(target, preview, lang);
  return rewriteShell(response, { headHtml: inviteHeadHtml(preview, { lang, url, appArgument, image }) });
}

/**
 * Public server page "Vitrin" (server-page.js): /s/<slug> when the owner turned on
 * "Google'da göster". null: the page is off (or the backend is slow), so the caller serves
 * the invite landing exactly as before.
 */
async function serverPageResponse(request, env, ctx, path) {
  const target = inviteTarget(path);
  if (!target || target.kind !== "vanity") return null;
  const ua = request.headers.get("user-agent") || "";
  const page = await fetchServerPage(target.code, {
    apiOrigin: env?.API_ORIGIN || undefined,
    cache: edgeCache(),
    timeoutMs: isPreviewBot(ua) ? PAGE_BOT_TIMEOUT_MS : PAGE_VISITOR_TIMEOUT_MS,
    clientIp: request.headers.get("cf-connecting-ip") || "",
    userAgent: ua,
    waitUntil: ctx && typeof ctx.waitUntil === "function" ? (p) => ctx.waitUntil(p) : null,
  });
  if (!page) return null;
  const { lang, vary } = langForRequest(page, request.headers.get("accept-language"));
  const headers = new Headers();
  headers.set("content-type", "text/html; charset=utf-8");
  // Counts change; a minute at the edge, revalidated by browsers.
  headers.set("cache-control", "public, max-age=0, s-maxage=60, stale-while-revalidate=300");
  if (vary) headers.set("vary", "accept-language");
  applySecurityHeaders(headers);
  return new Response(renderServerPage(page, { lang, apiOrigin: env?.API_ORIGIN || undefined }), { status: 200, headers });
}

const OG_PATH_RE = /^\/og\/(?:(s|invite|group)\/([A-Za-z0-9_-]{2,64})|invalid)\.png$/;

/**
 * Generated 1200x630 link preview cards: /og/s/<slug>.png, /og/invite/<code>.png,
 * /og/group/<code>.png, /og/invalid.png (backend routes/publicPages.js). Only v and lang
 * are passed on; versioned cards are cached at the edge as long as the backend allows.
 */
async function ogImageResponse(request, env, url) {
  const m = url.pathname.match(OG_PATH_RE);
  if (!m) return null;
  const apiOrigin = String(env?.API_ORIGIN || "https://des-call.onrender.com").replace(/\/$/, "");
  const q = new URLSearchParams();
  const v = url.searchParams.get("v");
  const lang = url.searchParams.get("lang");
  if (v && /^[A-Za-z0-9_-]{1,24}$/.test(v)) q.set("v", v);
  if (lang && /^(tr|en|de|es|fr|pt-BR|ru)$/.test(lang)) q.set("lang", lang);
  const qs = q.toString();
  const upstreamPath = m[1] ? `/api/public-pages/og/${m[1]}/${m[2]}.png` : "/api/public-pages/og/invalid.png";
  const cache = edgeCache();
  const key = new Request(`https://descall.com${url.pathname}${qs ? `?${qs}` : ""}`);
  if (cache) {
    const hit = await cache.match(key).catch(() => null);
    if (hit) return hit;
  }
  let res;
  try {
    res = await fetch(`${apiOrigin}${upstreamPath}${qs ? `?${qs}` : ""}`, {
      headers: { accept: "image/png", "x-forwarded-for": request.headers.get("cf-connecting-ip") || "" },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    res = null;
  }
  if (!res || !res.ok || !(res.headers.get("content-type") || "").startsWith("image/png")) {
    // Backend down: the static invite card, never an error page in a chat preview.
    const fallback = await env.ASSETS.fetch(new Request(new URL("/og-invite.png", url).toString())).catch(() => null);
    if (fallback && fallback.ok) {
      const headers = new Headers(fallback.headers);
      headers.set("cache-control", "public, max-age=60");
      return new Response(fallback.body, { status: 200, headers });
    }
    return new Response(null, { status: 502, headers: { "cache-control": "no-store" } });
  }
  const headers = new Headers();
  headers.set("content-type", "image/png");
  headers.set("cache-control", res.headers.get("cache-control") || "public, max-age=3600");
  headers.set("x-content-type-options", "nosniff");
  headers.set("access-control-allow-origin", "*");
  const out = new Response(res.body, { status: 200, headers });
  if (cache) {
    const copy = out.clone();
    await cache.put(key, copy).catch(() => {});
  }
  return out;
}

/** sitemap-servers.xml: every shown public server page (backend), cached 10 minutes. */
async function serverSitemapResponse(env) {
  const apiOrigin = String(env?.API_ORIGIN || "https://des-call.onrender.com").replace(/\/$/, "");
  const cache = edgeCache();
  const key = new Request("https://descall.com/__edge/sitemap-servers/v1");
  if (cache) {
    const hit = await cache.match(key).catch(() => null);
    if (hit) return hit;
  }
  let body = null;
  try {
    const res = await fetch(`${apiOrigin}/api/public-pages/sitemap-servers.xml`, { headers: { accept: "application/xml" }, signal: AbortSignal.timeout(8000) });
    if (res.ok) body = await res.text();
  } catch {
    body = null;
  }
  const ok = typeof body === "string" && body.includes("<urlset");
  const headers = new Headers();
  headers.set("content-type", "application/xml; charset=utf-8");
  headers.set("cache-control", ok ? "public, max-age=600" : "public, max-age=60");
  headers.set("x-content-type-options", "nosniff");
  const out = new Response(ok ? body : '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n</urlset>\n', { status: 200, headers });
  if (cache && ok) await cache.put(key, out.clone()).catch(() => {});
  return out;
}

/** Newest <lastmod> (YYYY-MM-DD...) of a urlset, or "". */
function newestLastmod(xml) {
  let best = "";
  for (const m of String(xml || "").matchAll(/<lastmod>([^<]+)<\/lastmod>/g)) {
    const v = m[1].trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(v) && v > best) best = v;
  }
  return best;
}

/**
 * sitemap.xml: the static index (one child per site language), plus sitemap-servers.xml
 * only while it lists at least one public server page. An index that points at an empty
 * urlset makes Search Console report "Sitemap has 0 URLs" every day (signup/SEO audit,
 * Dec 2026). The backend or edge failing = the static index as it is.
 */
async function sitemapIndexResponse(request, env) {
  const asset = await readAsset(env, request, "/sitemap.xml");
  if (!asset.ok) return withSecurity(asset);
  let body = await asset.text();
  try {
    const servers = await serverSitemapResponse(env);
    const xml = servers.ok ? await servers.text() : "";
    if (/<url>/.test(xml) && body.includes("</sitemapindex>") && !body.includes("/sitemap-servers.xml")) {
      const lastmod = newestLastmod(xml);
      const child = `  <sitemap>\n    <loc>https://descall.com/sitemap-servers.xml</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ""}\n  </sitemap>\n`;
      body = body.replace("</sitemapindex>", `${child}</sitemapindex>`);
    }
  } catch {
    /* the static index */
  }
  const headers = new Headers();
  headers.set("content-type", "application/xml; charset=utf-8");
  headers.set("cache-control", "public, max-age=600");
  headers.set("x-content-type-options", "nosniff");
  return new Response(body, { status: 200, headers });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Help center (support-site.js): same Pages project, its own host and page shell.
    if (isSupportHost(url.hostname)) {
      const res = await handleSupport(request, env, url, {
        readAsset: (p) => readAsset(env, request, p),
        applySecurityHeaders,
        cache: edgeCache(),
        waitUntil: ctx && typeof ctx.waitUntil === "function" ? (p) => ctx.waitUntil(p) : null,
      });
      if (res) return res;
      const asset = await env.ASSETS.fetch(request);
      return withSecurity(asset, { immutable: isHashedAsset(url.pathname) });
    }

    const dest = canonicalRedirect(url);
    if (dest) {
      const headers = new Headers();
      applySecurityHeaders(headers);
      headers.set("cache-control", "public, max-age=3600");
      headers.set("location", dest.toString());
      return new Response(null, { status: 301, headers });
    }

    const path = barePath(url.pathname);

    // 3.0.1: iOS universal links. Apple fetches this exact path (no redirect,
    // JSON). The asset has no extension, so set the type here.
    if (path === "/.well-known/apple-app-site-association" || path === "/apple-app-site-association") {
      const res = await readAsset(env, request, "/.well-known/apple-app-site-association");
      if (res.ok) {
        const headers = new Headers();
        headers.set("content-type", "application/json");
        headers.set("cache-control", "public, max-age=3600");
        applySecurityHeaders(headers);
        return new Response(res.body, { status: 200, headers });
      }
    }

    // Android App Links (docs/play-store/README.md). Google fetches this exact path and
    // needs 200 + application/json without redirects. The file is only deployed once the
    // real signing-key fingerprint exists; until then this is a plain 404, never the shell.
    if (path === "/.well-known/assetlinks.json") {
      const res = await readAsset(env, request, "/.well-known/assetlinks.json");
      if (res.ok) {
        const headers = new Headers();
        headers.set("content-type", "application/json");
        headers.set("cache-control", "public, max-age=3600");
        applySecurityHeaders(headers);
        return new Response(res.body, { status: 200, headers });
      }
    }

    if (PERMANENT_REDIRECTS[path]) {
      const headers = new Headers();
      applySecurityHeaders(headers);
      headers.set("cache-control", "public, max-age=3600");
      headers.set("location", new URL(PERMANENT_REDIRECTS[path], url).toString());
      return new Response(null, { status: 301, headers });
    }

    // DimaAI (2.9.141) and the retired game tab + its marketing pages (2.13.0) go home.
    if (RETIRED_TO_HOME.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) {
      return withSecurity(Response.redirect(new URL("/", url), 301));
    }

    // Generated link preview cards and the public server sitemap (backend, edge-cached).
    if (path.startsWith("/og/")) {
      const img = await ogImageResponse(request, env, url);
      if (img) return img;
    }
    if (path === "/sitemap-servers.xml") return serverSitemapResponse(env);
    if (path === "/sitemap.xml") return sitemapIndexResponse(request, env);

    if (isSpaPath(path)) {
      // Public server page (owner opt-in): indexable HTML instead of the invite landing.
      const vitrin = await serverPageResponse(request, env, ctx, path);
      if (vitrin) return vitrin;
      // Root document is the shared shell. /index.html itself 308s to /.
      const shell = await readAsset(env, request, "/");
      const response = htmlResponse(shell, 200, "no-cache");
      // SEO (3.7.14): the app shell carries the homepage's canonical/meta, so
      // without this /app, /login, /register, /s/... looked like duplicate
      // homepages to crawlers that do not run JS. The app is never a search result.
      response.headers.set("x-robots-tag", "noindex, follow");
      return appShellResponse(response, request, env, ctx, path);
    }

    // SEO (3.7.14): one URL per page. /tr/ and /tr, /features/ and /features
    // were indexed as two pages (Search Console) because Pages answered the
    // slash form itself. Canonicals use the bare form, so 301 to it.
    if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
      const headers = new Headers();
      applySecurityHeaders(headers);
      headers.set("cache-control", "public, max-age=3600");
      headers.set("location", new URL(path + url.search, url).toString());
      return new Response(null, { status: 301, headers });
    }

    const found = await env.ASSETS.fetch(request);
    if (found.status !== 404) {
      const out = withSecurity(found, { immutable: isHashedAsset(url.pathname) });
      if (isNoindexLocalePath(path)) out.headers.set("x-robots-tag", "noindex, follow");
      return out;
    }

    // SEO round 2 (Nov 2026): one URL per page in letter case too. /Features or /TR/Blog
    // 301 to the lower-case page when that page exists. Only for page paths (no file
    // extension) that 404 as typed, so hashed assets and case-sensitive invite codes
    // (/s/AbC, served by the app shell above) are never touched.
    if (/[A-Z]/.test(path) && !/\.[a-z0-9]+$/i.test(path)) {
      const lower = path.toLowerCase();
      const probe = await env.ASSETS.fetch(new Request(new URL(lower, url).toString(), { method: "GET", redirect: "manual" }));
      if (probe.status === 200) {
        const headers = new Headers();
        applySecurityHeaders(headers);
        headers.set("cache-control", "public, max-age=3600");
        headers.set("location", new URL(lower + url.search, url).toString());
        return new Response(null, { status: 301, headers });
      }
    }

    const notFound = await readAsset(env, request, "/404.html");
    const response = htmlResponse(notFound, 404, "no-store");
    response.headers.set("x-robots-tag", "noindex");
    return response;
  },
};
