const { setPendingDisplaySource, takePendingDisplaySource, buildDisplayMediaGrant, systemAudioPolicy } = require('./displayMediaGrant.cjs');
const { app, BrowserWindow, ipcMain, dialog, shell, nativeImage, protocol, Menu, MenuItem, desktopCapturer, Tray, powerMonitor, session, screen, safeStorage, net, systemPreferences, nativeTheme, clipboard } = require('electron');
const { pathToFileURL } = require('url');
const { measureWindowOcclusion, fitBoundsToWorkArea, minimumSizeForWorkArea, overflowBy, moveFitPlan } = require('./windowOcclusion.cjs');
const { showNotificationWindow, closeShownNotification, updateShownNotification } = require('./notificationWindow.cjs');
const { describeNotification } = require('./notificationCard.cjs');
const { registerProcessScannerIPC, getRawProcessList } = require('./processScanner.cjs');
const gameRules = require('./gameProcessRules.cjs');
const { registerOverlayIPC, destroyOverlayWindow, hideOverlayWindow, isOverlayWindowVisible, refreshOverlayLanguage } = require('./overlayWindow.cjs');
const { autoUpdater, CancellationToken } = require('electron-updater');
const {
  decideUpdateInstall,
  decideUpdateDownload,
  decidePrelaunchGate,
  isUserCheck,
  applyDeferralEvent,
  createDeferralState,
  GAMING_RECHECK_MS,
  DOWNLOAD_GAME_WATCH_MS,
} = require('./updateDeferral.cjs');
const { createFullscreenProbe } = require('./fullscreenProbe.cjs');
const log = require('electron-log');
const { launchUpdateAfterExit } = require('./updateRecover.cjs');
const { ensureUpdateConfig, guardDownloadPromise } = require('./updateConfig.cjs');
const { buildElectronCsp, inlineScriptHashes } = require('./cspPolicy.cjs');
const { keepsOwnCsp: keepsTurnstileCsp } = require('./turnstileFrames.cjs');
const { bindWindowKeys, devToolsAllowed } = require('./windowKeys.cjs');
const { WINDOW_STATE_FILE, parseWindowState, pickRestoreBounds, serializeWindowState } = require('./windowState.cjs');
const {
  AUTOSTART_ARGS,
  AUTOSTART_MARKER_FILE,
  autostartLaunchAction,
  decideColdStart,
  isFreshRelaunchMarker,
  loginItemSettings,
  UPDATER_RELAUNCH_MAX_AGE_MS,
} = require('./launchVisibility.cjs');
const path = require('path');
const fs = require('fs');

// Packaged boot smoke (2.11.11, electron/bootSmoke.cjs): real main window, exit 0 only
// when the app painted, the splash is gone and no inline script was blocked by the CSP.
// The explicit flag wins over a DESCALL_SMOKE=1 left in the environment (2.11.13: the
// release script's earlier quick smoke set it, so the boot smoke exited at once).
const smokeBoot = process.argv.includes('--descall-smoke-boot') || process.env.DESCALL_SMOKE === 'boot';
const smokeLaunch = !smokeBoot && (process.env.DESCALL_SMOKE === '1' || process.argv.includes('--descall-smoke'));
if (smokeLaunch || smokeBoot) {
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('disable-gpu');
  app.disableHardwareAcceleration();
}
// Repeated GPU process crashes turned hardware acceleration off for a while (gpuCrashPolicy.cjs).
// Must run before ready.
const gpuPolicy = require('./gpuCrashPolicy.cjs');
let gpuFallbackActive = smokeLaunch || smokeBoot;
if (!gpuFallbackActive) {
  try {
    const flag = fs.readFileSync(path.join(app.getPath('userData'), gpuPolicy.GPU_FALLBACK_FILE), 'utf8');
    if (gpuPolicy.fallbackFlagActive(flag, { now: Date.now(), electronVersion: process.versions.electron })) {
      app.disableHardwareAcceleration();
      gpuFallbackActive = true;
      log.warn('[gpu] hardware acceleration off: repeated GPU process crashes on an earlier run');
    }
  } catch (_) { /* no flag: hardware acceleration stays on */ }
}
const {
  cleanOldDescallSetups,
  isDescallSetupDownloadUrl,
  downloadDescallSetupViaElectron,
  bindSessionSetupDownloadCleanup,
  versionFromSetupFilename,
} = require('./setupDownloadsCleanup.cjs');
const {
  SPLASH_LOAD_TIMEOUT_MS,
  READY_FALLBACK_MS,
  BOOT_RETRY_STORAGES,
  shouldRetryLoad,
  nextLoadRetryDelay,
  shouldReloadAfterCrash,
  raceWithTimeout,
  PAINT_NUDGE_MS,
  paintWatchdogStep,
  shouldArmPaintWatchdog,
  appLooksPainted,
  SPLASH_RESCUE_MS,
  normalizeBootReport,
} = require('./bootWatchdog.cjs');
const { resolveDistFile, resolveLegacyAppFile } = require('./appProtocolPath.cjs');
const { readEncryptedFile, looksLikeJwt } = require('./tokenCrypto.cjs');
const { readClipboardImagePng } = require('./clipboardImage.cjs');
const { isPermissionAllowed, permissionUrl, writeClipboardText } = require('./clipboardText.cjs');
const { resolveDownloadPath, uniqueDownloadPath, isDownloadableUrl } = require('./safeDownload.cjs');
const { isAppUrl, isSafeExternalUrl, createSenderGuard, appOrigins } = require('./appTrust.cjs');
// Session token isolation (docs/desktop/token-isolation.md): the page holds a handle, main
// swaps the JWT in on requests to the exact API origins.
const { createTokenBroker } = require('./tokenBroker.cjs');
const { isSignupStatsUrl, signupStatsWindowOptions, isAdminPanelUrl, adminPanelWindowOptions } = require('./adminStatsWindow.cjs');
const { et, getLocale, initLocale, setUiLocale, onLocaleChange, namespaceForAll } = require('./mainI18n.cjs');
// Tray panel (draft B "Gelismis menu"): window in trayMenuWindow.cjs, rules in trayMenuModel.cjs.
const trayModel = require('./trayMenuModel.cjs');
// 4.2 taskbar jump list: Yeni mesaj, status, recent DMs (rules in jumpList.cjs).
const jumpList = require('./jumpList.cjs');
const { createTrayPanel } = require('./trayMenuWindow.cjs');
// Unread badge on the taskbar button / dock, every user (Discord-like "3", "9+").
const { createTaskbarBadge } = require('./taskbarBadge.cjs');
// Descall+ desktop features (gated by electron/premium/gate.cjs, modules in premium/features/).
const premium = require('./premium/index.cjs');
const premiumNotify = require('./premium/notifyHooks.cjs');
const { applyToastIdentity } = require('./premium/toastIdentity.cjs');
// Host hooks for premium modules that need main.cjs internals (multi_account partitions).
const premiumHooks = require('./premium/hostHooks.cjs');

// Logging
log.transports.file.level = 'info';
log.info('App starting...');

// Main-process errors (mainErrors.cjs): logged, never Electron's raw error dialog, and
// forwarded to the main window, whose Sentry client reports them (scrubbed of paths).
const { summarizeError, createErrorRelay } = require('./mainErrors.cjs');
const mainErrorRelay = createErrorRelay();
function reportMainError(err, kind) {
  const summary = summarizeError(err, kind);
  try { log.error(`[main] ${kind}: ${summary.name}: ${summary.message}\n${summary.stack}`); } catch (_) { /* ignore */ }
  mainErrorRelay.push(summary);
}
process.on('uncaughtException', (err) => reportMainError(err, 'uncaughtException'));
process.on('unhandledRejection', (reason) => reportMainError(reason, 'unhandledRejection'));
app.on('child-process-gone', (_event, details = {}) => {
  // GPU / utility / network service crashes: Chromium restarts most of them on its own.
  if (details.reason === 'clean-exit') return;
  log.warn(`[main] child process gone: ${details.type || '?'} ${details.reason || '?'} exit=${details.exitCode ?? '?'} ${details.serviceName || details.name || ''}`);
  if (details.reason === 'crashed' || details.reason === 'oom' || details.reason === 'launch-failed') {
    mainErrorRelay.push({ kind: 'child-process-gone', name: String(details.type || 'process'), message: `${details.reason} (exit ${details.exitCode ?? '?'})`, stack: '' });
  }
  if (gpuPolicy.isGpuCrash(details)) onGpuCrash();
});

// GPU process crash: repaint every window once Chromium has restarted it (a stale / black
// frame otherwise stays up); repeated crashes keep hardware acceleration off for the next
// starts and relaunch now unless a call is live (gpuCrashPolicy.cjs).
let gpuCrashTimes = [];
let gpuRelaunching = false;
function onGpuCrash() {
  const now = Date.now();
  let busy = false;
  try { busy = isBusyWithLiveSession(); } catch (_) { busy = false; }
  const plan = gpuPolicy.decideGpuRecovery({
    crashTimes: gpuCrashTimes,
    now,
    hardwareAccelerationDisabled: gpuFallbackActive,
    busy,
    relaunching: gpuRelaunching,
  });
  gpuCrashTimes = plan.crashTimes;
  if (plan.repaint) {
    setTimeout(() => {
      for (const win of BrowserWindow.getAllWindows()) {
        try { if (!win.isDestroyed()) win.webContents.invalidate(); } catch (_) { /* ignore */ }
      }
    }, gpuPolicy.REPAINT_DELAY_MS);
  }
  if (plan.persistFallback) {
    try {
      fs.writeFileSync(
        path.join(app.getPath('userData'), gpuPolicy.GPU_FALLBACK_FILE),
        gpuPolicy.serializeFallbackFlag({ now, electronVersion: process.versions.electron, crashes: plan.crashTimes.length }),
      );
      log.warn(`[gpu] ${plan.crashTimes.length} GPU crashes in a row: hardware acceleration off for the next starts`);
    } catch (err) {
      log.warn('[gpu] could not save the fallback flag:', err?.message || err);
      return; // without the flag a relaunch would come back with the same GPU path
    }
  }
  if (plan.relaunch) {
    gpuRelaunching = true;
    log.warn('[gpu] relaunching with hardware acceleration off');
    isQuitting = true;
    app.relaunch();
    app.quit();
  }
}
// Windows toast identity for Descall+ quick reply: AUMID = build.appId and a fixed
// toast activator CLSID, both also written on the NSIS Start Menu shortcut.
applyToastIdentity(app, { log });

// Standard scheme so packaged pages can call https APIs with webSecurity on.
// file:// cannot. Register before ready.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'descall',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

const MEDIA_PERMISSIONS = ['media', 'display-capture', 'screen', 'audioCapture', 'videoCapture', 'speaker-selection'];

function distRoot() {
  const candidates = [
    path.join(process.resourcesPath || '', 'dist'),
    path.join(app.getAppPath(), 'dist'),
    path.join(__dirname, 'dist'),
    path.join(__dirname, '..', 'dist'),
  ];
  return candidates.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) || null;
}

/** Web and mail links go to the OS browser / mail client; file:, custom schemes and the like never do. */
function openExternalSafely(url, why) {
  if (!isSafeExternalUrl(url)) {
    log.warn(`[nav] not opening ${why || 'link'}: ${String(url || '').slice(0, 120)}`);
    return false;
  }
  shell.openExternal(url).catch((err) => log.warn('[nav] openExternal failed:', err?.message || err));
  return true;
}

let cachedAppCsp = null;
/** Hashed CSP for the shipped index.html (cached), or the legacy policy if it cannot be read. */
function appDocumentCsp(root) {
  if (cachedAppCsp) return cachedAppCsp;
  try {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    cachedAppCsp = buildElectronCsp(html);
    log.info(`[csp] app document policy: ${inlineScriptHashes(html).length} inline script hashes${/\r/.test(html) ? ' (index.html has CR line endings, hashed as LF)' : ''}`);
  } catch (err) {
    log.warn('[csp] could not hash index.html, using the fallback policy:', err?.message || err);
    cachedAppCsp = buildElectronCsp(null);
  }
  return cachedAppCsp;
}

let descallProtocolHandler = null;
/** Same descall:// handler on another session (premium multi_account partitions). */
function registerAppProtocolOn(ses) {
  if (!descallProtocolHandler || !ses || ses === session.defaultSession) return false;
  ses.protocol.handle('descall', descallProtocolHandler);
  // The partition's own session token stays in main too (handle in the page).
  tokenBroker().install(ses);
  return true;
}

premiumHooks.set('registerAppProtocolOn', registerAppProtocolOn);
premiumHooks.set('mediaPermissions', MEDIA_PERMISSIONS);
// Media list plus clipboard-sanitized-write for the app origin only (clipboardText.cjs).
function appPermissionAllowed(webContents, permission, url) {
  return isPermissionAllowed(permission, permissionUrl(webContents, url), { mediaPermissions: MEDIA_PERMISSIONS, isAppUrl, isDev });
}
premiumHooks.set('permissionAllowed', appPermissionAllowed);

function registerDescallProtocol() {
  const root = distRoot();
  if (!root) return null;
  protocol.handle('descall', descallProtocolHandler = (request) => {
    try {
      const url = new URL(request.url);
      // SPA routes serve the app document (2.11.11), and the document's relative
      // ./assets and ./brand URLs resolve from any route depth: a reload on
      // descall://app/settings/shop asks for /settings/assets/… (2.13.1, appProtocolPath.cjs).
      const resolved = resolveDistFile(root, url.pathname, (p) => fs.existsSync(p));
      if (resolved.forbidden) return new Response('forbidden', { status: 403 });
      const filePath = resolved.filePath;
      if (!/\.html?$/i.test(filePath)) return net.fetch(pathToFileURL(filePath).href);
      // HTML documents carry the hashed CSP themselves, independent of webRequest coverage.
      return net.fetch(pathToFileURL(filePath).href).then((res) => {
        const headers = new Headers(res.headers);
        headers.set('Content-Security-Policy', appDocumentCsp(root));
        if (!headers.get('content-type')) headers.set('content-type', 'text/html; charset=utf-8');
        return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
      });
    } catch (err) {
      log.warn('[protocol] descall fetch failed:', err?.message || err);
      return new Response('bad request', { status: 400 });
    }
  });
  return root;
}

// ---- IPC sender validation (appTrust.cjs) ----------------------------------------------
// Sensitive channels (token, file system, download, settings, auth, updates, and every
// premium:* channel) accept a message only from the top frame of a Descall window whose
// URL has the app origin (descall://app, or the Vite origin in a dev run). Register them
// with trustedHandle / trustedOn, never with a bare ipcMain call.
/** True for the web contents of one of our app windows (main, Kayıt İstatistikleri, Yönetici Paneli). */
function isDescallWebContents(wc) {
  if ([mainWindow, signupStatsWindow, adminPanelWindow].some(
    (w) => w && !w.isDestroyed() && w.webContents === wc,
  )) return true;
  // Descall+ pop-outs, mini mode and PiP load the same app document and need the token.
  try {
    if (premium && premium.isAuxWindow && premium.isAuxWindow(wc)) return true;
    // Descall Ultra extra-account windows (multi_account, own session partition).
    const isAccount = premiumHooks.get('isAccountWebContents');
    return Boolean(isAccount && isAccount(wc));
  } catch (_) { return false; }
}
let senderGuard = null;
function getSenderGuard() {
  if (!senderGuard) senderGuard = createSenderGuard({ isDev, isKnownWebContents: isDescallWebContents, log });
  return senderGuard;
}
/** Throws E_UNTRUSTED_SENDER unless the message comes from an app page in a Descall window. */
function assertTrustedSender(event, channel = '') {
  getSenderGuard().assertTrustedSender(event, channel);
}
/** ipcMain.handle with the sender check first (an untrusted invoke rejects). */
function trustedHandle(channel, handler) {
  ipcMain.handle(channel, (event, ...args) => {
    assertTrustedSender(event, channel);
    return handler(event, ...args);
  });
}
/**
 * ipcMain.on with the sender check first. An untrusted message is dropped; for a sendSync
 * channel pass { sync: true, refused } so the renderer gets `refused` instead of hanging.
 */
function trustedOn(channel, handler, { sync = false, refused = null } = {}) {
  ipcMain.on(channel, (event, ...args) => {
    try {
      assertTrustedSender(event, channel);
    } catch (_) {
      if (sync) event.returnValue = refused;
      return undefined;
    }
    return handler(event, ...args);
  });
}

function tokenFilePath(event) {
  // A premium multi_account window (own session partition) keeps its own token file.
  const own = event ? premiumHooks.tokenFileForSender(event.sender) : null;
  return own || path.join(app.getPath('userData'), 'auth-token.bin');
}

// Renderer boot watchdog / "Tekrar dene" (index.html, 2.11.5): drop the service
// worker and Cache Storage plus the HTTP cache, then reload ignoring cache.
// The session (localStorage, IndexedDB, cookies, safeStorage token) is kept.
async function clearAndReloadRenderer(wc, why) {
  log.warn(`[boot] clean reload (${why})`);
  try { await wc.session.clearStorageData({ storages: BOOT_RETRY_STORAGES }); } catch (err) { log.warn('[boot] clear sw/cache storage failed:', err?.message || err); }
  try { await wc.session.clearCache(); } catch (err) { log.warn('[boot] clear http cache failed:', err?.message || err); }
  try { if (!wc.isDestroyed()) wc.reloadIgnoringCache(); } catch (_) { /* window gone */ }
}

ipcMain.on('app:boot-retry', async (event) => {
  const wc = event.sender;
  if (!mainWindow || mainWindow.isDestroyed() || wc !== mainWindow.webContents) return;
  log.warn('[boot] renderer asked for a boot retry');
  await clearAndReloadRenderer(wc, 'renderer-retry');
});

