/**
 * Passkeys, one API for every platform (the screens never ask which one runs):
 *
 *   isAvailable()                 -> { available, path, conditional, reason }
 *   signIn({ conditional, signal, onHandoff })
 *                                 -> the POST /login body ({ token, sessionId, user }, or
 *                                    { requires2fa, pendingToken, ... } without user verification)
 *   register(name, { reauthToken, signal, onHandoff }) -> { passkey }
 *   reauthWithPasskey()           -> reauthToken (needs an existing passkey; not on the handoff path)
 *   startConditional({ onResult, onError }) -> stop()   web autofill on the username field
 *   list / rename / remove / reauthWithSecret            Settings > Security
 *
 * Errors are PasskeyClientError (lib/passkeys/errors.js) on every path.
 * Paths (lib/passkeys/platform.js): web, ios, android, tauri, handoff.
 */
import { toCreationOptions, toRequestOptions, registrationToJSON, authenticationToJSON } from "./codec.js";
import { PasskeyClientError, normalizePasskeyError } from "./errors.js";
import { detectPasskeyPath, serverPlatformFor, PASSKEY_RP_ID } from "./platform.js";
import { runHandoff, openExternal } from "./handoff.js";

export { PasskeyClientError, normalizePasskeyError, isSilentPasskeyError, passkeyErrorKey } from "./errors.js";
export { detectPasskeyPath } from "./platform.js";

const CONFIG_TTL_MS = 5 * 60 * 1000;
const CONDITIONAL_RESTART_MS = 4 * 60 * 1000; // challenges live 5 minutes

/** Test seam: replace the window, Capacitor plugin loader and API. */
const env = {
  win: () => (typeof window !== "undefined" ? window : undefined),
  // Loaded on first use, so importing this module stays cheap (login screen, tests).
  api: null,
  // How long the native isAvailable() may take before the entry shows as unavailable.
  nativeStatusTimeoutMs: 5000,
  /*
   * Resolves `{ plugin }`, never the plugin itself. A Capacitor plugin proxy answers every
   * property, `then` included, so a promise resolved with it adopts it as a thenable: it
   * calls a native "then" that DescallPasskey does not have and the promise never settles
   * (lib/storage.js had the same bug). Until now this loader returned the proxy, so in the
   * iOS and Android apps isAvailable() never resolved: Settings > Security > Passkeys kept
   * its "this device does not support passkeys" default and the sign-in button stayed hidden.
   */
  loadPlugin: async () => {
    const { registerPlugin } = await import("@capacitor/core");
    return { plugin: registerPlugin("DescallPasskey") };
  },
};
export function __setPasskeyEnvForTests(patch) {
  Object.assign(env, patch);
  configCache = null;
  nativeAvailability = null;
  if ("loadPlugin" in patch) pluginBox = null;
}

async function api() {
  if (!env.api) env.api = (await import("./api.js")).passkeyApi;
  return env.api;
}

let configCache = null; // { at, value }
let nativeAvailability = null; // Promise<{ available, reason, apiVersion }>
let pluginBox = null; // Promise<{ plugin }>: registerPlugin once (a second call only warns)
let inFlight = null; // the running modal ceremony
let conditionalCtl = null; // AbortController of the web autofill request
const conditionalResumers = new Set(); // autofill loops to restart after a modal ceremony

async function serverConfig() {
  if (configCache && Date.now() - configCache.at < CONFIG_TTL_MS) return configCache.value;
  try {
    const value = await (await api()).config();
    configCache = { at: Date.now(), value };
    return value;
  } catch {
    // Offline or old backend: try again on the next call, do not cache the failure long.
    configCache = { at: Date.now() - CONFIG_TTL_MS + 15000, value: { enabled: false, offline: true } };
    return configCache.value;
  }
}

/**
 * The DescallPasskey plugin, boxed: `const { plugin } = await loadPlugin()`. Never return
 * `plugin` from an async function or resolve a promise with it (see env.loadPlugin).
 * A failed load is not kept, so the next call tries again.
 */
function loadPlugin() {
  if (!pluginBox) {
    pluginBox = Promise.resolve()
      .then(() => env.loadPlugin())
      .then((box) => ({ plugin: box?.plugin || null }))
      .catch(() => {
        pluginBox = null;
        return { plugin: null };
      });
  }
  return pluginBox;
}

