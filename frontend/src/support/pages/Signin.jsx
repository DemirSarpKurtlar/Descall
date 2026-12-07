// Return page of the descall.com sign-in: support.descall.com/<lang>/signin#code=<one-time code>.
// The code is read from the fragment, removed from the address bar at once, and traded for
// a help center token. Without a code the page explains the two ways in.
import { useEffect, useRef, useState } from "react";
import Icon from "../Icon.jsx";
import { useRouter } from "../router.jsx";
import { tx, activeLocale } from "../i18n.js";
import { pathFor } from "../routes.mjs";
import { api } from "../api.js";
import { useSession, appSigninUrl } from "../session.jsx";
import { Loading } from "../ui.jsx";
import { SignInChoice } from "./Request.jsx";

/** The code in "#code=..." (letters, digits, JWT punctuation), else null. Pure. */
export function codeFromHash(hash) {
  const m = /(?:^#|&)code=([A-Za-z0-9._-]{20,2048})(?:&|$)/.exec(String(hash || ""));
  return m ? m[1] : null;
}

export default function SigninPage() {
  const locale = activeLocale();
  const { navigate } = useRouter();
  const { me, signIn } = useSession();
  const [state, setState] = useState(() => (codeFromHash(globalThis.location?.hash) ? "working" : "idle"));
  const once = useRef(false);

  useEffect(() => {
    if (once.current) return;
    once.current = true;
    const code = codeFromHash(window.location.hash);
    if (!code) return;
    // Never leave the code in history or a bookmark.
    history.replaceState(null, "", window.location.pathname + window.location.search);
    api("/session", { method: "POST", body: { code } })
      .then((out) => {
        signIn(out.token, out.me);
        navigate(pathFor(locale, "requests"), { replace: true });
      })
      .catch(() => setState("failed"));
  }, []);

  if (state === "working") return <div className="sup-wrap sup-narrow"><div className="sup-card sup-empty"><Loading /><h1>{tx("signin.title")}</h1></div></div>;
  return (
    <div className="sup-wrap sup-narrow">
      <div className="sup-ttl">
        <h1>{tx("signin.howTitle")}</h1>
        <p className="sup-sub sup-sub-l">{tx("signin.howText")}</p>
      </div>
      {state === "failed" ? (
        <div className="sup-call sup-warn" role="alert">
          <Icon name="Warning" size={20} />
          <div>
            <p>{tx("signin.failed")}</p>
            <a className="sup-lnk" href={appSigninUrl(locale)}>
              <Icon name="ArrowClockwise" size={14} />
              {tx("signin.retry")}
            </a>
          </div>
        </div>
      ) : null}
      {me ? (
        <div className="sup-card sup-empty">
          <Icon name="CheckCircle" size={40} />
          <h2>{tx("signin.done")}</h2>
          <button type="button" className="sup-btn" onClick={() => navigate(pathFor(locale, "requests"))}>{tx("mine.title")}</button>
        </div>
      ) : (
        <SignInChoice onGuest={(token, who) => { signIn(token, who); navigate(pathFor(locale, "requests"), { replace: true }); }} />
      )}
    </div>
  );
}