// Renderer boot milestones (2.11.9): index.html reports when the boot splash is
// really gone ('painted'), when its own watchdog fired, and when React mounted.
// They land in main.log, so a stuck start leaves evidence, and they feed the
// main-process paint watchdog in createMainWindow.
let rendererBoot = { painted: false, loadStartedAt: 0 };
ipcMain.on('app:boot-state', (event, payload) => {
  if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) return;
  const report = normalizeBootReport(payload);
  if (!report) return;
  const since = rendererBoot.loadStartedAt ? Date.now() - rendererBoot.loadStartedAt : null;
  log.info(`[boot] renderer ${report.phase} (page ${report.ms ?? '?'}ms, load+${since ?? '?'}ms)`);
  if (report.phase === 'app-mounted') smokeAppMounted = true;
  if (report.phase === 'inline-missing') {
    log.error('[boot] index.html inline boot scripts did not run (CSP hash mismatch?); React removes the splash itself');
  }
  if (report.phase === 'painted' || report.phase === 'forced-dismiss') {
    rendererBoot.painted = true;
    // The splash just went away: make sure Windows presents the new frame,
    // even if the window was minimized/occluded while it changed.
    try { mainWindow.webContents.invalidate(); } catch (_) { /* ignore */ }
  }
});

// UI language (LocaleContext → preload electronAPI.setLocale) on boot and on every
// change: tray menu, splash, dialogs, notification cards and the overlay follow it.
trustedOn('app:locale', (event, locale) => {
  const w = event?.sender ? BrowserWindow.fromWebContents(event.sender) : null;
  if (!w || (w !== mainWindow && w !== signupStatsWindow && w !== adminPanelWindow)) return;
  if (setUiLocale(String(locale || '').slice(0, 16))) log.info(`[i18n] main-process language: ${getLocale()}`);
});
// Tray panel state from the main page (src/lib/desktopTray.js, debounced): name, avatar,
// status, badges, voice toggles, shortcut hints, theme. Normalised and capped here.
trustedOn('tray:set-state', (event, raw) => {
  if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) return;
  const next = trayModel.normalizeAppState(raw);
  taskbarBadge.set(next.badgeCount);
  if (trayModel.sameAppState(next, trayAppState)) return;
  trayAppState = next;
  trayPanel?.refresh();
});
onLocaleChange(() => {
  rebuildTrayMenu?.();
  refreshOverlayLanguage();
});

// 4.2 Windows jump list from the main page (src/hooks/useNativeIntents.js, debounced).
let jumpListState = null;
let pendingJumpTask = jumpList.parseJumpTask(process.argv);
trustedOn('jumplist:set', (event, raw) => {
  if (process.platform !== 'win32') return;
  if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents) return;
  const next = jumpList.normalizeJumpListState(raw);
  if (jumpListState && jumpList.sameJumpListState(next, jumpListState)) return;
  jumpListState = next;
  try {
    const result = app.setJumpList(jumpList.buildJumpList(next, { exePath: process.execPath }));
    if (result && result !== 'ok') log.warn(`[jumplist] setJumpList: ${result}`);
  } catch (err) {
    log.warn('[jumplist] setJumpList failed:', err && err.message);
  }
});
// A cold start from a jump list entry: the page takes the task once it is ready.
trustedHandle('jumplist:take', () => {
  const task = pendingJumpTask;
  pendingJumpTask = null;
  return task;
});
function deliverJumpTask(task) {
  if (!task) return;
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
    mainWindow.webContents.send('jumplist:action', task);
  } else {
    pendingJumpTask = task;
  }
}

// Session token (Electron 45 async safeStorage through tokenCrypto.cjs, inside tokenBroker.cjs).
// These stay sendSync channels because secureToken.get() is synchronous in the renderer: the
// reply is sent when returnValue is assigned. get() answers an opaque handle, never the JWT,
// on a session whose request hook is installed (docs/desktop/token-isolation.md); main puts
// the token on requests to the API origins only.
const tokenFileBySession = new WeakMap();
/** Token file of a session: the main one, a Descall+ account partition's own, or null. */
function tokenFileForSession(ses) {
  if (!ses) return null;
  if (ses === session.defaultSession) return path.join(app.getPath('userData'), 'auth-token.bin');
  if (tokenFileBySession.has(ses)) return tokenFileBySession.get(ses);
  const fn = premiumHooks.get('tokenFileForSession');
  let file = null;
  try { file = (fn && fn(ses)) || null; } catch (_) { file = null; }
  if (file) tokenFileBySession.set(ses, file);
  return file;
}
let tokenBrokerInstance = null;
function tokenBroker() {
  if (!tokenBrokerInstance) {
    tokenBrokerInstance = createTokenBroker({
      fs,
      safeStorage,
      userDataDir: app.getPath('userData'),
      appVersion: app.getVersion(),
      appOrigins: appOrigins({ isDev }),
      fileForSession: tokenFileForSession,
      log,
    });
  }
  return tokenBrokerInstance;
}
function senderSession(event) {
  try { return event?.sender?.session || null; } catch (_) { return null; }
}

trustedOn('secure-token:get', async (event) => {
  try {
    event.returnValue = await tokenBroker().get(tokenFilePath(event), senderSession(event));
  } catch (err) {
    log.warn('[secure-token] read failed:', err?.message || err);
    event.returnValue = null;
  }
}, { sync: true, refused: null });

trustedOn('secure-token:set', async (event, token) => {
  try {
    event.returnValue = await tokenBroker().set(tokenFilePath(event), token);
  } catch (err) {
    log.warn('[secure-token] write failed:', err?.message || err);
    event.returnValue = false;
  }
}, { sync: true, refused: false });

trustedOn('secure-token:clear', (event) => {
  if (!premiumHooks.tokenFileForSender(event.sender)) premium.gate.reset();
  try {
    event.returnValue = tokenBroker().clear(tokenFilePath(event));
  } catch {
    event.returnValue = false;
  }
}, { sync: true, refused: false });

// The boot /auth/me answered DESKTOP_HANDLE_UNRESOLVED (the server got a handle, so the hook
// did not run). True = raw tokens from now on for this app version, the page reloads; false
// once the hook has resolved a request this run (no way back to the JWT for a page script).
trustedOn('secure-token:report-unresolved', (event) => {
  try {
    event.returnValue = tokenBroker().reportUnresolved(tokenFilePath(event), senderSession(event));
  } catch {
    event.returnValue = false;
  }
}, { sync: true, refused: false });

// Background / tray: keep the renderer fully awake so socket events keep
// arriving and the message sound can play without a prior click (the app
// can boot straight into the tray with no user gesture at all).
try {
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-background-timer-throttling');
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  // Frameless windows are often marked occluded, so document.hidden stays
  // true while the user is looking at the app. Chromium then skips
  // backdrop-filter entirely and the glass shell paints as flat dark.
  // Chrome on the same page does not do this. Do not set transparent:true
  // on Windows — a layered window skips the DWM taskbar inset.
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
  // Linux compositors drop in-page backdrop-filter unless this is set
  // before ready. Windows stays a normal framed client (see createMainWindow):
  // a layered transparent window skips the DWM taskbar inset.
  if (process.platform === 'linux') {
    app.commandLine.appendSwitch('enable-transparent-visuals');
  }
} catch (_) { /* ignore */ }

ipcMain.on('native-theme:reduced-transparency', (event) => {
  try {
    event.returnValue = Boolean(nativeTheme.prefersReducedTransparency);
  } catch (_) {
    event.returnValue = false;
  }
});

try {
  nativeTheme.on('updated', () => {
    let value = false;
    try { value = Boolean(nativeTheme.prefersReducedTransparency); } catch (_) { value = false; }
    for (const win of BrowserWindow.getAllWindows()) {
      try {
        if (!win.isDestroyed()) win.webContents.send('native-theme:reduced-transparency-changed', value);
      } catch (_) { /* ignore */ }
    }
  });
} catch (_) { /* ignore */ }

// Auto-updater — NSIS Setup installs always track the newest GitHub release.
// Portable .exe cannot self-update; users must install Setup once.
//
// Feed uses generic "latest/download" URLs (not GitHub Releases API) so
// Render/desktop clients are not blocked by API rate limits.
autoUpdater.logger = log;
autoUpdater.logger.transports.file.level = 'info';
// Downloads go through beginUpdateDownload (updateDeferral decideUpdateDownload): never
// during a game or right after one (Dec 2026, owner report: ping rose in matches because the
// release downloaded under the player). With autoDownload the 5-minute check, the blur check
// and the splash gate all pulled the full installer whatever was running.
autoUpdater.autoDownload = false;
// Do not let electron-updater spawn NSIS from inside this process. The
// recovery launcher starts the installer only after Descall.exe has exited,
// so ffmpeg.dll is not replaced while it is still mapped (0xc000007b).
autoUpdater.autoInstallOnAppQuit = false;
autoUpdater.allowPrerelease = false;
autoUpdater.allowDowngrade = false;
// Full Setup download is more reliable than delta/blockmap across jumps
autoUpdater.disableDifferentialDownload = true;
// App is not code-signed — signature checks would block every update
if (process.platform === 'win32') {
  try {
    autoUpdater.verifyUpdateCodeSignature = false;
  } catch (_) { /* older electron-updater */ }
}

const UPDATE_FEED_URL =
  'https://github.com/DemirSarpKurtlar/Descall/releases/latest/download/';

try {
  autoUpdater.setFeedURL({
    provider: 'generic',
    url: UPDATE_FEED_URL,
    channel: 'latest',
  });
  log.info('[updater] feed =', UPDATE_FEED_URL);
} catch (err) {
  log.warn('[updater] setFeedURL(generic) failed, falling back to github provider:', err?.message);
  try {
    autoUpdater.setFeedURL({
      provider: 'github',
      owner: 'DemirSarpKurtlar',
      repo: 'Descall',
    });
  } catch (err2) {
    log.warn('[updater] setFeedURL(github) also failed:', err2?.message);
  }
}

// A damaged install without resources/app-update.yml could check but never download (ENOENT
// in the download helper, unhandled rejection, stuck on its old version): give the updater
// the same config from userData (updateConfig.cjs).
if (app.isPackaged) {
  try {
    const cfg = ensureUpdateConfig({
      resourcesPath: process.resourcesPath,
      userDataPath: app.getPath('userData'),
      feedUrl: UPDATE_FEED_URL,
      fs,
    });
    if (cfg.fallback) {
      if (cfg.path) autoUpdater.updateConfigPath = cfg.path;
      log.warn('[updater] resources/app-update.yml missing; config', cfg.path ? 'written to userData' : `unavailable (${cfg.error || 'no path'})`);
    }
  } catch (err) {
    log.warn('[updater] update config check failed:', err?.message || err);
  }
}


function resolveAppIcon() {
  const candidates = [
    path.join(__dirname, 'icon.ico'),
    path.join(__dirname, 'icon.png'),
    path.join(__dirname, '../public/icon.png'),
    path.join(process.resourcesPath || '', 'dist', 'icon.png'),
    path.join(process.resourcesPath || '', 'app.asar.unpacked', 'electron', 'icon.ico'),
  ];
  for (const p of candidates) {
    try { if (p && fs.existsSync(p)) return p; } catch (_) {}
  }
  return undefined;
}

let updateReady = false;
let updateVersion = null;
let downloadedInstallerPath = null;
let downloadedInstallerSize = null;
let updateCheckTimer = null;
let updateRetryTimer = null;
let installTimer = null;
let installWaitTimer = null;
let updateCheckInFlight = false;
/** A download the renderer is showing progress for (update:error then carries phase 'download'). */
let updateDownloadActive = false;
let lastUpdateCheckError = null;
let powerHooksBound = false;
/** Renderer-reported voice session. Overlay visibility is OR'd in at read time. */
let voiceBusyFromRenderer = false;
/** Renderer: unsent composer text / upload / recording (2.11.1). */
let userBusyFromRenderer = false;
/** OS session lock. Input-idle time is read from powerMonitor on each decision. */
let sessionLocked = false;
/** Renderer: a known game is running (activity scan). OR'd with the OS full-screen probe. */
let gameFromRenderer = false;
/**
 * Windows "a full-screen app / game is in front" (SHQueryUserNotificationState).
 * Asked only while a staged update would otherwise install (evaluatePendingUpdate).
 */
