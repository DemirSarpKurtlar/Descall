// Help center API client (/api/support/*). The site is its own origin, so it keeps its own
// token: an account token (from the descall.com handoff) in localStorage, a verified-email
// guest token in sessionStorage (closing the tab ends it). Never the app's token.

const USER_KEY = "descall:support:token";
const GUEST_KEY = "descall:support:guest";

/** API origin: VITE_SUPPORT_API_URL, a local backend in development, else production. */
export function apiOrigin(loc = globalThis.location, env = import.meta.env || {}) {
  if (env.VITE_SUPPORT_API_URL) return String(env.VITE_SUPPORT_API_URL).replace(/\/+$/, "");
  const host = String(loc?.hostname || "");
  if (host === "localhost" || host === "127.0.0.1") return `http://${host}:3000`;
  return "https://des-call.onrender.com";
}

export function getToken() {
  try {
    return localStorage.getItem(USER_KEY) || sessionStorage.getItem(GUEST_KEY) || null;
  } catch {
    return null;
  }
}

export function saveToken(token, kind) {
  try {
    if (kind === "guest") {
      sessionStorage.setItem(GUEST_KEY, token);
      localStorage.removeItem(USER_KEY);
    } else {
      localStorage.setItem(USER_KEY, token);
      sessionStorage.removeItem(GUEST_KEY);
    }
  } catch {
    /* private mode: the token lives for this page only */
  }
}

export function clearToken() {
  try {
    localStorage.removeItem(USER_KEY);
    sessionStorage.removeItem(GUEST_KEY);
  } catch {
    /* nothing stored */
  }
}

export class ApiError extends Error {
  constructor(code, status, data) {
    super(code);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.data = data || {};
  }
}

let lang = "en";
export function setApiLang(l) {
  lang = l;
}

export async function api(path, { method = "GET", body, auth = false, form, signal } = {}) {
  const headers = { Accept: "application/json", "Accept-Language": lang };
  if (auth) {
    const t = getToken();
    if (t) headers.Authorization = `Bearer ${t}`;
  }
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify({ ...body, lang });
  }
  const sep = path.includes("?") ? "&" : "?";
  const url = `${apiOrigin()}/api/support${path}${method === "GET" ? `${sep}lang=${encodeURIComponent(lang)}` : ""}`;
  let res;
  try {
    res = await fetch(url, { method, headers, body: payload, signal, credentials: "omit" });
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    throw new ApiError("network", 0);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    if (res.status === 401 && auth) clearToken();
    const code = res.status === 429 ? "rate" : data?.code || "generic";
    throw new ApiError(code, res.status, data);
  }
  return data;
}
