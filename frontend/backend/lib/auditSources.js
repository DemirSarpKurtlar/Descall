"use strict";

/**
 * İşlem kaydı: audit tables outside admin_audit (Dec 2026, "tek iz").
 *
 * Several features keep their own log, written inside their database functions or
 * services: promo_audit (promo_admin_create / _update), maintenance_audit (Bakım
 * windows), special_badge_audit (every grant / revoke / release, also the automatic
 * and promo ones), server_deletion_log (owner and admin server deletions) and
 * premium_offer_config_history (Descall+ offer versions). The console reads them as
 * extra sources: each row becomes a normal entry with id "<source>:<row id>", its own
 * action code (category, label and sentence like every other code) and source key.
 * When the same action was also written through state.appendAudit (admin routes do),
 * auditConsoleModel.mergeEntries folds the row into that entry as a twin, so one
 * action is one line.
 *
 * Reads are bounded like admin_audit: the filter's time window, the page cursor, a row
 * limit and a timeout. A missing table answers empty and is not asked again for
 * MISSING_PAUSE_MS. Filters the source cannot answer (free text, agent, undone) are
 * applied in JS or skip the source.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MISSING_PAUSE_MS = 10 * 60 * 1000;
const QUERY_TIMEOUT_MS = 6000;
// External rows are written by the database function / service, appendAudit by the route
// after it returns: a wider window than the moderation_actions twin (5 s).
const TWIN_WINDOW_MS = 30 * 1000;

const missingUntil = new Map();

function isMissing(err) {
  const msg = String(err?.message || err?.details || "");
  return err?.code === "42P01" || err?.code === "PGRST205" || /relation .* does not exist|could not find the table/i.test(msg);
}

function withTimeout(p, ms, fallback) {
  let t;
  return Promise.race([
    Promise.resolve(p).catch(() => fallback),
    new Promise((r) => {
      t = setTimeout(() => r(fallback), ms);
      t.unref?.();
    }),
  ]).finally(() => clearTimeout(t));
}

function obj(v) {
  return v && typeof v === "object" && !Array.isArray(v) ? v : {};
}

function str(v) {
  return v == null ? null : String(v);
}

/* ------------------------------------------------------------------ */
/* sources                                                             */
/* ------------------------------------------------------------------ */

const MAINT_CODE = {
  created: "maintenance_window_create",
  message_edited: "maintenance_window_update",
  dates_edited: "maintenance_window_update",
  settings_edited: "maintenance_window_update",
  extended: "maintenance_window_extend",
  ended_early: "maintenance_window_end",
  cancelled: "maintenance_window_cancel",
};

function badgeCode(row) {
  const action = String(row.action || "");
  if (action === "revoke") return "special_badge_revoke";
  if (action === "release") return "special_badge_release";
  const src = String(row.source || "");
  if (src === "auto") return "special_badge_auto_grant";
  if (src === "promo") return "special_badge_promo_grant";
  return row.actor_id ? "special_badge_grant" : "special_badge_auto_grant";
}

/**
 * key: source key (entry.source, drawer label "drawer.src.<key>")
 * codes: action codes the source produces, raw: code -> raw values of `actionCol`
 * (null = no database narrowing for that code).
 */