const fullscreenProbe = createFullscreenProbe({
  execFile: require('child_process').execFile,
  lowerPriority: (pid) => {
    const os = require('os');
    os.setPriority(pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
  },
  log,
});
/** Automatic installs a full-screen game must be able to hold (updateDeferral.cjs). */
const GAME_HOLDABLE_REASONS = new Set(['call-grace-elapsed', 'system-idle', 'background-quiet']);
/**
 * Main's own process scan (gameProcessRules.cjs): at the splash gate (no renderer yet) and
 * before / during an automatic download. Counts for MAIN_GAME_SCAN_TTL_MS only.
 */
let mainGameScan = { at: 0, found: false };
const MAIN_GAME_SCAN_TTL_MS = 60 * 1000;
/** Game exes the renderer reported before (userData/known-games.json). */
let knownGames = null;
let knownGamesSaveTimer = null;
/** Last moment a game / full-screen app was seen (decideUpdateDownload settle window). */
let lastGamingAt = null;
/** The automatic download running now (cancelled when a game starts). */
let downloadToken = null;
let downloadWatchTimer = null;
let heldDownloadTimer = null;
let lastDownloadHold = null;
/** The check in flight is the user's own (Settings > Desktop app "Check"). */
let checkUserAsked = false;
/** The splash gate let a game hold its download: open the app instead of waiting. */
let prelaunchDownloadHeld = null;
/** Started with the splash gate: is a game already open (scan + full-screen state)? */
let startupGameCheck = null;
let deferral = createDeferralState();
let lastHoldReason = null;
let installStarted = false;
/** Discord-style gate: splash stays up until check finishes / update installs. */
let prelaunchActive = false;
let prelaunchResolvers = null;
let mainLaunchStarted = false;
const UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1000; // every 5 minutes while running (incl. background/tray)
const UPDATE_INSTALL_POLL_MS = 5 * 1000;         // re-evaluate grace / idle / background
const PRELAUNCH_CHECK_TIMEOUT_MS = 25 * 1000;
const PRELAUNCH_DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;
const PRELAUNCH_OPEN_NOW_AFTER_MS = 12 * 1000;


/** Quietly prune older Descall-Setup-*.exe from the user's Downloads (Electron-only). */
function pruneOldSetupDownloads(reason, keepVersion) {
  try {
    const keep = keepVersion || updateVersion || (app.isPackaged ? app.getVersion() : null);
    const result = cleanOldDescallSetups({ app, keepVersion: keep, log });
    if (result?.deleted?.length) {
      log.info(`[setup-cleanup] ${reason}: removed ${result.deleted.length} old installer(s), kept=${result.kept || '(none)'}`);
    } else {
      log.info(`[setup-cleanup] ${reason}: no old installers to remove (kept=${result?.kept || '(none)'})`);
    }
  } catch (err) {
    log.warn(`[setup-cleanup] ${reason} failed:`, err?.message || err);
  }
}

function startUpdateInstall(reason, { forceRun } = {}) {
  const installerPath = downloadedInstallerPath || autoUpdater.downloadedUpdateHelper?.file || null;
  if (process.platform !== 'win32') {
    autoUpdater.quitAndInstall(true, true);
    return true;
  }
  launchUpdateAfterExit({
    installerPath,
    expectedSize: downloadedInstallerSize,
    bootOkPath: path.join(app.getPath('userData'), 'boot-ok'),
    version: updateVersion || app.getVersion(),
    forceRun: Boolean(forceRun),
    productExe: 'Descall.exe',
    log,
  });
  log.info(`[updater] ${reason}: installer staged, waiting for this process to exit`);
  return true;
}

function applyDownloadedUpdate(reason = 'auto', { allowDuringCall = false } = {}) {
  if (installStarted) return true;
  if (!updateReady || !app.isPackaged) return false;
  // Last line of defense for every automatic path, including anything that
  // used to install immediately. Explicit confirm and the pre-window splash
  // gate opt in. A normal quit installs from before-quit, after DLLs unmap.
  if (!allowDuringCall && isBusyWithLiveSession()) {
    log.info(`[updater] install blocked — voice session active (${reason})`);
    return false;
  }
  log.info(`[updater] install (${reason}) → v${updateVersion || '?'}`);
  installStarted = true;
  isQuitting = true;
  try {
    startUpdateInstall(reason, { forceRun: true });
    app.quit();
    return true;
  } catch (err) {
    log.error('[updater] install failed:', err?.message || err);
    installStarted = false;
    isQuitting = false;
    return false;
  }
}

function isAppInBackground() {
  try {
    if (!mainWindow || mainWindow.isDestroyed()) return true; // tray / no window
    if (!mainWindow.isVisible() || mainWindow.isMinimized()) return true;
    if (!mainWindow.isFocused()) return true;
    return false;
  } catch (_) {
    return true;
  }
}

/**
 * Busy when the renderer says so (DM / group / server voice, including an
 * incoming ring) OR the always-on-top voice overlay is up. Either signal
 * blocks an automatic restart. Defaults to not-busy; a crashed or reloaded
 * renderer clears the flag (see bindVoiceBusyLifecycle).
 */
function isBusyWithLiveSession() {
  try {
    return voiceBusyFromRenderer || isOverlayWindowVisible();
  } catch (_) {
    return voiceBusyFromRenderer;
  }
}

function readSystemIdleMs() {
  try {
    const seconds = powerMonitor.getSystemIdleTime();
    const n = Number(seconds);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.round(n * 1000);
  } catch (_) {
    return 0;
  }
}

function syncDeferralSignals(now = Date.now()) {
  const busy = isBusyWithLiveSession();
  if (busy !== deferral.voiceBusy) {
    deferral = applyDeferralEvent(deferral, { type: 'voice-busy', busy, now });
  }
  if (userBusyFromRenderer !== deferral.userBusy) {
    deferral = applyDeferralEvent(deferral, { type: 'user-busy', busy: userBusyFromRenderer, now });
  }
  const gaming = gamingNow(now);
  if (gaming !== deferral.gaming) {
    deferral = applyDeferralEvent(deferral, { type: 'gaming', busy: gaming, now });
  }
  deferral = applyDeferralEvent(deferral, {
    type: 'presence',
    now,
    appInBackground: isAppInBackground(),
    systemIdleMs: readSystemIdleMs(),
    sessionLocked,
    prelaunch: prelaunchActive,
  });
}

function knownGameList() {
  if (knownGames) return knownGames;
  try {
    knownGames = gameRules.parseKnownGames(fs.readFileSync(path.join(app.getPath('userData'), gameRules.KNOWN_GAMES_FILE), 'utf8'));
  } catch (_) {
    knownGames = [];
  }
  return knownGames;
}

/** The renderer saw these games running: remember them for the next cold start. */
function learnKnownGames(exes) {
  const before = knownGameList();
  const next = gameRules.mergeKnownGames(before, exes);
  if (next.length === before.length && next.every((g, i) => g === before[i])) return;
  // Same set, only reordered: not worth a write.
  const sameSet = next.length === before.length && next.every((g) => before.includes(g));
  knownGames = next;
  if (sameSet || knownGamesSaveTimer) return;
  knownGamesSaveTimer = setTimeout(() => {
    knownGamesSaveTimer = null;
    try {
      fs.writeFileSync(path.join(app.getPath('userData'), gameRules.KNOWN_GAMES_FILE), gameRules.serializeKnownGames(knownGames), 'utf8');
    } catch (err) {
      log.warn('[updater] known games not saved:', err?.message || err);
    }
  }, 5000);
}

/**
 * A game or full-screen app runs: the renderer's activity scan, Windows' full-screen state
 * (fullscreenProbe, last answer), or, before the renderer reported, main's own scan.
 */
function gamingNow(now = Date.now()) {
  const scanned = mainGameScan.found && now - mainGameScan.at < MAIN_GAME_SCAN_TTL_MS;
  const gaming = gameFromRenderer || fullscreenProbe.peek(now).busy || scanned;
  if (gaming) lastGamingAt = now;
  return gaming;
}

/** Main's own process scan (tasklist, once): a known / Unreal / anti-cheat game exe. */
async function scanForGameInMain() {
  mainGameScan = { ...mainGameScan, at: Date.now() };
  let found = null;
  try {
    found = gameRules.findRunningGame(await getRawProcessList(), knownGameList());
  } catch (_) {
    found = null;
  }
  if (found && !mainGameScan.found) log.info(`[updater] game running (main scan): ${found}`);
  mainGameScan = { at: Date.now(), found: Boolean(found) };
  return mainGameScan.found;
}

/** A main scan older than half its life (and no game from the renderer): scan again. */
function mainGameScanDue(now = Date.now()) {
  return !gameFromRenderer && now - mainGameScan.at >= MAIN_GAME_SCAN_TTL_MS / 2;
}

/** Cold start: a game already open? Process scan and the full-screen state, at most ~5 s. */
function checkGamingAtStart() {
  // Whatever finished within the time counts (a slow PowerShell does not hold the splash).
  return raceWithTimeout(Promise.all([scanForGameInMain(), fullscreenProbe.refresh()]), 5000).then(() => gamingNow());
}

function stopDownloadGameWatch() {
  if (downloadWatchTimer) clearInterval(downloadWatchTimer);
  downloadWatchTimer = null;
}

/**
 * While an automatic download runs: a game that starts cancels it (electron-updater drops the
 * partial file); the held retry downloads again after the game. Cheap signals every 2 s, a
 * fresh full-screen answer at most once a minute, and main's own scan every 30 s while there
 * is no renderer (splash gate).
 */
function startDownloadGameWatch() {
  stopDownloadGameWatch();
  downloadWatchTimer = setInterval(() => {
    if (!downloadToken) { stopDownloadGameWatch(); return; }
    if (fullscreenProbe.due()) fullscreenProbe.refresh();
    if (mainGameScanDue()) scanForGameInMain();
    if (!gamingNow()) return;
    log.info('[updater] download stopped: a game started');
    try { downloadToken.cancel(); } catch (_) { /* already done */ }
  }, DOWNLOAD_GAME_WATCH_MS);
}

function scheduleHeldDownloadRetry() {
  if (heldDownloadTimer) return;
  heldDownloadTimer = setTimeout(() => {
    heldDownloadTimer = null;
    beginUpdateDownload('game-recheck', { userAsked: false });
  }, GAMING_RECHECK_MS);
}

/** The splash gate stops waiting for a download a game holds: the app opens now. */
function releasePrelaunchForGame(reason) {
  if (!prelaunchActive) return;
  prelaunchDownloadHeld = reason;
  resolvePrelaunch({ type: 'held', reason });
}

/**
 * A release was found (update-available): download it now, or wait for the game to end
 * (decideUpdateDownload). The user's own Check downloads whatever runs.
 */
let downloadDeciding = false;
async function beginUpdateDownload(why, { userAsked = false } = {}) {
  if (updateReady || downloadToken || downloadDeciding || !app.isPackaged) return;
  downloadDeciding = true;
  try {
    await decideAndDownload(why, userAsked);
  } finally {
    downloadDeciding = false;
  }
}

async function decideAndDownload(why, userAsked) {
  if (prelaunchActive && startupGameCheck) await startupGameCheck;
  // Fresh readings before an automatic download: the full-screen state (one hidden read, at
  // most once a minute) and main's own scan (a game the renderer does not report, e.g. with
  // every activity display switched off, when the renderer does not scan at all).
  if (!userAsked) {
    await Promise.all([
      fullscreenProbe.due() ? fullscreenProbe.refresh() : null,
      mainGameScanDue() ? scanForGameInMain() : null,
    ]);
  }
  if (updateReady || downloadToken) return;
  const now = Date.now();
  const gaming = gamingNow(now);
  const decision = decideUpdateDownload({ userAsked, gaming, lastGamingAt, now });
  if (prelaunchActive && decidePrelaunchGate({ gaming }).action === 'skip') {
    log.info('[updater] splash gate skipped: a game is running');
    releasePrelaunchForGame('gaming');
  }
  if (decision.action !== 'download') {
    if (lastDownloadHold !== decision.reason) {
      log.info(`[updater] v${updateVersion || '?'} download waits (${why}): ${decision.reason}`);
      lastDownloadHold = decision.reason;
    }
    releasePrelaunchForGame(decision.reason);
    scheduleHeldDownloadRetry();
    return;
  }
  lastDownloadHold = null;
  if (heldDownloadTimer) { clearTimeout(heldDownloadTimer); heldDownloadTimer = null; }
  const token = new CancellationToken();
  downloadToken = token;
  if (!prelaunchActive) {
    updateDownloadActive = true;
    mainWindow?.webContents?.send('update:downloading', { version: updateVersion });
  }
  if (!userAsked) startDownloadGameWatch();
  log.info(`[updater] downloading v${updateVersion || '?'} (${why}${userAsked ? ', user asked' : ''})`);
  try {
    await autoUpdater.downloadUpdate(token);
  } catch (err) {
    if (token.cancelled) {
      // 'held': the renderer drops its download card quietly (desktopUpdateState.js).
      updateDownloadActive = false;
      mainWindow?.webContents?.send('update:error', { message: '', phase: 'held' });
      releasePrelaunchForGame('gaming');
      scheduleHeldDownloadRetry();
    } else {
      log.warn('[updater] download failed:', err?.message || err);
    }
  } finally {
    if (downloadToken === token) downloadToken = null;
    stopDownloadGameWatch();
  }
}

function noteUpdateReady() {
  syncDeferralSignals();
  deferral = applyDeferralEvent(deferral, { type: 'update-ready', now: Date.now() });
}

/**
 * Crash, reload, or window close. The call cannot survive the renderer, so
 * busy goes back to false. If a call was up, the post-call grace still runs
 * so we don't restart in the same instant the process died.
 */
function resetVoiceBusyFromLifecycle(why) {
  const wasBusy = isBusyWithLiveSession() || deferral.voiceBusy;
  log.info(`[updater] voice-busy reset (${why}) wasBusy=${wasBusy}`);
  try { hideOverlayWindow(); } catch (_) { /* overlay already gone */ }
  voiceBusyFromRenderer = false;
  userBusyFromRenderer = false;
  gameFromRenderer = false;
  deferral = applyDeferralEvent(deferral, { type: 'user-busy', busy: false, now: Date.now() });
  if (!wasBusy) return;
  deferral = applyDeferralEvent(
    { ...deferral, voiceBusy: true },
    { type: 'reset-voice', now: Date.now() },
  );
}

function bindVoiceBusyLifecycle(win) {
  if (!win || win.isDestroyed?.()) return;
  const contents = win.webContents;
  // The first did-finish-load is the initial document. Busy is still false
  // and the renderer reports after React mounts. Later loads are reloads —
  // the call died with the old page, so the flag must not stay stuck.
  let mainFrameLoads = 0;
  contents.on('render-process-gone', () => resetVoiceBusyFromLifecycle('render-process-gone'));
  contents.on('did-finish-load', () => {
    mainFrameLoads += 1;
    if (mainFrameLoads === 1) return;
    resetVoiceBusyFromLifecycle('did-finish-load');
  });
  win.on('closed', () => resetVoiceBusyFromLifecycle('closed'));
}

function installQuietly(reason) {
  // Re-check at the door. A call that started after the scheduler said "go"
  // must not be cut, and this must not flip the relaunch-to-background flag
  // when we bail out.
  if (isBusyWithLiveSession()) {
    log.info(`[updater] quiet install refused — live voice session (${reason})`);
    return false;
  }
  if (userBusyFromRenderer) {
    log.info(`[updater] quiet install refused — typing/uploading (${reason})`);
    return false;
  }
  // Come back exactly as backgrounded: minimized stays minimized (taskbar
  // button, unfocused), tray-hidden stays hidden. Either way nothing is
  // raised and nothing takes focus.
  let mode = 'hidden';
  try {
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) mode = 'minimized';
  } catch (_) { /* ignore */ }
  const previousBackground = startInBackgroundMode();
  setUpdaterRelaunch(true);
  setStartInBackground(true, mode);
  const installed = applyDownloadedUpdate(reason);
  if (!installed) {
    // A call slipped in, or quitAndInstall threw. Don't leave the next
    // launch stuck in the tray because of an install that never happened.
    setUpdaterRelaunch(false);
    if (previousBackground) setStartInBackground(true, previousBackground);
    else setStartInBackground(false);
  }
  return installed;
}

function evaluatePendingUpdate(reason) {
  if (!updateReady || installStarted) {
    if (!updateReady && installWaitTimer) {
      clearInterval(installWaitTimer);
      installWaitTimer = null;
    }
    return { action: 'wait', reason: 'no-update' };
  }
  // Splash: no window and no call yet. Do not wait out a grace period, but never restart
  // under a game that started during the download.
  if (prelaunchActive && !gamingNow()) {
    applyDownloadedUpdate('prelaunch', { allowDuringCall: true });
    return { action: 'install', reason: 'prelaunch' };
  }
  if (!app.isPackaged) return { action: 'wait', reason: 'unpackaged' };

  syncDeferralSignals();
  let decision = decideUpdateInstall({ ...deferral, now: Date.now() });
  // Before a quiet install (or while only an old full-screen answer holds it),
  // ask Windows whether a game / full-screen app is in front now. One hidden
  // PowerShell read, at most once a minute, only while an update is staged.
  const probeMatters = (decision.action === 'install' && GAME_HOLDABLE_REASONS.has(decision.reason))
    || (decision.reason === 'gaming' && !gameFromRenderer);
  if (probeMatters && fullscreenProbe.due()) {
    fullscreenProbe.refresh().then((busy) => {
      log.info(`[updater] full-screen probe: ${busy ? 'game / full-screen app in front' : 'clear'} (state ${fullscreenProbe.peek().state ?? 'unknown'})`);
      evaluatePendingUpdate('fullscreen-probe');
    });
    decision = { action: 'wait', reason: 'fullscreen-check' };
  }
  if (decision.action !== 'install') {
    if (lastHoldReason !== decision.reason) {
      log.info(`[updater] holding staged update (${decision.reason})`);
      lastHoldReason = decision.reason;
    }
    return decision;
  }

  // Re-read busy / idle / grace immediately before install. A call that
  // started during the grace window (or during this tick) cancels it.
  syncDeferralSignals();
  const again = decideUpdateInstall({ ...deferral, now: Date.now() });
  if (again.action !== 'install') {
    log.info(`[updater] install re-check aborted (${again.reason}) was ${decision.reason}`);
    lastHoldReason = again.reason;
    return again;
  }

  lastHoldReason = null;
  log.info(`[updater] applying staged update (${again.reason} via ${reason})`);
  const installed = installQuietly(again.reason);
  if (!installed && isBusyWithLiveSession()) {
    syncDeferralSignals();
    queueSilentInstallRetry();
  }
  return again;
}

/** Keep evaluating until the update is installed or discarded. */
function queueSilentInstallRetry() {
  if (installWaitTimer) return;
  installWaitTimer = setInterval(() => {
    evaluatePendingUpdate('poll');
  }, UPDATE_INSTALL_POLL_MS);
}

function scheduleSilentInstall() {
  if (installTimer) {
    clearTimeout(installTimer);
    installTimer = null;
  }
  if (!updateReady) return;
  // Splash/prelaunch: install before the main window exists (no focus steal), unless a game
  // started meanwhile (then it waits like any staged update).
  if (prelaunchActive && !gamingNow()) {
    applyDownloadedUpdate('prelaunch', { allowDuringCall: true });
    return;
  }
  if (!app.isPackaged) return;

  noteUpdateReady();
  queueSilentInstallRetry();
  evaluatePendingUpdate('staged');
}

/**
 * Tray "Güncelle ve Çık" and the in-app Restart button. A live call is not
 * cut silently — the renderer shows a confirm dialog. Quitting the app
 * without this prompt still applies the update from before-quit, after this
 * process has exited. Windows does not spawn NSIS from inside the app.
 */
function requestExplicitInstall(reason) {
  if (!updateReady) {
    isQuitting = true;
    app.relaunch();
    app.quit();
    return { installing: false, relaunch: true };
  }
  syncDeferralSignals();
  if (isBusyWithLiveSession()) {
    log.info(`[updater] explicit restart (${reason}) while voice-busy — asking confirmation`);
    try { showMainWindow(); } catch (_) { /* window not up yet */ }
    try {
      mainWindow?.webContents?.send('update:confirm-restart', {
        version: updateVersion,
        reason,
      });
    } catch (_) { /* renderer gone — do not install */ }
    return { needsConfirm: true, installing: false };
  }
  const installed = applyDownloadedUpdate(reason, { allowDuringCall: false });
  return { installing: installed, needsConfirm: false };
}

function checkForAppUpdates(reason = 'manual') {
  if (!app.isPackaged) {
    log.info(`[updater] skip check (${reason}) — not packaged`);
    return Promise.resolve(null);
  }
  if (updateReady) {
    log.info(`[updater] skip check (${reason}) — update already downloaded, waiting for quit/next launch`);
    return Promise.resolve(null);
  }
  if (updateCheckInFlight) {
    log.info(`[updater] skip check (${reason}) — already in flight`);
    return Promise.resolve(null);
  }
  if (downloadToken) {
    // A Check while the release downloads: say it is coming, not "up to date".
    return Promise.resolve({ updateInfo: updateVersion ? { version: updateVersion } : null, isUpdateAvailable: true });
  }
  updateCheckInFlight = true;
  checkUserAsked = isUserCheck(reason);
  log.info(`[updater] checking for updates (${reason})… current=${app.getVersion()} feed=${UPDATE_FEED_URL}`);
  return autoUpdater.checkForUpdates()
    .then((result) => {
      lastUpdateCheckError = null;
      if (updateRetryTimer) {
        clearTimeout(updateRetryTimer);
        updateRetryTimer = null;
      }
      const next = result?.updateInfo?.version;
      if (next) log.info(`[updater] check result: latest=${next}`);
      // autoDownload is off (beginUpdateDownload starts it); a downloadPromise from an older
      // updater still gets a catch (electron-updater reports the failure through 'error').
      guardDownloadPromise(result, (err) => log.warn('[updater] auto-download failed:', err?.message || err));
      return result;
    })
    .catch((err) => {
      lastUpdateCheckError = String(err?.message || err || 'check failed').slice(0, 200);
      log.error(`[updater] check failed (${reason}):`, err?.message || err);
      if (!updateRetryTimer && !prelaunchActive) {
        updateRetryTimer = setTimeout(() => {
          updateRetryTimer = null;
          checkForAppUpdates('retry');
        }, 2 * 60 * 1000);
      }
      return null;
    })
    .finally(() => {
      updateCheckInFlight = false;
    });
}

function scheduleBackgroundUpdateChecks() {
  if (!app.isPackaged) return;
  if (updateCheckTimer) clearInterval(updateCheckTimer);

  // Keep polling while running — including minimized, unfocused, and tray.
  updateCheckTimer = setInterval(() => checkForAppUpdates('interval-5m'), UPDATE_CHECK_INTERVAL_MS);
  setTimeout(() => checkForAppUpdates('post-open'), 45 * 1000);

  if (!powerHooksBound) {
    powerHooksBound = true;
    try {
      powerMonitor.on('resume', () => {
        setTimeout(() => checkForAppUpdates('resume'), 5 * 1000);
      });
      powerMonitor.on('lock-screen', () => {
        sessionLocked = true;
        evaluatePendingUpdate('lock-screen');
      });
      powerMonitor.on('unlock-screen', () => {
        sessionLocked = false;
        setTimeout(() => checkForAppUpdates('unlock'), 5 * 1000);
      });
    } catch (err) {
      log.warn('[updater] powerMonitor hooks unavailable:', err?.message);
    }
  }
}

