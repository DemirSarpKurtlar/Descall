import React, { Suspense, lazy } from "react";
import { removeBootSplashNow, rootHasPainted } from "./lib/bootSplashDirect.js";
import ReactDOM from "react-dom/client";
import { isPublicMarketingPath } from "./site/marketingPaths";
import { isCapacitorNativeShell, isDesktopShell, shouldBootMarketingShell } from "./lib/entryShell";
import { getToken, hydrateSecureToken } from "./lib/storage";
import { isAnalyticsAllowed } from "./site/analyticsGate";
import { clearModuleLoadRecovery } from "./lib/moduleLoadError";
import { captureVisit } from "./lib/attribution";
import { installFlagFont } from "./lib/flagFont.js";
import { installDragClickGuard } from "./lib/dragClickGuard.js";
import { startErrorReporting } from "./lib/sentry";
import { applyDocumentTheme } from "./lib/themeDocument";
import { installWaapiCommitOnCancel } from "./lib/waapiCommitOnCancel.js";
import { afterFirstScreen } from "./lib/afterFirstScreen.js";
import { shouldPrefetchAppOnMarketing, afterLoadIdle } from "./lib/marketingAppPrefetch.js";

// framer-motion WAAPI hand-off: no one-frame flash when a menu, modal or
// Settings finishes fading (lib/waapiCommitOnCancel.js). Before any render.
try {
  installWaapiCommitOnCancel();
} catch {
  /* animations still run, only the end-frame guard is missing */
}

// On-device viewport readout (?vpdebug=1 / ?vpdebug=0). Loaded only when asked.
try {
  if (typeof window !== "undefined" && (/[?&]vpdebug=/.test(window.location.search) || window.localStorage?.getItem("descall:vpdebug") === "1")) {
    import("./lib/viewportDebug.js").then((m) => {
      if (!m.viewportDebugWanted(window.location.search, window.localStorage)) return;
      const go = () => m.installViewportDebug();
      if (document.body) go();
      else window.addEventListener("DOMContentLoaded", go, { once: true });
    });
  }
} catch {
  /* debug only */
}

// Crash/error reporting (prod only, lazy-loaded after first paint, buffers earlier errors).
startErrorReporting();

// Desktop smooth zoom + uncaught error reporting (lib/lateBoot.js, own chunk).
import("./lib/lateBoot.js").then((m) => m.lateBoot()).catch(() => {});

try {
  captureVisit();
} catch {
  /* first-touch capture is best-effort */
}
// Windows has no flag emoji glyphs: use the bundled Twemoji flag subset there.
installFlagFont();
// Selecting text in a modal and releasing over its backdrop must not close the modal.
installDragClickGuard();
// Lazy so the marketing first-paint bundle does not pull Capacitor in.
if (isCapacitorNativeShell()) {
  // Android system back (MainActivity calls window.__descallAndroidBack): native shell only.
  import("./lib/androidBack")
    .then((mod) => mod.installAndroidBack())
    .catch(() => {});
  // Android: status / navigation bar icons follow the in-app theme (no-op on iOS).
  import("./lib/androidSystemBars.js")
    .then((mod) => mod.installAndroidSystemBars())
    .catch(() => {});
  import("./lib/fluid/haptics.js")
    .then((mod) => mod.installIosHapticHints())
    .catch(() => {});
  // Android: Google Play install referrer, once per install, for the sign-up source.
  import("./lib/installReferrer.js")
    .then((mod) => mod.captureInstallReferrer())
    .catch(() => {});
} else if (typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent || "")) {
  // Android Chrome: the back gesture closes an open menu / sheet before it
  // leaves the screen under it (one history entry per open layer).
  import("./lib/androidBack")
    .then((mod) => mod.installWebBackDismiss())
    .catch(() => {});
}

