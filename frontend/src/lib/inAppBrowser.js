/**
 * In-app browser (webview) of another app, from a user agent string.
 *
 * Instagram, TikTok, Facebook and friends open links in their own webview and send no
 * referrer, so a sign-up from a bio link used to look "direct". The user agent still
 * names the app. Only the app family is kept (never the raw user agent).
 *
 * Same rules as backend/lib/inAppBrowser.js (src/lib/inAppBrowser.selftest.mjs checks both).
 * Dependency-free: the marketing entry imports it through lib/attribution.js.
 */

// Order matters: Threads also says "Instagram", Messenger also says "FBAN".
const RULES = [
  ["threads", /\bBarcelona\b/],
  ["instagram", /\bInstagram\b/i],
  ["facebook", /\bFBAN\/|\bFBAV\/|\bFB_IAB\/|\bFBIOS\b|\bFB4A\b|\bMessengerForiOS\b|\bOrca-Android\b/],
  ["tiktok", /\bmusical_ly|\btrill_\d|\bBytedanceWebview\b|\bByteLocale\b|\bTikTok\b/i],
  ["whatsapp", /\bWhatsApp\b/i],
  ["x", /\bTwitter for iPhone\b|\bTwitterAndroid\b|\bTwitter for iPad\b/i],
  ["snapchat", /\bSnapchat\b/i],
  ["discord", /\bDiscord\/\d/i],
  ["telegram", /\bTelegram(-Android|-iOS)?\b/i],
  ["linkedin", /\bLinkedInApp\b/i],
  ["pinterest", /\bPinterest\b/i],
  ["reddit", /\bReddit\/\d/i],
  ["line", /\sLine\/\d/],
  ["kakaotalk", /\bKAKAOTALK\b/i],
  ["google_app", /\bGSA\/\d/],
];

export const IN_APP_KEYS = RULES.map(([key]) => key).concat(["webview"]);

/** Our own shells: the Descall iOS / Android / desktop apps are not "an app's browser". */
const OWN_SHELL_RE = /\bElectron\/|\bDescall(App|-Desktop)?\b|\bCapacitor\b/i;

/**
 * @param {string} ua
 * @returns {string} an app key from IN_APP_KEYS, "webview" for an unnamed in-app webview, "" for a browser.
 */
export function detectInAppBrowser(ua) {
  const s = String(ua || "").slice(0, 600);
  if (!s || OWN_SHELL_RE.test(s)) return "";
  for (const [key, re] of RULES) if (re.test(s)) return key;
  // Android System WebView marks itself with "; wv)".
  if (/Android/.test(s) && /;\s?wv\)/.test(s)) return "webview";
  // iOS: WKWebView has no "Safari/" token (Safari, Chrome, Firefox and Edge for iOS do).
  if (/\b(iPhone|iPad|iPod)\b/.test(s) && /AppleWebKit\//.test(s) && /Mobile\//.test(s) && !/Safari\//.test(s)) return "webview";
  return "";
}

/** Accepts only a known key (a client-sent value is never stored as is). */
export function cleanInAppKey(value) {
  const v = String(value || "").trim().toLowerCase();
  return IN_APP_KEYS.includes(v) ? v : "";
}