async function requirePlugin() {
  const { plugin } = await loadPlugin();
  if (!plugin) throw new PasskeyClientError("unsupported", "the passkey plugin is missing in this build");
  return { plugin };
}

function withTimeout(promise, ms, fallback) {
  let timer = null;
  return Promise.race([promise, new Promise((resolve) => { timer = setTimeout(() => resolve(fallback), ms); })]).finally(() => clearTimeout(timer));
}

/** Answers that may change on the next try (not a real "no" from the device). */
const TRANSIENT_NATIVE_REASONS = new Set(["plugin_missing", "plugin_timeout"]);

async function nativeStatus(path) {
  if (!nativeAvailability) {
    const probe = (async () => {
      try {
        if (path === "ios" || path === "android") {
          const { plugin } = await loadPlugin();
          if (!plugin || typeof plugin.isAvailable !== "function") return { available: false, reason: "plugin_missing" };
          const r = await plugin.isAvailable();
          return { available: Boolean(r?.available), reason: r?.reason || null };
        }
        if (path === "tauri") {
          const api = env.win()?.electronAPI;
          const r = typeof api?.passkeyAvailable === "function" ? await api.passkeyAvailable() : null;
          return { available: Boolean(r?.available), reason: r?.reason || null, apiVersion: r?.apiVersion || 0 };
        }
      } catch {
        /* plugin missing in an older app build */
      }
      return { available: false, reason: "plugin_missing" };
    })();
    // A native call that never answers must not leave the screens waiting forever.
    const p = withTimeout(probe, env.nativeStatusTimeoutMs, { available: false, reason: "plugin_timeout" }).then((s) => {
      if (TRANSIENT_NATIVE_REASONS.has(s.reason) && nativeAvailability === p) nativeAvailability = null;
      return s;
    });
    nativeAvailability = p;
  }
  return nativeAvailability;
}

/**
 * The effective path: the Tauri app falls back to the browser handoff when webauthn.dll is
 * not usable (Windows 10 before 1903).
 */
async function effectivePath() {
  const path = detectPasskeyPath(env.win(), { rpId: PASSKEY_RP_ID });
  if (path === "tauri") {
    const s = await nativeStatus(path);
    return s.available ? "tauri" : "handoff";
  }
  return path;
}

async function conditionalSupported(win) {
  try {
    const PKC = win?.PublicKeyCredential;
    if (typeof PKC?.getClientCapabilities === "function") {
      const caps = await PKC.getClientCapabilities();
      if (caps && typeof caps.conditionalGet === "boolean") return caps.conditionalGet;
    }
    return typeof PKC?.isConditionalMediationAvailable === "function" ? Boolean(await PKC.isConditionalMediationAvailable()) : false;
  } catch {
    return false;
  }
}

export async function isAvailable() {
  const path = await effectivePath();
  if (!path) return { available: false, path: null, conditional: false, reason: "unsupported" };
  const cfg = await serverConfig();
  if (!cfg?.enabled) return { available: false, path, conditional: false, reason: cfg?.offline ? "offline" : "disabled" };
  if (path === "android" && cfg.android === false) return { available: false, path, conditional: false, reason: "android_not_configured" };
  if (path === "ios" || path === "android") {
    const s = await nativeStatus(path);
    if (!s.available) return { available: false, path, conditional: false, reason: s.reason || "unsupported" };
  }
  const conditional = path === "web" ? await conditionalSupported(env.win()) : false;
  return { available: true, path, conditional, reason: null };
}

/** Runs `fn` as the only modal ceremony; a pending web autofill request is cancelled first. */
async function exclusive(fn) {
  if (inFlight) throw new PasskeyClientError("busy", "another passkey request is open");
  stopConditional();
  const p = (async () => fn())();
  inFlight = p;
  try {
    return await p;
  } finally {
    if (inFlight === p) inFlight = null;
    // The autofill request was cancelled for this ceremony: offer it again.
    for (const resume of conditionalResumers) setTimeout(resume, 300);
  }
}

async function webGet(optionsJSON, { mediation, signal } = {}) {
  const win = env.win();
  const startedAt = Date.now();
  try {
    const cred = await win.navigator.credentials.get({ publicKey: toRequestOptions(optionsJSON), ...(mediation ? { mediation } : {}), ...(signal ? { signal } : {}) });
    if (!cred) throw new PasskeyClientError("cancelled", "no credential returned");
    return authenticationToJSON(cred);
  } catch (err) {
    throw normalizePasskeyError(err, { startedAt, timeoutMs: optionsJSON.timeout, ownAbort: signal?.aborted, aborted: signal?.aborted });
  }
}

