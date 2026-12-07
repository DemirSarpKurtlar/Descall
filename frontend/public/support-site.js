/**
 * support.descall.com in the Cloudflare Pages worker (_worker.js): the same Pages project,
 * a different host. Every page is dist/support.html (src/support/main.jsx); the worker adds
 * the head (title, description, canonical, hreflang, robots) per URL and server-renders the
 * article text for crawlers and the first paint. robots.txt and sitemap.xml are this host's
 * own. Helpers only; _worker.js calls handleSupport(). No named string exports here are
 * picked up by Pages (only _worker.js's default export is a handler).
 *
 * URL table (same as src/support/routes.mjs, checked by src/support/support.selftest.mjs):
 *   /<seg>, /<seg>/c/<category>, /<seg>/articles/<slug>, /<seg>/search, /<seg>/status,
 *   /<seg>/releases, /<seg>/request, /<seg>/requests[/<id>], /<seg>/signin
 */

export const SUPPORT_HOSTS = ["support.descall.com"];
export const SUPPORT_ORIGIN = "https://support.descall.com";
export const LOCALES = ["en", "tr", "de", "es", "fr", "pt-BR", "ru"];
export const CATEGORIES = ["account", "calls", "servers", "plus", "descoin", "privacy", "apps"];
const NOINDEX = new Set(["request", "requests", "request-detail", "signin", "search", "notfound"]);
const SLUG = /^[a-z0-9][a-z0-9-]{1,79}$/;
const ID = /^[0-9a-f-]{36}$/i;
const ARTICLE_TIMEOUT_MS = 2500;

/**
 * Head copy per locale (the same strings as src/i18n/locales/sup.<id>.js; the selftest
 * fails when they drift). Only what the head needs.
 */