const path = typeof window !== "undefined" ? window.location.pathname || "/" : "/";
// Electron or the Rust / Tauri app (lib/desktopShell.js).
const isElectronDesktop = typeof window !== "undefined" && isDesktopShell();
// Yönetici › Kayıt İstatistikleri window (Electron opens it as its own BrowserWindow):
// boot only that page, not the whole app (no socket, no second session shell).
const isSignupStatsWindow = /^\/admin\/signup-stats\/?$/.test(path);
// Yönetici Paneli window (Electron, 3.1): the whole admin panel in its own
// BrowserWindow so the main Descall window stays usable beside it.
const isAdminPanelWindow = /^\/admin\/panel\/?$/.test(path);
// Desktop passkey handoff (lib/passkeys/handoff.js): the browser half, a standalone page
// (no app shell, no socket, no session) at https://descall.com/passkey/desktop.
const isPasskeyDesktopPage = /^\/passkey\/desktop\/?$/.test(path);
// 4.3 "Paylaş > Descall": the share sheet page (Android DescallShareActivity loads /share);
// boots only the sheet, never the app shell or the socket.
const isSharePage = /^\/share\/?$/.test(path);
// "Ben degildim" / "Bendim" from a passkey security e-mail: standalone page as well
// (components/passkeys/PasskeyReportPage.jsx), it works without being signed in.
const isPasskeyReportPage = /^\/passkey\/report\/?$/.test(path);
// iPhone app "Google ile devam et" (lib/googleAppHandoff.js): the Safari half, a standalone
// page as well (components/auth/GoogleHandoffPage.jsx), opened in ASWebAuthenticationSession.
const isGoogleHandoffPage = /^\/app\/google-signin\/?$/.test(path);
const isAdminWindow = isSignupStatsWindow || isAdminPanelWindow || isPasskeyDesktopPage || isPasskeyReportPage || isSharePage || isGoogleHandoffPage;
// Native Capacitor app (iOS/Android), the landing page is web-only.
const isNativeApp = isCapacitorNativeShell();
const isNativeAndroid = (() => {
  try {
    return isNativeApp && window.Capacitor?.getPlatform?.() === "android";
  } catch {
    return false;
  }
})();

/**
 * Schedule third-party analytics only after an explicit cookie accept.
 * No idle auto-grant: Reject stays as easy as Accept, including in the signed-in app.
 */
function scheduleAnalytics({ preferMarketing }) {
  let started = false;
  const start = () => {
    if (!isAnalyticsAllowed()) {
      started = false;
      import("./site/analytics")
        .then((m) => m.shutdownAnalytics())
        .catch(() => {});
      return;
    }
    if (started) return;
    started = true;
    import("./site/analytics")
      .then((m) => m.initAnalytics())
      .catch(() => {});
  };

  window.addEventListener("descall:analytics-allowed", start);
  window.addEventListener("descall:cookie-consent", start);
  // Re-check if consent already stored from a prior visit.
  if (isAnalyticsAllowed()) {
    window.setTimeout(start, preferMarketing ? 1500 : 500);
  }
}

function isNativeAndroidShell() {
  try {
    return isNativeApp && window.Capacitor?.getPlatform?.() === "android";
  } catch {
    return false;
  }
}

function preloadAppStyles() {
  const loadStyles = () => {
    import("./styles/blackjack.css").catch(() => {});
    import("./styles/slot-cabinet.css").catch(() => {});
    import("./styles/coinflip.css").catch(() => {});
  };
  // Android app: no noise-suppression warm-up at boot (about 410 KB of WASM
  // compiled and 90 KB of worklets read on every app open, call or not); the
  // call paths warm it when a call rings or a voice channel is joined, which
  // gives it seconds before the mic opens. The game styles wait until the app
  // is idle: each inserted sheet restyles the whole document mid-boot.
  if (isNativeAndroidShell()) {
    const idle = window.requestIdleCallback || ((fn) => window.setTimeout(fn, 1));
    window.setTimeout(() => idle(loadStyles, { timeout: 4000 }), 6000);
    return;
  }
  import("./lib/noiseSuppression")
    .then((m) => m.preloadNoiseSuppression?.())
    .catch(() => {});
  loadStyles();
}