const SOURCES = [
  {
    key: "promo_audit",
    table: "promo_audit",
    timeCol: "created_at",
    select: "id, admin_id, action, code_id, detail, created_at",
    actorCol: "admin_id",
    targetCol: "code_id",
    actionCol: "action",
    codes: ["promo_code_create", "promo_code_update"],
    raw: { promo_code_create: ["create"], promo_code_update: ["update"] },
    toEntry(r) {
      const action = r.action === "create" ? "promo_code_create" : r.action === "update" ? "promo_code_update" : `promo_code_${String(r.action || "change").replace(/[^a-z0-9_]/gi, "").slice(0, 30)}`;
      return {
        at: r.created_at,
        actorId: str(r.admin_id),
        actorUsername: null,
        action,
        target: str(r.code_id),
        meta: { ...obj(r.detail), codeId: str(r.code_id) },
      };
    },
  },
  {
    key: "maintenance_audit",
    table: "maintenance_audit",
    timeCol: "created_at",
    select: "id, window_id, action, actor_id, actor_username, details, created_at",
    actorCol: "actor_id",
    actorNameCol: "actor_username",
    targetCol: "window_id",
    actionCol: "action",
    codes: ["maintenance_window_create", "maintenance_window_update", "maintenance_window_extend", "maintenance_window_end", "maintenance_window_cancel"],
    raw: {
      maintenance_window_create: ["created"],
      maintenance_window_update: ["message_edited", "dates_edited", "settings_edited"],
      maintenance_window_extend: ["extended"],
      maintenance_window_end: ["ended_early"],
      maintenance_window_cancel: ["cancelled"],
    },
    toEntry(r) {
      return {
        at: r.created_at,
        actorId: str(r.actor_id),
        actorUsername: r.actor_username || null,
        action: MAINT_CODE[r.action] || "maintenance_window_update",
        target: str(r.window_id),
        meta: { ...obj(r.details), windowId: str(r.window_id), change: r.action || null },
      };
    },
  },
  {
    key: "special_badge_audit",
    table: "special_badge_audit",
    timeCol: "at",
    select: "id, at, action, badge_id, user_id, actor_id, serial, source, promo_code_id, note",
    actorCol: "actor_id",
    targetCol: "user_id",
    actionCol: "action",
    codes: ["special_badge_grant", "special_badge_auto_grant", "special_badge_promo_grant", "special_badge_revoke", "special_badge_release"],
    raw: {
      special_badge_grant: ["grant"],
      special_badge_auto_grant: ["grant"],
      special_badge_promo_grant: ["grant"],
      special_badge_revoke: ["revoke"],
      special_badge_release: ["release"],
    },
    toEntry(r) {
      const meta = { badgeId: r.badge_id || null, serial: r.serial ?? null, grantSource: r.source || null };
      if (r.promo_code_id) meta.promoCodeId = String(r.promo_code_id);
      if (r.note) meta.note = String(r.note).slice(0, 300);
      if (r.action === "revoke" && r.note) meta.reason = String(r.note).slice(0, 300);
      return { at: r.at, actorId: str(r.actor_id), actorUsername: null, action: badgeCode(r), target: str(r.user_id), meta };
    },
  },
  {
    key: "server_deletion_log",
    table: "server_deletion_log",
    timeCol: "created_at",
    select: "id, server_id, server_name, owner_id, actor_id, via, member_count, channel_count, message_count, private_media_removed, created_at",
    actorCol: "actor_id",
    targetCol: "server_id",
    actionCol: "via",
    codes: ["server_delete", "server_owner_delete"],
    raw: { server_delete: ["admin"], server_owner_delete: ["delete"] },
    toEntry(r) {
      return {
        at: r.created_at,
        actorId: str(r.actor_id),
        actorUsername: null,
        action: r.via === "admin" ? "server_delete" : "server_owner_delete",
        target: str(r.server_id),
        meta: {
          serverName: r.server_name || null,
          ownerId: str(r.owner_id),
          via: r.via || null,
          members: r.member_count ?? null,
          channels: r.channel_count ?? null,
          messages: r.message_count ?? null,
          mediaRemoved: r.private_media_removed ?? null,
        },
      };
    },
  },
  {
    key: "premium_offer_config_history",
    table: "premium_offer_config_history",
    timeCol: "created_at",
    select: "id, version, changed, actor_id, note, undo_of, created_at",
    actorCol: "actor_id",
    targetCol: null,
    actionCol: null,
    codes: ["premium_plus_config", "premium_plus_config_undo"],
    raw: { premium_plus_config: null, premium_plus_config_undo: null },
    toEntry(r) {
      const undo = r.undo_of != null;
      return {
        at: r.created_at,
        actorId: str(r.actor_id),
        actorUsername: null,
        action: undo ? "premium_plus_config_undo" : "premium_plus_config",
        target: undo ? String(r.undo_of) : "offer",
        meta: { version: r.version ?? null, changed: Array.isArray(r.changed) ? r.changed.slice(0, 20) : [], historyId: str(r.id), ...(r.note ? { note: String(r.note).slice(0, 300) } : {}) },
      };
    },
  },
];

const BY_KEY = new Map(SOURCES.map((s) => [s.key, s]));
const SOURCE_KEYS = Object.freeze(SOURCES.map((s) => s.key));
const ALL_CODES = Object.freeze([...new Set(SOURCES.flatMap((s) => s.codes))]);

function toEntry(source, row) {
  const base = source.toEntry(row);
  return {
    id: `${source.key}:${row.id}`,
    at: base.at || null,
    actorId: base.actorId && UUID_RE.test(base.actorId) ? base.actorId : null,
    actorUsername: base.actorUsername || null,
    action: base.action,
    target: base.target,
    meta: base.meta,
    source: source.key,
    external: true,
    request: null,
  };
}

/* ------------------------------------------------------------------ */
/* reads                                                               */
/* ------------------------------------------------------------------ */

