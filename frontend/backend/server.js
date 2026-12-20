"use strict";

/**
 * DESCALL BACKEND - CLEAN VERSION
 * Simple, robust, error-proof
 */

const path = require("path");
const fs = require("fs");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
// Sentry must load before express/routes so it can instrument them (no-op without SENTRY_DSN).
const { setupSentryExpressErrorHandler } = require("./instrument");

// A throw inside an async socket or timer handler must never take the whole server (and every
// voice seat and call with it) down: Node 22 exits on an unhandled rejection by default.
// Log it and keep serving (security scan 17 Nov 2026: group:message with non-string content).
process.on("unhandledRejection", (reason) => {
  console.error("[unhandledRejection]", reason && reason.stack ? reason.stack : reason);
  try { require("@sentry/node").captureException(reason); } catch { /* Sentry optional */ }
});

const express = require("express");
const http = require("http");
const { normalizeLocale: normalizeUiLocale } = require("./lib/locales");
const { Server } = require("socket.io");
const cors = require("cors");

// Routes
const authRoutes = require("./routes/auth");
const adminRoutes = require("./routes/admin");
const mediaRoutes = require("./routes/media");
const groupRoutes = require("./routes/groups");
const reactionRoutes = require("./routes/reactions");
const friendsRoutes = require("./routes/friends");
const activityRoutes = require("./routes/activity");
const serverRoutes = require("./routes/servers");
const webrtcRoutes = require("./routes/webrtc");
const appReleaseRoutes = require("./routes/appRelease");
const errorRoutes = require("./routes/errors");
const callsRoutes = require("./routes/calls");
const webPushRoutes = require("./routes/webPush");
const shopRoutes = require("./routes/shop");
const shop2Routes = require("./routes/shop2");
const adminShop2Routes = require("./routes/adminShop2");
const promoRoutes = require("./routes/promo");
const publicFeatureRoutes = require("./routes/publicFeatures");
const analyticsRoutes = require("./routes/analytics");
const dmPrefsRoutes = require("./routes/dmPrefs");
const reportsRoutes = require("./routes/reports");
const { goneRouter } = require("./routes/gone");
const { sitemapRouter } = require("./routes/sitemap");
const state = require("./runtime/sharedState");
const { sendFeedbackEmail } = require("./lib/feedbackEmail");

// Inline feedback - no external file needed
const { requireAuth } = require("./middleware/auth");
const { requireAdmin } = require("./middleware/requireAdmin");
const { debugRoutesEnabled } = require("./lib/debugGate");
const { claimWaitlistNotify } = require("./lib/waitlistNotify");
const { recordFailure, rejectIfLimited } = require("./lib/rateLimit");
const supabase = require("./db/supabase");

// Socket
const { socketAuthMiddleware } = require("./middleware/socketAuth");
const { registerSocketHandlers } = require("./socket/handlers");
const { cacheUserProfile, broadcastUserProfileUpdate, toPublicUser } = require("./lib/userProfile");
const { registerActivityHandlers } = require("./socket/activityHandlers");
const { registerGameHandlers } = require("./socket/gameHandlers");

const PORT = process.env.PORT || 3000;

const app = express();
const httpServer = http.createServer(app);
// Hybrid server (Render + the owner's PC): node registry, leader lock, shared state.
// Without REDIS_URL this is a single node and nothing here touches the network.
const cluster = require("./lib/cluster");
// p95 latency / error rate for the node metrics (one hrtime per request).
app.use(cluster.metricsMiddleware);
// Yönetici Paneli › Operasyon: count every 429 per limiter (memory only, no ids / IPs).
app.use(require("./lib/opsRateLimits").tap());

const isVercel = Boolean(process.env.VERCEL);
const { isAllowedOrigin, corsOrigin } = require("./lib/corsOrigins");
const { securityHeadersMiddleware } = require("./middleware/securityHeaders");

const io = new Server(httpServer, {
  path: isVercel ? "/api/socket.io" : "/socket.io",
  addTrailingSlash: isVercel ? false : undefined,
  cors: { origin: corsOrigin, methods: ["GET", "POST"], credentials: false },
  transports: ["websocket", "polling"],
  allowUpgrades: true,
  // A dead link (Wi-Fi ↔ cellular switch, NAT rebinding, sleeping radio) is
  // noticed after pingInterval + pingTimeout. 25 s + 20 s left a call without
  // signaling for up to 45 s, so an ICE restart offer could not get through;
  // 12 s + 10 s keeps that under ~22 s at a negligible ping cost.
  pingInterval: 12000,
  pingTimeout: 10000,
  // Largest client frame (server audit SK-5): the 1 MB default let one chat event carry
  // a 1 MB "message" / "emoji". Text is capped far lower in the handlers; 512 KB still
  // leaves room for WebRTC SDP and every other legitimate payload.
  maxHttpBufferSize: 512 * 1024,
  // 2.11.4 (scale S0): compress only big frames (boot lists, roster
  // snapshots). Small chat/typing frames stay raw. Small zlib window and no
  // context takeover keep memory per socket at ~12 KB instead of ~300 KB.
  perMessageDeflate: {
    threshold: 2048,
    serverNoContextTakeover: true,
    clientNoContextTakeover: true,
    serverMaxWindowBits: 10,
    zlibDeflateOptions: { level: 1, memLevel: 4, windowBits: 10 },
  },
});

// Clustered: io.to(room).emit / fetchSockets / disconnectSockets reach every node's
// sockets through the Key Value (pub/sub on dc:sio#). Must be set before any socket joins.
{
  const adapter = cluster.socketAdapter();
  if (adapter) io.adapter(adapter);
}
app.set("io", io);
// Güvenlik Merkezi: live feed pushes to admins with the section, emergency lock expiry timer.
require("./lib/securityCenter").attach(io);
// 2.11.2: private message media. Every outgoing Socket.IO payload / JSON body gets its
// sb://media-private/... refs replaced with short-lived signed URLs.
require("./lib/privateMedia").installPrivateMediaHooks({ io, express });
// Needed so req.protocol / x-forwarded-* / req.ip are correct behind Render +
// Cloudflare: skip our own proxy hops, the first other address is the visitor
// (lib/clientIp.js; `1` returned Render's internal 10.x hop before 3.5.0).
app.set("trust proxy", require("./lib/clientIp").TRUSTED_PROXIES);

const { canonicalHostMiddleware } = require("./middleware/canonicalHost");

