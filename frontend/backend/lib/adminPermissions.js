"use strict";

/**
 * Yetkili yöneticiler (3.3.0, owner rule): there is no moderator role. The
 * Yönetici Paneli is for admins only (users.is_admin, plus the account named
 * "admin"). The owner account ("admin" / is_super_admin) sees everything and is
 * the only one who can grant sections to the other admins. Each section is a
 * menu entry of the panel; the server checks it on every /admin request.
 *
 * users.admin_permissions (text[]): the sections that admin may open.
 * NULL = every grantable section (admins from before 3.3.0 keep their access
 * until the owner narrows it). "overview" is always allowed; "staff" (this
 * screen) is owner-only and can never be granted.
 */

const GRANTABLE_SECTIONS = Object.freeze([
  "maintenance",
  "directory",
  "analytics",
  "signupStats",
  "retention",
  "economy",
  // Davet ödülleri (growth phase 4): invite rewards board, holds, revokes, rules.
  "invites",
  "topUsers",
  "people",
  "reports",
  "feedback",
  "moderation",
  "dmReview",
  // Sunucu inceleme: server metadata + channel content behind the same gate as DMs.
  "serverReview",
  "suspicious",
  "accessBans",
  // KVKK talepleri (Dec 2026): data subject requests (export, deletion, manual ones).
  "privacyRequests",
  // Premium Yönetimi (Descall+ / Ultra): every /admin/premium/* page and route.
  "premium",
  "shop",
  "promo",
  "specialBadges",
  "announcements",
  // Yardım Merkezi (support.descall.com): help articles, translations, status incidents.
  "helpCenter",
  "livepopup",
  "casino",
  "system",
  // Operasyon: background jobs, database breaker, rate limits, runtime + Masaüstü geçişi.
  "ops",
  "security",
  "errors",
  // Performans: real-user metrics, release regressions, Lighthouse CI.
  "perf",
  // Ses kalitesi: call / voice link health from the aggregate call telemetry (counts only).
  "voiceQuality",
  "audit",
  // Admin agent (phase 1): the Claude assistant. It only sees what the asking admin's
  // own sections allow (its tools call the same routes with the admin's session).
  "agent",
]);

const ALWAYS = Object.freeze(["overview"]);
// Reading private messages (3.7.1): never part of the legacy NULL = "every
// section" default; the owner grants it to an admin explicitly.
// Descall+ / Ultra (memberships mint DesCoin gifts): also granted explicitly, never by the legacy default.
// Sunucu inceleme reads server channel content: same rule as DM inceleme.
// KVKK talepleri lists who asked for their data or for deletion: personal data, owner grants it.
// Yardım Merkezi publishes public text on support.descall.com: owner grants it explicitly too.
const SENSITIVE_SECTIONS = Object.freeze(["dmReview", "serverReview", "premium", "privacyRequests", "helpCenter"]);
const LEGACY_SECTIONS = Object.freeze(GRANTABLE_SECTIONS.filter((s) => !SENSITIVE_SECTIONS.includes(s)));
// Hesap yönetimi (Dec 2026): sign-in details of any account, admins and the owner included.
const OWNER_ONLY = Object.freeze(["staff", "accounts"]);
// Apple Watch games (owner request, Nov 2026): the owner account only, never granted. The
// watch draws its "Mola" group only when home.adminSections carries it; the score API
// (/watch-games) refuses everyone else.
const OWNER_WATCH = Object.freeze(["games"]);

/**
 * Legacy in-memory tools removed in the Dec 2026 admin gap analysis (item 6): the whole
 * friendship graph, the in-memory "general chat" messages and their unaudited export, the
 * in-memory DM block, the old in-memory error log tools (Hata Kayıtları reads
 * /error-groups) and /permissions with the retired "mod" role. They answer 410 to any admin
 * (routes/admin.js), so no section is needed and an old client never writes an
 * access_denied audit row for them.
 */
const LEGACY_REMOVED_PATH = /^\/(?:messages|export\/messages|friends\/graph|permissions|errors)(?:\/.*)?$|^\/dm\/(?:block|unblock)$/;

/**
 * Path (relative to /admin or /api/admin) → section. First match wins, so
 * the more specific rules come first. Anything not listed needs "system".
 */
