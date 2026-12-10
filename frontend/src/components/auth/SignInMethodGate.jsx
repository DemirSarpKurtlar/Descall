import { useRef, useState } from "react";
import useModalFocus from "../../hooks/useModalFocus";
import { KeyRound, Lock, LogOut } from "../ui/Icon.jsx";
import { useT } from "../../context/localeContextInstance";
import { usePasskeyAvailability } from "../passkeys/PasskeySignInButton.jsx";
import { register as registerPasskey, normalizePasskeyError, passkeyErrorKey, isSilentPasskeyError } from "../../lib/passkeys/index.js";
import { signInStyle } from "../../lib/passkeys/visual.js";
import { setFirstPassword } from "../../api/auth";
import { getToken } from "../../lib/storage";
import { serverMessage } from "../../i18n/serverText.js";
import "../../styles/age-gate.css";
import OverlayPortal from "../ui/OverlayPortal";

const METHOD_LABEL = { face: "Face ID", finger: "Fingerprint", hello: "Windows Hello", passkey: "Passkey" };

/**
 * "Passkey ekle": shown over the app when the signed-in account has no way to sign in again
 * (GET /auth/me needsSignInMethod: a passwordless account with no passkey, no password and
 * no Google / Apple link; backend lib/passwordlessSignup.js). Such an account only lives in
 * this session, so the step blocks the app (like BirthDateGate) until a passkey, or a
 * password instead, is saved. Signing out is the other way out.
 */
export default function SignInMethodGate({ me, onDone, onLogout }) {
  const t = useT();
  const pk = usePasskeyAvailability();
  const [step, setStep] = useState("ask"); // ask | password
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [password, setPassword] = useState("");
  // Signing out without a way in loses the account: the first tap says so.
  const [leaving, setLeaving] = useState(false);
  const gateRef = useRef(null);
  const open = Boolean(me?.id && me.needsSignInMethod === true);
  useModalFocus(open, gateRef);

  if (!open) return null;

  const methodName = t(METHOD_LABEL[signInStyle(pk.path)] || "Passkey");
  // No passkeys on this device: the password is the way in.
  const passwordOnly = pk.checked && !pk.available;

  const addPasskey = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await registerPasskey(undefined, {});
      onDone?.("passkey");
    } catch (err) {
      const e = normalizePasskeyError(err);
      const key = isSilentPasskeyError(e) ? null : passkeyErrorKey(e);
      setError(key ? t(key) : t("The key was not created. Try again, or set a password instead."));
    } finally {
      setBusy(false);
    }
  };

  const savePassword = async (e) => {
    e?.preventDefault?.();
    if (busy || !password) return;
    setBusy(true);
    setError("");
    try {
      await setFirstPassword(getToken(), password);
      setPassword("");
      onDone?.("password");
    } catch (err) {
      // Someone (this account on another device) already added a way in: nothing to ask.
      if (err?.code === "has_sign_in") {
        onDone?.("other");
        return;
      }
      setError(serverMessage(err?.body, "error", t) || (err?.message ? t(err.message) : t("Could not save the password. Try again.")));
    } finally {
      setBusy(false);
    }
  };

  return (
    <OverlayPortal>
      <div ref={gateRef} className="age-gate-backdrop" role="dialog" aria-modal="true" aria-labelledby="signin-method-title" data-testid="signin-method-gate">
        <div className="age-gate-card">
          <div className="age-gate-icon">{step === "password" || passwordOnly ? <Lock size={26} aria-hidden="true" /> : <KeyRound size={26} aria-hidden="true" />}</div>
          {step === "ask" && !passwordOnly ? (
            <>
              <h2 id="signin-method-title">{t("Add a passkey to your account")}</h2>
              <p className="age-gate-text">
                {t("Your account has no password or passkey yet, so you could not sign in again after signing out. Add a passkey with {method}: it takes a second.", { method: methodName })}
              </p>
              {error ? <p className="birth-input-error" role="alert">{error}</p> : null}
              <button type="button" className="age-gate-primary" onClick={addPasskey} disabled={busy || !pk.checked} aria-busy={busy || undefined}>
                <KeyRound size={17} aria-hidden="true" />
                <span>{t("Add a passkey with {method}", { method: methodName })}</span>
              </button>
              <button type="button" className="age-gate-secondary" onClick={() => { setStep("password"); setError(""); }} disabled={busy}>
                {t("Set a password instead")}
              </button>
            </>
          ) : (
            <form className="signin-method-form" onSubmit={savePassword} noValidate>
              <h2 id="signin-method-title">{t("Set a password for your account")}</h2>
              <p className="age-gate-text">
                {t("Your account has no password or passkey yet, so you could not sign in again after signing out. Pick a password to sign in with.")}
              </p>
              <label className="signin-method-field" htmlFor="signin-method-password">
                <span>{t("New password")}</span>
                <input
                  id="signin-method-password"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-describedby="signin-method-hint"
                  aria-invalid={error ? true : undefined}
                />
              </label>
              <p id="signin-method-hint" className="signin-method-hint">{t("At least 8 characters")}</p>
              {error ? <p className="birth-input-error" role="alert">{error}</p> : null}
              <button type="submit" className="age-gate-primary" disabled={busy || password.length < 8} aria-busy={busy || undefined}>
                {busy ? t("Saving…") : t("Save password")}
              </button>
              {passwordOnly ? null : (
                <button type="button" className="age-gate-secondary" onClick={() => { setStep("ask"); setError(""); }} disabled={busy}>
                  {t("Go back")}
                </button>
              )}
            </form>
          )}
          {leaving ? (
            <p className="birth-input-error" role="alert">
              {t("If you sign out now, you can't get back into this account.")}
            </p>
          ) : null}
          <button
            type="button"
            className="age-gate-secondary signin-method-logout"
            onClick={() => (leaving ? onLogout?.() : setLeaving(true))}
            disabled={busy}
          >
            <LogOut size={15} aria-hidden="true" />
            <span>{leaving ? t("Sign out anyway") : t("Log out")}</span>
          </button>
        </div>
      </div>
    </OverlayPortal>
  );
}
