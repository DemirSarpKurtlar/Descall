"use strict";

const { withTimeout, isMissingRelationError } = require("./adminOverview");

const SETTINGS_ID = "default";
const LOAD_MS = 5000;

// True while the last read of the stored settings failed (database down, quota
// restriction, timeout). The defaults then stand in for the stored config, and the
// opt-in client flags (desktopGlass) would read as off: Supabase outage 11-12 Dec 2026,
// every desktop app that booted or reconnected meanwhile cached "glass off" and lost its
// theme. While this is set the public payloads leave the client flags out, so apps keep
// what they cached; the next good read clears it.
let lastLoadFailed = false;
// The last config read from the database. A failed read answers with it instead of the
// bare defaults, so a reload during an outage (admin overview, cluster invalidate) does
// not swap the live switches for the defaults.
let lastGoodConfig = null;
const recoverListeners = new Set();

function settingsLoadFailed() {
  return lastLoadFailed;
}

/** `fn(config)` runs once a read succeeds after a failed one (apply + tell the apps). */
function onSettingsRecovered(fn) {
  if (typeof fn === "function") recoverListeners.add(fn);
  return () => recoverListeners.delete(fn);
}

function noteLoadOk(config) {
  lastGoodConfig = config;
  if (!lastLoadFailed) return;
  lastLoadFailed = false;
  for (const fn of recoverListeners) {
    setImmediate(() => {
      try {
        fn(config);
      } catch (err) {
        console.warn("[system-settings] recover hook:", err?.message || err);
      }
    });
  }
}

const DEFAULT_SYSTEM_CONFIG = {
  dmRateLimitMs: 200,
  loggingLevel: "info",
  featureFlags: {
    voice: true,
    dm: true,
    video: true,
    screen: true,
    // iPhone app Liquid Glass UI (2.9.151+): remote kill switch, default on.
    iosGlass: true,
    // Desktop/web Liquid Glass. Opt-in: missing or false stays off.
    desktopGlass: false,
    // 2.11.4 scale S0: presence goes only to friends + shared servers/groups,
    // coalesced. Off = legacy global roster to everyone (kill switch).
    presenceScoped: true,
    // 2.11.7 scale S3: reconnect skips an unchanged friend list (kill switch).
    bootDiet: true,
    // 2.11.6 scale S2: edge realtime master switch. Opt-in (missing = off).
    edgeRealtime: false,
  },
  themeForce: null,
  maintenanceMode: false,
  chatFrozen: false,
  translateEnabled: true,
  translateDailyChars: 2_000_000,
  slowModeSeconds: 0,
  registrationEnabled: true,
  dmEnabled: true,
  groupCreationEnabled: true,
  maxLoginAttempts: 5,
  maxMessagesPerMinute: 60,
  maxMessageLength: 2000,
  rateLimitGlobalMs: 0,
  edgeRealtimePercent: 0,
  edgeRealtimePlatforms: ["web"],
  edgeRealtimeAllowUserIds: [],
  // Kuyruk SLA'ları (lib/queueSla.js): target hours per admin queue.
  slaReportsHours: 24,
  slaAppealsHours: 48,
  slaFlaggedHours: 24,
  slaFeedbackHours: 72,
  // Eğlence Köşesi (Genel Bakış): today's sign-up goal of the thermometer (owner sets it).
  funSignupGoal: 50,
};

function clampInt(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  const i = Math.floor(n);
  if (i < min) return min;
  if (i > max) return max;
  return i;
}

const FEATURE_FLAG_KEYS = Object.keys(DEFAULT_SYSTEM_CONFIG.featureFlags);
// Sistem page: these flags may also be a rollout rule (lib/featureRollout.js); the
// rest stay plain booleans (server-wide switches). A plain boolean always works.
const ROLLOUT_FLAG_KEYS = Object.freeze(["iosGlass", "desktopGlass", "bootDiet"]);
const CLIENT_FLAG_KEYS = Object.freeze(["iosGlass", "desktopGlass"]);

function pickFeatureFlags(input) {
  const src = input && typeof input === "object" ? input : {};
  const out = {};
  const rollout = require("./featureRollout");
  for (const key of FEATURE_FLAG_KEYS) {
    if (ROLLOUT_FLAG_KEYS.includes(key) && rollout.isRule(src[key])) {
      // A rule that means plain on / off is stored as that boolean (older readers understand it).
      out[key] = rollout.compact(src[key]);
      continue;
    }
    if (key === "desktopGlass" || key === "edgeRealtime") {
      // Opt-in. Older rows without the key must not restyle desktop and web.
      out[key] = src[key] === true;
      continue;
    }
    // Missing keys stay enabled so older system_settings rows keep working.
    out[key] = src[key] !== false;
  }
  return out;
}

/**
 * Public clients may see only these availability bits. `ctx` = { userId, platform } of
 * the socket it goes to (none for the shared /api/features answer). A rollout rule is
 * resolved for that user (old clients read the boolean) and also sent as `flagRules`
 * without the staff ids, so new clients check it themselves (src/lib/featureRollout.js).
 */