async function webCreate(optionsJSON, { signal } = {}) {
  const win = env.win();
  const startedAt = Date.now();
  try {
    const cred = await win.navigator.credentials.create({ publicKey: toCreationOptions(optionsJSON), ...(signal ? { signal } : {}) });
    if (!cred) throw new PasskeyClientError("cancelled", "no credential returned");
    return registrationToJSON(cred);
  } catch (err) {
    throw normalizePasskeyError(err, { startedAt, timeoutMs: optionsJSON.timeout, aborted: signal?.aborted });
  }
}

const parseJSON = (v) => (typeof v === "string" ? JSON.parse(v) : v);

/** Native ceremony: Capacitor plugin (ios / android) or the Tauri command. */
async function nativeCeremony(path, kind, optionsJSON) {
  try {
    if (path === "tauri") {
      const api = env.win()?.electronAPI;
      const raw = kind === "create" ? await api.passkeyCreate(JSON.stringify(optionsJSON)) : await api.passkeyGet(JSON.stringify(optionsJSON));
      return parseJSON(raw);
    }
    const { plugin } = await requirePlugin();
    const r = kind === "create" ? await plugin.create({ options: JSON.stringify(optionsJSON) }) : await plugin.get({ options: JSON.stringify(optionsJSON) });
    return parseJSON(r?.response);
  } catch (err) {
    throw normalizePasskeyError(err);
  }
}

async function ceremony(path, kind, optionsJSON, { signal } = {}) {
  if (path === "web") return kind === "create" ? webCreate(optionsJSON, { signal }) : webGet(optionsJSON, { signal });
  return nativeCeremony(path, kind, optionsJSON);
}

/** Tells the browser's passkey manager that a key is gone (WebAuthn Signal API, Chrome 132+). */
export function signalUnknownCredential(credentialId) {
  try {
    const PKC = env.win()?.PublicKeyCredential;
    if (credentialId && typeof PKC?.signalUnknownCredential === "function") {
      PKC.signalUnknownCredential({ rpId: PASSKEY_RP_ID, credentialId }).catch(() => {});
    }
  } catch {
    /* optional */
  }
}

/** Keeps the browser's list in step with the account (Signal API). */
export function signalAcceptedCredentials(userHandle, credentialIds) {
  try {
    const PKC = env.win()?.PublicKeyCredential;
    if (userHandle && Array.isArray(credentialIds) && typeof PKC?.signalAllAcceptedCredentials === "function") {
      PKC.signalAllAcceptedCredentials({ rpId: PASSKEY_RP_ID, userId: userHandle, allAcceptedCredentialIds: credentialIds }).catch(() => {});
    }
  } catch {
    /* optional */
  }
}

async function verifySignIn(response, platform, signal, durationMs) {
  try {
    return await (await api()).authVerify(response, platform, { signal, durationMs });
  } catch (err) {
    const e = normalizePasskeyError(err);
    if (e.serverCode === "UNKNOWN_CREDENTIAL") signalUnknownCredential(e.credentialId || response?.id);
    throw e;
  }
}

/**
 * Sign in with a passkey (no username).
 * @param {object} [o] { signal, onHandoff({ matchCode, reopen }) for the desktop browser path,
 *   hint: "hybrid" | "security-key" (web) }
 */
/*
 * Safari only opens the passkey sheet while the click that asked for it is fresh, and a
 * network round trip between the click and navigator.credentials can use that up. On the web
 * the options are fetched ahead (prepareSignIn when the button shows, prepareRegister after
 * the re-auth step), so the click goes straight to the browser.
 */
const PREFETCH_TTL_MS = 4 * 60 * 1000; // challenges live 5 minutes
let prefetchedSignIn = null; // { options, at }

/** Web: fetch sign-in options ahead of the click. Resolves true when they are ready. */
export async function prepareSignIn() {
  const path = await effectivePath();
  if (path !== "web") return false;
  if (prefetchedSignIn && Date.now() - prefetchedSignIn.at < PREFETCH_TTL_MS) return true;
  try {
    prefetchedSignIn = { options: await (await api()).authOptions("web"), at: Date.now() };
    return true;
  } catch {
    prefetchedSignIn = null;
    return false;
  }
}