try {
  /* Cheap first-paint theme (marketing pages and the boot splash). The full
     Settings › Görünüm (auto theme, text size, reduce motion / transparency)
     is applied by lib/appearanceSync.js before the app renders, see
     prefetchAppChunk(). Kept out of this entry so the marketing JS budget
     holds. */
  const raw =
    localStorage.getItem("descall_user_settings") ||
    localStorage.getItem("descall_settings") ||
    "{}";
  const settings = JSON.parse(raw);
  const theme = settings.premiumThemeKey || (settings.darkMode === false ? "light" : "dark");
  const accentColor = settings.premiumThemeKey ? null : settings.accentColor;
  applyDocumentTheme(document.documentElement, theme, { accentColor });
} catch {
  document.documentElement.setAttribute("data-theme", "dark");
}

const statusEl = document.getElementById("boot-status");
// Keep status for screen readers only, splash UI is logo + thin bar (no STARTING wall).
// The inline splash already wrote "Yükleniyor" (window.__descallBootTr). Catalogs
// are still loading here, so translate() would flip it to English "Loading" (B2).
// Other languages take the inline boot copy (index.html), English is the fallback.
if (statusEl && !window.__descallBootTr) statusEl.textContent = window.__descallBootCopy?.waitLabel || "Loading";

/**
 * Progressive marketing hydration: paint #seo-static first (LCP / crawlers),
 * then swap to the real MarketingLayout nav, never leave humans stuck on the
 * crawler text shell (looks like a broken menu).
 */
function scheduleMarketingHydration(run) {
  let started = false;
  let prefetched = false;
  const prefetch = () => {
    if (prefetched) return;
    prefetched = true;
    import("./site/hydrateMarketing.jsx").catch(() => {});
  };
  const start = () => {
    if (started) return;
    started = true;
    cleanup();
    run();
  };
  const onHydrateEvent = () => start();
  const onPrefetch = () => prefetch();
  const onEngage = (e) => {
    const t = e?.target;
    if (!t || typeof t.closest !== "function") return;
    // Native SEO <a href> stays MPA, full navigation, no client hydrate required.
    if (t.closest("#seo-static a[href]")) return;
    // Explicit hydrate hooks in prerender shell / CTAs (Start free, Sign in, …).
    if (t.closest("[data-hydrate], [data-auth], button, [role='button']")) start();
  };
  const cleanup = () => {
    window.removeEventListener("descall:hydrate-marketing", onHydrateEvent);
    window.removeEventListener("descall:prefetch-hydrate", onPrefetch);
    window.removeEventListener("pointerdown", onEngage);
    window.removeEventListener("keydown", onEngage);
  };
  window.addEventListener("descall:hydrate-marketing", onHydrateEvent);
  window.addEventListener("descall:prefetch-hydrate", onPrefetch);
  window.addEventListener("pointerdown", onEngage, { passive: true });
  window.addEventListener("keydown", onEngage);
  // Deep-link auth routes must hydrate immediately.
  if (/^\/(login|register|tr\/login|tr\/register)\/?$/.test(path) || /[?&]auth=/.test(window.location.search || "")) {
    start();
    return;
  }
  if (!isPublicMarketingPath(path)) return;
  // Hydrate right away on every public marketing route. The prerendered page is the
  // first paint (header and home hero mirror the React layout); React takes over with
  // a short cross-fade (MarketingApp RevealMarketingShell).
  start();
}