function publicFeatureFlags(input, ctx = {}) {
  const flags = pickFeatureFlags(input);
  const rollout = require("./featureRollout");
  const out = {
    // 2.13.0: the Valorant Play tab (LFG + Companion) is gone. Installed 2.12.x and
    // older apps show it unless these two legacy keys are explicitly false, so they
    // are always sent as false. They are not settable flags any more.
    valorantLfg: false,
    valorantCompanion: false,
    iosGlass: rollout.evaluate(flags.iosGlass, { ...ctx, flagKey: "iosGlass" }),
    desktopGlass: rollout.evaluate(flags.desktopGlass, { ...ctx, flagKey: "desktopGlass" }),
  };
  const rules = {};
  for (const key of CLIENT_FLAG_KEYS) {
    const rule = rollout.publicRule(flags[key], ctx);
    if (rule) rules[key] = rule;
  }
  if (Object.keys(rules).length) out.flagRules = rules;
  if (lastLoadFailed) {
    // Not known right now: the client keeps its cached value (see lastLoadFailed).
    for (const key of CLIENT_FLAG_KEYS) delete out[key];
    delete out.flagRules;
  }
  return out;
}

/** Server-side check of a flag for one user (bootDiet and other rollout flags). */
function flagEnabledFor(flags, key, ctx = {}) {
  const value = (flags || {})[key];
  if (value === undefined) return DEFAULT_SYSTEM_CONFIG.featureFlags[key] === true;
  return require("./featureRollout").evaluate(value, { ...ctx, flagKey: key });
}

function pickProfanityWords(input) {
  if (!Array.isArray(input)) return undefined;
  const out = [];
  const seen = new Set();
  for (const raw of input) {
    const w = String(raw || "").trim();
    if (!w || seen.has(w)) continue;
    seen.add(w);
    out.push(w);
    if (out.length >= 2000) break;
  }
  return out;
}

/** Keep only known keys so RAM isolates cannot persist garbage. */
function pickConfig(input) {
  if (!input || typeof input !== "object") return {};
  const out = {};
  if (input.dmRateLimitMs !== undefined) out.dmRateLimitMs = clampInt(input.dmRateLimitMs, 200, 0, 60_000);
  if (input.loggingLevel !== undefined) {
    const level = String(input.loggingLevel || "info").toLowerCase();
    out.loggingLevel = ["debug", "info", "warn", "error"].includes(level) ? level : "info";
  }
  if (input.featureFlags !== undefined) out.featureFlags = pickFeatureFlags(input.featureFlags);
  Object.assign(out, require("./edgeRealtime").pickEdgeRealtimeConfig(input));
  // Güvenlik Merkezi: DM account age, disposable email block, emergency locks.
  Object.assign(out, require("./securitySettings").pickSecurityConfig(input));
  // Kuyruk SLA'ları: target hours per admin queue (flat keys, lib/queueSla.js).
  Object.assign(out, require("./queueSla").pickSlaConfig(input));
  if (input.funSignupGoal !== undefined) out.funSignupGoal = clampInt(input.funSignupGoal, 50, 1, 100_000);
  if (input.themeForce !== undefined) {
    out.themeForce = input.themeForce == null || input.themeForce === "" ? null : String(input.themeForce).slice(0, 32);
  }
  if (input.maintenanceMode !== undefined) out.maintenanceMode = Boolean(input.maintenanceMode);
  if (input.chatFrozen !== undefined) out.chatFrozen = Boolean(input.chatFrozen);
  // Message translation (draft A): admin kill switch + global daily character budget.
  if (input.translateEnabled !== undefined) out.translateEnabled = input.translateEnabled !== false;
  if (input.translateDailyChars !== undefined) out.translateDailyChars = clampInt(input.translateDailyChars, 2_000_000, 0, 100_000_000);
  if (input.slowModeSeconds !== undefined) out.slowModeSeconds = clampInt(input.slowModeSeconds, 0, 0, 3600);
  if (input.registrationEnabled !== undefined) out.registrationEnabled = input.registrationEnabled !== false;
  if (input.dmEnabled !== undefined) out.dmEnabled = input.dmEnabled !== false;
  if (input.groupCreationEnabled !== undefined) out.groupCreationEnabled = input.groupCreationEnabled !== false;
  if (input.maxLoginAttempts !== undefined) out.maxLoginAttempts = clampInt(input.maxLoginAttempts, 5, 1, 100);
  if (input.maxMessagesPerMinute !== undefined) out.maxMessagesPerMinute = clampInt(input.maxMessagesPerMinute, 60, 1, 10_000);
  if (input.maxMessageLength !== undefined) out.maxMessageLength = clampInt(input.maxMessageLength, 2000, 1, 20_000);
  if (input.rateLimitGlobalMs !== undefined) out.rateLimitGlobalMs = clampInt(input.rateLimitGlobalMs, 0, 0, 60_000);
  const words = pickProfanityWords(input.profanityWords);
  if (words) out.profanityWords = words;
  return out;
}