const RULES = [
  [LEGACY_REMOVED_PATH, null],
  [/^\/step-up(\/methods|\/renew|\/passkey\/options)?$/, null],
  // Admin Token tab and the OpenAPI document: owner only, checked by routes/adminTokens.js.
  [/^\/(tokens|openapi\.json)(\/|$)/, null],
  // Sunucu Ağı (hybrid server): owner only, checked by routes/adminNodes.js.
  [/^\/nodes(\/|$)/, null],
  [/^\/(overview|stats|health|me\/permissions)(\/|$)/, "overview"],
  // Yönetici bildirimleri: every admin reads and sets only their own bell and preferences.
  [/^\/notify(\/|$)/, "overview"],
  // Kuyruk SLA'ları: counts strip + timings for every admin (counts only, like Genel Bakış);
  // changing the targets is owner-only inside routes/adminQueues.js.
  [/^\/queues(\/|$)/, "overview"],
  [/^\/privacy-requests(\/|$)/, "privacyRequests"],
  // Apple Watch games: owner only (section "games", never grantable).
  [/^\/watch-games(\/|$)/, "games"],
  [/^\/staff(\/|$)/, "staff"],
  [/^\/accounts(\/|$)/, "accounts"],
  [/^\/agent(\/|$)/, "agent"],
  [/^\/(make-admin|remove-admin)(\/|$)/, "staff"],
  [/^\/signup-stats(\/|$)/, "signupStats"],
  // Growth 3B "Yeniden kazanma" console: the Elde tutma permission.
  [/^\/growth\/reengage(\/|$)/, "retention"],
  [/^\/premium(\/|$)/, "premium"],
  [/^\/maintenance\/windows(\/|$)/, "maintenance"],
  [/^\/people\//, "people"],
  [/^\/reports(\/|$)/, "reports"],
  [/^\/promo-codes(\/|$)/, "promo"],
  // Automatic badge rules (lib/autoBadges): same permission as the special badges tab.
  [/^\/special-badges\/auto(\/|$)/, "specialBadges"],
  [/^\/special-badges(\/|$)/, "specialBadges"],
  [/^\/announcements(\/|$)/, "announcements"],
  [/^\/help-center(\/|$)/, "helpCenter"],
  // Topluluk çevirileri (localized server content) follows the announcement languages.
  [/^\/server-translations(\/|$)/, "announcements"],
  [/^\/(popup|broadcast)(\/|$)/, "livepopup"],
  [/^\/antibot(\/|$)/, "suspicious"],
  [/^\/access-bans(\/|$)/, "accessBans"],
  [/^\/error-groups(\/|$)/, "errors"],
  // Operasyon (system health per node) and its Masaüstü geçişi tab (Electron -> Tauri console).
  [/^\/(ops|desktop-migration)(\/|$)/, "ops"],
  // Descall Yılın batch status / owner run (Operasyon).
  [/^\/year-recap(\/|$)/, "ops"],
  [/^\/growth\/retention$/, "retention"],
  [/^\/growth\/onboarding(\/|$)/, "retention"],
  [/^\/growth\/economy$/, "economy"],
  [/^\/invites(\/|$)/, "invites"],
  [/^\/feedback(\/|$)/, "feedback"],
  [/^\/perf(\/|$)/, "perf"],
  [/^\/voice-quality(\/|$)/, "voiceQuality"],
  [/^\/(audit)(\/|$)/, "audit"],
  [/^\/security-logs(\/|$)/, "security"],
  [/^\/security(\/|$)/, "security"],
  [/^\/(credits|descoin)(\/|$)/, "casino"],
  [/^\/shop\/gifts?(\/|$)/, "casino"],
  [/^\/shop(\/|$)/, "shop"],
  [/^\/users\/[^/]+\/(ban|unban|timeout|untimeout|kick|status)$/, "moderation"],
  [/^\/users\/bulk$/, "moderation"],
  [/^\/moderation(\/|$)/, "moderation"],
  [/^\/appeals(\/|$)/, "moderation"],
  [/^\/dm(\/|$)/, "dmReview"],
  [/^\/server-review(\/|$)/, "serverReview"],
  [/^\/activity\/leaderboard$/, "topUsers"],
  [/^\/users\/[^/]+\/analytics$/, "analytics"],
  [/^\/(analytics|attribution)(\/|$)/, "analytics"],
  [/^\/(directory|users|member-pulse|activity|friends)(\/|$)/, "directory"],
];

function cleanPath(path) {
  return String(path || "/").split("?")[0].replace(/\/+$/, "") || "/";
}

function sectionForPath(path) {
  const p = cleanPath(path);
  for (const [re, section] of RULES) if (re.test(p)) return section;
  return "system";
}

/**
 * Sections needed ON TOP of sectionForPath (every one must be open). A ban or timeout
 * taken from a report is the same sanction as the direct one (/users/:id/ban, section
 * "moderation"), so it needs "moderation" as well as "reports" (Dec 2026 gap analysis
 * item 3: a "reports"-only admin could ban for good, the Watch included).
 */
const EXTRA_RULES = [[/^\/reports\/[^/]+\/(ban|timeout)$/, ["moderation"]]];

/** Every section a path needs, primary first; [] = none (step-up, owner-checked routes). */
function sectionsForPath(path) {
  const p = cleanPath(path);
  const primary = sectionForPath(p);
  const out = primary == null ? [] : [primary];
  for (const [re, extra] of EXTRA_RULES) {
    if (!re.test(p)) continue;
    for (const s of extra) if (!out.includes(s)) out.push(s);
  }
  return out;
}

function isOwner(user, row) {
  return user?.username === "admin" || Boolean(row?.is_super_admin);
}

/** Clean a requested list: known grantable sections only, deduped, menu order. */
function normalizeSections(list) {
  if (!Array.isArray(list)) return [];
  const want = new Set(list.map((x) => String(x)));
  return GRANTABLE_SECTIONS.filter((s) => want.has(s));
}

/**
 * Sections this account may open, or [] for a non-admin.
 * @param {{username?: string}} user
 * @param {{is_admin?: boolean, is_super_admin?: boolean, admin_permissions?: string[]|null}} row
 */
function sectionsFor(user, row) {
  if (isOwner(user, row)) return [...ALWAYS, ...GRANTABLE_SECTIONS, ...OWNER_ONLY, ...OWNER_WATCH];
  if (!row?.is_admin) return [];
  const granted = row.admin_permissions == null ? LEGACY_SECTIONS : normalizeSections(row.admin_permissions);
  return [...ALWAYS, ...granted];
}

function canOpen(user, row, section) {
  if (section == null) return true;
  return sectionsFor(user, row).includes(section);
}

/* ---------- DB-backed lookup with a short cache ---------- */

const CACHE_MS = 15 * 1000;
const cache = new Map();
let dbOverride = null;
const db = () => dbOverride || require("../db/supabase");

function isMissingColumn(error) {
  const code = String(error?.code || "");
  return code === "42703" || code === "PGRST204" || /column .* does not exist|schema cache/i.test(String(error?.message || ""));
}

// One lookup per user in flight (every socket handshake of a reconnect wave asks).
const inflight = new Map();

async function loadRow(userId) {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.row;
  if (inflight.has(userId)) return inflight.get(userId);
  const pending = (async () => {
    let res = await db().from("users").select("id, username, is_admin, is_super_admin, admin_permissions").eq("id", userId).maybeSingle();
    if (res?.error && isMissingColumn(res.error)) {
      // Columns from later migrations missing: fall back to is_admin only (NULL = all sections).
      res = await db().from("users").select("id, username, is_admin").eq("id", userId).maybeSingle();
    }
    if (res?.error) {
      // A failing database: keep the last known row, never cache the failure (a second
      // query on the same overloaded database would only add load).
      return hit?.row ?? null;
    }
    const row = res?.data || null;
    if (inflight.get(userId) === pending) cache.set(userId, { at: Date.now(), row });
    return row;
  })().finally(() => {
    if (inflight.get(userId) === pending) inflight.delete(userId);
  });
  inflight.set(userId, pending);
  return pending;
}

function invalidateLocal(userId) {
  if (userId) {
    cache.delete(userId);
    inflight.delete(userId);
  } else {
    cache.clear();
    inflight.clear();
  }
}
// Hybrid server: clearing this cache also clears it on the other nodes (no-op on a single node).
const invalidate = require("./cluster").linkInvalidate("adminPerms", invalidateLocal);

/** Express middleware for the admin router (after requireAdmin). */
async function requireAdminSection(req, res, next) {
  const needed = sectionsForPath(req.path);
  if (needed.length === 0) return next();
  try {
    const row = await loadRow(req.user.id);
    // requireAdmin already let this account in: no row means the read failed (database
    // breaker / overload), not "no sections". Say so instead of a false 403.
    if (!row && !isOwner(req.user, row)) {
      res.set("Retry-After", "5");
      return res.status(503).json(require("./apiError").apiError("Permissions are unavailable right now. Try again in a moment.", null, { code: "PERMISSIONS_UNAVAILABLE" }));
    }
    req.adminSections = sectionsFor(req.user, row);
    const section = needed.find((s) => !req.adminSections.includes(s));
    if (!section) return next();
    // İşlem kaydı "Reddedilen erişim": one access_denied entry per admin + section per 10 minutes.
    try {
      require("./auditRuntime").noteDenied(req.user, section, req);
    } catch {
      /* the refusal stands either way */
    }
    return res.status(403).json({
      error: "You don't have access to this section. Ask the owner account for access.",
      code: "ADMIN_PERMISSION_DENIED",
      section,
    });
  } catch (err) {
    console.error("[adminPermissions]", err?.message || err);
    return res.status(500).json({ error: "Internal server error" });
  }
}

function __setDbForTests(client) {
  dbOverride = client;
  cache.clear();
}

module.exports = {
  GRANTABLE_SECTIONS,
  SENSITIVE_SECTIONS,
  LEGACY_SECTIONS,
  ALWAYS,
  OWNER_ONLY,
  OWNER_WATCH,
  LEGACY_REMOVED_PATH,
  sectionForPath,
  sectionsForPath,
  sectionsFor,
  canOpen,
  isOwner,
  normalizeSections,
  loadRow,
  invalidate,
  requireAdminSection,
  __setDbForTests,
};

/** Middleware for routers mounted outside the admin router (errors, feedback). */
function requireSection(section) {
  return async (req, res, next) => {
    try {
      const row = await loadRow(req.user.id);
      if (canOpen(req.user, row, section)) return next();
      return res.status(403).json({ error: "You don't have access to this section.", code: "ADMIN_PERMISSION_DENIED", section });
    } catch {
      return res.status(500).json({ error: "Internal server error" });
    }
  };
}

module.exports.requireSection = requireSection;