/**
 * Which codes of this source the filter can still match; null = skip the source.
 * @param {{classify: Function, severityOf: Function}} model
 */
function wantedCodes(source, f, model) {
  if (f.source === "agent" || f.undone) return null;
  if ((f.actors || []).some((a) => ["agent", "ajan"].includes(String(a).toLowerCase()))) return null;
  let codes = source.codes;
  if (f.actions?.length) codes = codes.filter((c) => f.actions.includes(c));
  if (f.categories?.length) codes = codes.filter((c) => f.categories.includes(model.classify(c).category));
  if (f.severities?.length) codes = codes.filter((c) => f.severities.includes(model.classify(c).severity));
  return codes.length ? codes : null;
}

/**
 * Rows of one source for one page, newest first.
 * @returns {Promise<{key: string, rows: object[], full: boolean, ok: boolean}>}
 */
async function sourceRows(db, source, f, resolved, model, { before = null, limit = 200, now = Date.now() } = {}) {
  const empty = { key: source.key, rows: [], full: false, ok: true };
  if ((missingUntil.get(source.key) || 0) > now) return { ...empty, ok: false };
  const codes = wantedCodes(source, f, model);
  if (!codes) return empty;
  let q;
  try {
    q = db().from(source.table).select(source.select);
    const tc = source.timeCol;
    if (f.from) q = q.gte(tc, f.from);
    if (f.to) q = q.lte(tc, f.to);
    if (f.after) q = q.gt(tc, f.after);
    if (before) q = q.lt(tc, before);
    if (source.actionCol && codes.length < source.codes.length) {
      const raw = [...new Set(codes.flatMap((c) => source.raw[c] || []))];
      if (raw.length) q = q.in(source.actionCol, raw);
    }
    if (f.source === "system") q = q.is(source.actorCol, null);
    if (f.actors?.length) {
      const ids = [...new Set([...(resolved.actorIds || []), ...f.actors.filter((a) => UUID_RE.test(a))])];
      const names = f.actors.filter((a) => !UUID_RE.test(a));
      if (source.actorNameCol && names.length && !ids.length) q = q.in(source.actorNameCol, names);
      else if (ids.length) q = q.in(source.actorCol, ids);
      else return empty;
    }
    if (f.target) {
      if (source.targetCol) {
        const ids = [...new Set([...(resolved.targetIds || []), ...(UUID_RE.test(f.target) ? [f.target] : [])])];
        if (!ids.length) return empty;
        q = q.in(source.targetCol, ids);
      } else if (f.target !== "offer" && !/^\d+$/.test(f.target)) {
        return empty;
      }
    }
    q = q.order(source.timeCol, { ascending: false }).limit(limit);
  } catch {
    return { ...empty, ok: false };
  }
  const res = await withTimeout(q, QUERY_TIMEOUT_MS, { data: null, error: { message: "timeout" } });
  if (res?.error) {
    if (isMissing(res.error)) missingUntil.set(source.key, now + MISSING_PAUSE_MS);
    return { ...empty, ok: false };
  }
  const data = Array.isArray(res?.data) ? res.data : [];
  const want = new Set(codes);
  const rows = data.map((r) => toEntry(source, r)).filter((e) => want.has(e.action));
  return { key: source.key, rows, full: data.length >= limit, ok: true };
}

/** Every source for one page (in parallel). */
async function externalRows(db, f, resolved, model, opts = {}) {
  return Promise.all(SOURCES.map((s) => sourceRows(db, s, f, resolved, model, opts)));
}

/** One external entry by its console id ("promo_audit:12"), or null. */
async function findExternal(db, id) {
  const m = /^([a-z_]+):(.+)$/.exec(String(id || ""));
  if (!m) return null;
  const source = BY_KEY.get(m[1]);
  if (!source) return null;
  const rawId = m[2];
  if (!/^[0-9]+$/.test(rawId) && !UUID_RE.test(rawId)) return null;
  try {
    const res = await withTimeout(db().from(source.table).select(source.select).eq("id", /^[0-9]+$/.test(rawId) ? Number(rawId) : rawId).maybeSingle(), 5000, { data: null });
    if (!res?.data) return null;
    return toEntry(source, res.data);
  } catch {
    return null;
  }
}

function __resetForTests() {
  missingUntil.clear();
}

module.exports = {
  SOURCES,
  SOURCE_KEYS,
  ALL_CODES,
  TWIN_WINDOW_MS,
  toEntry,
  wantedCodes,
  sourceRows,
  externalRows,
  findExternal,
  isMissing,
  __resetForTests,
};