export const HEAD_COPY = {
  en: { title: "Descall Help Center", description: "Answers for Descall: account and security, voice and video calls, servers, Descall+, DesCoin, privacy and the apps.", status: "System status", releases: "Release notes", request: "Contact support", requests: "My requests", signin: "Sign in to the help center", search: "Search", notfound: "Page not found", cat: { account: ["Account and security", "Signing in, password, two-step verification and your profile."], calls: ["Voice and video calls", "Microphone, sound, camera and screen sharing."], servers: ["Servers and roles", "Invites, roles, permissions and moderation."], plus: ["Descall+", "Membership, payments and cancelling."], descoin: ["DesCoin and shop", "Earning DesCoin, limits and the shop."], privacy: ["Privacy and KVKK", "Your data, deleting your account, blocking and reporting."], apps: ["Apps", "Windows, iPhone, Android and the web, notifications and updates."] } },
  tr: { title: "Descall Yardım Merkezi", description: "Descall için yanıtlar: hesap ve güvenlik, sesli ve görüntülü aramalar, sunucular, Descall+, DesCoin, gizlilik ve uygulamalar.", status: "Sistem durumu", releases: "Sürüm notları", request: "Destekle iletişime geç", requests: "Taleplerim", signin: "Yardım merkezine giriş yap", search: "Arama", notfound: "Sayfa bulunamadı", cat: { account: ["Hesap ve güvenlik", "Giriş, şifre, iki adımlı doğrulama ve profilin."], calls: ["Sesli ve görüntülü aramalar", "Mikrofon, ses, kamera ve ekran paylaşımı."], servers: ["Sunucular ve roller", "Davetler, roller, izinler ve moderasyon."], plus: ["Descall+", "Üyelik, ödemeler ve iptal."], descoin: ["DesCoin ve mağaza", "DesCoin kazanma, sınırlar ve mağaza."], privacy: ["Gizlilik ve KVKK", "Verilerin, hesap silme, engelleme ve şikâyet."], apps: ["Uygulamalar", "Windows, iPhone, Android ve web; bildirimler ve güncellemeler."] } },
  de: { title: "Descall Hilfe-Center", description: "Antworten zu Descall: Konto und Sicherheit, Sprach- und Videoanrufe, Server, Descall+, DesCoin, Datenschutz und die Apps.", status: "Systemstatus", releases: "Versionshinweise", request: "Support kontaktieren", requests: "Meine Anfragen", signin: "Beim Hilfe-Center anmelden", search: "Suche", notfound: "Seite nicht gefunden", cat: { account: ["Konto und Sicherheit", "Anmeldung, Passwort, Bestätigung in zwei Schritten und dein Profil."], calls: ["Sprach- und Videoanrufe", "Mikrofon, Ton, Kamera und Bildschirmübertragung."], servers: ["Server und Rollen", "Einladungen, Rollen, Berechtigungen und Moderation."], plus: ["Descall+", "Mitgliedschaft, Zahlungen und Kündigung."], descoin: ["DesCoin und Shop", "DesCoin verdienen, Limits und der Shop."], privacy: ["Datenschutz und KVKK", "Deine Daten, Konto löschen, blockieren und melden."], apps: ["Apps", "Windows, iPhone, Android und Web, Benachrichtigungen und Updates."] } },
  es: { title: "Centro de ayuda de Descall", description: "Respuestas sobre Descall: cuenta y seguridad, llamadas de voz y video, servidores, Descall+, DesCoin, privacidad y las apps.", status: "Estado del sistema", releases: "Notas de versión", request: "Contactar con soporte", requests: "Mis solicitudes", signin: "Inicia sesión en el centro de ayuda", search: "Buscar", notfound: "Página no encontrada", cat: { account: ["Cuenta y seguridad", "Inicio de sesión, contraseña, verificación en dos pasos y tu perfil."], calls: ["Llamadas de voz y video", "Micrófono, sonido, cámara y pantalla compartida."], servers: ["Servidores y roles", "Invitaciones, roles, permisos y moderación."], plus: ["Descall+", "Membresía, pagos y cancelación."], descoin: ["DesCoin y tienda", "Ganar DesCoin, límites y la tienda."], privacy: ["Privacidad y KVKK", "Tus datos, eliminar la cuenta, bloquear y denunciar."], apps: ["Apps", "Windows, iPhone, Android y la web, notificaciones y actualizaciones."] } },
  fr: { title: "Centre d'aide Descall", description: "Des réponses sur Descall : compte et sécurité, appels vocaux et vidéo, serveurs, Descall+, DesCoin, confidentialité et les applis.", status: "État du système", releases: "Notes de version", request: "Contacter le support", requests: "Mes demandes", signin: "Se connecter au centre d'aide", search: "Recherche", notfound: "Page introuvable", cat: { account: ["Compte et sécurité", "Connexion, mot de passe, validation en deux étapes et ton profil."], calls: ["Appels vocaux et vidéo", "Micro, son, caméra et partage d'écran."], servers: ["Serveurs et rôles", "Invitations, rôles, permissions et modération."], plus: ["Descall+", "Abonnement, paiements et résiliation."], descoin: ["DesCoin et boutique", "Gagner des DesCoin, limites et boutique."], privacy: ["Confidentialité et KVKK", "Tes données, supprimer le compte, bloquer et signaler."], apps: ["Applis", "Windows, iPhone, Android et le web, notifications et mises à jour."] } },
  "pt-BR": { title: "Central de ajuda do Descall", description: "Respostas sobre o Descall: conta e segurança, chamadas de voz e vídeo, servidores, Descall+, DesCoin, privacidade e os apps.", status: "Status do sistema", releases: "Notas de versão", request: "Falar com o suporte", requests: "Minhas solicitações", signin: "Entrar na central de ajuda", search: "Pesquisa", notfound: "Página não encontrada", cat: { account: ["Conta e segurança", "Login, senha, verificação em duas etapas e seu perfil."], calls: ["Chamadas de voz e vídeo", "Microfone, som, câmera e compartilhamento de tela."], servers: ["Servidores e cargos", "Convites, cargos, permissões e moderação."], plus: ["Descall+", "Assinatura, pagamentos e cancelamento."], descoin: ["DesCoin e loja", "Ganhar DesCoin, limites e a loja."], privacy: ["Privacidade e KVKK", "Seus dados, excluir a conta, bloquear e denunciar."], apps: ["Apps", "Windows, iPhone, Android e web, notificações e atualizações."] } },
  ru: { title: "Справочный центр Descall", description: "Ответы о Descall: аккаунт и безопасность, голосовые и видеозвонки, серверы, Descall+, DesCoin, конфиденциальность и приложения.", status: "Статус системы", releases: "Что нового", request: "Связаться с поддержкой", requests: "Мои обращения", signin: "Вход в справочный центр", search: "Поиск", notfound: "Страница не найдена", cat: { account: ["Аккаунт и безопасность", "Вход, пароль, двухэтапная проверка и ваш профиль."], calls: ["Голосовые и видеозвонки", "Микрофон, звук, камера и показ экрана."], servers: ["Серверы и роли", "Приглашения, роли, права и модерация."], plus: ["Descall+", "Подписка, оплата и отмена."], descoin: ["DesCoin и магазин", "Как заработать DesCoin, лимиты и магазин."], privacy: ["Конфиденциальность и KVKK", "Ваши данные, удаление аккаунта, блокировка и жалобы."], apps: ["Приложения", "Windows, iPhone, Android и веб, уведомления и обновления."] } },
};

