/**
 * Native display state for the Liquid Glass UI (iOS app only; loaded lazily by
 * lib/glassUi.js once glass is on).
 *
 * WKWebView does not expose Reduce Transparency (no prefers-reduced-transparency
 * in WebKit) or Low Power Mode to CSS, so DescallDisplayPlugin.swift reports:
 *   reduceTransparency → html.a11y-solid    (opaque surfaces, no blur)
 *   darkerColors       → html.a11y-contrast (near-opaque + defined border; CSS
 *                                            prefers-contrast: more does the same)
 *   lowPower / thermal serious|critical / old device / measured jank
 *                      → html.glass-lite    (lighter blur, no saturation boost)
 * Reduce Motion is read by CSS/JS directly (prefers-reduced-motion works in WebKit).
 */
import { registerPlugin } from "@capacitor/core";

export const DISPLAY_CLASSES = Object.freeze({
  solid: "a11y-solid",
  contrast: "a11y-contrast",
  lite: "glass-lite",
  tierLow: "glass-tier-low",
  tierMid: "glass-tier-mid",
});

/**
 * Device tier from the hardware identifier (utsname.machine, e.g. "iPhone14,2").
 *   low  = A11 and older (iPhone10,x and below: X, 8, 7, 6s, SE 1)
 *   mid  = A12–A14 (iPhone11,x … iPhone13,x: XS/XR, 11, 12)
 *   high = A15+ (iPhone14,x and newer)
 * Simulator / unknown → high.
 */
export function deviceTier(machine) {
  const m = /^iPhone(\d+),\d+$/.exec(String(machine || ""));
  if (!m) return "high";
  const major = Number(m[1]);
  if (major <= 10) return "low";
  if (major <= 13) return "mid";
  return "high";
}

/** Why the lighter material is used (empty = full material). */
export function liteReasons({ lowPower = false, thermal = "nominal", tier = "high", jank = false } = {}) {
  const out = [];
  if (lowPower) out.push("lowPower");
  if (thermal === "serious" || thermal === "critical") out.push("thermal");
  if (tier === "low") out.push("device");
  if (jank) out.push("jank");
  return out;
}

/**
 * Frame sentinel: share of frames slower than 32 ms (two missed 60 Hz vsyncs).
 * jank when ≥ 120 samples and > 10 % slow (uygulama-plani.md §2.6).
 */
export function isJanky(intervals, { minSamples = 120, slowMs = 32, maxRatio = 0.1 } = {}) {
  const list = Array.isArray(intervals) ? intervals.filter((n) => Number.isFinite(n) && n > 0 && n < 1000) : [];
  if (list.length < minSamples) return false;
  const slow = list.filter((n) => n > slowMs).length;
  return slow / list.length > maxRatio;
}

let plugin = null;
let listenerHandle = null;
let state = { reduceTransparency: false, darkerColors: false, lowPower: false, thermal: "nominal", machine: "" };
let jank = false;
let sentinelStop = null;
let themeObserver = null;
let lastStatusStyle = null;

/** Status-bar content for a glass scheme: light themes need black content. */
export function statusBarStyleFor(scheme) {
  return String(scheme || "").trim() === "light" ? "dark" : "light";
}

function syncStatusBar(force = false) {
  if (!plugin || typeof document === "undefined" || typeof getComputedStyle !== "function") return;
  let scheme = "dark";
  try {
    scheme = getComputedStyle(document.documentElement).getPropertyValue("--g-scheme") || "dark";
  } catch {
    /* ignore */
  }
  const style = statusBarStyleFor(scheme);
  if (!force && style === lastStatusStyle) return;
  lastStatusStyle = style;
  plugin.setStatusBarStyle?.({ style })?.catch?.(() => {});
}

/** <html> classes that decide whether a glass palette (and so --g-scheme) applies. */
const SCHEME_CLASSES = ["glass-ui", "glass-desktop"];

/**
 * Whether <html> mutations can change the status-bar ink. --g-scheme comes from
 * data-theme under html.glass-ui / html.glass-desktop only. Every other <html>
 * class (app-idle on the first touch after a pause, kb-open, edge-swipe-active,
 * mobile-keyboard-lock ...) used to call getComputedStyle(html) right away, which
 * forced a style recalc of the whole page (11k elements in an open chat) in the
 * middle of the touch: ~65 ms per scroll start in the iPhone profile.
 */
