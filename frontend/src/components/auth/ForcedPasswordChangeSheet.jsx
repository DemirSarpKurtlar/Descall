/**
 * "Yeni şifreni belirle": shown after a sign-in with a temporary password from the Descall
 * team (lib/forcedPasswordChange.js). No session exists yet; the new password goes to
 * POST /auth/password/change-required with the change token, and the answer is the usual
 * sign-in body. An account with two-factor gets its code step here too.
 *
 * App.jsx renders it over AuthView / MarketingApp while signed out (portal on <body>).
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useT } from "../../context/LocaleContext";
import useModalFocus from "../../hooks/useModalFocus";
import { serverMessage } from "../../i18n/serverText.js";
import { verify2faLogin } from "../../api/auth";
import { submitForcedPasswordChange } from "../../lib/forcedPasswordChange.js";
import { Eye, EyeOff, KeyRound, ShieldCheck } from "../ui/Icon.jsx";
import "../../styles/forced-password.css";

const MIN_LENGTH = 8;

function finePointer() {
  try {
    return window.matchMedia("(pointer: fine)").matches;
  } catch {
    return false;
  }
}

export default function ForcedPasswordChangeSheet({ changeToken, username = "", onSignedIn, onClose }) {
  const t = useT();
  const ref = useRef(null);
  const firstRef = useRef(null);
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [twoFa, setTwoFa] = useState(null); // { pendingToken, method }
  const [code, setCode] = useState("");
  useModalFocus(true, ref, { initialFocus: finePointer() ? firstRef : null, allowTextFocus: finePointer() });

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape" && !busy) {
        e.stopPropagation();
        onClose?.();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [busy, onClose]);

  const failText = (e) => serverMessage(e?.body, "error", t) || (e?.message ? t(e.message) : t("authx.pwchange.failed"));

  const submit = async (e) => {
    e?.preventDefault?.();
    if (busy) return;
    if (pw.length < MIN_LENGTH) return setErr(t("authx.pwchange.tooShort", { min: MIN_LENGTH }));
    if (pw !== again) return setErr(t("authx.pwchange.mismatch"));
    setBusy(true);
    setErr("");
    try {
      const body = await submitForcedPasswordChange(changeToken, pw);
      if (body?.requires2fa) {
        setTwoFa({ pendingToken: body.pendingToken, method: body.method || "email" });
        return;
      }
      await onSignedIn?.(body);
    } catch (error) {
      setErr(failText(error));
    } finally {
      setBusy(false);
    }
  };

  const submitCode = async (e) => {
    e?.preventDefault?.();
    if (busy || !code.trim()) return;
    setBusy(true);
    setErr("");
    try {
      const body = await verify2faLogin(twoFa.pendingToken, code.trim());
      await onSignedIn?.(body);
    } catch (error) {
      setErr(failText(error));
    } finally {
      setBusy(false);
    }
  };

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fpc-scrim">
      <div ref={ref} className="fpc-card" role="dialog" aria-modal="true" aria-labelledby="fpc-title" aria-describedby="fpc-lead" tabIndex={-1} data-testid="forced-password-sheet">
        <span className="fpc-ic" aria-hidden="true">
          {twoFa ? <ShieldCheck size={22} /> : <KeyRound size={22} />}
        </span>
        <h2 id="fpc-title">{twoFa ? t("authx.pwchange.codeTitle") : t("authx.pwchange.title")}</h2>
        <p id="fpc-lead" className="fpc-lead">
          {twoFa ? t("authx.pwchange.codeLead") : t("authx.pwchange.lead")}
          {!twoFa && username ? <b className="fpc-user"> @{username}</b> : null}
        </p>
        {twoFa ? (
          <form className="fpc-form" onSubmit={submitCode}>
            <input
              className="fpc-input"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoCapitalize="off"
              spellCheck={false}
              maxLength={16}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder={t("authx.pwchange.codePh")}
              aria-label={t("authx.pwchange.codePh")}
            />
            {err ? <p className="fpc-err" role="alert">{err}</p> : null}
            <button type="submit" className="fpc-btn is-primary" disabled={busy || !code.trim()} aria-busy={busy}>
              {busy ? t("authx.pwchange.working") : t("authx.pwchange.verify")}
            </button>
          </form>
        ) : (
          <form className="fpc-form" onSubmit={submit}>
            {/* Password managers save the new one under this name. */}
            <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
            <label className="fpc-field">
              <span>{t("authx.pwchange.newLabel")}</span>
              <span className="fpc-pw">
                <input
                  ref={firstRef}
                  className="fpc-input"
                  type={shown ? "text" : "password"}
                  autoComplete="new-password"
                  value={pw}
                  maxLength={72}
                  onChange={(e) => setPw(e.target.value)}
                />
                <button type="button" className="fpc-eye" onClick={() => setShown((v) => !v)} aria-pressed={shown} aria-label={shown ? t("authx.pwchange.hide") : t("authx.pwchange.show")}>
                  {shown ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
                </button>
              </span>
            </label>
            <label className="fpc-field">
              <span>{t("authx.pwchange.repeatLabel")}</span>
              <input className="fpc-input" type={shown ? "text" : "password"} autoComplete="new-password" value={again} maxLength={72} onChange={(e) => setAgain(e.target.value)} />
            </label>
            <p className="fpc-hint">{t("authx.pwchange.hint", { min: MIN_LENGTH })}</p>
            {err ? <p className="fpc-err" role="alert">{err}</p> : null}
            <button type="submit" className="fpc-btn is-primary" disabled={busy || !pw || !again} aria-busy={busy}>
              {busy ? t("authx.pwchange.working") : t("authx.pwchange.submit")}
            </button>
          </form>
        )}
        <button type="button" className="fpc-btn" onClick={() => onClose?.()} disabled={busy}>
          {t("authx.pwchange.cancel")}
        </button>
      </div>
    </div>,
    document.body
  );
}
