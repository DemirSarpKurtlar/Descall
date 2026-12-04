'use strict';
/**
 * electron-updater's on-disk config (resources/app-update.yml) and the auto-download promise.
 *
 * Production reports (Dec 2026, 4.2.2 / 4.2.3 installs): `unhandledRejection: ENOENT ... open
 * '<install>\resources\app-update.yml'`. Our feed comes from setFeedURL, so the check itself
 * never reads that file, but the download does: AppUpdater.getOrCreateDownloadHelper() reads
 * `updaterCacheDirName` from it. With `autoDownload = true` the download starts inside
 * checkForUpdates() and its promise rides on the result as `downloadPromise`, which nothing
 * awaited, so a missing file became an unhandled rejection and that install could never
 * update itself (stuck on its old version). Two fixes:
 *  - ensureUpdateConfig: when the installed file is missing (damaged / partly removed install,
 *    antivirus), write the same keys electron-builder writes to userData and point
 *    `autoUpdater.updateConfigPath` there;
 *  - guardDownloadPromise: the auto-download promise always has a catch (electron-updater has
 *    already emitted 'error' for it, which main handles).
 */
const path = require('path');

/** electron-builder's AppInfo.updaterCacheDirName for the package "descall". */
const UPDATER_CACHE_DIR_NAME = 'descall-updater';
const CONFIG_FILE = 'app-update.yml';

function yamlString(value) {
  return JSON.stringify(String(value)); // a JSON string is valid YAML (double-quoted scalar)
}

function buildFallbackUpdateConfig(feedUrl) {
  return [
    'provider: generic',
    `url: ${yamlString(feedUrl)}`,
    'channel: latest',
    `updaterCacheDirName: ${UPDATER_CACHE_DIR_NAME}`,
    '',
  ].join('\n');
}

/**
 * Returns `{ path, fallback }`: the installed file when it exists (`fallback: false`, nothing
 * to change), else a file written to userData (`fallback: true`). `path` is null when neither
 * works; the updater then fails its download through its normal 'error' event.
 */
function ensureUpdateConfig({ resourcesPath, userDataPath, feedUrl, fs }) {
  const installed = resourcesPath ? path.join(resourcesPath, CONFIG_FILE) : '';
  try {
    if (installed && fs.existsSync(installed)) return { path: installed, fallback: false };
  } catch (_) { /* treat as missing */ }
  if (!userDataPath || !feedUrl) return { path: null, fallback: true };
  const target = path.join(userDataPath, CONFIG_FILE);
  const body = buildFallbackUpdateConfig(feedUrl);
  try {
    let current = null;
    try { current = fs.readFileSync(target, 'utf8'); } catch (_) { current = null; }
    if (current !== body) {
      fs.mkdirSync(userDataPath, { recursive: true });
      fs.writeFileSync(target, body, 'utf8');
    }
    return { path: target, fallback: true };
  } catch (err) {
    return { path: null, fallback: true, error: String(err?.message || err) };
  }
}

/** Attaches a catch to `result.downloadPromise` (the auto-download started by the check). */
function guardDownloadPromise(result, onError) {
  const p = result?.downloadPromise;
  if (p && typeof p.then === 'function') {
    p.then(null, (err) => {
      try { onError?.(err); } catch (_) { /* never rethrow */ }
    });
  }
  return result;
}

module.exports = {
  UPDATER_CACHE_DIR_NAME,
  buildFallbackUpdateConfig,
  ensureUpdateConfig,
  guardDownloadPromise,
};