function mergeSystemConfig(stored) {
  const picked = pickConfig(stored);
  return {
    ...DEFAULT_SYSTEM_CONFIG,
    ...picked,
    featureFlags: pickFeatureFlags(picked.featureFlags || stored?.featureFlags || DEFAULT_SYSTEM_CONFIG.featureFlags),
  };
}

function applySystemConfigToState(state, config) {
  if (!state || !state.systemConfig || !config) return state;
  Object.assign(state.systemConfig, mergeSystemConfig(config));
  if (Array.isArray(config.profanityWords) && state.profanityWords && typeof state.profanityWords.clear === "function") {
    state.profanityWords.clear();
    for (const w of config.profanityWords) state.profanityWords.add(w);
  }
  return state;
}

function emptySettings(extra) {
  return {
    config: mergeSystemConfig({}),
    startedAt: null,
    missingTable: false,
    ...(extra || {}),
  };
}

async function loadSystemSettings(client, opts) {
  const options = opts || {};
  const timeoutMs = options.timeoutMs || LOAD_MS;
  if (!client) return emptySettings({ missingTable: true });

  const res = await withTimeout(
    client.from("system_settings").select("id, config, started_at, updated_at").eq("id", SETTINGS_ID).maybeSingle(),
    timeoutMs,
    { data: null, error: { message: "timeout" } }
  );

  if (res?.error) {
    if (isMissingRelationError(res.error) || /Could not find the table/i.test(String(res.error.message || ""))) {
      return emptySettings({ missingTable: true });
    }
    if (res.error.message !== "timeout") {
      console.warn("[system-settings] load:", res.error.message || res.error);
    }
    lastLoadFailed = true;
    return emptySettings(lastGoodConfig ? { config: mergeSystemConfig(lastGoodConfig), error: res.error } : { error: res.error });
  }

  if (!res.data) {
    const nowIso = new Date().toISOString();
    const ins = await withTimeout(
      client
        .from("system_settings")
        .insert({ id: SETTINGS_ID, config: {}, started_at: nowIso })
        .select("id, config, started_at")
        .maybeSingle(),
      timeoutMs,
      { data: null, error: { message: "timeout" } }
    );
    if (ins?.error && isMissingRelationError(ins.error)) {
      return emptySettings({ missingTable: true });
    }
    const created = mergeSystemConfig(ins?.data?.config);
    if (!ins?.error) noteLoadOk(created);
    return {
      config: created,
      startedAt: ins?.data?.started_at || nowIso,
      missingTable: false,
    };
  }

  const config = mergeSystemConfig(res.data.config);
  noteLoadOk(config);
  return {
    config,
    startedAt: res.data.started_at || null,
    missingTable: false,
  };
}

async function persistSystemConfig(client, patch, opts) {
  const options = opts || {};
  const timeoutMs = options.timeoutMs || LOAD_MS;
  const loaded = await loadSystemSettings(client, options);
  const pickedPatch = pickConfig(patch);
  const combined = { ...loaded.config, ...pickedPatch };
  if (patch && Object.prototype.hasOwnProperty.call(patch, "featureFlags")) {
    combined.featureFlags = {
      ...(loaded.config?.featureFlags || {}),
      ...(patch.featureFlags && typeof patch.featureFlags === "object" ? patch.featureFlags : {}),
    };
  }
  const config = mergeSystemConfig(combined);
  if (!client || loaded.missingTable) return { ...loaded, config, persisted: false };

  const stored = pickConfig(config);
  const res = await withTimeout(
    client
      .from("system_settings")
      .update({ config: stored, updated_at: new Date().toISOString() })
      .eq("id", SETTINGS_ID)
      .select("id, config, started_at")
      .maybeSingle(),
    timeoutMs,
    { data: null, error: { message: "timeout" } }
  );
  if (res?.error) {
    if (isMissingRelationError(res.error)) return { ...loaded, config, persisted: false, missingTable: true };
    console.warn("[system-settings] persist:", res.error.message || res.error);
    return { ...loaded, config, persisted: false, error: res.error };
  }
  // Hybrid server: the other nodes reload their copy (no-op on a single node).
  try {
    require("./cluster").invalidate("sysconfig", "global");
  } catch {
    /* cluster layer unavailable */
  }
  return {
    config: mergeSystemConfig(res?.data?.config || stored),
    startedAt: res?.data?.started_at || loaded.startedAt,
    missingTable: false,
    persisted: true,
  };
}

module.exports = {
  SETTINGS_ID,
  DEFAULT_SYSTEM_CONFIG,
  pickConfig,
  pickFeatureFlags,
  publicFeatureFlags,
  flagEnabledFor,
  ROLLOUT_FLAG_KEYS,
  mergeSystemConfig,
  applySystemConfigToState,
  loadSystemSettings,
  persistSystemConfig,
  settingsLoadFailed,
  onSettingsRecovered,
};