export function isSupportHost(hostname) {
  return SUPPORT_HOSTS.includes(String(hostname || "").toLowerCase());
}

const segmentOf = (loc) => String(loc).toLowerCase();
function localeOfSegment(seg) {
  const s = String(seg || "").toLowerCase();
  return LOCALES.find((l) => l.toLowerCase() === s) || null;
}

/** First live locale named by an Accept-Language header, else English. */
export function localeFromAcceptLanguage(header) {
  const tags = String(header || "")
    .split(",")
    .map((p) => {
      const [tag, ...params] = p.trim().split(";");
      const q = params.find((x) => x.trim().startsWith("q="));
      return { tag: tag.trim().toLowerCase(), q: q ? Number(q.trim().slice(2)) || 0 : 1 };
    })
    .filter((x) => x.tag && x.q > 0)
    .sort((a, b) => b.q - a.q);
  for (const { tag } of tags) {
    const exact = LOCALES.find((l) => l.toLowerCase() === tag);
    if (exact) return exact;
    const base = tag.split("-")[0];
    if (base === "pt") return "pt-BR";
    const byBase = LOCALES.find((l) => l.toLowerCase() === base);
    if (byBase) return byBase;
  }
  return "en";
}

/** { locale, page, param } (same rules as src/support/routes.mjs parsePath). */
export function parseSupportPath(pathname) {
  const parts = String(pathname || "/").split("/").filter(Boolean);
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

export function supportPath(locale, page, param) {
  const seg = `/${segmentOf(locale)}`;
  if (page === "home") return seg;
  if (page === "category") return `${seg}/c/${param}`;
  if (page === "article") return `${seg}/articles/${param}`;
  if (page === "request-detail") return `${seg}/requests/${param}`;
  return `${seg}/${page}`;
}

/** Files the support host serves as they are (everything else is the page shell). */
export function isSupportAsset(pathname) {
  const p = String(pathname || "");
  if (p.startsWith("/assets/") || p.startsWith("/brand/") || p.startsWith("/fonts/")) return true;
  return /^\/(?:support-theme\.js|favicon[\w.-]*|apple-touch-icon[\w.-]*|site\.webmanifest)$/.test(p);
}

export function robotsTxt() {
  return [
    "User-agent: *",
    "Allow: /",
    ...LOCALES.flatMap((l) => ["request", "requests", "signin", "search"].map((p) => `Disallow: /${segmentOf(l)}/${p}`)),
    "",
    `Sitemap: ${SUPPORT_ORIGIN}/sitemap.xml`,
    "",
  ].join("\n");
}

export function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

/** Title / description / indexing for a route (article: from the API answer). */
export function headFor(route, { article = null } = {}) {
  const c = HEAD_COPY[route.locale] || HEAD_COPY.en;
  let title = c.title;
  let description = c.description;
  if (route.page === "category") {
    const [name, desc] = c.cat[route.param] || [];
    title = `${name} | ${c.title}`;
    description = desc || description;
  } else if (route.page === "article" && article) {
    title = `${article.title} | ${c.title}`;
    description = article.summary || description;
  } else if (route.page === "request-detail") {
    title = `${c.requests} | ${c.title}`;
  } else if (c[route.page] && typeof c[route.page] === "string") {
    title = `${c[route.page]} | ${c.title}`;
  }
  const noindex = NOINDEX.has(route.page) || (route.page === "article" && !article);
  return { title, description, noindex };
}

/** The <head> tags the worker puts at <!--support-head--> (the shell's own title and description go). */
export function headHtml(route, { article = null, locales = null } = {}) {
  const h = headFor(route, { article });
  const out = [
    `<title>${escapeHtml(h.title)}</title>`,
    `<meta name="description" content="${escapeHtml(h.description)}" />`,
    `<meta name="robots" content="${h.noindex ? "noindex, follow" : "index, follow"}" />`,
    `<meta property="og:type" content="${route.page === "article" ? "article" : "website"}" />`,
    `<meta property="og:site_name" content="Descall" />`,
    `<meta property="og:title" content="${escapeHtml(h.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(h.description)}" />`,
    `<meta property="og:image" content="https://descall.com/og-image.png" />`,
    `<meta name="twitter:card" content="summary" />`,
  ];
  if (!h.noindex && route.locale) {
    const path = supportPath(route.locale, route.page, route.param);
    out.push(`<link rel="canonical" href="${SUPPORT_ORIGIN}${path}" />`);
    out.push(`<meta property="og:url" content="${SUPPORT_ORIGIN}${path}" />`);
    // An article is listed only in the languages it exists in (the API says which).
    const langs = route.page === "article" && Array.isArray(locales) && locales.length ? LOCALES.filter((l) => locales.includes(l)) : LOCALES;
    for (const l of langs) out.push(`<link rel="alternate" hreflang="${l}" href="${SUPPORT_ORIGIN}${supportPath(l, route.page, route.param)}" />`);
    const xDefault = langs.includes("en") ? "en" : langs[0];
    out.push(`<link rel="alternate" hreflang="x-default" href="${SUPPORT_ORIGIN}${supportPath(xDefault, route.page, route.param)}" />`);
  }
  return out.join("\n    ");
}

/** The article for crawlers and the first paint: its own escaped HTML from the API. */
export function articleSsrHtml(article, route) {
  if (!article) return "";
  const c = HEAD_COPY[route.locale] || HEAD_COPY.en;
  const cat = (c.cat[article.category] || [])[0] || "";
  const body = typeof article.html === "string" ? article.html : "";
  // Like the page: a body that opens with a paragraph is its own lead, so the summary is not repeated.
  return `<main class="sup-ssr"><article lang="${escapeHtml(article.locale || route.locale)}"><p>${escapeHtml(cat)}</p><h1>${escapeHtml(article.title)}</h1>${article.summary && !/^\s*<p[\s>]/.test(body) ? `<p>${escapeHtml(article.summary)}</p>` : ""}${body}</article></main>`;
}

/** Put head + body into support.html. */
export function renderSupportShell(shellHtml, route, { article = null } = {}) {
  let html = String(shellHtml || "");
  html = html.replace(/<html lang="[^"]*"/, `<html lang="${route.locale || "en"}"`);
  html = html.replace(/<title>[\s\S]*?<\/title>\s*/, "").replace(/<meta name="description"[^>]*>\s*/, "");
  html = html.replace("<!--support-head-->", headHtml(route, { article, locales: article?.locales || null }));
  if (article) html = html.replace("<!--support-ssr-->", articleSsrHtml(article, route));
  return html;
}

async function fetchArticle(route, { apiOrigin, cache, waitUntil, clientIp }) {
  const key = new Request(`${SUPPORT_ORIGIN}/__edge/support-article/v1/${segmentOf(route.locale)}/${route.param}`);
  if (cache) {
    const hit = await cache.match(key).catch(() => null);
    if (hit) return hit.json().catch(() => ({ status: 0 }));
  }
  let out = { status: 0, article: null };
  try {
    const res = await fetch(`${apiOrigin}/api/support/articles/${encodeURIComponent(route.param)}?lang=${encodeURIComponent(route.locale)}&view=0`, {
      headers: { accept: "application/json", "accept-language": route.locale, ...(clientIp ? { "x-forwarded-for": clientIp } : {}) },
      signal: AbortSignal.timeout(ARTICLE_TIMEOUT_MS),
    });
    if (res.ok) {
      const body = await res.json();
      out = { status: 200, article: body?.article || null };
    } else if (res.status === 404) out = { status: 404, article: null };
  } catch {
    out = { status: 0, article: null };
  }
  if (cache && out.status) {
    const store = new Response(JSON.stringify(out), { headers: { "content-type": "application/json", "cache-control": `public, max-age=${out.status === 200 ? 300 : 60}` } });
    const p = cache.put(key, store).catch(() => {});
    if (waitUntil) waitUntil(p);
  }
  return out;
}

/**
 * The support host's answer, or null to let the normal asset path serve the file.
 * deps: { readAsset(path), applySecurityHeaders(headers), cache, waitUntil }
 */
export async function handleSupport(request, env, url, deps) {
  const path = url.pathname.length > 1 && url.pathname.endsWith("/") ? url.pathname.slice(0, -1) : url.pathname;
  const sec = (headers) => {
    deps.applySecurityHeaders(headers);
    return headers;
  };
  if (path === "/robots.txt") {
    return new Response(robotsTxt(), { status: 200, headers: sec(new Headers({ "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" })) });
  }
  const apiOrigin = String(env?.API_ORIGIN || "https://des-call.onrender.com").replace(/\/$/, "");
  if (path === "/sitemap.xml") {
    let body = null;
    try {
      const res = await fetch(`${apiOrigin}/api/support/sitemap.xml`, { headers: { accept: "application/xml" }, signal: AbortSignal.timeout(8000) });
      if (res.ok) body = await res.text();
    } catch {
      body = null;
    }
    const ok = typeof body === "string" && body.includes("<urlset");
    return new Response(ok ? body : '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n</urlset>\n', {
      status: 200,
      headers: sec(new Headers({ "content-type": "application/xml; charset=utf-8", "cache-control": ok ? "public, max-age=600" : "public, max-age=60" })),
    });
  }
  if (isSupportAsset(path)) return null;
  if (/\.[a-z0-9]{1,8}$/i.test(path)) return null; // other files: normal asset path (404 when missing)

  // One URL per page: no trailing slash.
  if (url.pathname !== path) {
    return new Response(null, { status: 301, headers: sec(new Headers({ location: `${path}${url.search}`, "cache-control": "public, max-age=3600" })) });
  }
  const route = parseSupportPath(path);
  if (route.page === "root") {
    const loc = localeFromAcceptLanguage(request.headers.get("accept-language"));
    return new Response(null, { status: 302, headers: sec(new Headers({ location: `/${segmentOf(loc)}${url.search}`, vary: "accept-language", "cache-control": "private, max-age=0" })) });
  }
  // Locale segment in another letter case (/PT-BR): the lower-case URL.
  const seg = path.split("/")[1] || "";
  if (route.locale && seg !== segmentOf(route.locale)) {
    return new Response(null, { status: 301, headers: sec(new Headers({ location: `/${segmentOf(route.locale)}${path.slice(seg.length + 1)}${url.search}` })) });
  }

  const shellRes = await deps.readAsset("/support.html");
  if (!shellRes || !shellRes.ok) return null;
  const shell = await shellRes.text();
  let article = null;
  let status = route.page === "notfound" ? 404 : 200;
  if (route.page === "article") {
    const out = await fetchArticle(route, { apiOrigin, cache: deps.cache, waitUntil: deps.waitUntil, clientIp: request.headers.get("cf-connecting-ip") || "" });
    article = out.article;
    if (out.status === 404) status = 404;
  }
  const html = renderSupportShell(shell, route.locale ? route : { ...route, locale: "en" }, { article });
  const headers = sec(new Headers({ "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=0, s-maxage=120, stale-while-revalidate=600" }));
  if (NOINDEX.has(route.page) || status === 404) headers.set("x-robots-tag", "noindex, follow");
  if (NOINDEX.has(route.page)) headers.set("cache-control", "no-cache");
  return new Response(html, { status, headers });
}