function updateSplash(payload) {
  if (!splashWindow || splashWindow.isDestroyed()) return;
  try {
    const js = `window.__splashUpdate && window.__splashUpdate(${JSON.stringify(payload)});`;
    splashWindow.webContents.executeJavaScript(js, true).catch(() => {});
  } catch (_) { /* ignore */ }
}

function resolvePrelaunch(outcome) {
  if (!prelaunchResolvers) return;
  const { resolve } = prelaunchResolvers;
  prelaunchResolvers = null;
  resolve(outcome);
}

// Paths
// A packaged build is never a dev run, whatever NODE_ENV says: with NODE_ENV=development set
// globally (common on developer PCs) the installed app loaded localhost:5173 and trusted it
// with the session token (polish pass).
const isDev = !app.isPackaged && process.env.NODE_ENV === 'development';
/** Yönetici › Kayıt İstatistikleri window (electron/adminStatsWindow.cjs). */
let signupStatsWindow = null;
/** Yönetici Paneli window (3.1): the whole admin panel, main window stays usable. */
let adminPanelWindow = null;
const isPackaged = app.isPackaged;

/** DevTools: dev runs, or a packaged build with userData/devtools-enabled (windowKeys.cjs). */
let devToolsAllowedCache = null;
function canOpenDevTools() {
  if (devToolsAllowedCache === null) {
    let userDataDir = '';
    try { userDataDir = app.getPath('userData'); } catch (_) { userDataDir = ''; }
    devToolsAllowedCache = devToolsAllowed({ isPackaged: app.isPackaged, userDataDir, existsSync: fs.existsSync });
  }
  return devToolsAllowedCache;
}
// Packaged builds without the opt-in: any DevTools that open anyway (a stray shortcut, a
// premium window) close at once, in every window of the app.
app.on('web-contents-created', (_event, contents) => {
  // Every window keeps its own zoom. Chromium shares a zoom per origin by default, so the
  // admin panel / Kayıt İstatistikleri window (same descall://app origin) zooming itself out
  // to fit a narrow window shrank the main window too, and the main window never noticed.
  try { contents.setZoomMode('isolated'); } catch (_) { /* older Electron */ }
  contents.on('devtools-opened', () => {
    if (canOpenDevTools()) return;
    try { contents.closeDevTools(); } catch (_) { /* gone */ }
  });
});

let mainWindow = null;
let splashWindow = null;
let tray = null;
let rebuildTrayMenu = null;
let isQuitting = false;
/** Tray panel (Windows): created with the tray icon; the native menu stays as its fallback. */
let trayPanel = null;
/** Latest tray state from the main page (electronAPI.setTrayState), normalised. */
let trayAppState = trayModel.normalizeAppState({});
/** Taskbar overlay / dock badge: the count is the page's badgeCount (tray state). */
const taskbarBadge = createTaskbarBadge({
  electron: { app, nativeImage, screen },
  getWindow: () => mainWindow,
  describe: (n) => et('tray.unread', { count: n }),
  log,
});
/** Tray panel "Mute notifications": desktop cards stay quiet until this time (ms, 0 = off). */
let notifSnoozeUntil = 0;
const NOTIF_SNOOZE_FILE = () => path.join(app.getPath('userData'), 'notification-snooze.json');

function loadNotifSnooze() {
  try {
    const raw = JSON.parse(fs.readFileSync(NOTIF_SNOOZE_FILE(), 'utf8'));
    notifSnoozeUntil = trayModel.activeSnooze(raw?.until, Date.now());
  } catch (_) {
    notifSnoozeUntil = 0;
  }
}

function setNotifSnooze(minutes) {
  notifSnoozeUntil = trayModel.snoozeUntilFor(minutes, Date.now());
  try {
    if (notifSnoozeUntil) fs.writeFileSync(NOTIF_SNOOZE_FILE(), JSON.stringify({ until: notifSnoozeUntil }), 'utf8');
    else if (fs.existsSync(NOTIF_SNOOZE_FILE())) fs.unlinkSync(NOTIF_SNOOZE_FILE());
  } catch (err) {
    log.warn('[tray-menu] snooze not saved:', err?.message || err);
  }
  log.info(`[tray-menu] notifications ${notifSnoozeUntil ? `muted until ${new Date(notifSnoozeUntil).toISOString()}` : 'on'}`);
}

// Persist "running in background" for a quiet updater relaunch only.
// A manual shortcut launch ignores this file (see decideColdStart). It must
// not hide the next Start-menu / desktop / taskbar launch after a tray quit.
const BG_FLAG = () => path.join(app.getPath('userData'), 'start-in-background');
const RELAUNCH_FLAG = () => path.join(app.getPath('userData'), 'updater-relaunch');
function setStartInBackground(on, mode = 'hidden') {
  try {
    if (on) fs.writeFileSync(BG_FLAG(), mode === 'minimized' ? 'minimized' : 'hidden');
    else if (fs.existsSync(BG_FLAG())) fs.unlinkSync(BG_FLAG());
  } catch {}
}
/** null | 'hidden' (closed to tray) | 'minimized' */
function startInBackgroundMode() {
  try {
    if (!fs.existsSync(BG_FLAG())) return null;
    const raw = String(fs.readFileSync(BG_FLAG(), 'utf8') || '').trim();
    return raw === 'minimized' ? 'minimized' : 'hidden';
  } catch {
    return null;
  }
}
function setUpdaterRelaunch(on) {
  try {
    if (on) fs.writeFileSync(RELAUNCH_FLAG(), '1');
    else if (fs.existsSync(RELAUNCH_FLAG())) fs.unlinkSync(RELAUNCH_FLAG());
  } catch {}
}

/** Read-and-delete. A stale marker must not hide a later manual launch. */
function consumeUpdaterRelaunch() {
  try {
    if (!fs.existsSync(RELAUNCH_FLAG())) return false;
    const mtime = fs.statSync(RELAUNCH_FLAG()).mtimeMs;
    try { fs.unlinkSync(RELAUNCH_FLAG()); } catch {}
    return isFreshRelaunchMarker(mtime, Date.now(), UPDATER_RELAUNCH_MAX_AGE_MS);
  } catch {
    return false;
  }
}

let coldStartDecision = null;
/** Set when a second process arrives before the window exists (still on splash). */
let userRequestedShow = false;

function resolveColdStart() {
  if (coldStartDecision) return coldStartDecision;
  let login = {};
  try {
    login = app.getLoginItemSettings({ args: AUTOSTART_ARGS }) || {};
  } catch (_) { /* before ready, or the platform has no login-item API */ }
  coldStartDecision = decideColdStart({
    argv: process.argv,
    // wasOpenedAsHidden was removed in Electron 44 (it only worked on macOS 12 and older).
    wasOpenedAtLogin: Boolean(login.wasOpenedAtLogin),
    backgroundMode: startInBackgroundMode(),
    updaterRelaunch: consumeUpdaterRelaunch(),
  });
  log.info(`[boot] cold start ${coldStartDecision.reason} → ${coldStartDecision.action}`);
  return coldStartDecision;
}

function readOpenAtLogin() {
  try {
    const settings = app.getLoginItemSettings({ args: AUTOSTART_ARGS }) || {};
    if (process.platform === 'win32') {
      return Boolean(settings.executableWillLaunchAtLogin || settings.openAtLogin);
    }
    return Boolean(settings.openAtLogin);
  } catch (_) {
    return false;
  }
}

function syncLoginItem(openAtLogin) {
  try {
    app.setLoginItemSettings(loginItemSettings(openAtLogin));
  } catch (err) {
    log.warn('[boot] login item update failed:', err?.message || err);
  }
}

function autostartMarkerPath() {
  return path.join(app.getPath('userData'), AUTOSTART_MARKER_FILE);
}

/** The user (or the first run) has decided: later launches never turn auto-start back on. */
function markAutostartDecided() {
  try { fs.writeFileSync(autostartMarkerPath(), new Date().toISOString(), 'utf8'); } catch (err) {
    log.warn('[boot] autostart marker write failed:', err?.message || err);
  }
}

/**
 * First packaged run turns auto-start on (once, launchVisibility.autostartLaunchAction).
 * An enabled Windows Run key that lacks --hidden/--autostart is rewritten so login boots
 * stay hidden. An entry the user turned off stays off: before, every launch re-enabled it.
 */
function ensureAutostartLoginItem() {
  if (!isPackaged) return;
  let settings = {};
  try {
    settings = app.getLoginItemSettings({ args: AUTOSTART_ARGS }) || {};
  } catch (_) {
    return;
  }
  let markerExists = false;
  try { markerExists = fs.existsSync(autostartMarkerPath()); } catch (_) { markerExists = false; }
  const action = autostartLaunchAction({ markerExists, settings, platform: process.platform });
  if (action === 'enable' || action === 'rewrite-args') {
    log.info(`[boot] login item: ${action}`);
    syncLoginItem(true);
  }
  if (!markerExists) markAutostartDecided();
}


/**
 * The single "bring Descall back" path: tray click, tray menu, taskbar/shortcut
 * relaunch (second-instance), notification click and the focus-window IPC all
 * funnel here, so a hidden-to-tray window can never stay off the taskbar.
 */
function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  setStartInBackground(false);
  try { mainWindow.setSkipTaskbar(false); } catch (_) { /* ignore */ }
  try { if (mainWindow.isMinimized()) mainWindow.restore(); } catch (_) { /* ignore */ }
  try { mainWindow.show(); } catch (_) { /* ignore */ }
  // Maximized when it was last closed (windowState.cjs): applied on the first real show,
  // so a hidden login boot does not pop the window up.
  if (pendingRestoreMaximize) {
    pendingRestoreMaximize = false;
    try { if (!mainWindow.isMaximized()) mainWindow.maximize(); } catch (_) { /* ignore */ }
  }
  // Windows refuses focus() from a background process; a short always-on-top
  // pulse + moveTop is what actually raises the window from the tray.
  try { mainWindow.setAlwaysOnTop(true); } catch (_) { /* ignore */ }
  try { mainWindow.moveTop(); } catch (_) { /* ignore */ }
  try { mainWindow.setAlwaysOnTop(false); } catch (_) { /* ignore */ }
  try { mainWindow.focus(); } catch (_) { /* ignore */ }
  try { app.focus({ steal: true }); } catch (_) { /* ignore */ }
}


// Splash status lines in the active language (electron/i18n/<id>.json "splash").
const SPLASH_TEXT = {
  get checking() { return et('splash.checking'); },
  get starting() { return et('splash.starting'); },
  get installing() { return et('splash.installing'); },
  get downloading() { return et('splash.downloading'); },
  get upToDate() { return et('splash.upToDate'); },
  get checkFailed() { return et('splash.checkFailed'); },
};

