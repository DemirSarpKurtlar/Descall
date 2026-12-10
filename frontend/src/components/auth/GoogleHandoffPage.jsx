/**
 * https://descall.com/app/google-signin: the Safari half of "Google ile devam et" in the iPhone
 * app (lib/googleAppHandoff.js). The app opens it in an ASWebAuthenticationSession with
 * ?c=<PKCE challenge>; the page goes on to Google's sign-in (no pop-up window, which that sheet
 * cannot show), comes back here with the ID token in the fragment, trades it for a 2 minute
 * single-use code and leaves for descall://auth/google?code=…, which only that session receives.
 *
 * Standalone (main.jsx): no app shell, no socket, no session. The browser itself is never
 * signed in to Descall by this page, and the token is taken out of the address bar at once.
 */
import { useEffect, useRef, useState } from "react";
import { useT } from "../../context/LocaleContext";
import { httpRequest } from "../../api/http";
import { API_ROUTES } from "../../config/api";
import {
  HANDOFF_ROUTES,
  callbackUrl,
  challengeFromSearch,
  googleAuthUrl,
  parseGoogleReturn,
} from "../../lib/googleAppHandoff";
import { GoogleMark } from "./GoogleSignInButton";
import "../../styles/passkeys.css";
import "../../styles/google-handoff.css";

async function googleClientId() {
  const env = typeof import.meta !== "undefined" && import.meta.env?.VITE_GOOGLE_CLIENT_ID ? String(import.meta.env.VITE_GOOGLE_CLIENT_ID).trim() : "";
  if (env) return env;
  const config = await httpRequest(API_ROUTES.googleConfig, { method: "GET" });
  return String(config?.clientId || "").trim();
}

function leave(url) {
  try {
    window.location.replace(url);
  } catch {
    /* the "back to the app" link stays */
  }
}

export default function GoogleHandoffPage() {
  const t = useT();
  // opening | working | returning | failed | notInApp | unavailable
  const [state, setState] = useState("opening");
  const [googleUrl, setGoogleUrl] = useState("");
  const [backUrl, setBackUrl] = useState(() => callbackUrl({ error: "failed" }));
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    try {
      document.documentElement.setAttribute("data-react-ready", "1");
      window.__descallDismissBootSplash?.({ minMs: 0 });
    } catch {
      /* ignore */
    }
    const back = parseGoogleReturn(window.location.hash);
    // The ID token never stays in the address bar or the history.
    try {
      if (window.location.hash) window.history.replaceState(null, "", window.location.pathname + window.location.search);
    } catch {
      /* ignore */
    }

    if (back) {
      if (back.error) {
        const canceled = back.error === "access_denied";
        const url = callbackUrl({ error: canceled ? "canceled" : "failed" });
        setBackUrl(url);
        setState(canceled ? "returning" : "failed");
        if (canceled) leave(url);
        return;
      }
      if (!back.challenge || !back.idToken) {
        setState("failed");
        return;
      }
      setState("working");
      httpRequest(HANDOFF_ROUTES.issue, {
        method: "POST",
        body: JSON.stringify({ credential: back.idToken, challenge: back.challenge }),
      })
        .then((out) => {
          if (!out?.code) throw new Error("no code");
          const url = callbackUrl({ code: out.code });
          setBackUrl(url);
          setState("returning");
          leave(url);
        })
        .catch(() => setState("failed"));
      return;
    }

    const challenge = challengeFromSearch(window.location.search);
    if (!challenge) {
      setState("notInApp");
      return;
    }
    googleClientId()
      .then((clientId) => {
        if (!clientId) {
          setBackUrl(callbackUrl({ error: "unavailable" }));
          setState("unavailable");
          return;
        }
        const url = googleAuthUrl({ clientId, challenge, origin: window.location.origin });
        setGoogleUrl(url);
        leave(url);
      })
      .catch(() => {
        setBackUrl(callbackUrl({ error: "unavailable" }));
        setState("unavailable");
      });
  }, []);

  const busy = state === "opening" || state === "working" || state === "returning";
  const note = {
    opening: t("authx.gapp.opening"),
    working: t("authx.gapp.working"),
    returning: t("authx.gapp.returning"),
    failed: t("authx.gapp.failed"),
    notInApp: t("authx.gapp.notInApp"),
    unavailable: t("authx.gapp.unavailable"),
  }[state];

  return (
    <main className="pk-desktop-page gho-page">
      <section className="pk-desktop-card gho-card" aria-live="polite" aria-busy={busy || undefined}>
        <span className="gho-mark" aria-hidden="true">
          <GoogleMark />
        </span>
        <h1>{t("authx.gapp.title")}</h1>
        <p className={state === "failed" || state === "unavailable" ? "pk-error" : "pk-note"}>{note}</p>
        {busy ? <span className="gho-spinner" aria-hidden="true" /> : null}
        {state === "opening" && googleUrl ? (
          <a className="gho-btn" href={googleUrl}>
            {t("authx.gapp.continue")}
          </a>
        ) : null}
        {state === "failed" || state === "unavailable" || state === "returning" ? (
          <a className={state === "returning" ? "gho-link" : "gho-btn"} href={backUrl}>
            {t("authx.gapp.backToApp")}
          </a>
        ) : null}
      </section>
    </main>
  );
}