// Middleware
const compression = require("compression");
{
  const { isEdgePublicPath } = require("./lib/edgeConfig");
  // X-Descall-Db / Retry-After: the app's read retry stops while the database is down
  // (lib/dbLoad/dbBreaker.js); cross-origin JS only sees response headers listed here.
  const exposedHeaders = ["X-Descall-Db", "Retry-After"];
  const appCors = cors({ origin: corsOrigin, credentials: false, exposedHeaders });
  const publicCors = cors({ origin: "*", credentials: false, methods: ["GET", "HEAD", "OPTIONS"], exposedHeaders });
  // Edge-cacheable public reads answer `*` (CDN caches ignore Vary: Origin).
  app.use((req, res, next) => (isEdgePublicPath(req.path) && (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") ? publicCors : appCors)(req, res, next));
}
app.use(securityHeadersMiddleware);
// DB incident 29 Nov 2026: tell clients while the database breaker is open (no retry storm).
{
  const dbBreaker = require("./lib/dbLoad/dbBreaker");
  app.use(dbBreaker.dbStateHeaders(dbBreaker.breaker));
}
// HTTP→HTTPS, www→apex, Render HTML→descall.com (API paths excluded)
app.use(canonicalHostMiddleware);
app.use(compression({ threshold: 1024 }));

// Descall+ 2.0 payment webhooks need the raw body for signature checks: mounted before express.json().
app.use("/api/plus/webhooks", require("./routes/plusWebhooks"));
app.use(express.json());
app.use(require("./middleware/gzipJson"));

// Vercel rewrites backend traffic onto /api (api/index.js). Restore the
// original path, then strip a synthetic /api prefix for root mounts.
if (isVercel) {
  const STRIP_API_PREFIXES = [
    "/auth",
    "/friends",
    "/health",
    "/groups",
    "/media",
    "/reactions",
    "/servers",
    "/calls",
    "/dm",
    "/reports",
    "/voice-recordings",
  ];
  app.use((req, _res, next) => {
    const headers = req.headers || {};
    const forwarded = headers["x-forwarded-uri"] || headers["x-invoke-path"] || "";
    let raw = req.url || "";
    const onlyApi = raw === "/api" || raw === "/api/" || raw.startsWith("/api?");
    if (onlyApi && typeof forwarded === "string" && forwarded.startsWith("/")) {
      raw = forwarded;
    }
    const q = raw.indexOf("?");
    const pathname = q >= 0 ? raw.slice(0, q) : raw;
    const search = q >= 0 ? raw.slice(q) : "";
    req.url = pathname + search;
    for (const prefix of STRIP_API_PREFIXES) {
      const withApi = "/api" + prefix;
      if (pathname === withApi || pathname.startsWith(withApi + "/")) {
        req.url = (pathname.slice(4) + search) || ("/" + search);
        break;
      }
    }
    next();
  });
}

app.use("/api/web-push", webPushRoutes);
app.use("/api/shop", shopRoutes);
app.use("/api/promo", promoRoutes);
// Descall+ / Ultra gaming data (game status card, long game history); entitlement checked per route.
app.use("/api/premium/gaming", require("./routes/premiumGaming"));
app.use("/api/premium", require("./routes/premium"));
// Descall+ 2.0 (owner pick 5B): hub, boosts, gifts, tickets, checkout. Selling stays off until the
// admin turns it on per platform (lib/plus/config.js).
app.use("/api/plus", require("./routes/plus"));
require("./lib/plus").init({ getIo: () => app.get("io") });
app.use("/api/dimaai", goneRouter("This feature has been removed."));
// 2.13.0: the game tab, its Riot account link and lobbies were removed. Installed
// older apps get a clean 410 instead of an HTML 404.
app.use(["/api/lfg", "/api/riot", "/api/valorant", "/lfg", "/riot", "/valorant"], goneRouter("This feature has been removed."));

// Debug - log all requests (skip noise in production)
if (process.env.NODE_ENV !== "production") {
  app.use((req, res, next) => {
    console.log(`[REQ] ${req.method} ${req.path}`);
    next();
  });
}

// Off unless ENABLE_DEBUG_ROUTES=true. NODE_ENV alone must not expose table peeks.
// Admin JWT required even then.
if (debugRoutesEnabled()) app.get("/debug/tables", requireAuth, requireAdmin, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from("information_schema.tables")
      .select("table_name")
      .eq("table_schema", "public");
    if (error) {
      // fallback: try raw SQL via rpc
      const { data: d2, error: e2 } = await supabase.rpc("list_tables");
      return res.json({ rpcResult: d2, rpcError: e2?.message, originalError: error?.message });
    }
    return res.json({ tables: data });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

// TEMP DEBUG: show first 5 rows of any table
if (debugRoutesEnabled()) app.get("/debug/peek/:tableName", requireAuth, requireAdmin, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from(req.params.tableName)
      .select("*")
      .limit(5);
    return res.json({ data, error: error?.message });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

// API status (not served at / — root serves the React app)
app.get("/api/status", (_req, res) => {
  res.json({
    status: "ok",
    message: "Descall API",
    timestamp: new Date().toISOString(),
    version: "3.0.0"
  });
});

app.use("/api/features", publicFeatureRoutes);
// Cloudflare Turnstile: public site key + the in-app bridge page (lib/turnstile.js).
app.use("/api/turnstile", require("./routes/turnstile"));
// Performans: real-user samples (sendBeacon, text/plain, rate limited; routes/perfBeacon.js).
app.use("/api/perf", require("./routes/perfBeacon"));
app.use("/api/maintenance", require("./routes/maintenanceStatus"));
// Help center (support.descall.com): articles, status, sign-in handoff, support requests.
app.use("/api/support", require("./routes/support"));
app.use("/maintenance", require("./routes/maintenanceStatus"));
// Hybrid server (Render + PC node): /api/node/assign, /health, /register, /drain-done.
// Single-node mode (no REDIS_URL) answers this node, so nothing changes without the env.
require("./routes/node").attachNodeRouting({ app, io });
// 2.11.7 (scale S3): public ES256 keys for the Cloudflare edge. Empty until
// JWT_ES256_PRIVATE_KEY is set. Public by design; shared cache 1 h.
app.get("/api/jwks.json", (_req, res) => {
  require("./lib/edgeConfig").publicCache(res, { maxAge: 300, sMaxAge: 3600 });
  res.json(require("./config/jwt").publicJwks());
});

// Health check
function sendHealth(_req, res) {
  // Sistem › Güvenli yeniden başlat: "draining" while sockets are being moved off.
  const draining = require("./lib/systemRestart").isDraining();
  res.json({
    status: draining ? "draining" : "healthy",
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
}
app.get("/health", sendHealth);
app.get("/api/health", sendHealth);

// Public marketing waitlist + consent beacons (no auth).
// Opt-ins persist when marketing_subscribers exists; a missing table still returns { ok: true }.
const marketingOptIn = require("./lib/marketingOptIn");
app.post("/api/marketing/waitlist", async (req, res) => {
  try {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    if (rejectIfLimited(res, [recordFailure(`waitlist:${ip}`, { windowMs: 60 * 60 * 1000, max: 8 })])) {
      return;
    }
    const email = String(req.body?.email || "")
      .trim()
      .toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: "Invalid email" });
    }
    const source = String(req.body?.source || "unknown").slice(0, 64);
    const pathName = String(req.body?.path || "").slice(0, 128);
    const locale = String(req.body?.locale || "en").slice(0, 16);
    await marketingOptIn.subscribe({
      email,
      source,
      path: pathName,
      locale,
      consentText: "Get occasional release notes — no spam, unsubscribe anytime.",
    });
    if (claimWaitlistNotify(email)) {
      try {
        const { sendEmail } = require("./lib/mailer");
        await sendEmail({
          to: process.env.WAITLIST_NOTIFY_TO || "contact@descall.com",
          subject: `Descall waitlist: ${email}`,
          text: `New waitlist signup\nEmail: ${email}\nSource: ${source}\nPath: ${pathName}\n`,
        }).catch(() => {});
      } catch {
        /* mailer optional */
      }
    }
    return res.json({ ok: true });
  } catch (e) {
    if (e?.status === 400) return res.status(400).json({ error: "Invalid email" });
    console.error("[marketing] waitlist failed:", e?.message || e);
    return res.status(500).json({ error: "Could not save that request." });
  }
});

app.post("/api/marketing/contact", async (req, res) => {
  try {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    if (rejectIfLimited(res, [recordFailure(`contact:${ip}`, { windowMs: 60 * 60 * 1000, max: 6 })])) {
      return;
    }
    const email = String(req.body?.email || "")
      .trim()
      .toLowerCase();
    const name = String(req.body?.name || "").trim().slice(0, 80);
    const message = String(req.body?.message || "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return res.status(400).json({ error: "Invalid email" });
    }
    if (message.length < 5 || message.length > 2000) {
      return res.status(400).json({ error: "Message must be 5–2000 characters" });
    }
    const { sendEmail } = require("./lib/mailer");
    const result = await sendEmail({
      to: process.env.WAITLIST_NOTIFY_TO || process.env.REPORT_ALERT_EMAIL || "contact@descall.com",
      replyTo: email,
      subject: `Descall contact: ${name || email}`.slice(0, 120),
      text: `Contact form\nName: ${name || "(none)"}\nEmail: ${email}\n\n${message}\n`,
    });
    return res.json({ ok: true, delivered: !result?.skipped });
  } catch (e) {
    console.error("[marketing] contact failed:", e?.message || e);
    return res.status(500).json({ error: "Could not send that message." });
  }
});

app.get("/api/marketing/confirm", async (req, res) => {
  const result = await marketingOptIn.confirmByToken(req.query?.token);
  const copy = marketingOptIn.copyFor(result.locale);
  const body = result.ok ? copy.pageConfirm : copy.pageGone;
  res.status(result.ok ? 200 : 404).type("html").send(marketingOptIn.pageHtml("Descall", body, copy.lang));
});

app.get("/api/marketing/unsubscribe", async (req, res) => {
  const result = await marketingOptIn.unsubscribeByToken(req.query?.token);
  const copy = marketingOptIn.copyFor(result.locale);
  const body = result.ok ? copy.pageUnsub : copy.pageGone;
  res.status(result.ok ? 200 : 404).type("html").send(marketingOptIn.pageHtml("Descall", body, copy.lang));
});

function consentPayload(req) {
  const body = req.body;
  if (body && typeof body === "object" && !Buffer.isBuffer(body)) return body;
  if (typeof body === "string" && body.trim()) {
    try {
      const parsed = JSON.parse(body);
      if (parsed && typeof parsed === "object") return parsed;
    } catch {
      /* ignore */
    }
  }
  return {};
}

// text/plain beacons skip the JSON parser. Parse them here, and always echo
// ACAO for the public site so the browser can record the event.
const consentText = express.text({ type: ["text/plain", "text/plain;charset=UTF-8"], limit: "4kb" });
app.options("/api/marketing/consent-event", (req, res) => {
  const origin = req.get("origin");
  if (origin && isAllowedOrigin(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "content-type");
  }
  return res.status(204).end();
});
app.post("/api/marketing/consent-event", (req, res, next) => {
  const type = String(req.headers["content-type"] || "");
  if (type.includes("text/plain")) return consentText(req, res, next);
  return next();
}, (req, res) => {
  try {
    const origin = req.get("origin");
    if (origin && isAllowedOrigin(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
    }
    const payload = consentPayload(req);
    const choice = String(payload.choice || "").slice(0, 32);
    const pathName = String(payload.path || "").slice(0, 128);
    if (choice) {
      console.log("[marketing] consent", choice, pathName);
    }
    return res.status(204).end();
  } catch {
    return res.status(204).end();
  }
});

// SEO: robots + advanced sitemap (index, pages, invites, announcements, HTML)
// The DimaAI landing page and app view were removed in 2.9.141: send old links home.
app.get(["/dimaai", "/dimaai/*"], (_req, res) => res.redirect(301, "/"));
app.get(["/tr/dimaai", "/tr/dimaai/*"], (_req, res) => res.redirect(301, "/tr"));
app.get(["/play", "/play/*", "/discord-alternative-for-lfg", "/blog/best-discord-alternative-for-lfg"], (_req, res) => res.redirect(301, "/"));
// Own-brand Turkish URL (Nov 2026): same 301 as public/_redirects, public/_worker.js and vercel.json.
app.get("/tr/turk-discord", (_req, res) => res.redirect(301, "/tr/turk-sohbet-uygulamasi"));
// Merged marketing pages (SEO audit, Nov 2026): same 301s as public/_redirects,
// public/_worker.js and vercel.json. Source of truth: src/site/seo/mergedPages.js.
const MERGED_PAGE_REDIRECTS = {
  "/blog/discord-vs-descall": "/compare/discord",
  "/blog/apps-like-discord": "/apps-like-discord",
  "/blog/voice-chat-alternative-to-discord": "/discord-alternative-for-voice-chat",
  "/blog/discord-alternative-for-communities-guide": "/discord-alternative-for-communities",
  "/blog/migrate-from-discord-to-descall": "/discord-replacement",
  "/tr/blog/discord-vs-descall": "/tr/compare/discord",
  "/tr/blog/apps-like-discord": "/tr/discord-yerine-ne-kullanilir",
  "/tr/blog/voice-chat-alternative-to-discord": "/tr/sesli-sohbet-uygulamasi",
  "/tr/blog/discord-alternative-for-communities-guide": "/tr/discord-alternatifi",
  "/tr/blog/migrate-from-discord-to-descall": "/tr/discord-alternatifi",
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
app.get(Object.keys(MERGED_PAGE_REDIRECTS), (req, res) => res.redirect(301, MERGED_PAGE_REDIRECTS[req.path.replace(/\/+$/, "")] || "/"));
app.use(sitemapRouter);

// Frontend build info, needed early — see the SPA-vs-API disambiguation
// middleware immediately below, which must run *before* /groups, /friends,
// /calls, and /servers are mounted (some of those routers have a real GET "/" handler
// of their own, which would otherwise intercept a browser page navigation
// before it ever reached the later catch-all).
const distPath = path.join(__dirname, "..", "dist");
const indexPath = path.join(distPath, "index.html");
const hasFrontend = fs.existsSync(indexPath);

// /groups, /friends, /calls, and /servers are mounted below as bare Express routers
// for the API (e.g. GET /groups/my) *and* are real client-side SPA routes
// (see src/lib/appRoutes.js) — a browser navigating straight to
// https://descall.com/groups (typed URL, refresh, bookmark, shared link)
// needs the app's index.html, not whatever (or nothing) that path's API
// router does with a bare GET. Serve the SPA for those before the ambiguous
// routers get a chance to intercept — real browser navigations are
// distinguished from the app's own fetch()/XHR calls via Fetch Metadata's
// Sec-Fetch-Mode: navigate and/or an Accept header that actually lists
// text/html (fetch()'s default Accept is "*/*", never text/html, unless a
// caller sets it explicitly).
// 3.0.1: iOS universal links. express.static skips dot-folders, so serve the
// apple-app-site-association JSON explicitly (200, application/json, no redirect).
// Production descall.com is Cloudflare Pages (public/_worker.js does the same).
const AASA_FILES = [
  path.join(distPath, ".well-known", "apple-app-site-association"),
  path.join(__dirname, "..", "public", ".well-known", "apple-app-site-association"),
];
app.get(["/.well-known/apple-app-site-association", "/apple-app-site-association"], (req, res, next) => {
  const file = AASA_FILES.find((candidate) => fs.existsSync(candidate));
  if (!file) return next();
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "public, max-age=3600");
  return res.sendFile(file, { dotfiles: "allow" }, (err) => {
    if (err) next();
  });
});

// Letter case (SEO round 2): /Features -> /features when that page is in the build,
// same rule as public/_worker.js. On Render the marketing host hop (canonicalHost)
// runs first and the Pages worker folds the case; this covers self-hosted deployments.
app.use(require("./lib/letterCaseRedirect").letterCaseRedirect(distPath));

const { shouldServeSpaShell } = require("./lib/spaNavigation");
// Same SPA-vs-API disambiguation on Vercel and elsewhere. vercel.json also
// rewrites document navigations to /index.html, but the function can still
// see these paths (rewrite miss, local, Render). Missing dist must not 500.
app.get("*", (req, res, next) => {
  if (!shouldServeSpaShell(req)) return next();
  if (!hasFrontend) return next();
  res.setHeader("Cache-Control", "no-cache");
  return res.sendFile(indexPath, (err) => {
    if (err) return next();
  });
});

// Admin Token MCP endpoint (Streamable HTTP, lib/adminTokens/mcp.js). Admin tokens only;
// JSON body errors on /mcp answer as JSON-RPC parse errors.
{
  const mcpRoutes = require("./routes/mcp");
  app.use("/mcp", mcpRoutes);
  app.use("/mcp", mcpRoutes.parseErrorHandler);
}

// Passkeys (WebAuthn, routes/passkeys.js): before the auth router so /auth/passkeys/* lands here.
app.use(["/api/auth/passkeys", "/auth/passkeys"], require("./routes/passkeys"));
// Register main routes (both with and without /api prefix)
app.use("/auth", authRoutes);
// DesCoin anti-bot (Faz 0, monitor only). Before adminRoutes: moderators may read it.
const adminAntibotRoutes = require("./routes/adminAntibot");
app.use("/admin/antibot", adminAntibotRoutes);
// Market 2.0 admin (own auth + 2FA); before adminRoutes so non-system admins are not blocked there.
app.use("/admin/shop2", adminShop2Routes);
app.use("/admin", adminRoutes);
app.use("/media", mediaRoutes);
app.use("/groups", groupRoutes);
app.use("/reactions", reactionRoutes);
app.use("/friends", friendsRoutes);
app.use("/servers", serverRoutes);
app.use("/calls", callsRoutes);

// /api/* aliases — frontend calls mix /api/... and /... so support both
app.use("/api/auth", authRoutes);
require("./lib/accountDeletion").startDeletionSweeper();
app.use("/api/admin/antibot", adminAntibotRoutes);
app.use("/api/admin/shop2", adminShop2Routes);
app.use("/api/shop2", shop2Routes);
app.use("/api/admin", adminRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/media", mediaRoutes);
app.use("/api/groups", groupRoutes);
app.use("/api/reactions", reactionRoutes);
app.use("/api/friends", friendsRoutes);
// One call for every friend's live activity (was one request per friend).
app.use("/api/activity", require("./routes/activityPresenceBatch"));
app.use("/api/activity", activityRoutes);
app.use("/api/servers", serverRoutes);
// "Başla panosu" (growth phase 2A): new accounts' first five days, lib/onboarding.
app.use("/api/onboarding", require("./routes/onboarding"));
// Public server directory (item 8): read-only cards, no auth; owner settings signed in.
app.use("/api/directory", require("./routes/directory"));
// Public server page "Vitrin" (descall.com/s/<slug>) + 1200x630 invite preview images.
app.use("/api/public-pages", require("./routes/publicPages"));
app.use("/api/webrtc", webrtcRoutes);
app.use("/api/errors", errorRoutes);
app.use("/api/app", appReleaseRoutes);
// Electron -> Tauri migration: signed plan + readiness/outcome reports (OFF by default).
app.use("/api/desktop/migration", require("./routes/desktopMigration"));
// Tauri updater feed: desktop-latest/latest.json with a cache; 204 = up to date, 503 = try GitHub.
app.use("/api/desktop/tauri", require("./routes/desktopTauriUpdates"));
// Descall Dev (the canary app, docs/desktop/dev-channel.md): same feed on desktop-dev-latest.
app.use("/api/desktop/tauri-dev", require("./routes/desktopTauriUpdates").dev);
// DescallSetup manifest + signature: desktop-latest bytes as one cached pair (was a 404).
app.use("/api/desktop/setup", require("./routes/desktopSetupManifest"));
app.use("/api/calls", callsRoutes);
app.use("/api/web-push", webPushRoutes);
app.use("/api/dm", dmPrefsRoutes);
app.use("/api/me", require("./routes/meAppearance"));
// KVKK veri dışa aktarma (3.6.0)
app.use("/api/me", require("./routes/dataExport"));
// Settings v4 "Profil": links, field visibility, status timer, weekly views (routes/profileExtras.js).
app.use("/api/me/profile", require("./routes/profileExtras"));
if (process.env.NODE_ENV !== "test") require("./lib/statusExpiry").start({ getIo: () => app.get("io") });
// Ses kalitesi: call telemetry counters, one upsert per minute per node (lib/callQuality).
if (process.env.NODE_ENV !== "test") require("./lib/callQuality").store().start();
if (process.env.NODE_ENV !== "test") require("./lib/onboarding/firstWeekNotify").startReminderSweeper({ getIo: () => app.get("io") });
// Server events: reminders 15 min before / at start, live / ended transitions (lib/serverEvents/notify.js).
if (process.env.NODE_ENV !== "test") require("./lib/serverEvents/notify").startReminderSweeper({ getIo: () => app.get("io") });
// Kayıt İstatistikleri: ~400 day retention for user_active_days / signup_attempts.
require("./lib/signupStats").startRetention();
// 3.7.32: expired / used-up server invites are pruned on a schedule (soft expire).
require("./lib/serverInviteCleanup").startInviteCleanup(supabase);
// Message translations older than 30 days (leader, every 6 h; idle while the table is missing).
require("./lib/messageTranslate").startSweeper();
app.use("/api/special-badges", require("./routes/specialBadges"));
// 3.0.0 (A4): iOS notification quick reply / reactions / read (scoped notify token).
app.use("/api/messages", require("./routes/notifyActions"));
// 3.7.17: Apple Watch (through the paired iPhone's session), routes/watch.js.
app.use("/api/watch", require("./routes/watch"));
// 4.3: "Paylaş > Descall" share sheet (iOS extension, Android / web share target), routes/share.js.
// Before /api/native so that router's limiter and 404 never see these paths.
app.use("/api/native/share", require("./routes/share"));
// 4.2: Siri / Shortcuts / widgets / Android shortcuts glance data, routes/native.js.
app.use("/api/native", require("./routes/native"));
app.use("/dm", dmPrefsRoutes);
app.use("/api/reports", reportsRoutes);
app.use("/api/search", require("./routes/search"));
// Message translation (draft A "Yerinde çeviri"): ids in, the server reads + translates (lib/messageTranslate).
app.use("/api/translate", require("./routes/translate"));
// Messaging phase 4: link previews, fetched here with SSRF protection (lib/linkPreview.js).
app.use("/api/link-preview", require("./routes/linkPreview"));
// Messaging phase 4: "Görüldü" read receipts (privacy switch + group read state).
app.use("/api/read-receipts", require("./routes/readReceipts"));
app.use("/api/privacy", require("./routes/privacy"));
// Messaging phase 4: per-conversation notification options.
app.use("/api/notify-prefs", require("./routes/notifyPrefs"));
// "Okunmadı olarak işaretle" (draft A): the reader's own unread marks, never anyone's read state.
app.use("/api/unread-marks", require("./routes/unreadMarks"));
// Messaging phase 4: scheduled sending; the sender runs here so schedules fire while the author is offline.
app.use("/api/scheduled-messages", require("./routes/scheduledMessages"));
if (process.env.NODE_ENV !== "test") require("./lib/scheduledMessages").scheduledMessages().start({ getIo: () => app.get("io") });
// Admin agent: resumes approved plans after a restart, starts scheduled plans and runs scheduled tasks.
if (process.env.NODE_ENV !== "test") require("./lib/adminAgent/scheduler").start({ getIo: () => app.get("io") });
if (process.env.NODE_ENV !== "test") require("./lib/shop2/scheduler").start({ getIo: () => app.get("io") });
// Messaging phase 5: "Mesaj önizlemesi" for server-sent pushes (users.push_preview).
app.use("/api/push-preview", require("./routes/pushPreview"));
// Re-engagement (item 4): switches + one-click unsubscribe; lifecycle emails on a schedule.
// Everything is off until REENGAGE_ENABLED=1 (or REENGAGE_DRY_RUN=1 to only log).
app.use("/api/reengage", require("./routes/reengage"));
// Davet Merkezi (growth phase 4): invite dashboard, landing /r/<user>, rewards that unlock
// after the invitee's first message + next-day return (lib/referrals), and its sweeper.
app.use("/api/invites", require("./routes/invites"));
require("./lib/referrals/engine").startSweeper(io);
// Growth 3B "Önce insanlar": notification center, shared streaks + tasks, friend win-back.
app.use("/api/notify-center", require("./routes/notifyCenter"));
app.use("/api/streaks", require("./routes/streaks"));
// DM serisi + dürt (Dec 2026): automatic friend-DM streaks, milestones, restores.
app.use("/api/dm-streaks", require("./routes/dmStreaks"));
// Doğum günü (lib/birthdays, draft B "Kutlama kartı"): feed, settings, in-DM card.
app.use("/api/birthdays", require("./routes/birthdays"));
app.use("/api/daily-wheel", require("./routes/dailyWheel"));
app.use("/api/friend-anniversary", require("./routes/friendAnniversary"));
// 3D Ses (desktop spatial voice, Dec 2026): the account's saved voice layout (lib/voiceSpatial).
app.use("/api/voice-spatial", require("./routes/voiceSpatial"));
if (process.env.NODE_ENV !== "test") require("./lib/dmStreaks/notify").startSweeper();
if (process.env.NODE_ENV !== "test") require("./lib/birthdays/notify").start();
if (process.env.NODE_ENV !== "test") require("./lib/dailyWheel/sweep").start();
if (process.env.NODE_ENV !== "test") require("./lib/friendAnniversary/notify").startSweeper();
// In-app stories (draft B, Dec 2026): friends-only 24 hour stories, views, replies as DMs; the
// sweeper (opsJobs storiesSweep, leader only) removes expired media + rows (lib/stories).
app.use("/api/stories", require("./routes/stories"));
// Yakın arkadaşlar listesi (draft A "Instagram gibi", Dec 2026): the owner's private list; a
// story with audience "close" is visible only to friends on it (lib/closeFriends, lib/stories).
app.use("/api/close-friends", require("./routes/closeFriends"));
// Sohbet içi mini oyunlar (draft A "Sohbet kartı", Dec 2026): XOX, Dört Bağla, Kelime zinciri,
// Bilgi yarışması as live cards in DMs, groups and server channels; points only (lib/chatGames).
// The timer sweeper (opsJobs chatGamesSweep, leader only) sleeps until the next deadline.
app.use("/api/chat-games", require("./routes/chatGames"));
require("./lib/chatGames/sweeper").start({ getIo: () => require("./lib/reengage/io").getIo() });
require("./lib/stories/sweep").start();
// Story reminders (voice invite start, countdown Hatırlat; opsJobs storyReminders, leader only).
require("./lib/stories/reminders").start();
// Descall Yılın (Dec 2026, draft A "Gece Işıkları"): yearly recap; batch + notices are leader-only
// opsJobs (yearRecapBatch, yearRecapNotify), asleep outside 15 Dec - 31 Jan (lib/yearRecap).
app.use("/api/year", require("./routes/yearRecap"));
require("./lib/yearRecap/batch").start();
require("./lib/yearRecap/notify").start();
// Automatic special badges (lib/autoBadges): every rule is off until an admin turns it on;
// the sweeper does nothing under NODE_ENV=test and skips while the DB breaker is open.
require("./lib/autoBadges").start(io);
app.use("/api/winback", require("./routes/winback"));
require("./lib/reengage/io").setIo(app.get("io"));
if (process.env.NODE_ENV !== "test") require("./lib/reengage").reengage().start();
app.use("/reports", reportsRoutes);
// Call recording was removed: uploads from old clients are refused and never stored.
const voiceRecordingsGone = goneRouter("Call recording has been removed. Calls are not recorded.");
app.use("/api/voice-recordings", voiceRecordingsGone);
app.use("/voice-recordings", voiceRecordingsGone);

// ============================================================================
// INLINE FEEDBACK ENDPOINTS - Direct in server.js (most reliable)
// ============================================================================

// Submit feedback - POST /api/feedback/submit (3.7.14: routes/myFeedback.js, rate limited,
// kind / area / frequency / likes / rating / screenshots, live feedback:new to admins).
app.post("/api/feedback/submit", requireAuth, require("./routes/myFeedback").submitHandler({ sendFeedbackEmail }));
// The sender's own feedback, the team's answers and their replies (3.7.14).
app.use("/api/me/feedback", require("./routes/myFeedback"));

// 500 responses never echo database / exception messages to the client.
function sendServerError(req, res, err) {
  console.error(`[api] ${req.method} ${req.path} failed:`, err?.message || err);
  return res.status(500).json({ success: false, error: "Internal server error" });
}

// List / view / reply / delete - admin only (routes/legacyFeedbackAdmin.js)
app.use("/api/feedback", require("./routes/legacyFeedbackAdmin"));

// ========== PROFILE SETTINGS ENDPOINTS ==========

// Update profile - PUT /api/user/profile
app.put("/api/user/profile", requireAuth, async (req, res) => {
  try {
    // Types, lengths and image hosts are checked (lib/profileInput.js, security scan 17 Nov 2026).
    const { data: current, error: currentError } = await supabase
      .from("users")
      .select("*")
      .eq("id", req.user.id)
      .maybeSingle();
    if (currentError) return sendServerError(req, res, currentError);
    const { buildProfilePatch } = require("./lib/profileInput");
    const built = buildProfilePatch(req.body, current || {}, {
      isAdmin: Boolean(current?.is_admin) || current?.username === "admin",
      filterCheck: (text) => {
        try {
          return require("./lib/contentFilter").check(text);
        } catch {
          return null;
        }
      },
    });
    if (!built.ok) return res.status(built.status).json({ success: false, ...built.body });
    const updateData = built.patch;
    // Descall+ 2.0: switching to an animated (.gif) avatar or banner URL follows the same gate as the upload.
    for (const [col, kind] of [["avatar_url", "avatar"], ["banner_url", "banner"]]) {
      if (updateData[col] && updateData[col] !== current?.[col]) {
        const animatedGate = require("./lib/plus/animatedProfile");
        const verdict = await animatedGate.check(req, { url: updateData[col], kind });
        if (!verdict.allowed) return res.status(403).json({ success: false, ...animatedGate.refusal(kind) });
      }
    }
    if (!Object.keys(updateData).length) {
      const { data: same } = await supabase.from("users").select().eq("id", req.user.id).single();
      return res.json({ success: true, user: toPublicUser(cacheUserProfile(same || { id: req.user.id }), { relation: "self" }) });
    }

    const { data, error } = await supabase
      .from("users")
      .update(updateData)
      .eq("id", req.user.id)
      .select()
      .single();
    
    if (error) return sendServerError(req, res, error);

    cacheUserProfile(data);
    // Settings v4: an emptied custom status drops its timer (lib/profilePrivacy.js).
    if (updateData.custom_status === "") await require("./lib/profilePrivacy").clearExpiry(req.user.id).catch(() => {});
    const io = req.app.get("io");
    if (io) await broadcastUserProfileUpdate(io, req.user.id);

    return res.json({ success: true, user: toPublicUser(cacheUserProfile(data), { relation: "self" }) });
  } catch (err) {
    return sendServerError(req, res, err);
  }
});

// Update notification settings - PUT /api/user/notifications
app.put("/api/user/notifications", requireAuth, async (req, res) => {
  try {
    const { buildSettingsPatch, NOTIFICATION_SETTINGS } = require("./lib/profileInput");
    const built = buildSettingsPatch(req.body, NOTIFICATION_SETTINGS);
    if (!built.ok) return res.status(built.status).json({ success: false, ...built.body });
    const updateData = built.patch;
    if (!Object.keys(updateData).length) return res.json({ success: true });
    
    const { data, error } = await supabase
      .from("users")
      .update(updateData)
      .eq("id", req.user.id)
      .select()
      .single();
    
    if (error) return res.status(500).json({ success: false, error: "Could not save notification settings." });

    return res.json({ success: true, user: toPublicUser(data, { relation: "self" }) });
  } catch (err) {
    console.error("[user] notifications update failed:", err?.message || err);
    return res.status(500).json({ success: false, error: "Could not save notification settings." });
  }
});

// Update privacy settings - PUT /api/user/privacy
app.put("/api/user/privacy", requireAuth, async (req, res) => {
  try {
    const { buildSettingsPatch, PRIVACY_SETTINGS } = require("./lib/profileInput");
    const built = buildSettingsPatch(req.body, PRIVACY_SETTINGS);
    if (!built.ok) return res.status(built.status).json({ success: false, ...built.body });
    const updateData = built.patch;
    if (!Object.keys(updateData).length) return res.json({ success: true });
    
    const { data, error } = await supabase
      .from("users")
      .update(updateData)
      .eq("id", req.user.id)
      .select()
      .single();
    
    if (error) return res.status(500).json({ success: false, error: "Could not save privacy settings." });

    return res.json({ success: true, user: toPublicUser(data, { relation: "self" }) });
  } catch (err) {
    console.error("[user] privacy update failed:", err?.message || err);
    return res.status(500).json({ success: false, error: "Could not save privacy settings." });
  }
});

// Update regional settings - PUT /api/user/regional
app.put("/api/user/regional", requireAuth, async (req, res) => {
  try {
    const { language, timezone } = req.body;
    
    const updateData = {};
    // Only registered UI locales are stored (src/i18n/locales.json); anything else is ignored.
    if (language !== undefined) {
      const normalized = normalizeUiLocale(language);
      if (normalized) updateData.language = normalized;
    }
    if (timezone !== undefined) {
      const tz = require("./lib/profileInput").timezoneField("timezone", timezone);
      if (!tz.ok) return res.status(tz.status).json({ success: false, ...tz.body });
      updateData.timezone = tz.value;
    }
    if (!Object.keys(updateData).length) return res.json({ success: true });
    
    const { data, error } = await supabase
      .from("users")
      .update(updateData)
      .eq("id", req.user.id)
      .select()
      .single();
    
    if (error) return res.status(500).json({ success: false, error: "Could not save regional settings." });

    return res.json({ success: true, user: toPublicUser(data, { relation: "self" }) });
  } catch (err) {
    console.error("[user] regional update failed:", err?.message || err);
    return res.status(500).json({ success: false, error: "Could not save regional settings." });
  }
});

// ========== ANNOUNCEMENTS ==========
// Duyurular (remake Nov 2026): public list for everyone-audience rows, the per-person
// feed filtered on the server, seen / read / click marks (routes/announcements.js).
// Admin routes live in routes/adminAnnouncements.js (mounted in routes/admin.js).
// The scheduler publishes scheduled rows and ends expired ones.
app.use(require("./routes/announcements"));
require("./lib/announcements/service").start(io);
// Performans: hourly / daily p75 rollups, release regression alerts, retention (leader only).
require("./lib/perfJobs").start(io);
// Yönetici bildirimleri (lib/adminNotify): socket for admin:notify + optional sources of other modules.
require("./lib/adminNotify").start(io);
// Sağlık bildirimleri: owner push every 3 hours + instant alert when the DB / API / site / storage is down.
require("./lib/healthWatch").start();
// İlgi alanı sunucuları: creates the official interest servers that do not exist yet (leader, once).
require("./lib/interestServers/autoSeed").start();
// Medya güvenliği: background re-scan of uploads whose check did not finish in time (lib/mediaSafety).
require("./lib/mediaSafety").start(io);

// Admin role changes and the user list live in routes/admin.js (owner-only make/remove-admin,
// section permissions); the old duplicates here were shadowed by that router and are gone.

console.log("[SERVER] Routes registered:");
console.log("  - /auth");
console.log("  - /admin");
console.log("  - /media");
console.log("  - /groups");
console.log("  - /api/feedback");
console.log("  - /api/announcements");
console.log("  - /api/admin/announcements");
console.log("  - /api/user/profile");
console.log("  - /api/user/notifications");
console.log("  - /api/user/privacy");
console.log("  - /api/user/regional");
console.log("  - /api/status");
console.log("  - /health");
console.log("  - /robots.txt");
console.log("  - /sitemap.xml (+ pages/html; invites/announcements excluded from index)");

// Static files
app.use("/media/files", express.static(path.join(__dirname, "uploads")));

// Discord-style invite deep links → root query.
// Vite builds with base "./", so serving the SPA under /invite/:code breaks
// relative asset URLs (./assets/...) and leaves the boot splash stuck.
app.get(["/invite/:code", "/i/:code"], (req, res) => {
  const code = String(req.params.code || "").trim();
  if (!code) return res.redirect(302, "/");
  return res.redirect(302, `/?invite=${encodeURIComponent(code)}`);
});

// Serve React frontend (Vite build output: frontend/dist).
// distPath / indexPath / hasFrontend, and the early SPA-vs-API
// disambiguation for /groups, /friends, /calls, /servers, are set up above, before
// those routers are mounted.
const API_PREFIXES = [
  "/api", "/auth", "/admin", "/media", "/groups", "/mcp",
  "/friends", "/servers", "/reactions", "/health", "/debug", "/calls",
  "/sitemap.xml", "/sitemap-pages.xml", "/sitemap-invites.xml",
  "/sitemap-announcements.xml", "/sitemap.html", "/sitemap.xsl", "/robots.txt",
];

if (hasFrontend && !isVercel) {
  console.log("[STATIC] Serving frontend from:", distPath);
  app.use(express.static(distPath, {
    setHeaders(res, filePath) {
      const hashed = `${path.sep}assets${path.sep}`;
      if (filePath.includes(hashed)) {
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        return;
      }
      if (filePath.endsWith(`${path.sep}index.html`) || filePath.endsWith(".html")) {
        res.setHeader("Cache-Control", "no-cache");
      }
    },
  }));
  app.get("*", (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (API_PREFIXES.some((prefix) => req.path === prefix || req.path.startsWith(`${prefix}/`))) {
      return next();
    }
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(indexPath);
  });
} else {
  console.warn("[STATIC] frontend/dist/index.html not found — run: cd frontend && npm run build:prod");
  app.get("/", (_req, res) => {
    res.status(503).json({
      status: "error",
      message: "Frontend not built. Deploy must run: cd frontend && npm install --include=dev && npm run build:prod",
    });
  });
}

// 404 handler
app.use((_req, res) => {
  console.log("[404]", _req.method, _req.path);
  res.status(404).json({ error: "Not found" });
});

// Sentry captures 5xx errors here, then passes them on to our handler (no-op without SENTRY_DSN).
setupSentryExpressErrorHandler(app);

// Error handler
app.use((err, _req, res, _next) => {
  console.error("[ERROR]", err);
  res.status(500).json({ error: "Internal server error." });
});

// Socket.IO
io.use(socketAuthMiddleware);
// 2.11.6 (scale S2): Render ↔ Cloudflare Hub bridge. Off unless EDGE_BRIDGE_URL
// and EDGE_BRIDGE_SECRET are set; edge clients then join this same io server.
require("./runtime/edgeRuntime").startEdgeBridgeFromEnv(io);
io.engine.on("connection_error", () => {});
registerSocketHandlers(io);
// Heartbeat, leader election, metrics ring and replicated shared state (no-op extras on a single node).
cluster.start({ io, state });
{
  // Deploy / restart: hand over the leader lock and drop this node's users at once
  // instead of after the 15 s TTL, then exit as before.
  const clusterStop = (signal) =>
    new Promise((resolve) => {
      const done = () => {
        resolve();
        process.exit(signal === "SIGINT" ? 130 : 0);
      };
      const t = setTimeout(done, 3000);
      t.unref?.();
      cluster.stop({ graceful: true }).catch(() => {}).finally(done);
    });
  if (process.env.NODE_ENV !== "test") {
    // DB incident 29 Nov 2026: sockets are handed over in batches over ~10 s, not all in
    // the same second (lib/dbLoad/deployDrain.js), then the cluster hand-over runs.
    require("./lib/dbLoad/deployDrain").installDeployDrain({ io, after: cluster.configured() ? clusterStop : null });
  } else if (cluster.configured()) {
    process.once("SIGTERM", () => clusterStop("SIGTERM"));
    process.once("SIGINT", () => clusterStop("SIGINT"));
  }
}
// Temporary server memberships also expire after a restart or for REST-only joins (IM-8).
require("./lib/serverMemberJoin").startTemporaryMemberSweeper(io);
// 3D world (phase 1): separate /world namespace, desktop + admins only (socket/worldHandlers.js).
require("./socket/worldHandlers").registerWorldNamespace(io);
{
  const maint = require("./runtime/maintenanceInstance");
  maint.attachIo(io);
  if (process.env.NODE_ENV !== "test") maint.service.start();
}

// Activity handlers run on every authenticated socket connection
// (registerSocketHandlers already sets up the main io.on('connection') listener;
//  we attach ours after, which is safe — multiple listeners are allowed)
io.on('connection', (socket) => {
  if (socket.user) {
    registerActivityHandlers(io, socket);
    registerGameHandlers(io, socket);
  }
});

// Start server
console.log("=== Descall Backend v3.0 ===");
console.log("PORT:", PORT);
console.log("VERCEL:", isVercel);
console.log("ENV check:");
console.log("  SUPABASE_URL:", !!process.env.SUPABASE_URL);
console.log("  SUPABASE_SERVICE_ROLE_KEY:", !!process.env.SUPABASE_SERVICE_ROLE_KEY);
console.log("  JWT_SECRET:", !!process.env.JWT_SECRET);

let bootStarted = false;
async function runBoot() {
  if (bootStarted) return;
  bootStarted = true;
  try {
    // Daily read-only DesCoin balance vs ledger check (never modifies balances).
    require("./lib/descoinReconcile").startReconcileScheduler();
  } catch (e) {
    console.warn("[boot] descoin reconcile scheduler failed:", e.message);
  }
  try {
    // Descall+ / Ultra: every 10 minutes, expire ended memberships and pay due DesCoin gifts
    // (premium_run_scheduled holds a Postgres advisory lock, so several instances are safe).
    require("./lib/premium/service").startPremiumScheduler({ io });
  } catch (e) {
    console.warn("[boot] premium scheduler failed:", e.message);
  }
  try {
    // Sunucu Ağı (hybrid server): leader-only phone alerts (PC down, Key Value full, Render
    // 90 %) and the saved-cost ledger; unref'd 30 s tick, off in tests (lib/nodeKeys/monitor.js).
    require("./lib/nodeKeys/monitor").start(io);
  } catch (e) {
    console.warn("[boot] node monitor failed:", e.message);
  }
  try {
    // DesCoin anti-bot (Faz 0): monitor-only risk scoring; never changes balances or earning.
    if (process.env.NODE_ENV !== "test") require("./lib/descoinAntibot").startAntibotScheduler();
  } catch (e) {
    console.warn("[boot] descoin antibot scheduler failed:", e.message);
  }
  try {
    // Account bans: first load now (retried with backoff if it fails), then every 60 s.
    const { startModerationSync } = require("./lib/moderation");
    await startModerationSync();
  } catch (e) {
    console.warn("[boot] moderation load failed:", e.message);
  }
  try {
    const state = require("./runtime/sharedState");
    const supabase = require("./db/supabase");
    const { loadSystemSettings, applySystemConfigToState } = require("./lib/systemSettings");
    const settings = await loadSystemSettings(supabase);
    applySystemConfigToState(state, settings.config);
    // The database was not readable at boot (outage / quota restriction): keep reading
    // every 30 s; the first good read applies the stored config and re-sends the
    // feature flags to every open app (they kept their cached values meanwhile).
    const { onSettingsRecovered, settingsLoadFailed } = require("./lib/systemSettings");
    onSettingsRecovered((config) => {
      applySystemConfigToState(state, config);
      require("./lib/systemFlags").emitFeaturesToAll(io);
      console.log("[system-settings] stored config loaded after a failed read; flags re-sent");
    });
    if (settings.error && process.env.NODE_ENV !== "test") {
      const retry = setInterval(() => {
        if (!settingsLoadFailed()) return clearInterval(retry);
        loadSystemSettings(supabase).catch(() => {});
      }, 30_000);
      retry.unref?.();
    }
  } catch (e) {
    console.warn("[boot] system settings load failed:", e.message);
  }
  // Hybrid server: catalog upkeep below writes shared rows; Render (primary) does it,
  // a secondary node (the owner's PC) only serves.
  if (cluster.role === "secondary") return;
  try {
    const { retireSoundPacks } = require("./lib/shop");
    await retireSoundPacks();
  } catch (e) {
    console.warn("[boot] sound pack retire failed:", e.message);
  }
  try {
    const { ensureChatBubbleCatalog } = require("./lib/shop");
    await ensureChatBubbleCatalog();
  } catch (e) {
    console.warn("[boot] chat bubble catalog failed:", e.message);
  }
  try {
    const { ensureNameEffectCatalog } = require("./lib/shop");
    await ensureNameEffectCatalog();
  } catch (e) {
    console.warn("[boot] name effect catalog failed:", e.message);
  }
  try {
    const { ensureGlassThemeCatalog } = require("./lib/shop");
    await ensureGlassThemeCatalog();
  } catch (e) {
    console.warn("[boot] glass theme catalog failed:", e.message);
  }
  // Market 2.0 (3.9.0): new s2- catalog upsert + old catalog retired. After the old ensures above.
  try {
    const { seedShop2Catalog } = require("./lib/shop2/catalogSeed");
    const res = await seedShop2Catalog(require("./db/supabase"));
    if (!res.skipped || res.retired) require("./lib/shop").invalidateCatalogCache?.();
  } catch (e) {
    console.warn("[boot] shop2 catalog seed failed:", e.message);
  }
}

if (isVercel) {
  void runBoot();
  module.exports = httpServer;
} else {
  // Hybrid server: a secondary node (the owner's PC) is reached only through its Cloudflare
  // Tunnel and the local Descall Node app, so it binds to loopback; Render binds as before.
  const listenHost = require("./lib/cluster/config").readListenHost(process.env);
  const onListen = async () => {
    console.log(`Server listening on ${listenHost ? `${listenHost}:` : "port "}${PORT}`);
    await runBoot();
  };
  if (listenHost) httpServer.listen(PORT, listenHost, onListen);
  else httpServer.listen(PORT, onListen);
}
