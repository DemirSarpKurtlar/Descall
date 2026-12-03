/**
 * How Ayarlar v4 (Hesabım + Güvenlik) names an open session: which system and which Descall
 * client, from the session's stored User-Agent (the server keeps it, GET /api/auth/sessions).
 * Same rules as backend/lib/accountSecurity/model.js parseAgent. Pure.
 *
 *   sessionKind(s)  -> { os, client, kind }   kind = icon: "desktop" | "phone" | "tablet" | "browser"
 *   osName(os)      -> "Windows" | "macOS" | "iPhone" | … (proper names, not translated)
 *   clientKey(c)    -> i18n key of the client words ("Descall uygulaması", "Tarayıcı" …) or null
 *   maskIp(ip)      -> "85.105.•••.•••"
 */

export function parseAgent(userAgent = "") {
  const ua = String(userAgent || "");
  let os = "other";
  if (/iPad/i.test(ua)) os = "ipad";
  else if (/iPhone|iPod/i.test(ua)) os = "iphone";
  else if (/Android/i.test(ua)) os = "android";
  else if (/Windows/i.test(ua)) os = "windows";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macos";
  else if (/CrOS/i.test(ua)) os = "chromeos";
  else if (/Linux/i.test(ua)) os = "linux";

  let client = "browser";
  if (/Descall|Electron|Tauri/i.test(ua)) client = "descall";
  else if ((os === "iphone" || os === "ipad") && !/Safari\//i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua)) client = "descall";
  else if (os === "android" && /; wv\)/i.test(ua)) client = "descall";
  else if (/Edg\//i.test(ua) || /EdgiOS/i.test(ua)) client = "edge";
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) client = "opera";
  else if (/Firefox\//i.test(ua) || /FxiOS/i.test(ua)) client = "firefox";
  else if (/Chrome\//i.test(ua) || /CriOS/i.test(ua)) client = "chrome";
  else if (/Safari\//i.test(ua)) client = "safari";
  return { os, client };
}

const OS = Object.freeze({ windows: "Windows", macos: "macOS", linux: "Linux", chromeos: "ChromeOS", iphone: "iPhone", ipad: "iPad", android: "Android", other: "" });
const BROWSER = Object.freeze({ chrome: "Chrome", firefox: "Firefox", safari: "Safari", edge: "Edge", opera: "Opera" });

export function osName(os) {
  return OS[os] || "";
}

/** Proper browser name, or "" for the Descall apps and unknown browsers. */
export function browserName(client) {
  return BROWSER[client] || "";
}

export function sessionKind(session) {
  const ua = session?.userAgent || "";
  const parsed = parseAgent(ua);
  // Older sessions without a stored User-Agent: the server's label ("Descall Desktop", "Chrome on Windows").
  if (!ua && session?.device) {
    const d = String(session.device);
    if (/Descall Desktop/i.test(d)) Object.assign(parsed, { os: "windows", client: "descall" });
    else if (/Descall Android/i.test(d)) Object.assign(parsed, { os: "android", client: "descall" });
    else {
      const m = d.match(/^(\w+) on (.+)$/);
      if (m) {
        const b = m[1].toLowerCase();
        parsed.client = BROWSER[b] ? b : "browser";
        parsed.os = { Windows: "windows", macOS: "macos", iOS: "iphone", Android: "android", Linux: "linux" }[m[2]] || "other";
      }
    }
  }
  const { os, client } = parsed;
  let kind = "browser";
  if (client === "descall") kind = os === "iphone" || os === "android" ? "phone" : os === "ipad" ? "tablet" : "desktop";
  else if (os === "iphone" || os === "android") kind = "phone";
  else if (os === "ipad") kind = "tablet";
  return { os, client, kind };
}

/**
 * Parts of the session title: { system, app } where `app` is an i18n key for the Descall apps
 * ("…app.desktop" / "…app.mobile" / "…app.web") or a browser name, and `system` a proper name.
 */
export function sessionTitleParts(session) {
  const { os, client, kind } = sessionKind(session);
  const system = osName(os);
  if (client === "descall") {
    return { system, appKey: kind === "desktop" ? "desktop" : "mobile", browser: "" };
  }
  return { system, appKey: null, browser: browserName(client) };
}

export function maskIp(ip) {
  const s = String(ip || "").trim().replace(/^::ffff:/i, "");
  const v4 = s.match(/^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (v4) return `${v4[1]}.${v4[2]}.•••.•••`;
  if (s.includes(":")) {
    const parts = s.split(":").filter(Boolean);
    return parts.length ? `${parts.slice(0, 2).join(":")}:••••` : "";
  }
  return "";
}

/** Sessions sorted: this device first, then most recently used. */
export function orderSessions(list = []) {
  const t = (s) => Date.parse(s?.lastActiveAt || s?.createdAt || "") || 0;
  return [...(list || [])].sort((a, b) => (b?.current ? 1 : 0) - (a?.current ? 1 : 0) || t(b) - t(a));
}

/** Newest sign-in time over the sessions (ISO) or null. */
export function lastSignIn(list = []) {
  let best = 0;
  for (const s of list || []) {
    const t = Date.parse(s?.createdAt || "") || 0;
    if (t > best) best = t;
  }
  return best ? new Date(best).toISOString() : null;
}
