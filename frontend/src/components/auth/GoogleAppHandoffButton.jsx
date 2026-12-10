import { useState } from "react";
import { useT } from "../../context/LocaleContext";
import { runNativeGoogleSignIn } from "../../lib/googleAppHandoff";
import { GoogleMark } from "./GoogleSignInButton";

/**
 * "Google ile devam et" in the iPhone app (lib/googleAppHandoff.js): the same frosted face as
 * the web's glass GIS button, but a real button that opens Google on descall.com in an
 * ASWebAuthenticationSession and hands the Google credential to onCredential, exactly like
 * the web button does (callers keep their two-factor and sign-up steps).
 */
export default function GoogleAppHandoffButton({ onCredential, disabled = false, label = "" }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const start = async () => {
    if (disabled || busy) return;
    setBusy(true);
    setError("");
    try {
      const credential = await runNativeGoogleSignIn();
      await onCredential?.(credential);
    } catch (err) {
      if (err?.code !== "canceled") setError(t("authx.gapp.failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`google-signin-wrap google-signin-wrap--glass google-signin-wrap--app${disabled ? " is-disabled" : ""}`}>
      <button
        type="button"
        className="google-signin-glass-face google-signin-app-btn"
        onClick={start}
        disabled={disabled || busy}
        aria-busy={busy || undefined}
        data-testid="google-app-handoff"
      >
        <GoogleMark />
        <span>{label || t("Continue with Google")}</span>
      </button>
      {error ? (
        <p className="auth-field-hint google-signin-app-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
