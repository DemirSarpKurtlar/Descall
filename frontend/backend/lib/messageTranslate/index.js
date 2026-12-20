"use strict";

/**
 * Message translation service (draft A "Yerinde çeviri"). The client sends only ids; the
 * text is read from the database with the history endpoints' access rules
 * (lib/messageScope.js), protected (placeholders), translated once per
 * (kind, message, target, content hash) and shared by every reader:
 *
 *   memory  lib/dbLoad/cachedLoader.js, single flight: 50 readers = one provider call
 *   table   public.message_translations (store.js, 30 days, dropped on edit / delete)
 *   limits  30 / min and 500 / day provider calls per user (cache hits are free),
 *           daily character budget (system config translateDailyChars), kill switch
 *           translateEnabled, provider breaker (3 failures in a row = 60 s open)
 *
 * Errors carry { status, code, retryAfterSec? } for routes/translate.js.
 */

const supabase = require("../../db/supabase");
const { resolveConversationScope } = require("../messageScope");
const { createCachedLoader } = require("../dbLoad/cachedLoader");
const model = require("./model");
const store = require("./store");
const provider = require("./provider");

const COLS = {
  dm_messages: "id, from_user_id, content, media_type",
  group_messages: "id, sender_id, content, media_type, message_type",
  server_messages: "id, sender_id, content, media_type, message_type",
};
const KIND_OF_TABLE = { dm_messages: "dm", group_messages: "group", server_messages: "server" };

const S = {
  perMinute: model.createWindowLimiter({ windowMs: 60_000, max: model.LIMITS.perMinute }),
  perDay: model.createWindowLimiter({ windowMs: 24 * 60 * 60_000, max: model.LIMITS.perDay }),
  breaker: model.createProviderBreaker(),
  budget: { day: model.dayKey(), chars: 0 },
  stats: { requests: 0, cacheHits: 0, providerCalls: 0, failures: 0, rejected: 0 },
};

function err(status, code, extra = {}) {
  const e = new Error(code);
  e.status = status;
  e.code = code;
  Object.assign(e, extra);
  return e;
}

function config() {
  try {
    return require("../../runtime/sharedState").systemConfig || {};
  } catch {
    return {};
  }
}

/** Translation is offered: provider key present and the admin switch not off. */
function enabled(cfg = config()) {
  return provider.available() && cfg.translateEnabled !== false;
}

function dailyBudget(cfg = config()) {
  const n = Number(cfg.translateDailyChars);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : model.LIMITS.defaultDailyChars;
}

function spendBudget(chars) {
  const day = model.dayKey();
  if (S.budget.day !== day) S.budget = { day, chars: 0 };
  S.budget.chars += chars;
}

function budgetLeft(cfg) {
  const day = model.dayKey();
  if (S.budget.day !== day) S.budget = { day, chars: 0 };
  return dailyBudget(cfg) - S.budget.chars;
}

/**
 * The provider step for one (message, target, hash): table first, then a provider call
 * under the caller's limits. Shared by concurrent readers through the cached loader.
 */
async function produce(key, job) {
  const stored = await store.read(job);
  if (stored) {
    S.stats.cacheHits += 1;
    return { ...stored, cached: true };
  }
  const cfg = config();
  if (!enabled(cfg)) throw err(503, "TRANSLATE_OFF");
  const minute = S.perMinute.check(job.userId);
  const day = S.perDay.check(job.userId);
  if (!minute.ok || !day.ok) {
    S.stats.rejected += 1;
    try {
      require("../opsRateLimits").hit("translate", { code: "TRANSLATE_RATE_LIMITED" });
    } catch {
      /* counting only */
    }
    throw err(429, "TRANSLATE_RATE_LIMITED", { retryAfterSec: Math.max(minute.retryAfterSec || 0, day.retryAfterSec || 0) });
  }
  if (S.breaker.isOpen()) throw err(503, "TRANSLATE_FAILED", { retryAfterSec: S.breaker.retryAfterSec() });

  const p = model.protect(job.text);
  if (!p) throw err(422, "NOT_TRANSLATABLE");
  const cut = model.cutProtected(p.text, undefined, p.tokens);
  const used = model.keepUsed(cut.text, p.tokens);
  if (budgetLeft(cfg) < used.text.length) throw err(503, "TRANSLATE_BUDGET");

  S.perMinute.add(job.userId);
  S.perDay.add(job.userId);
  spendBudget(used.text.length);
  S.stats.providerCalls += 1;
  let res;
  try {
    res = await provider.translateText({ text: used.text, target: job.target });
  } catch (e) {
    S.breaker.fail();
    S.stats.failures += 1;
    // Never the text: only the code / status of the failure.
    console.warn("[translate] provider failed:", e?.code || e?.status || e?.name || "error");
    throw err(e?.status === 503 ? 503 : 502, e?.code === "TRANSLATE_UNAVAILABLE" ? "TRANSLATE_OFF" : "TRANSLATE_FAILED");
  }
  S.breaker.ok();
  const back = model.restore(res.translation, used.tokens);
  if (!back.ok) {
    S.stats.failures += 1;
    throw err(502, "TRANSLATE_FAILED", { reason: back.reason });
  }
  const source = res.source || model.detectLang(job.text);
  const out = { text: back.text, source, truncated: cut.truncated, cached: false };
  if (!(source && model.sameLanguage(source, job.target))) {
    void store.write({ ...job, text: out.text, source, truncated: out.truncated, provider: provider.PROVIDER });
  }
  return out;
}