function takePrefetchedSignIn() {
  const p = prefetchedSignIn;
  prefetchedSignIn = null;
  return p && Date.now() - p.at < PREFETCH_TTL_MS ? p.options : null;
}

export async function signIn(o = {}) {
  const path = await effectivePath();
  if (!path) throw new PasskeyClientError("unsupported", "passkeys are not available here");
  const platform = serverPlatformFor(path, env.win());
  if (path === "handoff") return exclusive(async () => runHandoff("signin", { platform, signal: o.signal, onStarted: o.onHandoff, api: await api(), open: (u) => openExternal(u, env.win()) }));
  return exclusive(async () => {
    let options = path === "web" ? takePrefetchedSignIn() : null;
    try {
      if (!options) options = await (await api()).authOptions(platform, { signal: o.signal });
    } catch (err) {
      throw normalizePasskeyError(err);
    }
    // "Bu cihazda passkey yok" > a phone over QR or a security key: WebAuthn hints make the
    // browser open that part of its window first (Chrome 128+; others ignore them).
    if (path === "web" && (o.hint === "hybrid" || o.hint === "security-key")) options = { ...options, hints: [o.hint] };
    // Measured from the click to the authenticator's answer: the control center compares it
    // with the password sign-in time (Ortalama giris).
    const startedAt = Date.now();
    const response = await ceremony(path, "get", options, { signal: o.signal });
    const body = await verifySignIn(response, platform, o.signal, Date.now() - startedAt);
    markLocalPasskey();
    return body;
  });
}

const LOCAL_KEY = "descall.pk.local.v1";
/** This device signed in with or created a passkey (post-sign-in suggestion stays quiet). */
export function markLocalPasskey() {
  try {
    env.win()?.localStorage?.setItem(LOCAL_KEY, String(Date.now()));
  } catch {
    /* private mode */
  }
}
export function hasLocalPasskey() {
  try {
    return Boolean(env.win()?.localStorage?.getItem(LOCAL_KEY));
  } catch {
    return false;
  }
}
export function forgetLocalPasskey() {
  try {
    env.win()?.localStorage?.removeItem(LOCAL_KEY);
  } catch {
    /* private mode */
  }
}

/**
 * Web only: passkey suggestions in the username field's autofill (autocomplete="username webauthn").
 * Keeps one conditional request open, renews it before its challenge expires, and stops when
 * a modal request starts or stop() is called.
 */
/** iOS keyboard suggestion: resolves with the assertion JSON once the person picks it. */
async function nativeAutofill(options, signal) {
  const { plugin } = await loadPlugin();
  if (typeof plugin?.autofill !== "function") throw new PasskeyClientError("unsupported", "no keyboard passkeys in this build");
  const onAbort = () => {
    Promise.resolve(plugin.autofillCancel?.()).catch(() => {});
  };
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const r = await plugin.autofill({ options: JSON.stringify(options) });
    return parseJSON(r?.response);
  } catch (err) {
    throw normalizePasskeyError(err, { aborted: signal?.aborted });
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
}

