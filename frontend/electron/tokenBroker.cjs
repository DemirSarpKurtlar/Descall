'use strict';

/**
 * Session token broker (docs/desktop/token-isolation.md). Main keeps the token (encrypted on
 * disk with safeStorage, decrypted copy cached here), the page gets a handle
 * (tokenHandle.cjs), and session.webRequest swaps the token in on requests to the exact API
 * origins. Electron objects are passed in, so tokenBroker.selftest.mjs can use fakes.
 *
 * Fallback: a session whose hook could not be installed, or that was switched off after the
 * server reported an unresolved handle (persisted for this app version), gets the raw token
 * from get(), exactly as before.
 */

const path = require('path');
const crypto = require('crypto');
const { encryptText, readEncryptedFile, looksLikeJwt } = require('./tokenCrypto.cjs');
const {
  API_URL_PATTERNS,
  createTokenVault,
  isTokenHandle,
  planRequestHeaders,
  mayFallBackToRaw,
  isolationOffFor,
} = require('./tokenHandle.cjs');

const STATE_FILE = 'token-isolation.json';

function createTokenBroker({
  fs,
  safeStorage,
  userDataDir,
  appVersion,
  appOrigins,
  fileForSession,
  log = null,
  randomBytes = crypto.randomBytes,
  now = () => Date.now(),
}) {
  const vault = createTokenVault({ randomBytes, now });
  const installed = new WeakSet();
  const stamps = new Map(); // file -> "mtimeMs:size" of the copy the vault holds
  const warn = (...a) => { try { log?.warn?.(...a); } catch (_) { /* ignore */ } };
  const info = (...a) => { try { log?.info?.(...a); } catch (_) { /* ignore */ } };
  const statePath = path.join(userDataDir, STATE_FILE);

  let off = false;
  try {
    if (fs.existsSync(statePath)) off = isolationOffFor(JSON.parse(fs.readFileSync(statePath, 'utf8')), appVersion);
  } catch (_) {
    off = false;
  }
  if (off) info(`[token] isolation is off for ${appVersion} (the server saw an unresolved handle earlier)`);

  function stampOf(file) {
    try {
      const st = fs.statSync(file);
      return `${st.mtimeMs}:${st.size}`;
    } catch (_) {
      return null;
    }
  }

  /** Decrypted token of `file` (cached until the file changes), or null. */
  async function readToken(file) {
    const stamp = stampOf(file);
    if (!stamp) {
      if (vault.tokenFor(file)) vault.forget(file);
      stamps.delete(file);
      return null;
    }
    if (stamps.get(file) === stamp && vault.tokenFor(file)) return vault.tokenFor(file);
    const text = await readEncryptedFile(safeStorage, fs, file, { legacyPlain: looksLikeJwt });
    if (!text) return null;
    vault.remember(file, text);
    stamps.set(file, stampOf(file));
    return text;
  }

  function handleMode(ses) {
    return !off && Boolean(ses) && installed.has(ses);
  }

  /** secure-token:get: the handle in handle mode, else the raw token (or null). */
  async function get(file, ses) {
    const token = await readToken(file);
    if (!token) return null;
    return handleMode(ses) ? vault.handleFor(file) : token;
  }

  /** secure-token:set. True when stored. A handle is never written (no-op true). */
  async function set(file, value) {
    const text = String(value || '');
    if (isTokenHandle(text)) return true;
    if (!text) {
      clear(file);
      return true;
    }
    await fs.promises.writeFile(file, await encryptText(safeStorage, text));
    vault.remember(file, text);
    stamps.set(file, stampOf(file));
    return true;
  }

  /** secure-token:clear. */
  function clear(file) {
    vault.forget(file);
    stamps.delete(file);
    if (fs.existsSync(file)) fs.unlinkSync(file);
    return true;
  }

  /**
   * The page saw DESKTOP_HANDLE_UNRESOLVED from the server. Switch to raw tokens (this app
   * version) only if the hook never resolved an app request for this file in this run.
   */
  function reportUnresolved(file, ses) {
    if (!mayFallBackToRaw({ handleMode: handleMode(ses), resolvedCount: vault.resolvedCount(file) })) return false;
    off = true;
    warn('[token] the server got a desktop handle before main resolved one: raw tokens for this version');
    try {
      fs.writeFileSync(statePath, JSON.stringify({ off: true, version: String(appVersion || ''), at: new Date(now()).toISOString(), reason: 'unresolved' }));
    } catch (err) {
      warn('[token] could not save the isolation switch:', err?.message || err);
    }
    return true;
  }

  /** onBeforeSendHeaders listener for `ses`. */
  function listenerFor(ses) {
    return (details, callback) => {
      let file = null;
      try {
        file = fileForSession(ses);
      } catch (_) {
        file = null;
      }
      const done = () => {
        let plan = null;
        try {
          plan = planRequestHeaders({
            url: details.url,
            initiatorOrigin: details.initiatorOrigin,
            requestHeaders: details.requestHeaders,
            file,
            vault,
            appOrigins,
          });
        } catch (err) {
          warn('[token] header plan failed:', err?.message || err);
          plan = null;
        }
        if (!plan) return callback({});
        if (plan.action === 'replace' || plan.action === 'add') vault.noteResolved(file);
        return callback({ requestHeaders: plan.requestHeaders });
      };
      // The vault is warm after the page's first get(); a request that races it waits for
      // one read of the file.
      if (file && !vault.tokenFor(file) && stampOf(file)) {
        readToken(file).catch(() => null).then(done);
        return undefined;
      }
      return done();
    };
  }

  /** Install the hook on a session. False (raw tokens for it) when that fails. */
  function install(ses) {
    if (!ses || installed.has(ses)) return Boolean(ses);
    try {
      ses.webRequest.onBeforeSendHeaders({ urls: [...API_URL_PATTERNS] }, listenerFor(ses));
      installed.add(ses);
      return true;
    } catch (err) {
      warn('[token] could not install the request hook, raw tokens for this session:', err?.message || err);
      return false;
    }
  }

  return {
    install,
    get,
    set,
    clear,
    reportUnresolved,
    handleMode,
    isOff: () => off,
    _vault: vault,
  };
}

module.exports = { createTokenBroker, STATE_FILE };