// Discord-like update / boot splash (blocks main window until ready).
// The window itself is empty. Acrylic, vibrancy, and the OS shadow paint a
// square grey frame around the card on Windows 11. Only the HTML card is glass.
function createSplashWindow() {
  const splashOptions = {
    icon: resolveAppIcon(),
    width: 420,
    height: 500,
    frame: false,
    thickFrame: false,
    alwaysOnTop: true,
    transparent: true,
    backgroundColor: '#00000000',
    roundedCorners: true,
    hasShadow: false,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: false,
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  };
  splashWindow = new BrowserWindow(splashOptions);
  try { splashWindow.setBackgroundColor('#00000000'); } catch (_) { /* ignore */ }
  // "Open now" during a long update download (splash.html sets #open-now): the app opens and
  // the download finishes in the background as a staged quiet update.
  splashWindow.webContents.on('did-navigate-in-page', (_e, url) => {
    if (!/#open-now$/.test(String(url || ''))) return;
    log.info('[updater] prelaunch: user opened the app during the download');
    resolvePrelaunch({ type: 'skip' });
  });
  try { splashWindow.setHasShadow(false); } catch (_) { /* ignore */ }

  const splashPath = path.join(__dirname, 'splash.html');
  // Language and first status line travel in the query, so the card never flashes another language.
  const query = { lang: getLocale(), status: SPLASH_TEXT.checking, loading: et('splash.loading') };
  // 3.7.29 animated splash follows the theme (light / dark card under the logo animation).
  try { query.theme = nativeTheme.shouldUseDarkColors ? 'dark' : 'light'; } catch (_) { query.theme = 'dark'; }
  const ready = splashWindow.loadFile(splashPath, { query }).catch((err) => {
    log.warn('[splash] loadFile failed, using inline fallback:', err?.message);
    return splashWindow.loadURL(`data:text/html,${encodeURIComponent(
      '<!doctype html><html><body style="margin:0;background:transparent;height:100vh"></body></html>'
    )}`);
  });

  splashWindow.once('ready-to-show', () => {
    try {
      splashWindow.webContents.executeJavaScript(
        `window.__splashSetVersion && window.__splashSetVersion(${JSON.stringify(app.getVersion())});`,
        true
      ).catch(() => {});
    } catch (_) { /* ignore */ }
    const launch = resolveColdStart();
    if (!userRequestedShow && !launch.showSplash) {
      log.info(`[boot] ${launch.reason} — splash stays hidden`);
      return;
    }
    splashWindow.show();
    splashWindow.center();
  });

  // Never let a splash that does not finish loading hold the update gate and
  // the main window back (2.11.5 boot watchdog).
  return raceWithTimeout(ready, SPLASH_LOAD_TIMEOUT_MS).then((r) => {
    if (r?.timedOut) log.warn(`[splash] loadFile did not settle in ${SPLASH_LOAD_TIMEOUT_MS}ms, continuing`);
  });
}

function openMainApp() {
  if (mainLaunchStarted) return;
  mainLaunchStarted = true;
  prelaunchActive = false;
  updateSplash({ status: SPLASH_TEXT.starting, detail: '', busy: true, showProgress: false });
  createMainWindow();
  createTray();
  watchDisplaysForMinimumSize();
  if (smokeBoot) runBootSmoke();
}

// A display added, removed, rescaled or rotated: the main window's minimum size follows.
let displaysWatched = false;
function watchDisplaysForMinimumSize() {
  if (displaysWatched) return;
  displaysWatched = true;
  const refit = () => setTimeout(() => fitMinimumToDisplay(mainWindow), 250);
  try {
    screen.on('display-metrics-changed', refit);
    screen.on('display-added', refit);
    screen.on('display-removed', refit);
  } catch (_) { /* no screen module */ }
}

let smokeCspInlineBlocked = 0;
let smokeAppMounted = false;
function runBootSmoke() {
  const { BOOT_SMOKE_POLL_MS, BOOT_SMOKE_PROBE, evaluateBootSmoke, isInlineCspViolation } = require('./bootSmoke.cjs');
  const started = Date.now();
  const win = mainWindow;
  if (!win || win.isDestroyed()) { console.error('[smoke-boot] FAIL no main window'); app.exit(21); return; }
  // Event object only (level / message on the event): the positional arguments are deprecated
  // and Electron 45 warns once a listener declares them.
  win.webContents.on('console-message', (e) => {
    const message = String(e?.message ?? '');
    if (isInlineCspViolation(message)) {
      smokeCspInlineBlocked += 1;
      console.error(`[smoke-boot] CSP blocked: ${message.slice(0, 300)}`);
    }
  });
  let finished = false;
  const tick = async () => {
    if (finished) return;
    let sample = null;
    try { if (!win.isDestroyed()) sample = await win.webContents.executeJavaScript(BOOT_SMOKE_PROBE, true); } catch (_) { sample = null; }
    const verdict = evaluateBootSmoke({ sample, cspInlineBlocked: smokeCspInlineBlocked, appMounted: smokeAppMounted, elapsedMs: Date.now() - started });
    if (!verdict.done) { setTimeout(tick, BOOT_SMOKE_POLL_MS); return; }
    finished = true;
    const result = { ok: verdict.ok, reason: verdict.reason, elapsedMs: Date.now() - started, version: app.getVersion(), sample };
    const line = `[smoke-boot] ${verdict.ok ? 'OK' : 'FAIL'} ${JSON.stringify(result)}`;
    if (verdict.ok) { console.log(line); log.info(line); } else { console.error(line); log.error(line); }
    try { fs.writeFileSync(path.join(app.getPath('userData'), 'smoke-boot.json'), JSON.stringify(result, null, 2)); } catch (_) { /* ignore */ }
    const shot = process.env.DESCALL_SMOKE_SHOT;
    if (shot && !win.isDestroyed()) {
      try { const img = await win.webContents.capturePage(); fs.writeFileSync(shot, img.toPNG()); } catch (err) { console.error('[smoke-boot] screenshot failed', err?.message || err); }
    }
    isQuitting = true;
    app.exit(verdict.ok ? 0 : 21);
  };
  setTimeout(tick, BOOT_SMOKE_POLL_MS);
}

/**
 * Discord-style gate: check GitHub latest before opening chat UI.
 * If an update exists → download on splash → quitAndInstall (never open main).
 * If already latest / offline / timeout → open main.
 */
async function runPrelaunchUpdateGate() {
  if (!app.isPackaged || smokeBoot) {
    openMainApp();
    return;
  }

  prelaunchActive = true;
  prelaunchDownloadHeld = null;
  // A game already open: the check may run (a few KB), but nothing downloads or installs
  // under the player and the app opens at once (beginUpdateDownload, decidePrelaunchGate).
  startupGameCheck = checkGamingAtStart();
  updateSplash({
    status: SPLASH_TEXT.checking,
    detail: '',
    busy: true,
    showProgress: false,
  });

  const outcomePromise = new Promise((resolve) => {
    prelaunchResolvers = { resolve };
  });

  const checkTimeout = setTimeout(() => {
    log.warn('[updater] prelaunch check timed out — opening app');
    resolvePrelaunch({ type: 'timeout' });
  }, PRELAUNCH_CHECK_TIMEOUT_MS);

  try {
    const result = await checkForAppUpdates('prelaunch');
    // If updater returned without emitting available/not-available yet, wait on events.
    // If the promise failed/null and no event arrived shortly, fall through via timeout.
    if (!result && prelaunchResolvers) {
      setTimeout(() => {
        if (prelaunchResolvers) {
          log.warn('[updater] prelaunch check returned empty — opening app');
          resolvePrelaunch({ type: 'error' });
        }
      }, 1500);
    }
  } catch (err) {
    log.error('[updater] prelaunch check threw:', err?.message || err);
    clearTimeout(checkTimeout);
    resolvePrelaunch({ type: 'error', error: err });
  }

  const outcome = await outcomePromise;
  clearTimeout(checkTimeout);

  if (outcome?.type === 'update-downloaded') {
    updateSplash({
      status: SPLASH_TEXT.installing,
      detail: outcome.version ? `v${outcome.version}` : '',
      busy: true,
      showProgress: true,
      percent: 100,
    });
    const installed = !gamingNow() && applyDownloadedUpdate('prelaunch-downloaded', { allowDuringCall: true });
    if (installed) return;
  }

  if ((outcome?.type === 'update-available' || outcome?.type === 'downloading') && !prelaunchDownloadHeld) {
    // Stay on splash until download finishes — never open main mid-update.
    let downloadTimer = null;
    // A long download must not hold the screen: the splash leaves always-on-top at once and
    // offers "open now" after a short wait (polish pass; it used to sit on top for up to 10 min).
    try { if (splashWindow && !splashWindow.isDestroyed()) splashWindow.setAlwaysOnTop(false); } catch (_) { /* ignore */ }
    const openNowTimer = setTimeout(() => {
      try {
        splashWindow?.webContents?.executeJavaScript(
          `window.__splashOpenNow && window.__splashOpenNow(${JSON.stringify(et('splash.openNow'))});`, true,
        ).catch(() => {});
      } catch (_) { /* splash gone */ }
    }, PRELAUNCH_OPEN_NOW_AFTER_MS);
    const downloadOutcome = prelaunchDownloadHeld ? { type: 'held' } : await new Promise((resolve) => {
      prelaunchResolvers = { resolve };
      downloadTimer = setTimeout(() => {
        log.warn('[updater] prelaunch download timed out — opening app');
        resolve({ type: 'download-timeout' });
      }, PRELAUNCH_DOWNLOAD_TIMEOUT_MS);
    });
    clearTimeout(openNowTimer);
    if (downloadTimer) clearTimeout(downloadTimer);
    prelaunchResolvers = null;

    if (downloadOutcome?.type === 'update-downloaded') {
      updateSplash({
        status: SPLASH_TEXT.installing,
        detail: downloadOutcome.version ? `v${downloadOutcome.version}` : '',
        busy: true,
        showProgress: true,
        percent: 100,
      });
      const installed = !gamingNow() && applyDownloadedUpdate('prelaunch-downloaded', { allowDuringCall: true });
      if (installed) return; // process relaunches after install
    }
  }

  // up-to-date / error / timeout → continue into the app
  openMainApp();
}

function publishContentBox(win) {
  const target = win || mainWindow;
  if (!target || target.isDestroyed?.()) return;
  try {
    target.webContents.send('window:content-box', measureWindowOcclusion(target));
  } catch (_) { /* window closing */ }
}

function sendMaximized(win, value) {
  try { win?.webContents?.send('window:maximized', !!value); } catch (_) {}
}

function toggleMaximize(win) {
  if (!win || win.isDestroyed?.()) return;
  try { if (win.isFullScreen()) win.setFullScreen(false); } catch (_) {}
  try {
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  } catch (_) {}
}

let containingRestoredWindow = false;
let lastSelfMoveAt = 0;

/**
 * Pull a restored window back into the work area. A 1400×900 default on a
 * 125% laptop (logical height ~800) hangs off the bottom and clips the
 * composer. Maximized windows are left alone: setContentBounds clears the
 * maximized state and Electron then paints across the taskbar.
 */
function containRestoredWindow(win) {
  if (containingRestoredWindow) return;
  if (!win || win.isDestroyed?.()) return;
  try {
    if (win.isMaximized() || win.isFullScreen()) return;
  } catch (_) {
    return;
  }
  let bounds;
  let area;
  try {
    bounds = win.getContentBounds();
    area = screen.getDisplayMatching(bounds)?.workArea;
  } catch (_) {
    return;
  }
  if (!bounds || !area) return;
  const overflows =
    bounds.x < area.x - 1
    || bounds.y < area.y - 1
    || bounds.x + bounds.width > area.x + area.width + 1
    || bounds.y + bounds.height > area.y + area.height + 1;
  if (!overflows) return;
  const fitted = fitBoundsToWorkArea(bounds, area, { minWidth: 1200, minHeight: 700 });
  containingRestoredWindow = true;
  lastSelfMoveAt = Date.now();
  try {
    win.setMinimumSize(fitted.minWidth, fitted.minHeight);
    win.setContentBounds({ x: fitted.x, y: fitted.y, width: fitted.width, height: fitted.height });
  } catch (_) { /* display gone */ }
  containingRestoredWindow = false;
}

/**
 * The minimum size follows the display the window is on (minimumSizeForWorkArea): the 1200 px
 * floor was fitted only to the display the app started on, so a window moved to a 1080 px
 * portrait monitor and snapped there stayed wider than the screen and hung off its left edge
 * (owner report, Dec 2026). Runs after a move ends and when a display is added, removed or
 * rescaled; a window that now overflows its work area is pulled back inside it.
 */
let lastFitDisplayId = null;
/**
 * The minimum size follows the display the window is on; the window itself is moved only when
 * moveFitPlan says so (windowOcclusion.cjs). trigger 'moved' = the user moved / snapped it.
 */
function fitMinimumToDisplay(win, trigger = 'other') {
  if (!win || win.isDestroyed?.()) return;
  let display;
  let bounds;
  try {
    bounds = win.getBounds();
    display = screen.getDisplayMatching(bounds);
  } catch (_) {
    return;
  }
  const area = display?.workArea;
  if (!area) return;
  const displayChanged = lastFitDisplayId != null && display.id !== lastFitDisplayId;
  const plan = moveFitPlan({
    trigger,
    displayChanged,
    overflow: overflowBy(bounds, area),
    sinceSelfMoveMs: Date.now() - lastSelfMoveAt,
  });
  if (plan === 'skip') return;
  lastFitDisplayId = display.id;
  const want = minimumSizeForWorkArea(area, { minWidth: 1200, minHeight: 700 });
  try {
    const [w, h] = win.getMinimumSize();
    if (w !== want.minWidth || h !== want.minHeight) win.setMinimumSize(want.minWidth, want.minHeight);
  } catch (_) { /* window gone */ }
  if (plan === 'contain') containRestoredWindow(win);
}

// Window size, position and maximized state across launches (windowState.cjs).
let pendingRestoreMaximize = false;
let saveWindowStateTimer = null;
function windowStateFile() {
  return path.join(app.getPath('userData'), WINDOW_STATE_FILE);
}
function saveWindowStateNow() {
  if (saveWindowStateTimer) { clearTimeout(saveWindowStateTimer); saveWindowStateTimer = null; }
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    const text = serializeWindowState({ normalBounds: mainWindow.getNormalBounds(), maximized: mainWindow.isMaximized() || pendingRestoreMaximize });
    if (text) fs.writeFileSync(windowStateFile(), text, 'utf8');
  } catch (err) {
    log.warn('[window] state save failed:', err?.message || err);
  }
}
function saveWindowStateSoon() {
  if (saveWindowStateTimer) clearTimeout(saveWindowStateTimer);
  saveWindowStateTimer = setTimeout(saveWindowStateNow, 600);
}

function initialWindowBounds() {
  try {
    const saved = parseWindowState(fs.readFileSync(windowStateFile(), 'utf8'));
    const restored = pickRestoreBounds(saved, screen.getAllDisplays(), { minWidth: 1200, minHeight: 700 });
    if (restored) {
      pendingRestoreMaximize = Boolean(restored.maximized);
      return restored;
    }
  } catch (_) { /* first launch or unreadable: default size */ }
  let area = null;
  try { area = screen.getPrimaryDisplay()?.workArea || null; } catch (_) { area = null; }
  return fitBoundsToWorkArea(
    { width: 1400, height: 900 },
    area,
    { minWidth: 1200, minHeight: 700 },
  );
}

