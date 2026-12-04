/**
 * Sentry error reporting for the app: web (descall.com), Electron renderer, Capacitor iOS webview.
 *
 * - Production builds only, never from localhost / dev servers (native shells excepted: they
 *   serve the bundle from a localhost-like origin).
 * - Errors only: no tracing, no Session Replay, no session tracking, no console breadcrumbs.
 * - The SDK is lazy-loaded after first paint (keeps the marketing JS budget); errors thrown
 *   before it loads are buffered and sent once it is ready.
 */
import { afterFirstScreen } from "./afterFirstScreen.js";
import { isDesktopShell } from "./desktopShell.js";
import { desktopShellTag, isDesktopDevOrigin, isLocalHost } from "./sentryShell.js";
// Ayarlar › Gizlilik › "Hata raporlarını gönder": off = nothing is sent from this device.
import { errorReportsEnabled } from "./privacyPrefs.js";

const SENTRY_DSN =
  "https://dd5fad1cc547154ece0dd5ff07edb982@o4512220968779776.ingest.de.sentry.io/4512221008035920";
// eslint-disable-next-line no-undef
const APP_VERSION = typeof __DESCALL_VERSION__ !== "undefined" ? __DESCALL_VERSION__ : null;
const MAX_EARLY = 20;

let enabled = null;
let sentry = null;
let loading = null;
const early = [];

// Cheap check via the global Capacitor bridge (injected before page scripts in the native shell),
// so @capacitor/core is not pulled into the first-paint entry chunk.
function capacitorGlobal() {
  return typeof window !== "undefined" ? window.Capacitor : null;
}

function isNativeShell() {
  try {
    const cap = capacitorGlobal();
    return Boolean(cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform());
  } catch {
    return false;
  }
}

function isElectron() {
  return isDesktopShell();
}

/** Platform tag: 'ios' (native Capacitor iOS), 'electron', 'android' (native shell) or 'web'. */
export function sentryPlatform(isNativeIOS) {
  if (isNativeIOS()) return "ios";
  if (isElectron()) return "electron";
  if (isNativeShell()) {
    try {
      const p = capacitorGlobal().getPlatform();
      if (p) return p;
    } catch {
      /* fall through */
    }
  }
  return "web";
}

export function isErrorReportingEnabled() {
  if (enabled !== null) return enabled;
  enabled = false;
  try {
    if (!import.meta.env.PROD || typeof window === "undefined") return enabled;
    if (isElectron() || isNativeShell()) {
      // Electron / Tauri dev runs load http://localhost:5173; packaged Electron uses
      // descall://app and packaged Tauri https://tauri.localhost (sentryShell.js).
      enabled = !(isElectron() && isDesktopDevOrigin(window.location.protocol, window.location.hostname));
      return enabled;
    }
    const { protocol, hostname } = window.location;
    enabled = (protocol === "https:" || protocol === "http:") && !isLocalHost(hostname);
  } catch {
    enabled = false;
  }
  return enabled;
}

/** Desktop: which shell (Electron or Tauri) and its own version (Tauri ships its own). */
function shellTags() {
  try {
    const shell = desktopShellTag(window.electronAPI);
    if (!shell) return {};
    const v = window.__DESCALL_BOOT__?.version;
    return v ? { desktopShell: shell, shellVersion: String(v).slice(0, 32) } : { desktopShell: shell };
  } catch {
    return {};
  }
}

function environmentName() {
  try {
    if (/staging/i.test(window.location.hostname || "")) return "staging";
  } catch {
    /* ignore */
  }
  return "production";
}

function onEarlyError(e) {
  if (!errorReportsEnabled()) return;
  if (early.length < MAX_EARLY) early.push({ error: e?.error || new Error(String(e?.message || "Script error")) });
}
function onEarlyRejection(e) {
  if (!errorReportsEnabled()) return;
  if (early.length < MAX_EARLY) {
    const r = e?.reason;
    early.push({ error: r instanceof Error ? r : new Error(`Unhandled rejection: ${String(r)}`) });
  }
}

