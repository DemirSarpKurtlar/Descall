// Cloudflare Turnstile for the guest e-mail step (action "support_guest"). The help site is
// a normal web origin, so the widget runs in the page; the server checks the token
// (backend lib/turnstile.js). If the widget cannot run, the request says why and the
// server's fallback rule decides, so the form never hangs on it.

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let loading = null;

function loadScript() {
  if (globalThis.turnstile) return Promise.resolve(globalThis.turnstile);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SCRIPT_URL;
    s.async = true;
    s.defer = true;
    const timer = setTimeout(() => reject(new Error("timeout")), 12000);
    s.onload = () => {
      clearTimeout(timer);
      if (globalThis.turnstile) resolve(globalThis.turnstile);
      else reject(new Error("script"));
    };
    s.onerror = () => {
      clearTimeout(timer);
      reject(new Error("script"));
    };
    document.head.appendChild(s);
  }).catch((err) => {
    loading = null;
    throw err;
  });
  return loading;
}

/**
 * Render the widget into `el`. Calls onToken(token) when it passes, onExpire() when the
 * token expires, onError(reason) when it cannot run. Returns a cleanup function.
 */
export function mountTurnstile(el, { siteKey, language, theme, onToken, onExpire, onError }) {
  let id = null;
  let gone = false;
  loadScript()
    .then((ts) => {
      if (gone || !el) return;
      id = ts.render(el, {
        sitekey: siteKey,
        action: "support_guest",
        language: language || "auto",
        theme: theme === "light" ? "light" : "dark",
        appearance: "interaction-only",
        callback: (token) => onToken?.(token),
        "expired-callback": () => onExpire?.(),
        "error-callback": (code) => {
          onError?.(`error:${code || "unknown"}`);
          return true;
        },
      });
    })
    .catch((err) => onError?.(err?.message === "timeout" ? "timeout" : "script"));
  return () => {
    gone = true;
    try {
      if (id !== null) globalThis.turnstile?.remove(id);
    } catch {
      /* already gone */
    }
  };
}
