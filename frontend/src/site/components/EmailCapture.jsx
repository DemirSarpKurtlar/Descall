import { useState } from "react";
import { apiBase } from "../../lib/nodeRouting";
import { Funnel } from "../analytics";
import { useT } from "../../context/localeContextInstance";

// Cloudflare Turnstile (action "waitlist") loads only when someone uses the form, so the
// marketing first paint never carries it.
const loadHumanCheck = () => import("../../lib/humanCheck/turnstileClient.js");

/** Errors the server sends for the human check (backend routes/marketingWaitlist.js). */
const HUMAN_CHECK_CODES = new Set(["turnstile_required", "turnstile_failed"]);

/**
 * Soft waitlist / product updates capture for marketing pages.
 * Needs the Turnstile check (the server refuses a submit without a token) and carries a
 * hidden honeypot field ("website") that only bots fill. Falls back to mailto only when
 * the API cannot be reached, so the CTA never dead-ends.
 */
export default function EmailCapture({ source = "marketing_footer" }) {
  const t = useT();
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState("idle"); // idle | loading | ok | error
  const [message, setMessage] = useState("");
  const [honeypot, setHoneypot] = useState("");

  const prewarm = () => {
    loadHumanCheck()
      .then((m) => m.prewarmHumanCheck("waitlist"))
      .catch(() => {});
  };

  const submit = async (e) => {
    e.preventDefault();
    const value = String(email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setStatus("error");
      setMessage(t("Enter a valid email"));
      return;
    }
    setStatus("loading");
    setMessage("");
    Funnel.ctaClick({ page: typeof window !== "undefined" ? window.location.pathname : "", placement: source, label: "waitlist", intent: "waitlist" });

    const send = async (humanCheck) => {
      let res;
      try {
        res = await fetch(`${apiBase()}/api/marketing/waitlist`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: value,
            source,
            path: typeof window !== "undefined" ? window.location.pathname : "",
            locale: typeof document !== "undefined" ? document.documentElement.lang || "en" : "en",
            website: honeypot,
            ...humanCheck,
          }),
        });
      } catch {
        const err = new Error("network");
        err.code = "network";
        throw err;
      }
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(body.error || `HTTP ${res.status}`);
        err.code = body.code || (res.status >= 500 ? "server" : "refused");
        err.status = res.status;
        err.body = body;
        throw err;
      }
      return body;
    };

    try {
      let hc = null;
      try {
        hc = await loadHumanCheck();
      } catch {
        hc = null;
      }
      if (hc) await hc.runWithHumanCheck("waitlist", send);
      else await send({ turnstileUnavailable: "script" });
      setStatus("ok");
      setMessage(t("Check your inbox to confirm. You can unsubscribe any time."));
      setEmail("");
      try {
        localStorage.setItem("descall:waitlist_email", value);
      } catch {
        /* ignore */
      }
    } catch (err) {
      if (err?.code === "turnstile_cancelled" || HUMAN_CHECK_CODES.has(err?.code)) {
        setStatus("error");
        setMessage(t("Complete the security check to continue."));
        return;
      }
      if (err?.status === 400) {
        setStatus("error");
        setMessage(t("Enter a valid email"));
        return;
      }
      // Mailto fallback when API is cold / misconfigured
      const subject = encodeURIComponent("Descall waitlist");
      const body = encodeURIComponent(`Please add ${value} to product updates.\nSource: ${source}`);
      window.location.href = `mailto:contact@descall.com?subject=${subject}&body=${body}`;
      setStatus("ok");
      setMessage(t("Opening email app as fallback…"));
    }
  };

  return (
    <form className="mkt-waitlist" onSubmit={submit} noValidate>
      <label htmlFor="mkt-waitlist-email">{t("Product updates")}</label>
      <p className="mkt-waitlist-hint">
        {t("Get occasional release notes, no spam, unsubscribe anytime.")}
      </p>
      <div className="mkt-waitlist-row">
        <input
          id="mkt-waitlist-email"
          type="email"
          name="email"
          autoComplete="email"
          placeholder={t("you@example.com")}
          value={email}
          onChange={(ev) => setEmail(ev.target.value)}
          onFocus={prewarm}
          disabled={status === "loading" || status === "ok"}
          required
          aria-invalid={status === "error" ? "true" : undefined}
          aria-describedby={message ? "mkt-waitlist-msg" : undefined}
        />
        <button
          type="submit"
          className="mkt-btn mkt-btn-primary"
          disabled={status === "loading" || status === "ok"}
          aria-busy={status === "loading"}
        >
          {status === "loading" ? t("Sending…") : t("Notify me")}
        </button>
      </div>
      {/* Honeypot: hidden from people and assistive tech; a bot that fills it is ignored. */}
      <div className="mkt-waitlist-hp" aria-hidden="true">
        <input
          id="mkt-waitlist-website"
          aria-label="website"
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          value={honeypot}
          onChange={(ev) => setHoneypot(ev.target.value)}
        />
      </div>
      {status === "ok" ? (
        <div className="mkt-success mkt-success-inline" role="status">
          <h2>{t("You’re on the list")}</h2>
          <p id="mkt-waitlist-msg">{message}</p>
        </div>
      ) : message ? (
        <p id="mkt-waitlist-msg" className="mkt-waitlist-msg is-error" role="alert">
          {message}
        </p>
      ) : null}
    </form>
  );
}