const loader = createCachedLoader({
  name: "messageTranslations",
  ttlMs: 30 * 60_000,
  max: 5000,
  load: (key, job) => produce(key, job),
});

/** Load the row the caller may read, or throw 400 / 403 / 404. */
async function loadMessage(userId, body) {
  const kind = String(body?.kind || "");
  const scopeKind = kind === "server" ? "channel" : kind;
  if (!["dm", "group", "channel"].includes(scopeKind)) throw err(400, "BAD_REQUEST");
  const messageId = String(body?.messageId || "");
  if (!messageId || messageId.length > 64 || !/^[\w-]+$/.test(messageId)) throw err(400, "BAD_REQUEST");
  const sc = await resolveConversationScope({ kind: scopeKind, peerId: body.peerId, groupId: body.groupId, serverId: body.serverId, channelId: body.channelId }, userId);
  if (sc.status) {
    if (sc.status === 200) throw err(404, "NOT_FOUND"); // not a friend / no history permission
    throw err(sc.status === 403 ? 403 : sc.status === 400 ? 400 : 404, sc.status === 400 ? "BAD_REQUEST" : "NOT_FOUND");
  }
  const { data: row, error } = await sc.scope(supabase.from(sc.table).select(COLS[sc.table])).eq("id", messageId).maybeSingle();
  if (error) throw err(500, "SERVER_ERROR");
  if (!row) throw err(404, "NOT_FOUND");
  return { row, kind: KIND_OF_TABLE[sc.table], authorId: String(row[sc.authorCol] || "") };
}

/**
 * Translate one message for `userId` into `target` (a live app language).
 * @returns {Promise<{ id, text, source, target, truncated, cached, same }>}
 */
async function translateMessage({ userId, body, target }) {
  S.stats.requests += 1;
  const lang = model.normTarget(target);
  if (!lang) throw err(400, "BAD_REQUEST");
  if (!enabled()) throw err(503, "TRANSLATE_OFF");
  const { row, kind, authorId } = await loadMessage(userId, body);
  if (authorId && authorId === String(userId)) throw err(422, "NOT_TRANSLATABLE");
  const text = model.translatableText(row);
  if (!text) throw err(422, "NOT_TRANSLATABLE");
  const hash = model.contentHash(row.content);
  const key = `${kind}:${row.id}:${lang}:${hash}`;
  const job = { kind, messageId: String(row.id), target: lang, hash, text, userId: String(userId) };
  const out = await loader.get(key, job);
  const same = Boolean(out.source && model.sameLanguage(out.source, lang));
  return {
    id: String(row.id),
    kind,
    text: same ? null : out.text,
    source: out.source || null,
    target: lang,
    truncated: Boolean(out.truncated),
    same,
  };
}

/** Public status for the client: is the button offered at all. */
function status() {
  return { enabled: enabled(), ready: store.ready(), limits: { perMinute: model.LIMITS.perMinute, perDay: model.LIMITS.perDay, maxChars: model.LIMITS.maxChars } };
}

/* ---------------- 30-day sweep (leader, every 6 h) ---------------- */

const SWEEP_MS = 6 * 60 * 60_000;
let sweepTimer = null;

async function sweepOnce() {
  try {
    if (require("../dbLoad/dbBreaker").breaker.isOpen()) {
      require("../opsJobs").job("translationSweep").skip("breaker_open");
      return 0;
    }
  } catch {
    /* breaker optional */
  }
  if (!store.ready()) {
    try {
      require("../opsJobs").job("translationSweep").skip("not_ready");
    } catch {
      /* optional */
    }
    return 0;
  }
  return store.sweep();
}

function startSweeper() {
  if (sweepTimer || process.env.NODE_ENV === "test") return;
  const run = require("../cluster").leaderOnly("translationSweep", sweepOnce, { everyMs: SWEEP_MS });
  setTimeout(run, 120_000).unref?.();
  sweepTimer = setInterval(run, SWEEP_MS);
  sweepTimer.unref?.();
}

function __resetForTests() {
  S.perMinute.reset();
  S.perDay.reset();
  S.breaker.reset();
  S.budget = { day: model.dayKey(), chars: 0 };
  S.stats = { requests: 0, cacheHits: 0, providerCalls: 0, failures: 0, rejected: 0 };
  loader.clear?.();
  store.__reset();
}

module.exports = {
  translateMessage,
  status,
  enabled,
  startSweeper,
  sweepOnce,
  stats: () => ({ ...S.stats, budgetUsed: S.budget.chars }),
  __resetForTests,
  __loader: loader,
};