// Create main window
function createMainWindow() {
  const initial = initialWindowBounds();
  mainWindow = new BrowserWindow({
    x: initial.x,
    y: initial.y,
    width: initial.width,
    height: initial.height,
    minWidth: initial.minWidth,
    minHeight: initial.minHeight,
    show: false,
    skipTaskbar: false,
    // Frameless — React TitleBar provides window controls (avoids double title bars).
    // titleBarStyle:'hidden' is a macOS caption. On Windows it reserves a native
    // caption inset and the page then paints ~40px past the visible client.
    frame: false,
    // macOS: a transparent window plus vibrancy lets backdrop-filter composite
    // the same aurora the web shell blurs. The page still paints that aurora
    // on html/body, so the desktop does not show through the panels.
    // Windows: do not set transparent or thickFrame:false. Electron 41 only
    // indents a maximized frameless client out of the taskbar while the window
    // keeps WS_THICKFRAME (GetClientAreaInsets). A layered transparent window
    // skips that inset and paints across the taskbar.
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hidden', transparent: true, vibrancy: 'under-window', visualEffectState: 'active', backgroundColor: '#00000000' }
      // Window base = the aurora base (#17181F, --gd-aurora-base-1 / --wb-base-1): the colour
      // a reload, a crash reload or a resize shows before the page paints.
      : { backgroundColor: '#17181f' }),
    ...(process.platform === 'linux' ? { transparent: true, backgroundColor: '#00000000' } : {}),
    // Do not set thickFrame:false. Electron 41 indents a maximized frameless
    // client out of the taskbar only while the window stays maximized AND
    // keeps WS_THICKFRAME (GetClientAreaInsets, GetDwmFrameInsetsInPixels,
    // WidgetSizeIsClientSize in electron_desktop_window_tree_host_win.cc).
    // thickFrame:false strips that style, and unmaximize+setBounds(workArea)
    // clears the maximized state, so neither inset runs and the client is
    // painted across the taskbar on every screen.
    fullscreenable: false,
    icon: resolveAppIcon(),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      enableRemoteModule: false,
      preload: path.join(__dirname, 'preload.cjs'),
      webSecurity: true,
      // Hidden-to-tray must not throttle sockets/timers — notifications and
      // the update poller keep running in the background.
      backgroundThrottling: false
    }
  });

  mainWindow.setMenu(null);
  bindWindowKeys(mainWindow, { onMaximize: toggleMaximize, allowDevTools: canOpenDevTools() });
  require('./viewportSync.cjs').attachViewportSync(mainWindow, { log: (m) => { try { log.warn(m); } catch (_) {} } });
  Menu.setApplicationMenu(null);
  bindVoiceBusyLifecycle(mainWindow);

  // Close → minimize to tray instead of quitting.
  // NEVER quitAndInstall here: close-to-tray is how Demir backgrounds the app;
  // quitAndInstall(true,true) relaunches and steals focus.
  mainWindow.on('close', (e) => {
    if (isQuitting) return; // real quit (tray → Çıkış / updater install)
    e.preventDefault();
    // Safety net: with no tray icon the window would become unreachable, so
    // fall back to a plain minimize instead of hiding.
    if (!tray || (typeof tray.isDestroyed === 'function' && tray.isDestroyed())) {
      log.warn('[window] close requested but no tray icon — minimizing instead of hiding');
      try { mainWindow.setSkipTaskbar(false); } catch (_) {}
      mainWindow.minimize();
      return;
    }
    // Close-to-background: hide to tray, not minimize (no taskbar stub).
    try { mainWindow.setSkipTaskbar(true); } catch (_) {}
    mainWindow.hide();
    setStartInBackground(true, 'hidden');
    // "Keeps running in the background" only the first time (polish pass: it showed on every close).
    const noticeFile = path.join(app.getPath('userData'), 'background-notice-shown');
    let noticeShown = false;
    try { noticeShown = fs.existsSync(noticeFile); } catch (_) { noticeShown = false; }
    if (!noticeShown) {
      try { fs.writeFileSync(noticeFile, new Date().toISOString(), 'utf8'); } catch (_) { /* show again next time */ }
      showNotificationWindow({
        title: 'Descall',
        body: et('notice.background'),
        type: 'default',
        appIcon: true,
        duration: 5000,
      });
    }
  });

  // IPC handlers for window controls
  // A secondary app window (Kayıt İstatistikleri, Yönetici Paneli) drives its own controls; everything else is the main window.
  const controlledWindow = (event) => {
    const w = event?.sender ? BrowserWindow.fromWebContents(event.sender) : null;
    if (w && premium.isAuxWindow(w.webContents)) return w;
    return w && w !== mainWindow && (w === signupStatsWindow || w === adminPanelWindow) ? w : mainWindow;
  };
  ipcMain.on('window:minimize', (event) => {
    controlledWindow(event)?.minimize();
  });

  ipcMain.on('window:maximize', (event) => {
    toggleMaximize(controlledWindow(event));
  });

  ipcMain.on('window:close', (event) => {
    controlledWindow(event)?.close();
  });

  // Main-process error summaries go to this window's error reporting once it has loaded.
  mainWindow.webContents.once('did-finish-load', () => {
    mainErrorRelay.attach((summary) => {
      if (!mainWindow || mainWindow.isDestroyed()) return false;
      try { mainWindow.webContents.send('app:main-error', summary); return true; } catch (_) { return false; }
    });
  });
  // A hung renderer: logged, and after 10 s the user may wait or reload (never a silent freeze).
  let unresponsiveTimer = null;
  let unresponsiveAsked = false;
  mainWindow.webContents.on('unresponsive', () => {
    log.warn('[main] renderer unresponsive');
    if (unresponsiveTimer || unresponsiveAsked) return;
    unresponsiveTimer = setTimeout(() => {
      unresponsiveTimer = null;
      if (!mainWindow || mainWindow.isDestroyed() || !mainWindow.isVisible()) return;
      unresponsiveAsked = true;
      dialog.showMessageBox(mainWindow, {
        type: 'warning',
        title: 'Descall',
        message: et('dialog.unresponsive'),
        detail: et('dialog.unresponsiveDetail'),
        buttons: [et('dialog.wait'), et('dialog.reload')],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      }).then(({ response }) => {
        unresponsiveAsked = false;
        if (response === 1 && mainWindow && !mainWindow.isDestroyed()) {
          log.warn('[main] user reloaded the unresponsive renderer');
          mainWindow.webContents.forcefullyCrashRenderer();
          mainWindow.webContents.reload();
        }
      }).catch(() => { unresponsiveAsked = false; });
    }, 10 * 1000);
  });
  mainWindow.webContents.on('responsive', () => {
    if (unresponsiveTimer) { clearTimeout(unresponsiveTimer); unresponsiveTimer = null; }
    log.info('[main] renderer responsive again');
  });

  const publishBox = () => publishContentBox(mainWindow);
  mainWindow.on('resize', publishBox);
  mainWindow.on('move', publishBox);
  mainWindow.on('resize', saveWindowStateSoon);
  mainWindow.on('move', saveWindowStateSoon);
  // 'moved' fires once the move ends (also after a snap): the minimum size of the new display.
  mainWindow.on('moved', () => fitMinimumToDisplay(mainWindow, 'moved'));
  mainWindow.on('maximize', saveWindowStateSoon);
  mainWindow.on('unmaximize', saveWindowStateSoon);
  mainWindow.on('restore', () => {
    containRestoredWindow(mainWindow);
    publishBox();
  });
  mainWindow.on('show', publishBox);
  mainWindow.on('maximize', () => {
    sendMaximized(mainWindow, true);
    publishBox();
  });
  mainWindow.on('unmaximize', () => {
    sendMaximized(mainWindow, false);
    containRestoredWindow(mainWindow);
    publishBox();
  });
  mainWindow.on('enter-full-screen', () => {
    try { mainWindow.setFullScreen(false); } catch (_) {}
    try { if (!mainWindow.isMaximized()) mainWindow.maximize(); } catch (_) {}
  });

  // Notification permission probe (actual show goes through module-level IPC below)
  ipcMain.handle('notification:request-permission', async () => true);

  // Allow screen capture permissions
  // 'speaker-selection' (2.10.113): without it Chromium rejects
  // HTMLMediaElement/AudioContext.setSinkId, so picking a speaker in a call
  // silently did nothing.
  // 'clipboard-sanitized-write' (navigator.clipboard.writeText) is allowed for the app
  // origin only; refusing it was the "Write permission denied" copy failure (clipboardText.cjs).
  mainWindow.webContents.session.setPermissionRequestHandler((webContents, permission, callback, details) => {
    callback(appPermissionAllowed(webContents, permission, details?.requestingUrl));
  });

  mainWindow.webContents.session.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
    return appPermissionAllowed(webContents, permission, requestingOrigin || details?.requestingUrl);
  });

  // Make navigator.mediaDevices.getDisplayMedia work in Electron (DM/group/server).
  // Without this handler Chromium reports screen share as unsupported.
  // Echo fix (3.7.33, reworked 4.2.1): the in-app picker pre-selects its source
  // over IPC and the grant names Chromium's `loopbackWithoutChrome` device
  // itself: system audio WITHOUT Descall's own call playback. Relying on the
  // renderer's `restrictOwnAudio` was not enough: Chromium honours it only on
  // Windows 11, so Windows 10 got the whole mix and friends heard themselves.
  // The system picker is off, it would bypass this handler and show a second
  // picker after ours.
  try {
    mainWindow.webContents.session.setDisplayMediaRequestHandler(
      async (request, callback) => {
        try {
          const pending = takePendingDisplaySource();
          const sources = await desktopCapturer.getSources({
            types: ['screen', 'window'],
            thumbnailSize: { width: 1, height: 1 },
          });
          if (!sources.length) {
            callback({});
            return;
          }
          const chosen =
            (pending && sources.find((s) => s.id === pending)) ||
            sources.find((s) => String(s.id || '').startsWith('screen:')) ||
            sources[0];
          const policy = systemAudioPolicy({ platform: process.platform, release: require('os').release() });
          try {
            callback(buildDisplayMediaGrant(chosen, request, policy));
          } catch (err) {
            // An Electron that refuses the explicit device: share video only,
            // never the whole-system loopback.
            log.warn('display media audio grant refused, sharing video only:', err?.message || err);
            try { callback(buildDisplayMediaGrant(chosen, request, 'off')); } catch { /* already answered */ }
          }
        } catch (err) {
          log.error('setDisplayMediaRequestHandler error:', err);
          callback({});
        }
      },
      { useSystemPicker: false }
    );
  } catch (err) {
    log.warn('setDisplayMediaRequestHandler unavailable:', err?.message || err);
  }

  // Native right-click behaviour. The in-app lists (DMs, groups, servers,
  // channels) render their own context menus, so the OS menu must only step in
  // for text fields / selections — never pop a DevTools menu on top of them.
  mainWindow.webContents.on('context-menu', (_event, params = {}) => {
    const menu = new Menu();

    if (params.isEditable) {
      menu.append(new MenuItem({ role: 'undo' }));
      menu.append(new MenuItem({ role: 'redo' }));
      menu.append(new MenuItem({ type: 'separator' }));
      menu.append(new MenuItem({ role: 'cut' }));
      menu.append(new MenuItem({ role: 'copy' }));
      menu.append(new MenuItem({ role: 'paste' }));
      menu.append(new MenuItem({ type: 'separator' }));
      menu.append(new MenuItem({ role: 'selectAll' }));
    } else if (String(params.selectionText || '').trim()) {
      menu.append(new MenuItem({ role: 'copy' }));
    }

    // Debug entries only in dev builds; F12 / Ctrl+Shift+I follow windowKeys.cjs.
    if (!app.isPackaged) {
      if (menu.items.length) menu.append(new MenuItem({ type: 'separator' }));
      menu.append(new MenuItem({
        label: 'Toggle Developer Tools',
        click: () => mainWindow?.webContents.toggleDevTools(),
      }));
      menu.append(new MenuItem({
        label: 'Reload',
        click: () => mainWindow?.webContents.reload(),
      }));
    }

    // Nothing OS-level to offer → leave the click to the app's own menu.
    if (!menu.items.length) return;
    menu.popup();
  });

  // CSP for the renderer: inline scripts are allowed by sha256 of the shipped index.html, not 'unsafe-inline'.
  const cspRoot = isDev ? null : distRoot();
  const rendererCsp = cspRoot ? appDocumentCsp(cspRoot) : buildElectronCsp(null, { dev: isDev });
  // Only the app document (descall://app/…) gets the hashed policy. Everything else in this
  // session (notification and overlay files) keeps the pre-2.11.2 policy.
  const legacyCsp = buildElectronCsp(null);
  mainWindow.webContents.session.webRequest.onHeadersReceived((details, callback) => {
    // Turnstile's bridge and challenge frames keep their own CSP (turnstileFrames.cjs).
    if (keepsTurnstileCsp(details)) return callback({});
    const isAppDocument = /^descall:\/\/app\//i.test(details.url || '');
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [isAppDocument ? rendererCsp : legacyCsp],
      }
    });
  });

  // Load app. Boot watchdog (2.11.5, bootWatchdog.cjs): a failed main-frame
  // load is retried with backoff, then the user gets Tekrar dene / Çıkış; a
  // renderer crash during boot reloads; a window that never becomes
  // ready-to-show is revealed anyway so the renderer's error state is reachable.
  const win = mainWindow;
  const appUrl = isDev ? 'http://localhost:5173' : 'descall://app/index.html';
  let loadFailures = 0;
  let loadRetryTimer = null;
  let bootCrashReloads = 0;
  let booted = false;
  const loadApp = () => {
    if (!win || win.isDestroyed()) return;
    win.loadURL(appUrl).catch((err) => {
      // did-fail-load carries the retry; this only logs.
      log.warn(`[boot] loadURL rejected: ${err?.code || ''} ${err?.message || err}`);
    });
  };
  const askToRetryLoad = (detail) => {
    if (!win || win.isDestroyed()) return;
    revealMainWindow('load-failed');
    dialog.showMessageBox(win, {
      type: 'error',
      title: 'Descall',
      message: et('dialog.loadFailed'),
      detail: et('dialog.loadFailedDetail', { detail }),
      buttons: [et('dialog.retry'), et('dialog.quit')],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    }).then(({ response }) => {
      if (response === 0) {
        loadFailures = 0;
        loadApp();
      } else {
        isQuitting = true;
        app.quit();
      }
    }).catch(() => {});
  };
  win.webContents.on('did-fail-load', (_e, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!shouldRetryLoad({ errorCode, isMainFrame })) return;
    const delay = nextLoadRetryDelay(loadFailures);
    loadFailures += 1;
    log.warn(`[boot] main frame load failed (${errorCode} ${errorDescription}) ${validatedURL || ''} attempt=${loadFailures} next=${delay ?? 'ask'}`);
    if (loadRetryTimer) clearTimeout(loadRetryTimer);
    if (delay == null) {
      askToRetryLoad(`${errorCode} ${errorDescription || ''}`.trim());
      return;
    }
    loadRetryTimer = setTimeout(() => { loadRetryTimer = null; loadApp(); }, delay);
  });
  win.webContents.on('did-finish-load', () => { loadFailures = 0; });

  // Paint watchdog (2.11.9, bootWatchdog.paintWatchdogStep). Runs in main, so it
  // also covers a renderer that never gets to its own timers or a window whose
  // last presented frame is stale (splash shown although the app is up).
  let paintTimer = null;
  let paintReloads = 0;
  let paintAsked = false;
  let paintNudged = false;
  const stopPaintWatchdog = () => { if (paintTimer) { clearInterval(paintTimer); paintTimer = null; } };
  const snapshotRenderer = () => win.webContents.executeJavaScript(`(() => {
    const s = document.querySelectorAll('#boot-splash');
    const r = document.getElementById('root');
    return JSON.stringify({ splashes: s.length, failed: [...s].map((x) => x.getAttribute('data-boot-failed') || '').join(','),
      hidden: [...s].map((x) => x.classList.contains('boot-splash--hide')).join(','), rootChildren: r ? r.childElementCount : -1,
      rootText: r ? (r.innerText || '').replace(/\\s+/g, ' ').trim().length : -1, rootH: r ? Math.round(r.getBoundingClientRect().height) : -1,
      vis: document.visibilityState, holds: window.__descallBootHolds, path: location.pathname, ready: document.readyState });
  })()`, true).catch((err) => `snapshot failed: ${err?.message || err}`);
  // The app painted under a splash nothing will remove (index.html's inline boot
  // scripts did not run, 2.11.11): remove it from main. executeJavaScript is not
  // bound by the page's script-src, so this works whatever the CSP did.
  const rescueStuckSplash = () => win.webContents.executeJavaScript(`(() => {
    const s = document.querySelectorAll('#boot-splash');
    if (!s.length) return '';
    if (window.__descallBootHolds > 0) return '';
    const r = document.getElementById('root');
    const text = r ? (r.innerText || '').replace(/\\s+/g, ' ').trim().length : 0;
    const h = r ? r.getBoundingClientRect().height : 0;
    if (!r || !r.firstElementChild || h < 80 || !text) return '';
    for (const n of s) n.remove();
    return JSON.stringify({ removed: s.length, inline: typeof window.__descallDismissBootSplash === 'function', path: location.pathname });
  })()`, true).catch(() => '');
  let rescueBusy = false;
  let paintTickBusy = false;
  let paintGen = 0;
  // Armed per document (2.13.1): only a main-frame, cross-document navigation boots the
  // renderer again. did-start-loading also fires for pushState, so 2.11.9 re-armed on every
  // in-app navigation and "clean reloaded" a healthy app 22 s later (Mağaza → Ülkeler).
  win.webContents.on('did-start-navigation', (details, legacyUrl, legacyInPlace, legacyMainFrame) => {
    const nav = details && typeof details === 'object' && 'isSameDocument' in details
      ? { isMainFrame: details.isMainFrame, isSameDocument: details.isSameDocument }
      : { isMainFrame: legacyMainFrame, isSameDocument: legacyInPlace };
    if (!shouldArmPaintWatchdog(nav)) return;
    rendererBoot = { painted: false, loadStartedAt: Date.now() };
    paintNudged = false;
    paintTickBusy = false;
    stopPaintWatchdog();
    const gen = ++paintGen;
    paintTimer = setInterval(async () => {
      if (win.isDestroyed()) { stopPaintWatchdog(); return; }
      const elapsedMs = Date.now() - rendererBoot.loadStartedAt;
      if (!rendererBoot.painted && elapsedMs >= SPLASH_RESCUE_MS && !rescueBusy) {
        rescueBusy = true;
        const rescued = await rescueStuckSplash();
        rescueBusy = false;
        if (rescued) {
          log.error(`[boot] removed a splash stuck over the painted app after ${elapsedMs}ms: ${rescued}`);
          rendererBoot.painted = true;
          try { win.webContents.invalidate(); } catch (_) { /* ignore */ }
          stopPaintWatchdog();
          return;
        }
      }
      let step = paintWatchdogStep({ painted: rendererBoot.painted, elapsedMs, reloads: paintReloads, asked: paintAsked });
      if (step === 'none') { if (rendererBoot.painted) stopPaintWatchdog(); return; }
      // The painted report can be lost (IPC raced the load, renderer reported early): never
      // reload or nag over an app that is visibly up with no boot splash.
      if (paintTickBusy) return;
      paintTickBusy = true;
      // A wedged renderer may never answer: the watchdog still moves on after 2 s.
      const raced = await raceWithTimeout(snapshotRenderer(), 2000);
      paintTickBusy = false;
      const snap = raced.timedOut ? 'snapshot timed out' : raced.value;
      if (win.isDestroyed() || gen !== paintGen || !paintTimer) return;
      if (appLooksPainted(snap)) {
        log.info(`[boot] app is up without a painted report after ${elapsedMs}ms, watchdog stands down: ${snap}`);
        rendererBoot.painted = true;
        stopPaintWatchdog();
        return;
      }
      step = paintWatchdogStep({ painted: rendererBoot.painted, elapsedMs, reloads: paintReloads, asked: paintAsked });
      if (step === 'nudge') {
        if (paintNudged) return;
        paintNudged = true;
        log.warn(`[boot] not painted after ${elapsedMs}ms: ${snap}`);
        try { win.webContents.invalidate(); } catch (_) { /* ignore */ }
        return;
      }
      if (step === 'reload') {
        paintReloads += 1;
        log.warn(`[boot] still not painted after ${elapsedMs}ms: ${snap}`);
        stopPaintWatchdog();
        clearAndReloadRenderer(win.webContents, 'paint-watchdog');
        return;
      }
      if (step === 'ask') {
        paintAsked = true;
        stopPaintWatchdog();
        log.error(`[boot] gave up waiting for paint after ${elapsedMs}ms: ${snap}`);
        if (!win.isVisible()) return; // tray/autostart: the next show re-checks via invalidate
        dialog.showMessageBox(win, {
          type: 'error',
          title: 'Descall',
          message: et('dialog.openFailed'),
          detail: et('dialog.openFailedDetail'),
          buttons: [et('dialog.retry'), et('dialog.quit')],
          defaultId: 0,
          cancelId: 1,
          noLink: true,
        }).then(({ response }) => {
          if (response === 0) { paintAsked = false; paintReloads = 0; clearAndReloadRenderer(win.webContents, 'user-retry'); }
          else { isQuitting = true; app.quit(); }
        }).catch(() => {});
      }
    }, 1000);
  });
  win.once('closed', stopPaintWatchdog);

  // Coming back from minimized/tray: present a fresh frame. A window that was
  // minimized while the renderer booted (updater relaunch) could otherwise keep
  // showing the splash frame it had when it went away.
  for (const ev of ['show', 'restore', 'focus']) {
    win.on(ev, () => { try { win.webContents.invalidate(); } catch (_) { /* ignore */ } });
  }

  // Renderer warnings/errors and [boot] lines go to main.log (evidence for stuck starts).
  win.webContents.on('console-message', (e) => {
    const level = e?.level;
    const message = String(e?.message ?? '');
    const isWarn = level === 'warning' || level === 'error' || level === 2 || level === 3;
    if (!isWarn && !message.startsWith('[boot]')) return;
    if (rendererBoot.painted && !isWarn) return;
    if (rendererBoot.painted && Date.now() - rendererBoot.loadStartedAt > 60000) return; // boot window only
    // CSP reports carry the hash Chromium wanted at the very end: keep it.
    const max = /Content Security Policy/i.test(message) ? 2400 : 400;
    log.info(`[renderer:${level}] ${message.slice(0, max)}`);
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    const reason = details?.reason;
    if (!shouldReloadAfterCrash({ booted, crashReloads: bootCrashReloads, reason })) return;
    bootCrashReloads += 1;
    log.warn(`[boot] renderer gone during boot (${reason}), reload ${bootCrashReloads}`);
    setTimeout(() => { try { if (!win.isDestroyed()) win.webContents.reload(); } catch (_) { /* ignore */ } }, 500);
  });

  if (isDev) {
    loadApp();
    mainWindow.webContents.openDevTools();
  } else {
    const root = distRoot();
    console.log('Loading from:', root);
    if (root) {
      loadApp();
    } else {
      dialog.showErrorBox(et('dialog.indexMissingTitle'), et('dialog.indexMissing'));
    }
  }

  let revealed = false;
  function revealMainWindow(why) {
    if (revealed || !mainWindow || mainWindow.isDestroyed()) return;
    revealed = true;
    if (why !== 'ready-to-show') log.warn(`[boot] revealing main window without ready-to-show (${why})`);
    setTimeout(() => { booted = true; }, 30 * 1000);
    fitMinimumToDisplay(mainWindow); // minimum size of this display, then contain
    if (splashWindow && !splashWindow.isDestroyed()) {
      try { splashWindow.close(); } catch (_) { /* ignore */ }
      splashWindow = null;
    }
    const launch = resolveColdStart();
    if (userRequestedShow || launch.action === 'show') {
      // Manual shortcut, taskbar, or Start menu: show and focus after splash.
      showMainWindow();
    } else if (launch.action === 'minimize') {
      log.info('[boot] updater relaunch (minimized) — showInactive then minimize');
      try { mainWindow.setSkipTaskbar(false); } catch (_) { /* ignore */ }
      mainWindow.showInactive();
      mainWindow.minimize();
    } else {
      log.info(`[boot] ${launch.reason} — window stays hidden`);
      try { mainWindow.setSkipTaskbar(true); } catch (_) { /* ignore */ }
    }

    // Background polling only after the Discord-style prelaunch gate
    scheduleBackgroundUpdateChecks();
  }
  // Show window when ready (unless we were in the tray and the updater relaunched)
  mainWindow.once('ready-to-show', () => revealMainWindow('ready-to-show'));
  const readyFallback = setTimeout(() => revealMainWindow('ready-timeout'), READY_FALLBACK_MS);
  mainWindow.once('closed', () => clearTimeout(readyFallback));

  // Window events
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  const tryBackgroundCheck = (reason) => {
    checkForAppUpdates(reason);
  };
  // 3.7.15 idle CPU: backgroundThrottling is off (sockets / sounds must keep running
  // in the tray), so Chromium never tells the page it is hidden. Tell it ourselves:
  // the renderer pauses CSS animations while minimized / hidden (html.app-backgrounded).
  const sendVisibility = (backgrounded) => {
    try {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('app:visibility', { backgrounded });
    } catch (_) { /* ignore */ }
  };
  // Update checks on blur were firing on every alt-tab: at most one per 15 minutes.
  let lastBlurCheck = 0;
  mainWindow.on('minimize', () => {
    // Minimize keeps the taskbar button — clicking it restores natively.
    try { mainWindow.setSkipTaskbar(false); } catch (_) { /* ignore */ }
    setStartInBackground(true, 'minimized');
    sendVisibility(true);
    tryBackgroundCheck('minimize');
  });
  mainWindow.on('hide', () => {
    setStartInBackground(true, 'hidden');
    sendVisibility(true);
    tryBackgroundCheck('hide');
  });
  mainWindow.on('show', () => { setStartInBackground(false); sendVisibility(false); taskbarBadge.refresh(); });
  mainWindow.on('focus', () => { setStartInBackground(false); sendVisibility(false); taskbarBadge.refresh(); });
  // Another display (scale factor): the badge is redrawn at the new size.
  mainWindow.on('moved', () => taskbarBadge.rescale());
  mainWindow.on('restore', () => { setStartInBackground(false); sendVisibility(false); });
  mainWindow.on('blur', () => {
    if (!isAppInBackground()) return;
    const now = Date.now();
    if (now - lastBlurCheck < 15 * 60 * 1000) return;
    lastBlurCheck = now;
    tryBackgroundCheck('blur');
  });

  // A Descall Setup link downloads in-app (older installers are pruned). It has no window
  // of its own, so the finished file is shown in Explorer, and a download that cannot
  // start opens in the browser instead: before, the click did nothing visible.
  const startSetupDownload = (url) => {
    const started = downloadDescallSetupViaElectron({
      webContents: mainWindow.webContents,
      app,
      url,
      log,
      onDone: ({ state, path: filePath }) => {
        if (state === 'completed') shell.showItemInFolder(filePath);
        else if (state !== 'cancelled') openExternalSafely(url, 'setup-download-failed');
      },
    });
    if (!started) openExternalSafely(url, 'setup-download-unavailable');
  };

  // Handle external links — Descall Setup assets download in-app so we can prune older installers.
  // The admin windows get adminPreload.cjs: the same bridge minus screen capture, clipboard,
  // process list, downloads, call overlay and update install.
  mainWindow.webContents.setWindowOpenHandler(({ url, frameName, features }) => {
    const premiumOpen = premium.windowOpen({ url, frameName, features });
    if (premiumOpen) return premiumOpen;
    // Yönetici › Kayıt İstatistikleri: its own window (one at a time).
    if (isSignupStatsUrl(url, { isDev })) {
      if (signupStatsWindow && !signupStatsWindow.isDestroyed()) {
        if (signupStatsWindow.isMinimized()) signupStatsWindow.restore();
        signupStatsWindow.focus();
        return { action: 'deny' };
      }
      return {
        action: 'allow',
        overrideBrowserWindowOptions: signupStatsWindowOptions({ preload: path.join(__dirname, 'adminPreload.cjs'), icon: resolveAppIcon() }),
      };
    }
    // Yönetici Paneli: its own window (one at a time), the main window stays usable.
    if (isAdminPanelUrl(url, { isDev })) {
      if (adminPanelWindow && !adminPanelWindow.isDestroyed()) {
        if (adminPanelWindow.isMinimized()) adminPanelWindow.restore();
        adminPanelWindow.focus();
        return { action: 'deny' };
      }
      return {
        action: 'allow',
        overrideBrowserWindowOptions: adminPanelWindowOptions({ preload: path.join(__dirname, 'adminPreload.cjs'), icon: resolveAppIcon() }),
      };
    }
    if (isDescallSetupDownloadUrl(url)) {
      startSetupDownload(url);
      return { action: 'deny' };
    }
    openExternalSafely(url, 'window-open');
    return { action: 'deny' };
  });

  mainWindow.webContents.on('did-create-window', (win, details) => {
    if (premium.didCreateWindow(win, details)) return;
    const { url } = details;
    const isStats = isSignupStatsUrl(url, { isDev });
    const isPanel = !isStats && isAdminPanelUrl(url, { isDev });
    if (!isStats && !isPanel) return;
    if (isStats) signupStatsWindow = win;
    else adminPanelWindow = win;
    const ownRoute = isStats ? isSignupStatsUrl : isAdminPanelUrl;
    win.setMenu(null);
    bindWindowKeys(win, { onMaximize: toggleMaximize, allowDevTools: canOpenDevTools() });
    win.on('closed', () => {
      if (signupStatsWindow === win) signupStatsWindow = null;
      if (adminPanelWindow === win) adminPanelWindow = null;
    });
    win.on('maximize', () => win.webContents.send('window:maximized', true));
    win.on('unmaximize', () => win.webContents.send('window:maximized', false));
    win.webContents.setWindowOpenHandler(({ url: next }) => {
      openExternalSafely(next, 'admin-window-open');
      return { action: 'deny' };
    });
    win.webContents.on('will-navigate', (event, next) => {
      if (!ownRoute(next, { isDev })) event.preventDefault();
    });
  });

  // Security: the main window only ever shows the app itself. Exact origin match
  // (appTrust.cjs: descall://app, plus http://localhost:5173 in a dev run); anything
  // else is cancelled and, if it is a web or mail link, handed to the OS.
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isAppUrl(url, { isDev })) return;
    event.preventDefault();
    if (isDescallSetupDownloadUrl(url)) {
      startSetupDownload(url);
      return;
    }
    openExternalSafely(url, 'will-navigate');
  });
}