export function themeMutationMatters(records) {
  for (const r of records || []) {
    if (r?.attributeName !== "class") return true;
    const before = new Set(String(r.oldValue || "").split(/\s+/));
    const target = r.target;
    for (const c of SCHEME_CLASSES) {
      const now = Boolean(target?.classList?.contains?.(c));
      if (now !== before.has(c)) return true;
    }
  }
  return false;
}

/** How long a theme / class change waits before the status bar re-reads the scheme (ms). */
export const STATUS_BAR_SYNC_DELAY_MS = 120;
let statusSyncTimer = 0;

/**
 * Re-read the scheme after the page has painted, never inside the change itself:
 * the observer fires for every class toggle on <html> (screen transitions,
 * keyboard, idle), and getComputedStyle() there forced a full style recalc in
 * the middle of that work (160 ms at 4x CPU on every chat open / close).
 * After the next frame the style is already up to date and the read is cheap.
 */
function scheduleStatusBarSync() {
  if (statusSyncTimer) return;
  statusSyncTimer = setTimeout(() => {
    statusSyncTimer = 0;
    syncStatusBar();
  }, STATUS_BAR_SYNC_DELAY_MS);
}

function watchTheme() {
  if (themeObserver || typeof MutationObserver !== "function" || typeof document === "undefined") return;
  themeObserver = new MutationObserver((records) => {
    if (themeMutationMatters(records)) scheduleStatusBarSync();
  });
  themeObserver.observe(document.documentElement, { attributes: true, attributeOldValue: true, attributeFilter: ["data-theme", "class"] });
}

function userWantsSolid() {
  try {
    return globalThis.localStorage?.getItem("descall:reduce-transparency") === "1";
  } catch {
    return false;
  }
}

/** Re-applies the display classes (Settings › Görünüm toggled "Şeffaflığı azalt"). */
export function refreshDisplayClasses() {
  apply();
}

function apply() {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const tier = deviceTier(state.machine);
  const reasons = liteReasons({ lowPower: state.lowPower, thermal: state.thermal, tier, jank });
  // Settings › Görünüm › "Şeffaflığı azalt" forces the same solid material.
  root.classList.toggle(DISPLAY_CLASSES.solid, Boolean(state.reduceTransparency) || userWantsSolid());
  root.classList.toggle(DISPLAY_CLASSES.contrast, Boolean(state.darkerColors));
  root.classList.toggle(DISPLAY_CLASSES.lite, reasons.length > 0);
  root.classList.toggle(DISPLAY_CLASSES.tierLow, tier === "low");
  root.classList.toggle(DISPLAY_CLASSES.tierMid, tier === "mid");
  if (reasons.length) root.setAttribute("data-glass-lite", reasons.join(" "));
  else root.removeAttribute("data-glass-lite");
}

function merge(next) {
  if (!next || typeof next !== "object") return;
  state = {
    reduceTransparency: next.reduceTransparency === true,
    darkerColors: next.darkerColors === true,
    lowPower: next.lowPower === true,
    thermal: typeof next.thermal === "string" ? next.thermal : "nominal",
    machine: typeof next.machine === "string" ? next.machine : state.machine,
  };
  apply();
}