async function bootApp() {
  // Authenticated (or non-marketing) boot: never leave prerendered marketing HTML
  // visible above the React app, that stacks Privacy links over the app.
  try {
    document.documentElement.setAttribute("data-react-ready", "1");
    document.documentElement.setAttribute("data-app-shell", "1");
    if (isElectronDesktop) {
      document.documentElement.classList.add("electron-app");
      document.body.classList.add("electron-app");
    }
    if (isNativeApp) {
      document.documentElement.classList.add("native-app");
      if (isNativeAndroid) document.documentElement.classList.add("native-android");
    }
    document.documentElement.setAttribute("data-marketing-ready", "1");
    document.getElementById("seo-static")?.remove();
    const consent = document.getElementById("mkt-consent-static");
    if (consent) {
      consent.hidden = true;
      consent.style.display = "none";
    }
  } catch {
    /* ignore */
  }

  // One parallel wave (was two sequential ones): providers, styles, i18n,
  // glass flags and the boot skeleton. App.jsx was already requested in
  // boot() (prefetchAppChunk), so it downloads/parses alongside.
  // react-router and the ErrorBoundary load here, not in the entry chunk: the marketing
  // first paint never needs them (hydrateMarketing brings its own router).
  const wave = Promise.all([
      import("./context/ToastContext"),
      import("./context/LocaleContext"),
      import("./components/IosPwaInstallBanner"),
      import("./components/boot/AppBootSkeleton.jsx"),
      import("./lib/appRouter.js"),
      import("./components/ErrorBoundary"),
      // Desktop title bar for the boot placeholder and the root crash screen (App draws its own).
      import("./components/DesktopTitleBarSlot.jsx"),
      // Framer Motion follows the system / in-app "reduce motion" (same chunk as the app's motion).
      import("./components/a11y/ReducedMotionConfig.jsx"),
      // Same cascade order as before: app styles, then the skeleton's.
      import("./styles.css").then(() => import("./styles/boot-skeleton.css")),
      // Android app: Inter (the mockup face iOS matches with SF Pro) + status-bar gap.
      isNativeAndroid ? import("./styles/android-native.css").catch(() => {}) : null,
      import("./i18n/index.js").then((m) => m.loadI18nCatalogs()),
      // iPhone + mobile web Liquid Glass (html.glass-ui) and desktop Liquid Glass
      // (html.glass-desktop, on at >=960px unless a kill switch says otherwise).
      import("./lib/glassUi.js").then((m) => m.initGlassUi()).catch(() => {}),
      import("./lib/glassDesktop.js").then((m) => m.initGlassDesktop()).catch(() => {}),
      // 3.7.15: Electron minimized / tray → pause animations; idle / hidden page
      // (iOS background, locked phone in a call) → pause them too.
      import("./lib/appVisibility.js").then((m) => {
        m.installAppVisibility(); m.installIdlePause(); m.installPageHiddenPause();
        // Every shell (lib/appVisibility.js installEntranceRelease): one-shot entrances finish under the
        // pause classes; only loops stay paused. Electron had no release: the update card that came in
        // while the window was idle sat at opacity 0 until the mouse moved.
        m.installEntranceRelease();
        // app-idle pauses only the elements that loop (data-idle-pause), not every element of the page.
        m.installIdleLoopPause();
      }).catch(() => {}),
      // Cosmetic loops (name effects, frames, shop previews) pause while scrolled out of view.
      import("./lib/cosmeticMotion.js").then((m) => m.installCosmeticMotion()).catch(() => {}),
      // iPhone / Android apps: premium theme scenes play for a few seconds, then hold still.
      isNativeApp ? import("./lib/sceneIntro.js").then((m) => m.installSceneIntro()).catch(() => {}) : null,
    ]);
  // Web: the App chunk (about 550 KB gzip) used to be requested only after this whole
  // wave, i18n catalogs included, when React first rendered the lazy RootApp: one more
  // network + compile step on every cold start. Request it now, alongside the wave.
  // Only after the wave's import() calls above: Vite inserts a chunk's stylesheets when
  // its import starts, so the cascade stays styles.css first, App's sheets after (the
  // boot skeleton's sheet, chained behind styles.css, holds only its own selectors).
  // Native shells and the desktop app requested it in boot() already (same promise).
  if (!isAdminWindow) prefetchAppChunk().catch(() => {});
  const [
    { ToastProvider },
    { LocaleProvider },
    { default: IosPwaInstallBanner },
    { default: AppBootSkeleton },
    { BrowserRouter, HashRouter },
    { default: ErrorBoundary },
    { default: DesktopTitleBarSlot },
    { default: ReducedMotionConfig },
  ] = await wave;
  // The main desktop window keeps its title bar on every screen; the admin / stats / share
  // windows draw their own bar.
  const desktopBar = isElectronDesktop && !isAdminWindow;

  const Router = window.location.protocol === "file:" ? HashRouter : BrowserRouter;
  const RootApp = isSharePage
    ? lazy(() => import("./components/share/SharePage.jsx"))
    : isPasskeyDesktopPage
    ? lazy(() => import("./components/passkeys/PasskeyDesktopPage.jsx"))
    : isPasskeyReportPage
    ? lazy(() => import("./components/passkeys/PasskeyReportPage.jsx"))
    : isGoogleHandoffPage
    ? lazy(() => import("./components/auth/GoogleHandoffPage.jsx"))
    : isSignupStatsWindow
    ? lazy(() => import("./components/admin/signupStats/SignupStatsPage.jsx"))
    : isAdminPanelWindow
      ? lazy(() => import("./components/admin/AdminPanelPage.jsx"))
      : lazy(() => prefetchAppChunk());

  ReactDOM.createRoot(document.getElementById("root")).render(
    <React.StrictMode>
      <ErrorBoundary desktopBar={desktopBar}>
        <ToastProvider>
          <LocaleProvider>
            {/* react-router 7 wraps router updates in React.startTransition by
                default; v6 rendered them synchronously. Keep the v6 behaviour so a
                route change paints before the next click (same UX as before the upgrade). */}
            <Router useTransitions={false}>
              <ReducedMotionConfig>
                <Suspense fallback={<>{desktopBar ? <DesktopTitleBarSlot /> : null}<AppBootSkeleton /></>}>
                  <RootApp />
                </Suspense>
                {isGoogleHandoffPage ? null : <IosPwaInstallBanner />}
              </ReducedMotionConfig>
            </Router>
          </LocaleProvider>
        </ToastProvider>
      </ErrorBoundary>
    </React.StrictMode>
  );

  // Only a boot whose App chunk really loaded re-arms the one-shot module
  // reload. Clearing on a bare timer turned a chunk that keeps failing into an
  // endless reload loop behind "Yükleniyor" (2.11.9); now the second failure
  // reaches the ErrorBoundary's error screen with its retry button.
  (isAdminWindow ? Promise.resolve() : prefetchAppChunk())
    .then(() => window.setTimeout(() => clearModuleLoadRecovery(), 4000))
    .catch(() => {});

  // Hand off to the real shell/skeleton ASAP, do not wait for getMe / sessionChecked.
  // Brand flash ~0.45s, hard cap ~1.8s so hard refresh never sticks on the splash.
  try {
    requestAnimationFrame(() => {
      // Native: the splash is the system launch screen's twin, so a minimum
      // "brand flash" is only waiting; hide it on the app's first paint.
      window.__descallDismissBootSplash?.({ minMs: isNativeApp ? 0 : 450, maxMs: 1800 });
    });
  } catch {
    /* ignore */
  }
}