/** Tray Quit / "Update and quit": in a call the update asks first (requestExplicitInstall). */
function trayQuit() {
  if (updateReady) {
    // In a voice chat this asks before cutting the call. Otherwise it
    // installs. A plain quit with a staged update installs from before-quit
    // after this process releases Descall.exe and ffmpeg.dll.
    const result = requestExplicitInstall('tray');
    if (result?.needsConfirm) return;
    if (result?.installing) return;
  }
  isQuitting = true;
  app.quit();
}

function setTrayAutostart(on) {
  syncLoginItem(on);
  markAutostartDecided();
  rebuildTrayMenu?.();
}

/** What the tray panel shows besides the page's own state. */
function trayPanelShellState() {
  const lang = getLocale();
  const all = namespaceForAll('tray');
  return {
    lang,
    strings: all[lang] || all.en || {},
    app: trayAppState,
    shell: {
      version: app.getVersion(),
      updateVersion: updateReady ? String(updateVersion || '') : '',
      autostart: readOpenAtLogin(),
      autostartKey: process.platform === 'win32' ? 'startWithWindows' : 'startAtLogin',
      snoozeUntil: trayModel.activeSnooze(notifSnoozeUntil, Date.now()),
    },
  };
}

/** Panel actions: the shell runs its own, the rest go to the page (electronAPI.onTrayAction). */
function runTrayPanelAction({ action, arg, kind }) {
  if (kind === 'app') {
    // These open something in the window (DM list, requests, the clip editor).
    if (action === 'openDms' || action === 'openRequests' || action === 'clip') showMainWindow();
    mainWindow?.webContents?.send('tray:action', { action, arg });
    return;
  }
  if (action === 'open') showMainWindow();
  else if (action === 'settings') {
    showMainWindow();
    mainWindow?.webContents?.send('tray:action', { action: 'openSettings', arg: null });
  } else if (action === 'autostart') setTrayAutostart(!readOpenAtLogin());
  else if (action === 'snooze') {
    setNotifSnooze(arg);
    rebuildTrayMenu?.();
  } else if (action === 'quit' || action === 'update') trayQuit();
}

function createTray() {
  if (tray && !(typeof tray.isDestroyed === 'function' && tray.isDestroyed())) return tray;

  try {
    const iconPath = resolveAppIcon();
    const icon = iconPath
      ? nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 })
      : nativeImage.createEmpty();
    tray = new Tray(icon);
  } catch (err) {
    // Without a tray the close button falls back to minimize (see 'close').
    log.error('[tray] could not create tray icon:', err?.message || err);
    tray = null;
    return null;
  }

  tray.setToolTip('Descall');

  // The native menu: Linux / macOS, and the Windows fallback when the panel cannot load.
  const buildMenu = () => Menu.buildFromTemplate([
    {
      label: et('tray.open'),
      click: () => {
        showMainWindow();
      },
    },
    { type: 'separator' },
    ...premium.trayMenuItems(),
    {
      // "Windows ile Başlat" only on Windows; macOS and Linux say "open at login".
      label: et(process.platform === 'win32' ? 'tray.startWithWindows' : 'tray.startAtLogin'),
      type: 'checkbox',
      checked: readOpenAtLogin(),
      click: (item) => {
        setTrayAutostart(item.checked);
      },
    },
    { type: 'separator' },
    {
      label: updateReady ? et('tray.updateAndQuit', { version: updateVersion || '' }) : et('tray.quit'),
      click: () => trayQuit(),
    },
  ]);

  // Windows: right click opens the tray panel (draft B). No context menu is attached, or
  // Windows would pop it on every right click; the panel pops it itself when it fails.
  if (process.platform === 'win32') {
    trayPanel = createTrayPanel({
      url: isDev ? 'http://localhost:5173/tray-menu/tray-menu.html' : 'descall://app/tray-menu/tray-menu.html',
      isDev,
      log,
      shellState: trayPanelShellState,
      premiumTemplate: () => premium.trayMenuItems(),
      onAction: runTrayPanelAction,
      onFail: () => {
        try { tray?.popUpContextMenu(buildMenu()); } catch (_) { /* ignore */ }
      },
    });
  }

  rebuildTrayMenu = () => {
    if (!tray || (typeof tray.isDestroyed === 'function' && tray.isDestroyed())) return;
    if (!trayPanel) {
      try { tray.setContextMenu(buildMenu()); } catch (_) { /* ignore */ }
    }
    trayPanel?.refresh();
  };

  if (!trayPanel) tray.setContextMenu(buildMenu());
  // Left click / double click always restores + focuses the window.
  tray.on('click', () => {
    showMainWindow();
    trayPanel?.hide();
  });
  tray.on('double-click', () => {
    showMainWindow();
    trayPanel?.hide();
  });
  tray.on('right-click', (_event, bounds) => {
    if (trayPanel && trayPanel.open(bounds)) return;
    try { tray.popUpContextMenu(buildMenu()); } catch (_) { /* ignore */ }
  });
  // Load the panel while the pointer rests on the icon, so the first right click is instant.
  tray.on('mouse-enter', () => trayPanel?.warm());
  return tray;
}

// App events
/**
 * Electron -> Tauri migration bridge. ON since 4.5.0 (the last Electron build): it moves the
 * install to the Rust app when the server sends a signed plan for this account. With
 * migrationBridgeConfig.cjs MIGRATION_BRIDGE_ENABLED false the module is never even loaded.
 */
function startMigrationBridge() {
  const bridgeConfig = require('./migrationBridgeConfig.cjs');
  if (!bridgeConfig.MIGRATION_BRIDGE_ENABLED || process.platform !== 'win32') return;
  try {
    require('./migrationBridge.cjs').start({
      app,
      fs,
      config: bridgeConfig,
      env: process.env,
      argv: process.argv,
      platform: process.platform,
      arch: process.arch,
      osRelease: require('os').release(),
      now: () => Date.now(),
      fetch: (url, opts) => net.fetch(url, opts),
      spawn: require('child_process').spawn,
      log,
      looksLikeJwt,
      readEncryptedFile: (file, opts = {}) => {
        // Same legacy plain-text acceptance as the owners of these files (token, app lock).
        const legacyPlain = opts.jwt ? looksLikeJwt : opts.json ? require('./tokenCrypto.cjs').looksLikeJsonObject : null;
        return readEncryptedFile(safeStorage, fs, file, legacyPlain ? { legacyPlain } : {});
      },
      readToken: async () => {
        const file = path.join(app.getPath('userData'), 'auth-token.bin');
        try {
          const t = fs.existsSync(file) ? await readEncryptedFile(safeStorage, fs, file, { legacyPlain: looksLikeJwt }) : null;
          return t && looksLikeJwt(t) ? t : null;
        } catch (_) {
          return null;
        }
      },
      getMainWindow: () => mainWindow,
      readOpenAtLogin,
      getLocale,
      // Same quiet moment as an automatic update install (no call, no typing, idle/background).
      // Re-read idle / background / lock first: the updater refreshes them only while an
      // Electron update is staged, so without this the bridge saw a stale "user at the
      // keyboard" forever and never got past "offered" (14 Dec 2026: 4 offered, 0 downloaded).
      // A fresh full-screen answer first (at most once a minute): never move the install
      // (two downloads, then a restart) while a game is in front.
      isQuietMoment: async () => {
        if (fullscreenProbe.due()) await fullscreenProbe.refresh();
        syncDeferralSignals();
        return decideUpdateInstall({ ...deferral, updateReady: true, explicitConfirm: false, prelaunch: false, now: Date.now() }).action === 'install';
      },
      // The migrator / setup downloads stop when a game starts (the bridge tries again later).
      watchGaming: (onGame) => {
        const timer = setInterval(() => {
          if (fullscreenProbe.due()) fullscreenProbe.refresh();
          if (mainGameScanDue()) scanForGameInMain();
          if (gamingNow()) onGame();
        }, DOWNLOAD_GAME_WATCH_MS);
        return () => clearInterval(timer);
      },
      quitForMigration: () => {
        isQuitting = true;
        installStarted = true; // a downloaded Electron update must not start on this quit
        autoUpdater.autoInstallOnAppQuit = false;
        app.quit();
      },
    });
  } catch (err) {
    log.warn('[migration] bridge failed to start:', err?.message || err);
  }
}

app.whenReady().then(async () => {
  // A second process that lost the single-instance lock must not create a
  // splash, check for updates or touch userData (2.11.9: the updater relaunch
  // plus a manual start used to run both boots side by side for a moment).
  if (!gotTheLock) return;
  try {
    const bootDir = app.getPath('userData');
    fs.mkdirSync(bootDir, { recursive: true });
    fs.writeFileSync(path.join(bootDir, 'boot-ok'), String(app.getVersion()), 'utf8');
  } catch (err) {
    log.warn('[boot] boot-ok write failed:', err?.message || err);
  }
  if (smokeLaunch) {
    log.info('[smoke] process started, exiting');
    app.exit(0);
    return;
  }

  // Main-process language before the splash: last UI language, else the OS languages.
  try {
    const osLanguages = [...(app.getPreferredSystemLanguages?.() || []), app.getLocale()];
    initLocale({ userDataDir: app.getPath('userData'), osLanguages });
  } catch (err) {
    log.warn('[i18n] locale init failed:', err?.message || err);
  }

  registerDescallProtocol();
  // Before any window loads: the page reads a handle, this hook signs its API requests.
  tokenBroker().install(session.defaultSession);
  loadNotifSnooze();
  if (!smokeBoot) ensureAutostartLoginItem();
  if (!smokeBoot) startMigrationBridge();

  try {
    bindSessionSetupDownloadCleanup({ session: session.defaultSession, app, log });
  } catch (err) {
    log.warn('[setup-cleanup] session bind failed:', err?.message || err);
  }
  // After an update is applied (or on every launch), drop older Setup installers from Downloads
  pruneOldSetupDownloads('app-ready', app.isPackaged ? app.getVersion() : null);

  registerProcessScannerIPC({ assertSender: assertTrustedSender });
  registerOverlayIPC(() => mainWindow);
  premium.init({
    electron: require('electron'),
    getMainWindow: () => mainWindow,
    appUrl: (route) => (isDev ? `http://localhost:5173${route}` : `descall://app${route}`),
    tokenFile: tokenFilePath,
    preloadPath: path.join(__dirname, 'preload.cjs'),
    iconPath: resolveAppIcon(),
    isDev,
    rebuildTray: () => rebuildTrayMenu?.(),
    showMain: () => showMainWindow(),
    log,
  });

  // F11 / F12 / Ctrl+Shift+I are bound per window (windowKeys.cjs, before-input-event), never
  // with globalShortcut: that took the keys away from every other app on the machine.

  app.on('activate', () => {
    if (mainWindow) {
      showMainWindow();
    } else if (!mainLaunchStarted && !prelaunchActive) {
      openMainApp();
    }
  });

  // Discord-like flow: splash first → check/update → only then open main UI
  await createSplashWindow();
  await runPrelaunchUpdateGate();
  scheduleBackgroundUpdateChecks();
});

app.on('window-all-closed', () => {
  // Don't quit — stay in tray
});

app.on('before-quit', () => {
  isQuitting = true;
  saveWindowStateNow();
  premium.flush();
  destroyOverlayWindow();
  trayPanel?.destroy();
  if (!updateReady || installStarted || !app.isPackaged) return;
  try {
    installStarted = true;
    startUpdateInstall('quit', { forceRun: false });
  } catch (err) {
    installStarted = false;
    log.error('[updater] quit install failed:', err?.message || err);
  }
});

// Auto-updater events
autoUpdater.on('checking-for-update', () => {
  log.info('[updater] Checking for update...');
  if (prelaunchActive) {
    updateSplash({
      status: SPLASH_TEXT.checking,
      detail: '',
      busy: true,
      showProgress: false,
    });
  }
});

autoUpdater.on('update-available', (info) => {
  log.info('[updater] Update available:', info.version);
  updateVersion = info.version || updateVersion;
  const userAsked = checkUserAsked;
  // The download starts here (or waits for a game); the renderer hears update:downloading
  // only once it really starts.
  setImmediate(() => beginUpdateDownload(prelaunchActive ? 'prelaunch' : 'check', { userAsked }));
  if (prelaunchActive) {
    updateSplash({
      status: SPLASH_TEXT.downloading,
      detail: info.version ? `v${info.version}` : '',
      busy: true,
      showProgress: true,
      percent: 0,
    });
    resolvePrelaunch({ type: 'update-available', version: info.version });
  }
});

autoUpdater.on('update-not-available', (info) => {
  log.info('[updater] Already up-to-date:', info.version);
  if (prelaunchActive) {
    updateSplash({
      status: SPLASH_TEXT.upToDate,
      detail: info.version ? `v${info.version}` : '',
      busy: true,
      showProgress: false,
    });
    resolvePrelaunch({ type: 'up-to-date', version: info.version });
  }
});

autoUpdater.on('error', (err) => {
  log.error('[updater] Error:', err?.message ?? err);
  if (prelaunchActive) {
    updateSplash({
      status: SPLASH_TEXT.checkFailed,
      detail: SPLASH_TEXT.starting,
      busy: true,
      showProgress: false,
    });
    resolvePrelaunch({ type: 'error', error: err });
  } else {
    // 'download' = a visible download failed (the card offers retry); 'check' = a quiet
    // background check failed, which the renderer does not surface.
    const phase = updateDownloadActive ? 'download' : 'check';
    updateDownloadActive = false;
    mainWindow?.webContents?.send('update:error', { message: String(err?.message || err || '').slice(0, 200), phase });
  }
});

autoUpdater.on('download-progress', ({ percent, bytesPerSecond, transferred, total }) => {
  log.info(`[updater] Downloading: ${percent.toFixed(1)}% (${bytesPerSecond} B/s)`);
  if (prelaunchActive) {
    const mb = total > 0 ? `${(transferred / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB` : '';
    updateSplash({
      status: SPLASH_TEXT.downloading,
      detail: mb,
      busy: true,
      showProgress: true,
      percent,
    });
  } else {
    mainWindow?.webContents?.send('update:progress', { percent, bytesPerSecond, transferred, total });
  }
});