export function startConditional({ onResult, onError } = {}) {
  let stopped = false;
  let starting = false;
  let timer = null;
  const run = async () => {
    if (stopped || starting || inFlight || conditionalCtl) return;
    starting = true;
    let ready = false;
    let path = null;
    try {
      path = await effectivePath();
      if (path === "ios") {
        // iPhone app: the suggestion above the keyboard (ASAuthorizationController
        // performAutoFillAssistedRequests), only when the plugin of this build has it.
        ready = Boolean((await serverConfig())?.enabled) && (await nativeStatus("ios")).available;
      } else {
        ready = path === "web" && (await conditionalSupported(env.win())) && Boolean((await serverConfig())?.enabled);
      }
    } finally {
      starting = false;
    }
    if (!ready || stopped || inFlight || conditionalCtl) return;
    const ctl = new AbortController();
    conditionalCtl = ctl;
    clearTimeout(timer);
    timer = setTimeout(() => {
      // Renew before the server's 5 minute challenge expiry.
      ctl.abort();
      if (conditionalCtl === ctl) conditionalCtl = null;
      if (!stopped) run();
    }, CONDITIONAL_RESTART_MS);
    try {
      const platform = path === "ios" ? "ios" : "web";
      const options = await (await api()).authOptions(platform, { signal: ctl.signal });
      if (ctl.signal.aborted || stopped) return;
      const response = path === "ios" ? await nativeAutofill(options, ctl.signal) : await webGet(options, { mediation: "conditional", signal: ctl.signal });
      if (stopped) return;
      clearTimeout(timer);
      const body = await verifySignIn(response, platform);
      markLocalPasskey();
      onResult?.(body);
    } catch (err) {
      const e = normalizePasskeyError(err, { aborted: ctl.signal.aborted });
      if (e.code === "aborted" || stopped) return;
      clearTimeout(timer);
      onError?.(e);
      // The person dismissed or the server refused: offer autofill again. An app build
      // without the keyboard method (or any odd native answer) stops here, no retry loop.
      const retry = path === "ios" ? e.code === "cancelled" || e.code === "server" : e.code !== "unsupported" && e.code !== "security";
      if (retry) timer = setTimeout(run, 1000);
    } finally {
      if (conditionalCtl === ctl) conditionalCtl = null;
    }
  };
  conditionalResumers.add(run);
  run();
  return () => {
    stopped = true;
    conditionalResumers.delete(run);
    clearTimeout(timer);
    stopConditional();
  };
}

export function stopConditional() {
  if (conditionalCtl) {
    try {
      conditionalCtl.abort();
    } catch {
      /* ignore */
    }
    conditionalCtl = null;
  }
}

// ---- Settings > Security -------------------------------------------------------------

export async function listPasskeys() {
  const res = await (await api()).list();
  if (res?.userHandle) signalAcceptedCredentials(res.userHandle, (res.passkeys || []).map((p) => p.credentialId).filter(Boolean));
  return res;
}

/** Re-auth with the password or a 6-digit code (e-mail code for accounts without a password, or the authenticator app). */
export async function reauthWithSecret({ password, code }) {
  try {
    const r = await (await api()).reauth({ password, code });
    return r.reauthToken;
  } catch (err) {
    throw normalizePasskeyError(err);
  }
}

/** Web: fetch re-auth options ahead of the click (see prepareSignIn); null elsewhere. */
export async function prepareReauth() {
  const path = await effectivePath();
  if (path !== "web") return null;
  try {
    return { options: await (await api()).reauthOptions("web"), at: Date.now() };
  } catch {
    return null;
  }
}

/** Re-auth with an existing passkey (user verification required). o.prepared from prepareReauth(). */
export async function reauthWithPasskey(o = {}) {
  const path = await effectivePath();
  if (!path || path === "handoff") throw new PasskeyClientError("unsupported", "use your password here");
  const platform = serverPlatformFor(path, env.win());
  return exclusive(async () => {
    const fresh = path === "web" && o.prepared?.options && Date.now() - (o.prepared.at || 0) < PREFETCH_TTL_MS;
    let options = fresh ? o.prepared.options : null;
    try {
      if (!options) options = await (await api()).reauthOptions(platform);
    } catch (err) {
      throw normalizePasskeyError(err);
    }
    const response = await ceremony(path, "get", options, { signal: o.signal });
    try {
      const r = await (await api()).reauthVerify(response, platform);
      return r.reauthToken;
    } catch (err) {
      throw normalizePasskeyError(err);
    }
  });
}

/**
 * Where an in-app passkey assertion can run for a signed-in check (the admin step-up):
 * "web" | "ios" | "android" | "tauri", or null (no WebAuthn here, or the Electron / old
 * Windows path, which only reaches passkeys through the browser handoff).
 */
export async function inAppAssertionPath() {
  const path = await effectivePath();
  if (!path || path === "handoff") return null;
  if (path === "ios" || path === "android") {
    const s = await nativeStatus(path);
    if (!s.available) return null;
  }
  return path;
}

/**
 * One passkey assertion for a caller-owned challenge (the admin step-up,
 * POST /admin/step-up/passkey/options then POST /admin/step-up { passkey }).
 * @param {object} o { getOptions(platform) -> options JSON, verify(response, platform) -> result,
 *   prepared: { options, at } fetched ahead of the click (web), signal }
 */