let appChunkPromise = null;
/** Start downloading / parsing the app bundle once; lazy() reuses the promise. */
function prefetchAppChunk() {
  if (!appChunkPromise) {
    // Görünüm lands before the first app frame; App.jsx keeps it in sync after.
    const appearance = Promise.all([import("./lib/appearanceSync.js"), import("./lib/appearancePrefs.js")])
      .then(([sync, prefs]) => {
        sync.applyStoredAppearance({ premium: prefs.readStoredSettings().premiumThemeKey || null });
        sync.installFontShortcuts();
      })
      .catch(() => {});
    appChunkPromise = Promise.all([import("./App.jsx"), appearance]).then(([mod]) => mod);
  }
  return appChunkPromise;
}

async function boot() {
  // Native shells and the desktop app always boot the app (never the
  // marketing shell): fetch the big App chunk while the Keychain read runs,
  // instead of after it and after the provider wave (cold-start waterfall).
  if ((isNativeApp || isElectronDesktop) && !isAdminWindow) prefetchAppChunk().catch(() => {});
  // iOS: copy the Keychain token into memory before any getToken() / render.
  // Web, Android, and Electron return immediately and keep their existing store.
  await hydrateSecureToken();
  const hasSession = Boolean(getToken());
  const preferMarketingShell = !isAdminWindow && shouldBootMarketingShell({
    pathname: path,
    search: typeof window !== "undefined" ? window.location.search || "" : "",
    hasSession,
    isElectron: isElectronDesktop,
    isNativeApp,
  });
  // Signed-in app: /auth/me, the friends list and the DM previews go out now,
  // in parallel with the App chunk; App's own calls take these promises
  // (lib/bootPrefetch.js, one request each, a plain request on any miss).
  // Hybrid server: ask the primary which node (Render or the PC) this tab uses, max 1.5 s,
  // in parallel with everything below; the first socket connect waits for the answer.
  if (!preferMarketingShell) {
    import("./lib/nodeRouting.js")
      .then((m) => m.initNodeRouting())
      .catch(() => {});
  }
  if (!preferMarketingShell && hasSession && !isAdminWindow) {
    const token = getToken();
    import("./api/bootPrefetch.js")
      .then((m) => m.startBootPrefetch(token))
      .catch(() => {});
  }
  scheduleAnalytics({ preferMarketing: preferMarketingShell });
  // Performans: real-user metrics (sampled, sendBeacon), after the first screen on every shell.
  afterFirstScreen(() => {
    import("./lib/perf/rum.js").then((m) => m.startRum()).catch(() => {});
  });
  // Warm-ups only (noise-suppression WASM + worklets, game CSS): after the first
  // screen, not while the App chunk evaluates (cold start is CPU bound on Android).
  if (!preferMarketingShell) afterFirstScreen(preloadAppStyles);

  if (preferMarketingShell) {
    scheduleMarketingHydration(() => {
      import("./site/hydrateMarketing.jsx")
        .then((m) => {
          m.hydrateMarketing();
          // Warm the App chunk after load + idle, never on Save-Data / 2G / 3G
          // (lib/marketingAppPrefetch.js); lazy() loads it on demand otherwise.
          // Only a boot whose App chunk really loaded re-arms the one-shot module
          // reload. Clearing on a bare timer turned a chunk that keeps failing into an
          // endless reload loop behind "Yükleniyor" (2.11.9); now the second failure
          // reaches the ErrorBoundary's error screen with its retry button.
          if (shouldPrefetchAppOnMarketing()) {
            afterLoadIdle(() => {
              prefetchAppChunk()
                .then(() => window.setTimeout(() => clearModuleLoadRecovery(), 4000))
                .catch(() => {});
            });
          }
        })
        .catch((err) => {
          // The prerendered page stays as it is: readable, with working links.
          console.error("[boot] marketing hydrate failed", err);
        });
    });
    return;
  }
  await bootApp();
}

boot().catch((err) => {
  console.error("[boot] failed", err);
  try {
    window.__descallBootFailed?.();
  } catch {
    /* ignore */
  }
  import("./lib/moduleLoadError")
    .then((mod) => {
      if (mod.isModuleLoadError(err)) mod.recoverFromModuleLoadError();
    })
    .catch(() => {});
});

// Absolute failsafe, splash must never exceed ~2s even if React boot stalls.
// Without index.html's inline boot scripts (CSP) remove it here once the app painted.
window.setTimeout(() => {
  try {
    if (typeof window.__descallDismissBootSplash === "function") {
      window.__descallDismissBootSplash({ minMs: 0, maxMs: 0 });
    } else if (rootHasPainted()) {
      removeBootSplashNow();
    }
  } catch {
    /* ignore */
  }
}, 2000);