function loadSdk() {
  if (loading) return loading;
  // sentryScrub rides with the lazy SDK so it stays out of the first-paint entry.
  // ./platform loads on its own: re-exporting isNativeIOS through sentrySdk made Rollup put
  // platform.js in the Sentry chunk, so every module that needed it pulled @sentry/react
  // (87 KB) into the app boot path (performance-13).
  loading = Promise.all([import("./sentrySdk"), import("./sentryScrub"), import("./platform")])
    .then(([Sentry, { scrubEvent, scrubBreadcrumb }, { isNativeIOS }]) => {
      Sentry.init({
        dsn: SENTRY_DSN,
        release: APP_VERSION ? `descall@${APP_VERSION}` : undefined,
        environment: environmentName(),
        sendDefaultPii: false,
        tracesSampleRate: 0,
        integrations: (defaults) =>
          defaults
            // Errors only: no release-health session pings.
            // No BrowserApiErrors: it wraps every requestAnimationFrame,
            // setTimeout / setInterval and addEventListener callback in a
            // try/catch closure (plus a mechanism object per call). On the
            // scroll and gesture paths that run a rAF every frame this was the
            // top third-party cost (scripts/perf/android-bench.mjs, Pixel 7 4x
            // CPU: vendor-sentry wrap() 50-150 ms per scroll scenario and the
            // largest item while idle). Errors thrown in those callbacks still
            // reach window.onerror / unhandledrejection, which GlobalHandlers
            // reports with the full same-origin stack.
            .filter((i) => i.name !== "BrowserSession" && i.name !== "Breadcrumbs" && i.name !== "BrowserApiErrors")
            .concat(Sentry.breadcrumbsIntegration({ console: false })),
        ignoreErrors: ["ResizeObserver loop limit exceeded", "ResizeObserver loop completed with undelivered notifications"],
        initialScope: { tags: { platform: sentryPlatform(isNativeIOS), ...shellTags() } },
        beforeSend: (event) => (errorReportsEnabled() ? scrubEvent(event) : null),
        beforeBreadcrumb: (crumb) => scrubBreadcrumb(crumb),
      });
      sentry = Sentry;
      window.removeEventListener("error", onEarlyError);
      window.removeEventListener("unhandledrejection", onEarlyRejection);
      for (const item of early.splice(0)) {
        if (item.react) Sentry.captureReactException(item.error, item.react);
        else Sentry.captureException(item.error, { mechanism: { type: "onerror", handled: false } });
      }
      return Sentry;
    })
    .catch(() => {
      // Offline / blocked chunk: reporting is best-effort, never break the app.
      window.removeEventListener("error", onEarlyError);
      window.removeEventListener("unhandledrejection", onEarlyRejection);
      early.length = 0;
      return null;
    });
  return loading;
}

/** Call once, as early as possible in the entry module. */
export function startErrorReporting() {
  if (!isErrorReportingEnabled()) return;
  window.addEventListener("error", onEarlyError);
  window.addEventListener("unhandledrejection", onEarlyRejection);
  // Desktop: errors from the Electron main process (electron/mainErrors.cjs, already scrubbed).
  try {
    window.electronAPI?.onMainError?.((summary) => reportMainProcessError(summary));
  } catch {
    /* older preload */
  }
  const schedule = () => {
    const idle = window.requestIdleCallback;
    if (typeof idle === "function") idle(() => loadSdk(), { timeout: 3000 });
    else window.setTimeout(() => loadSdk(), 1500);
  };
  // Native app: the SDK (~85 KB, ~0.4 s of CPU on a throttled Pixel) waits for the
  // first app screen instead of landing in the middle of the cold start. Errors
  // before that are buffered (onEarlyError) like on the web.
  if (isNativeShell()) {
    afterFirstScreen(() => loadSdk(), { idleTimeoutMs: 3000 });
    return;
  }
  if (document.readyState === "complete") schedule();
  else window.addEventListener("load", schedule, { once: true });
}

/** An Electron main-process error summary { kind, name, message, stack } (no paths, no PII). */
export function reportMainProcessError(summary = {}) {
  if (!isErrorReportingEnabled() || !errorReportsEnabled() || !summary || !summary.message) return;
  void loadSdk().then((Sentry) => {
    try {
      Sentry?.captureMessage(`[main] ${String(summary.name || "Error")}: ${String(summary.message).slice(0, 300)}`, {
        level: "error",
        tags: { area: "electron-main", kind: String(summary.kind || "error").slice(0, 40) },
        contexts: { mainProcess: { stack: String(summary.stack || "").slice(0, 2000) } },
      });
    } catch {
      /* ignore */
    }
  });
}

/** Report an error caught by a React error boundary (UI is unaffected). */
export function reportReactError(error, errorInfo) {
  if (!isErrorReportingEnabled() || !errorReportsEnabled() || !error) return;
  const react = { componentStack: errorInfo?.componentStack || "" };
  if (sentry) {
    try {
      sentry.captureReactException(error, react);
    } catch {
      /* ignore */
    }
    return;
  }
  if (early.length < MAX_EARLY) early.push({ error, react });
  void loadSdk();
}

/**
 * Report a non-error diagnostic (warning level), e.g. the iOS call microphone
 * sending silence. `context` must not contain personal data (no names, ids,
 * device names), only states, counters and enum-like strings.
 */
export function reportDiagnostic(message, context = {}) {
  if (!isErrorReportingEnabled() || !errorReportsEnabled() || !message) return;
  void loadSdk().then((Sentry) => {
    try {
      Sentry?.captureMessage(String(message), {
        level: "warning",
        tags: { area: String(context.area || "diagnostic") },
        contexts: { diagnostic: context },
      });
    } catch {
      /* ignore */
    }
  });
}