autoUpdater.on('update-downloaded', (info) => {
  log.info('[updater] Update downloaded:', info.version);
  updateDownloadActive = false;
  updateReady = true;
  updateVersion = info.version;
  downloadedInstallerPath = info?.downloadedFile || autoUpdater.downloadedUpdateHelper?.file || null;
  const files = Array.isArray(info?.files) ? info.files : [];
  const exeFile = files.find((file) => String(file?.url || "").toLowerCase().endsWith(".exe")) || files[0];
  downloadedInstallerSize = Number(exeFile?.size) || null;
  pruneOldSetupDownloads('update-downloaded', info.version);

  if (prelaunchActive) {
    updateSplash({
      status: SPLASH_TEXT.installing,
      detail: info.version ? `v${info.version}` : '',
      busy: true,
      showProgress: true,
      percent: 100,
    });
    resolvePrelaunch({ type: 'update-downloaded', version: info.version });
    // Install immediately from splash — do not open main first
    scheduleSilentInstall();
    return;
  }

  const deferredForCall = isBusyWithLiveSession();
  mainWindow?.webContents?.send('update:ready', {
    version: info.version,
    deferred: deferredForCall,
  });
  // Staged only — do not send update:installing (that used to imply an immediate restart).
  rebuildTrayMenu?.();

  showNotificationWindow({
    title: 'Descall',
    body: et(deferredForCall ? 'update.downloadedDeferred' : 'update.downloaded', { version: info.version }),
    type: 'default',
    appIcon: true,
    duration: 8000,
    // Do not show()/focus() — notification must not steal the window.
  });

  scheduleSilentInstall();
});

// ─── Notification IPC ────────────────────────────────────────────────────────
// tag → { win, count } — one toast per chat / call; repeats update it in place.
const activeNotifByTag = new Map();

function mainWindowInFront() {
  try {
    return Boolean(
      mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() &&
      !mainWindow.isMinimized() && mainWindow.isFocused()
    );
  } catch (_) {
    return false;
  }
}

// Native OS toasts kept referenced until closed (otherwise GC drops the click handler).
const liveNativeToasts = new Set();
function showNativeToast({ title, body, tag, data, silent }) {
  try {
    const { Notification } = require('electron');
    if (!Notification.isSupported()) return false;
    const n = new Notification({ title: String(data?.from || title || 'Descall').slice(0, 120), body: String(data?.preview || body || '').slice(0, 300), silent });
    liveNativeToasts.add(n);
    n.on('click', () => {
      showMainWindow();
      mainWindow?.webContents?.send('notification:click', { title, body, tag, data });
    });
    n.on('close', () => liveNativeToasts.delete(n));
    n.on('failed', () => liveNativeToasts.delete(n));
    n.show();
    if (liveNativeToasts.size > 20) liveNativeToasts.delete(liveNativeToasts.values().next().value);
    return true;
  } catch (_) {
    return false;
  }
}

function showAppNotification(payload = {}) {
  // Descall+ modules may decorate (quick reply) or skip a toast.
  const hooked = premiumNotify.run(payload);
  if (!hooked) return null;
  const { title, options = {} } = hooked;
  const { body, tag = 'descall', data = {}, requireInteraction = false, avatarUrl = null } = options;

  const isCall    = data?.type === 'call' || data?.type === 'group-call';
  // Tray panel "Mute notifications": nothing but calls until the snooze ends.
  if (!isCall && trayModel.suppressNotification(options, notifSnoozeUntil, Date.now())) return null;
  // Descall in front: the in-app UI (message list, incoming call card) is
  // already showing this. A toast on top would be a duplicate.
  if (mainWindowInFront() && (isCall || !requireInteraction)) return null;

  // Descall+ quick reply: a DM becomes a native toast with an inline reply
  // field where the OS supports it; otherwise the capsule below is shown.
  if (hooked.quickReply && !isCall) {
    const shown = premiumNotify.showQuickReply({
      title: data?.from || title,
      body: data?.preview || body,
      conv: hooked.quickReply.conv,
      onClick: () => {
        showMainWindow();
        mainWindow?.webContents?.send('notification:click', { title, body, tag, data });
      },
    });
    if (shown) return null;
  }

  // Descall+ notification profiles: "toast" style uses the OS notification
  // instead of a capsule (the renderer only sends it for entitled users).
  if (options.style === 'toast' && !isCall && showNativeToast({ title, body, tag, data, silent: Boolean(options.silent) })) {
    return null;
  }

  const notifType = isCall ? 'call' : (String(tag).startsWith('mention') ? 'mention' : 'default');
  const duration  = isCall || requireInteraction ? 0 : 5000;
  const APP_KINDS = new Set(['friend-online', 'announcement']);
  const appIcon = !avatarUrl && (!data?.type || APP_KINDS.has(data.type));
  // 3.0.0 (mockup 33): capsule content — name + group / "şimdi", one-line
  // preview, status dot or group badge, "Mesaj" pill; calls "Ayşe arıyor...".
  const model = describeNotification({ title, body, data, appIcon, avatarUrl });
  const cardTitle = model.name;
  // "Mesaj" on "Mert çevrimiçi" opens that DM.
  const clickData = (d) => (d?.type === 'friend-online' && d.userId
    ? { type: 'dm', conversationId: d.userId, fromId: d.userId, from: d.username || '' }
    : (d || {}));

  // Grouping: another message for the same chat updates the visible toast
  // (new text + count chip, timer restarts) instead of closing and
  // re-opening a window for every message.
  const existing = activeNotifByTag.get(tag);
  if (existing && !isCall) {
    const count = (existing.count || 1) + 1;
    if (updateShownNotification(existing.win, { title: cardTitle, body: model.preview || '', context: model.context || '', count })) {
      existing.count = count;
      existing.data = data || {};
      return existing.win;
    }
  }
  if (existing) {
    activeNotifByTag.delete(tag);
    closeShownNotification(existing.win);
  }

  const entry = { win: null, count: 1, data: data || {} };
  const win = showNotificationWindow({
    title: cardTitle,
    body: model.preview || '',
    type: notifType,
    avatarUrl: avatarUrl || data?.avatarUrl || null,
    appIcon,
    from: data?.from || data?.username || null,
    duration,
    model,
    onClick: () => {
      showMainWindow();
      // Always send a consistent envelope so the renderer can route by data.type
      // (latest grouped message's data, so the click opens the right chat).
      mainWindow?.webContents?.send('notification:click', {
        title,
        body,
        tag,
        data: clickData(entry.data),
      });
    },
    onAccept: isCall ? () => {
      showMainWindow();
      mainWindow?.webContents?.send('notification:call-accept', data || {});
    } : undefined,
    onDecline: isCall ? () => {
      mainWindow?.webContents?.send('notification:call-decline', data || {});
    } : undefined,
  });

  if (win) {
    entry.win = win;
    activeNotifByTag.set(tag, entry);
    win.once('closed', () => {
      if (activeNotifByTag.get(tag) === entry) activeNotifByTag.delete(tag);
    });
  }
  return win;
}

trustedOn('notification:show', (_event, payload = {}) => {
  if (premium.isAuxWindow(_event?.sender)) return; // Descall+ pop-outs: the main window notifies
  showAppNotification(payload);
});

// Incoming-call toasts use duration 0. The renderer closes them by tag when
// the ring ends (accept, decline, cancel, end, miss, answered elsewhere).
trustedOn('notification:close', (_event, payload = {}) => {
  const tags = Array.isArray(payload.tags) ? payload.tags : [payload.tag];
  for (const tag of tags) {
    if (!tag || !activeNotifByTag.has(tag)) continue;
    const entry = activeNotifByTag.get(tag);
    activeNotifByTag.delete(tag);
    closeShownNotification(entry?.win);
  }
});

trustedHandle('show-notification', (_event, payload = {}) => {
  const title = payload?.title;
  const options = payload?.options
    ? payload.options
    : {
        body: payload?.body,
        tag: payload?.tag,
        data: payload?.data,
        requireInteraction: payload?.requireInteraction,
        silent: payload?.silent,
        avatarUrl: payload?.avatarUrl,
      };
  showAppNotification({ title, options });
  return true;
});

// IPC handlers
// Composer paste fallback: clipboard image as PNG bytes (null when none). Electron 44 removed
// clipboard.readImage(); clipboardImage.cjs reads it through the async clipboard.read().
trustedHandle('clipboard:read-image', () => readClipboardImagePng({ clipboard, nativeImage }));
// Copy fallback (src/lib/copyText.js) when navigator.clipboard.writeText is refused: string
// only, size-capped, resolves { ok } and never rejects.
trustedHandle('clipboard:write-text', (_event, text) => writeClipboardText({ clipboard, text }));

ipcMain.handle('app-version', () => {
  return app.getVersion();
});

trustedHandle('check-for-updates', async () => {
  if (!isPackaged) return { success: true, skipped: true };
  try {
    const result = await checkForAppUpdates('ipc');
    const latest = result?.updateInfo?.version || null;
    const available = Boolean(result && (typeof result.isUpdateAvailable === 'boolean' ? result.isUpdateAvailable : (latest && latest !== app.getVersion())));
    if (!result && lastUpdateCheckError && !updateReady) return { success: false, error: lastUpdateCheckError, updateReady, updateVersion };
    return { success: true, updateInfo: result?.updateInfo || null, available, updateReady, updateVersion };
  } catch (err) {
    log.error('[updater] Manual check failed:', err?.message);
    return { success: false, error: err?.message };
  }
});

ipcMain.on('voice:set-busy', (event, busy) => {
  if (!mainWindow || mainWindow.isDestroyed?.() || event.sender !== mainWindow.webContents) return;
  const next = Boolean(busy);
  if (next === voiceBusyFromRenderer && next === deferral.voiceBusy) return;
  voiceBusyFromRenderer = next;
  deferral = applyDeferralEvent(deferral, { type: 'voice-busy', busy: next, now: Date.now() });
  log.info(`[updater] voice-busy=${next} graceUntil=${deferral.graceUntil || 0} armed=${deferral.callDeferralArmed}`);
  if (updateReady) evaluatePendingUpdate('voice-busy');
});

ipcMain.on('game:set-busy', (event, busy, exes) => {
  if (!mainWindow || mainWindow.isDestroyed?.() || event.sender !== mainWindow.webContents) return;
  const next = Boolean(busy);
  if (next && Array.isArray(exes) && exes.length) learnKnownGames(exes.slice(0, 16));
  if (next === gameFromRenderer) return;
  gameFromRenderer = next;
  if (next) lastGamingAt = Date.now();
  log.info(`[updater] game running=${next}`);
  // A game that starts during an automatic download stops it now, not at the next 2 s tick.
  if (next && downloadToken && downloadWatchTimer) {
    log.info('[updater] download stopped: a game started');
    try { downloadToken.cancel(); } catch (_) { /* already done */ }
  }
  if (updateReady) evaluatePendingUpdate('game-busy');
});

ipcMain.on('activity:set-busy', (event, busy) => {
  if (!mainWindow || mainWindow.isDestroyed?.() || event.sender !== mainWindow.webContents) return;
  const next = Boolean(busy);
  if (next === userBusyFromRenderer) return;
  userBusyFromRenderer = next;
  deferral = applyDeferralEvent(deferral, { type: 'user-busy', busy: next, now: Date.now() });
  if (updateReady && !next) evaluatePendingUpdate('user-busy');
});

trustedHandle('restart-app', () => requestExplicitInstall('ipc'));

trustedHandle('restart-app-confirmed', () => {
  // The user explicitly chose to end the call and restart.
  if (!updateReady) {
    isQuitting = true;
    app.relaunch();
    app.quit();
    return { installing: false, relaunch: true };
  }
  const decision = decideUpdateInstall({
    ...deferral,
    updateReady: true,
    voiceBusy: isBusyWithLiveSession(),
    now: Date.now(),
    explicitConfirm: true,
  });
  if (decision.reason !== 'user-confirmed') {
    return { installing: false };
  }
  const installed = applyDownloadedUpdate('user-confirmed', { allowDuringCall: true });
  return { installing: installed };
});

ipcMain.handle('get-update-status', () => {
  return { updateReady, updateVersion };
});

ipcMain.handle('minimize-window', () => {
  if (mainWindow) mainWindow.minimize();
});

ipcMain.handle('maximize-window', () => {
  toggleMaximize(mainWindow);
});

ipcMain.handle('close-window', () => {
  if (mainWindow) mainWindow.close();
});

ipcMain.handle('window:content-box', () => measureWindowOcclusion(mainWindow));

ipcMain.handle('is-window-focused', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  // Frameless pencerelerde hide()/minimize() sonrası isFocused() güvenilmez şekilde
  // true dönebiliyor (bilinen Electron davranışı). Görünürlük/minimize durumunu da
  // kontrol etmeden bu sonuca güvenmek, arka planda veya minimize iken bildirimlerin
  // "pencere zaten görünüyor" sanılıp atlanmasına yol açıyordu.
  if (!mainWindow.isVisible() || mainWindow.isMinimized()) return false;
  return mainWindow.isFocused();
});

ipcMain.handle('focus-window', () => {
  showMainWindow();
});

// Desktop capturer — screen share sources
// `{ thumbnails: false }` (Dec 2026): the list only, no picture of every window and no
// icons, so the in-app picker opens at once (taking a 320x240 thumbnail of each window
// first took 1–3 s on a busy PC); the renderer then asks again with thumbnails and fills
// the tiles. Without the option (older renderers, the refresh button): pictures as before.
trustedHandle('get-screen-sources', async (_e, opts) => {
  const withThumbs = !(opts && typeof opts === 'object' && opts.thumbnails === false);
  const t0 = Date.now();
  try {
    if (process.platform === 'darwin' && systemPreferences?.getMediaAccessStatus) {
      const access = systemPreferences.getMediaAccessStatus('screen');
      if (access === 'denied' || access === 'restricted') {
        log.warn('[ScreenShare] macOS Screen Recording permission is', access);
      }
    }
    const sources = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: withThumbs ? { width: 320, height: 240 } : { width: 0, height: 0 },
      fetchWindowIcons: withThumbs,
    });
    const out = sources.map(s => {
      let appIconDataURL = null;
      try { appIconDataURL = withThumbs && s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.resize({ width: 32, height: 32 }).toDataURL() : null; } catch (_) { appIconDataURL = null; }
      let thumbnailDataURL = '';
      try { thumbnailDataURL = withThumbs && s.thumbnail && !s.thumbnail.isEmpty() ? s.thumbnail.toDataURL() : ''; } catch (_) { thumbnailDataURL = ''; }
      return {
        id: s.id,
        name: s.name,
        thumbnailDataURL,
        // Window tiles show the app's icon in the picker (fetchWindowIcons above).
        appIconDataURL,
      };
    });
    log.info(`[ScreenShare] ${out.length} sources ${withThumbs ? 'with' : 'without'} thumbnails in ${Date.now() - t0} ms`);
    return out;
  } catch (err) {
    log.error('get-screen-sources error:', err);
    return [];
  }
});

// Returns { ok, audio } (truthy, like the old `true`): `audio` is the system
// audio policy ('exclude-self' | 'off') so the renderer can say "video only".
trustedHandle('screen-share:select-source', (_e, sourceId) => {
  if (typeof sourceId !== 'string' || !/^(screen|window):[\w:.-]+$/.test(sourceId)) return false;
  setPendingDisplaySource(sourceId);
  return { ok: true, audio: systemAudioPolicy({ platform: process.platform, release: require('os').release() }) };
});

// Security: Handle downloads
// The renderer names the file: safeDownload.cjs keeps it a plain file name directly
// inside Downloads (no separators, '..', reserved characters or device names).
trustedOn('download-file', async (event, payload) => {
  try {
    const { url, filename } = payload || {};
    if (!isDownloadableUrl(url)) throw new Error('download-file: only http(s) URLs');
    const { filePath: wanted, name } = resolveDownloadPath(app.getPath('downloads'), filename);

    // Electron's own fetch (node-fetch was never a dependency, so this always threw), and a
    // failed response is never written to disk; an existing file gets a " (1)" sibling.
    const response = await net.fetch(url);
    if (!response.ok) throw new Error(`download-file: HTTP ${response.status}`);
    const buffer = Buffer.from(await response.arrayBuffer());
    const filePath = uniqueDownloadPath(wanted, (p) => fs.existsSync(p));
    await fs.promises.writeFile(filePath, buffer);

    const setupVer = versionFromSetupFilename(name);
    if (setupVer || isDescallSetupDownloadUrl(url)) {
      pruneOldSetupDownloads('download-file', setupVer);
    }
    
    shell.showItemInFolder(filePath);
    return { success: true, path: filePath };
  } catch (error) {
    log.error('Download error:', error);
    return { success: false, error: error.message };
  }
});

// Register custom protocol for sounds
app.on('ready', () => {
  // Files under the app root only (appProtocolPath.cjs): '..' and outside paths get ACCESS_DENIED.
  const legacyRoot = path.join(__dirname, '..');
  protocol.registerFileProtocol('app', (request, callback) => {
    const resolved = resolveLegacyAppFile(legacyRoot, request.url);
    if (resolved.forbidden) {
      log.warn('[protocol] app:// path refused:', String(request.url || '').slice(0, 200));
      callback({ error: -10 }); // net::ERR_ACCESS_DENIED
      return;
    }
    callback({ path: resolved.filePath });
  });
});

// Single instance lock
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    // Shortcut, taskbar, or Start menu while a tray instance is already up.
    userRequestedShow = true;
    deliverJumpTask(jumpList.parseJumpTask(argv)); // 4.2 jump list
    if (mainWindow && !mainWindow.isDestroyed()) {
      showMainWindow();
      return;
    }
    try {
      if (splashWindow && !splashWindow.isDestroyed()) {
        splashWindow.show();
        splashWindow.center();
      }
    } catch (_) { /* splash not up yet — ready-to-show will honor userRequestedShow */ }
  });
}

log.info('Electron main process initialized');