export async function assertWithPasskey(o = {}) {
  const path = await inAppAssertionPath();
  if (!path) throw new PasskeyClientError("unsupported", "passkeys are not available here");
  const platform = serverPlatformFor(path, env.win());
  return exclusive(async () => {
    const fresh = o.prepared?.options && Date.now() - (o.prepared.at || 0) < PREFETCH_TTL_MS;
    let options = fresh ? o.prepared.options : null;
    try {
      if (!options) options = await o.getOptions(platform);
    } catch (err) {
      throw normalizePasskeyError(err);
    }
    const response = await ceremony(path, "get", options, { signal: o.signal });
    try {
      return await o.verify(response, platform);
    } catch (err) {
      throw normalizePasskeyError(err);
    }
  });
}

/**
 * Add a passkey to the signed-in account.
 * @param {string} name optional label ("Work laptop"); the server picks one when empty
 * @param {object} o { reauthToken (required), signal, onHandoff }
 */
/**
 * Web: fetch the creation options before the "create" click (see prepareSignIn). Returns
 * { options, at } to pass to register(name, { reauthToken, prepared }), or null on the other
 * paths (they need no fresh click).
 */
export async function prepareRegister(reauthToken, { prefer } = {}) {
  const path = await effectivePath();
  if (path !== "web") return null;
  try {
    return { options: await (await api()).registerOptions(reauthToken, "web", prefer), at: Date.now(), prefer: prefer || null };
  } catch (err) {
    throw normalizePasskeyError(err);
  }
}

export async function register(name, o = {}) {
  const path = await effectivePath();
  if (!path) throw new PasskeyClientError("unsupported", "passkeys are not available here");
  // No token: the server accepts a sign-in younger than 10 minutes as the proof (the
  // post-sign-in suggestion), otherwise it answers 428 REAUTH_REQUIRED.
  const platform = serverPlatformFor(path, env.win());
  if (path === "handoff") return exclusive(async () => runHandoff("register", { platform, reauthToken: o.reauthToken, signal: o.signal, onStarted: o.onHandoff, api: await api(), open: (u) => openExternal(u, env.win()) }));
  return exclusive(async () => {
    const fresh = path === "web" && o.prepared?.options && Date.now() - (o.prepared.at || 0) < PREFETCH_TTL_MS;
    let options = fresh ? o.prepared.options : null;
    try {
      if (!options) options = await (await api()).registerOptions(o.reauthToken, platform, o.prefer);
    } catch (err) {
      throw normalizePasskeyError(err);
    }
    const response = await ceremony(path, "create", options, { signal: o.signal });
    try {
      const res = await (await api()).registerVerify(o.reauthToken, response, String(name || "").trim() || undefined, platform);
      // A key made on another device (security key, phone over QR) is not this device's.
      if (!o.prefer) markLocalPasskey();
      return res;
    } catch (err) {
      throw normalizePasskeyError(err);
    }
  });
}

export async function renamePasskey(id, name) {
  try {
    return await (await api()).rename(id, name);
  } catch (err) {
    throw normalizePasskeyError(err);
  }
}

export async function removePasskey(id, opts = {}) {
  try {
    const r = await (await api()).remove(id, opts);
    if (r?.credentialId) signalUnknownCredential(r.credentialId);
    return r;
  } catch (err) {
    throw normalizePasskeyError(err);
  }
}

/** Settings > Security > Passkeys: passkeys, score, sign-in mix, activity, alerts. */
export async function loadCenter() {
  try {
    const res = await (await api()).center();
    if (res?.userHandle) signalAcceptedCredentials(res.userHandle, (res.passkeys || []).map((p) => p.credentialId).filter(Boolean));
    return res;
  } catch (err) {
    throw normalizePasskeyError(err);
  }
}

/** New-place alert: "me" (it was me) or "revoke" (remove the passkey, end other sessions). */
export async function resolvePasskeyAlert(id, action) {
  try {
    const r = await (await api()).resolveAlert(id, action);
    if (r?.credentialId) signalUnknownCredential(r.credentialId);
    return r;
  } catch (err) {
    throw normalizePasskeyError(err);
  }
}

export async function reportInfo(token) {
  try {
    return await (await api()).reportInfo(token);
  } catch (err) {
    throw normalizePasskeyError(err);
  }
}

export async function reportResolve(token, action) {
  try {
    const r = await (await api()).reportResolve(token, action);
    if (r?.credentialId) signalUnknownCredential(r.credentialId);
    return r;
  } catch (err) {
    throw normalizePasskeyError(err);
  }
}