function startSentinel() {
  if (typeof requestAnimationFrame !== "function" || sentinelStop) return;
  const intervals = [];
  let last = 0;
  let raf = 0;
  let stopped = false;
  const startAt = Date.now() + 2000; // skip the boot frames
  const endAt = startAt + 8000;
  const loop = (t) => {
    if (stopped) return;
    const now = Date.now();
    if (now >= startAt && typeof document !== "undefined" && document.visibilityState === "visible") {
      if (last) intervals.push(t - last);
      last = t;
    } else {
      last = 0;
    }
    if (now >= endAt) {
      stopped = true;
      if (isJanky(intervals)) {
        jank = true;
        apply();
      }
      return;
    }
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  sentinelStop = () => {
    stopped = true;
    if (raf) cancelAnimationFrame(raf);
  };
}

export async function startGlassDisplay() {
  apply();
  startSentinel();
  try {
    if (!plugin) plugin = registerPlugin("DescallDisplay");
    merge(await plugin.getState());
    if (!listenerHandle) {
      listenerHandle = await plugin.addListener("change", (next) => merge(next));
    }
    syncStatusBar(true);
    watchTheme();
  } catch {
    /* older shell without the plugin: full material, CSS media queries still apply */
  }
}

/**
 * Native iPad (html.glass-desktop, never glass-ui): only the accessibility
 * part of the shell state, plus the status-bar ink for the light theme.
 * glassDesktop.js turns Reduce Transparency into gd-lite and Increase
 * Contrast into gd-contrast; low power / thermal / tier are not used there.
 * Resolves false on an older shell without the plugin.
 */
export async function watchNativeAccessibility(listener) {
  const pick = (next) => ({
    reduceTransparency: next?.reduceTransparency === true,
    darkerColors: next?.darkerColors === true,
  });
  try {
    if (!plugin) plugin = registerPlugin("DescallDisplay");
    syncStatusBar(true);
    watchTheme();
    listener(pick(await plugin.getState()));
    await plugin.addListener("change", (next) => listener(pick(next)));
    return true;
  } catch {
    return false;
  }
}

/**
 * iPhone app: portrait only, except while a call is on screen (a call or a
 * shared screen may turn sideways). AppDelegate reads the flag; iPad always
 * rotates. No-op on the web, Android, iPad and older shells without the method.
 */
export function setPhoneLandscapeAllowed(allowed) {
  try {
    const cap = typeof window !== "undefined" ? window.Capacitor : null;
    if (!cap?.isNativePlatform?.() || cap.getPlatform?.() !== "ios") return;
    if (!plugin) plugin = registerPlugin("DescallDisplay");
    plugin.setLandscapeAllowed?.({ allowed: Boolean(allowed) })?.catch?.(() => {});
  } catch {
    /* older shell */
  }
}

/**
 * Phone call pill "Ada" (components/calls/AdaPill.jsx, lib/adaPill.js adaChrome):
 *   statusBarHidden  the open quick panel / event bubble covers the status bar, so the
 *                    clock and signal glyphs step aside like iOS does for the island
 *   scrollsToTop     false while the pill is up: a tap on the island area must not also
 *                    scroll the web view to the top
 * iPhone app only; no-op on the web, Android and shells without the method.
 */
let lastIslandChrome = "";
export function setCallIslandChrome({ statusBarHidden = false, scrollsToTop = true } = {}) {
  try {
    const cap = typeof window !== "undefined" ? window.Capacitor : null;
    if (!cap?.isNativePlatform?.() || cap.getPlatform?.() !== "ios") return;
    const key = `${Boolean(statusBarHidden)}:${Boolean(scrollsToTop)}`;
    if (key === lastIslandChrome) return;
    lastIslandChrome = key;
    if (!plugin) plugin = registerPlugin("DescallDisplay");
    plugin.setCallIsland?.({ statusBarHidden: Boolean(statusBarHidden), scrollsToTop: Boolean(scrollsToTop) })?.catch?.(() => {});
  } catch {
    /* older shell */
  }
}

/**
 * keepStatusBar: the iPad app leaving the phone layout (Split View widened,
 * rotation) stays on glass-desktop, which still follows the theme for the
 * status-bar ink (watchNativeAccessibility). Only the glass-ui material goes.
 */
export function stopGlassDisplay({ keepStatusBar = false } = {}) {
  try {
    listenerHandle?.remove?.();
  } catch {
    /* ignore */
  }
  listenerHandle = null;
  if (!keepStatusBar) {
    themeObserver?.disconnect();
    themeObserver = null;
    // Back to the pre-glass default (white status-bar content).
    if (plugin && lastStatusStyle === "dark") plugin.setStatusBarStyle?.({ style: "light" })?.catch?.(() => {});
    lastStatusStyle = null;
  }
  sentinelStop?.();
  sentinelStop = null;
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  Object.values(DISPLAY_CLASSES).forEach((c) => root.classList.remove(c));
  root.removeAttribute("data-glass-lite");
}
