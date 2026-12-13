import { useState, useEffect, useRef } from "react";
import { isDesktopShell } from "../lib/desktopShell.js";
import { signupEmailError, SIGNUP_EMAIL_HINT } from "../lib/signupEmail";
import { Lock, Mail, User, ShieldCheck, ArrowLeft, Eye, EyeOff, KeyRound } from "./ui/Icon.jsx";
import GoogleSignInButton from "./auth/GoogleSignInButton";
import { isGoogleSignInOffered } from "../lib/googleSignInOffer";
import { isNativeIOS } from "../lib/platform";
import AppleSignInButton from "./auth/AppleSignInButton";
import ForgotPasswordFlow from "./auth/ForgotPasswordFlow";
import TwoFaResendButton from "./auth/TwoFaResendButton";
import { useT } from "../context/LocaleContext";
import DescallBrand from "./brand/DescallBrand";
import LegalContentModal from "./legal/LazyLegalContentModal";
import BirthDateInput from "./auth/BirthDateInput";
import TermsConsent from "./auth/TermsConsent";
import SocialSignupStep from "./auth/SocialSignupStep";
import { usernameFromName } from "./auth/SignupUsernamePicker";
import PasswordStrength from "./auth/PasswordStrength";
import useSignupFieldChecks from "./auth/useSignupFieldChecks";
import SignupFieldMessage from "./auth/SignupFieldMessage";
import { isSocialSignupRequired } from "../api/auth";
import { prewarmHumanCheck } from "../lib/humanCheck/turnstileClient.js";
import { DEVICE_SIGNUP_BLOCK_MESSAGE, isEligibleBirthDate, noteUnder13BirthDate, under13SignupBlocked } from "../lib/age";
import { peekInviteRef, persistInviteRef, readInviteRefFromLocation } from "../lib/referral";
import { captureVisit } from "../lib/attribution";
import { Funnel } from "../site/analytics";
import { initialAuthMode, isCapacitorNativeShell } from "../lib/entryShell";
import { useGlassUi } from "../hooks/useGlassUi";
import { usePressFeedbackScope } from "../hooks/usePressFeedback";
import { hapticError } from "../lib/fluid/haptics";
import { useMaterialize } from "../hooks/useMaterialize";
import { createValueAnimator } from "../lib/fluid/animator";
import PasskeySignInButton, { passkeyErrorForParent } from "./passkeys/PasskeySignInButton.jsx";
import usePasskeyAutofill, { PASSKEY_AUTOCOMPLETE } from "../hooks/usePasskeyAutofill";
import { normalizePasskeyError, passkeyErrorKey } from "../lib/passkeys/index.js";
import { SPRINGS } from "../lib/fluid/springs";
import { isNativeAndroid } from "../lib/platform";
import AdaptiveAuthShell from "./auth/adaptive/AdaptiveAuthShell.jsx";
import AdaptiveAuthCard from "./auth/adaptive/AdaptiveAuthCard.jsx";
import { peekInviteEmail } from "../lib/inviteShare.js";
import { readDeviceLayout } from "../lib/deviceLayout.js";

/**
 * Phone layout of the sign-up card (draft B): the same decision as the app shell
 * (lib/deviceLayout.js): phones always, tablets and browsers up to 768 px wide. The iPad
 * app keeps the desktop card.
 */
function usePhoneLayout() {
  const [phone, setPhone] = useState(() => readDeviceLayout().phoneLayout);
  useEffect(() => {
    const on = () => setPhone(readDeviceLayout().phoneLayout);
    window.addEventListener("resize", on);
    window.addEventListener("orientationchange", on);
    return () => {
      window.removeEventListener("resize", on);
      window.removeEventListener("orientationchange", on);
    };
  }, []);
  return phone;
}

export default function AuthView({ onLogin, onRegister, onGoogleLogin, onAppleLogin, onVerify2fa, onPasskeyLogin, onPasskeyError, loading, error: errorProp }) {
  const t = useT();
  // The parent's error stays set after "Back to login" / a tab switch; hide it there
  // until the next attempt sets a new one.
  const [errorDismissed, setErrorDismissed] = useState(false);
  useEffect(() => setErrorDismissed(false), [errorProp]);
  const error = errorDismissed ? "" : errorProp;
  const [twoFaInfo, setTwoFaInfo] = useState("");
  const [mode, setMode] = useState(() =>
    typeof window !== "undefined"
      ? initialAuthMode(window.location?.pathname, window.location?.search)
      : "login"
  ); // login | register | forgot
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const typingStartRef = useRef(0);
  useEffect(() => {
    if ((username || password) && !typingStartRef.current) typingStartRef.current = Date.now();
    if (!username && !password) typingStartRef.current = 0;
  }, [username, password]);
  const [showPassword, setShowPassword] = useState(false);
  // Davet Merkezi: the email typed on the invite page prefills the classic form too.
  const [email, setEmail] = useState(() => peekInviteEmail());
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [birthDate, setBirthDate] = useState("");
  const [legalModal, setLegalModal] = useState(null); // "terms" | "privacy" | null
  const [inviteRef, setInviteRef] = useState(() => peekInviteRef());
  const isElectron = isDesktopShell();
  // Native iOS/Android app: this is the standalone entry screen (no web landing),
  // so it scrolls within the safe areas and keeps the legal docs one tap away.
  const isNativeApp = !isElectron && isCapacitorNativeShell();
  // Liquid Glass (iPhone app only, 2.9.151): same features and handlers, the
  // approved mockup layout (logo + tagline above a heavy glass card, legal below).
  const glass = useGlassUi();
  const glassRootRef = useRef(null);
  usePressFeedbackScope(glassRootRef, { enabled: true });
  const card = useMaterialize(true, { appear: true });

  useEffect(() => {
    try {
      captureVisit();
    } catch {
      /* ignore */
    }
    const fromUrl = readInviteRefFromLocation();
    if (fromUrl) {
      persistInviteRef(fromUrl);
      setInviteRef(fromUrl);
      setMode("register");
      Funnel.inviteLanding({ invited_by: fromUrl, path: "native_auth" });
    }
  }, []);

  useEffect(() => {
    if (mode !== "register") return;
    Funnel.registerStart({
      mode: "register",
      source: "native_auth",
      has_invite: Boolean(inviteRef),
    });
  }, [mode, inviteRef]);

  const [twoFa, setTwoFa] = useState(null);
  const [code, setCode] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [twoFaError, setTwoFaError] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  // Password, Google and Apple sign-in all land here when the account has 2FA (3.2.0).
  const openTwoFa = (result) => {
    if (!result?.requires2fa) return false;
    setTwoFa({ pendingToken: result.pendingToken, emailHint: result.emailHint, method: result.method || "email", recoveryAvailable: Boolean(result.recoveryAvailable) });
    setCode("");
    setTwoFaError("");
    setTwoFaInfo("");
    setUseRecovery(false);
    return true;
  };
  useEffect(() => {
    if (error || twoFaError) hapticError();
  }, [error, twoFaError]);
  // Sign in with Apple / Google for an account that doesn't exist yet: the backend
  // answers <provider>_signup_required and the user finishes Terms + date of birth
  // here first. { provider: "apple" | "google", credential }.
  const [socialSignup, setSocialSignup] = useState(null);
  // A new Google / Apple account (the server asked for terms + date of birth): the sign-up
  // has started with that method (first-party signup_started, once per browser).
  useEffect(() => {
    if (!socialSignup?.provider) return;
    Funnel.registerStart({ mode: "register", source: "native_auth", has_invite: Boolean(inviteRef), method: socialSignup.provider });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socialSignup?.provider]);

  const [signupUsername, setSignupUsername] = useState({ value: "", ok: false });
  const [socialSigningUp, setSocialSigningUp] = useState(false);
  const [formError, setFormError] = useState("");

  // Passkeys (button + web autofill): a body without user verification may still need the
  // account's second step (same 2FA screen as the password), else App opens the session.
  const handlePasskeyBody = async (body) => {
    if (openTwoFa(body)) return;
    setFormError("");
    await onPasskeyLogin?.(body);
  };
  const handlePasskeyError = (err) => {
    if (passkeyErrorForParent(err)) {
      onPasskeyError?.(normalizePasskeyError(err).cause || err);
      return;
    }
    const key = passkeyErrorKey(err);
    if (key) setFormError(t(key));
  };
  // The card's first field carries the passkey autofill (Uyarlanan kart, growth 1B).
  usePasskeyAutofill({ enabled: !twoFa && !socialSignup && mode !== "forgot" && Boolean(onPasskeyLogin), onSignedIn: handlePasskeyBody, onError: handlePasskeyError });
  const phoneLayout = usePhoneLayout();
  const cardSurface = isElectron ? "desktop" : isNativeIOS() ? "ios" : isNativeAndroid() ? "android" : "app";

  useEffect(() => {
    if (mode !== "register" && !socialSignup) return;
    if (noteUnder13BirthDate(birthDate)) setFormError(t(DEVICE_SIGNUP_BLOCK_MESSAGE));
  }, [birthDate, mode, socialSignup, t]);

  const needsTerms = mode === "register" && (!termsAccepted || !isEligibleBirthDate(birthDate));
  // Cloudflare Turnstile solves in the background once sign-up typing starts, so the
  // submit does not wait for it (lib/humanCheck/turnstileClient.js).
  const signupStarted = mode === "register" && Boolean(username || email || password);
  useEffect(() => {
    if (signupStarted) prewarmHumanCheck("register");
  }, [signupStarted]);
  // As-you-type checks with the server's rules (lib/signupRules.js), register tab only.
  const checks = useSignupFieldChecks({ username, password, email, enabled: mode === "register" && !twoFa });
  const fieldInvalid = (name) => Boolean(checks.fields[name]?.visible && checks.fields[name]?.message);
  const focusFirstInvalid = () => {
    const first = ["username", "password", "email"].find((name) => checks.fields[name]?.code);
    if (first) document.getElementById(`auth-${first}`)?.focus?.();
  };
  // Apple / Google on the Register tab work before Terms + date of birth are filled
  // in: a new account then gets the Terms + date-of-birth step (SocialSignupStep).
  const socialSignupExtra = () => (mode === "register" && !needsTerms ? { termsAccepted: true, birthDate } : {});
  const productTagline = t("Connect with friends through voice, video, and messaging");

  const submit = async (event) => {
    event.preventDefault();
    if (!username.trim() || !password) return;
    if (mode === "login") {
      try {
        // Sign-in time from the first keystroke (Settings > Passkeys compares it with passkeys).
        const signInMs = typingStartRef.current ? Date.now() - typingStartRef.current : undefined;
        const result = await onLogin({ username: username.trim(), password, signInMs });
        openTwoFa(result);
      } catch {
        /* the error prop shows the message (no unhandled rejection per wrong password) */
      }
      return;
    }
    if (!termsAccepted || !isEligibleBirthDate(birthDate)) return;
    if (under13SignupBlocked() || noteUnder13BirthDate(birthDate)) {
      setFormError(t(DEVICE_SIGNUP_BLOCK_MESSAGE));
      return;
    }
    checks.touchAll();
    if (checks.hasErrors) {
      focusFirstInvalid();
      return;
    }
    const emailError = signupEmailError(email);
    if (emailError) {
      setFormError(t(emailError));
      return;
    }
    setFormError("");
    const trimmedEmail = email.trim();
    const invitedBy = inviteRef || peekInviteRef();
    try {
      await onRegister({
        username: username.trim(),
        password,
        termsAccepted: true,
        birthDate,
        ...(trimmedEmail ? { email: trimmedEmail } : {}),
        ...(invitedBy ? { invitedBy } : {}),
      });
    } catch (err) {
      // The error prop shows the message; the field it is about is marked too.
      checks.noteServerError(err);
    }
  };

  const submitSocialSignup = async () => {
    if (!socialSignup || socialSigningUp || !termsAccepted || !isEligibleBirthDate(birthDate)) return;
    if (socialSignup.provider === "apple" && !signupUsername.ok) return;
    if (under13SignupBlocked() || noteUnder13BirthDate(birthDate)) {
      setFormError(t(DEVICE_SIGNUP_BLOCK_MESSAGE));
      return;
    }
    setSocialSigningUp(true);
    try {
      const invitedBy = inviteRef || peekInviteRef();
      const finish = socialSignup.provider === "apple" ? onAppleLogin : onGoogleLogin;
      await finish?.(socialSignup.credential, {
        termsAccepted: true,
        birthDate,
        ...(socialSignup.provider === "apple" ? { username: signupUsername.value } : {}),
        ...(invitedBy ? { invitedBy } : {}),
      });
    } catch {
      /* error prop shows the message; user can go back and retry */
    } finally {
      setSocialSigningUp(false);
    }
  };

  const submitCode = async (event) => {
    event.preventDefault();
    if (!code.trim() || verifying) return;
    setVerifying(true);
    setTwoFaError("");
    try {
      await onVerify2fa(twoFa.pendingToken, code.trim());
    } catch (err) {
      setTwoFaError(err?.message || t("Incorrect code."));
    } finally {
      setVerifying(false);
    }
  };

  const totpMode = twoFa?.method === "totp";
  const subtitle = twoFa
    ? totpMode
      ? (useRecovery ? t("tfa.loginRecoveryLead") : t("tfa.loginTotpLead"))
      : t("Enter the code we sent to {email}", { email: twoFa.emailHint || t("your email") })
    : socialSignup
      ? t("Finish creating your account")
      : mode === "forgot"
      ? t("Reset your password with a secure email code")
      : productTagline;

  const isLoginOrRegister = !twoFa && !socialSignup && mode !== "forgot";
  const legalFooter = (
    <>
      <p className="auth-footer">
        {t("By continuing, you agree to our Terms of Service")}
      </p>
      {isNativeApp && (
        <nav className="auth-legal-links" aria-label={t("Legal")}>
          <button type="button" className="legal-consent-link" onClick={() => setLegalModal("terms")}>
            {t("Terms of Service")}
          </button>
          <span aria-hidden="true">·</span>
          <button type="button" className="legal-consent-link" onClick={() => setLegalModal("privacy")}>
            {t("Privacy Policy")}
          </button>
        </nav>
      )}
    </>
  );

  const cardBody = (
    <>
      {twoFa ? (
        <form onSubmit={submitCode} className="auth-form">
          <div className="input-wrapper">
            <ShieldCheck className="input-icon" size={20} />
            <input
              id="auth-2fa-code"
              type="text"
              inputMode={useRecovery ? "text" : "numeric"}
              autoComplete="one-time-code"
              autoCapitalize="off"
              spellCheck={false}
              placeholder={useRecovery ? "abcde-fghij" : t("Verification code")}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              maxLength={useRecovery ? 16 : 8}
              autoFocus
              required
              aria-invalid={twoFaError || error || formError ? "true" : undefined}
              aria-describedby={twoFaError || error || formError ? "auth-2fa-error" : undefined}
            />
          </div>

          {(twoFaError || error || formError) && (
            <p id="auth-2fa-error" className="error-message" role="alert">
              {twoFaError || error || formError}
            </p>
          )}

          <button type="submit" className="auth-submit" disabled={verifying || !code.trim()} aria-busy={verifying}>
            {verifying ? <span>{t("Please wait...")}</span> : <span>{t("Verify")}</span>}
          </button>

          {!totpMode ? (
            <>
              {twoFaInfo ? <p className="auth-field-hint" role="status">{twoFaInfo}</p> : null}
              <TwoFaResendButton
                pendingToken={twoFa.pendingToken}
                className="auth-tab auth-back-btn"
                onSent={(msg) => { setTwoFaError(""); setTwoFaInfo(msg); }}
                onError={(msg) => { setTwoFaInfo(""); setTwoFaError(msg); }}
              />
            </>
          ) : null}

          {totpMode ? (
            <button
              type="button"
              className="auth-tab auth-back-btn"
              onClick={() => { setUseRecovery((v) => !v); setCode(""); setTwoFaError(""); }}
            >
              <KeyRound size={16} />
              <span>{useRecovery ? t("tfa.loginUseApp") : t("tfa.loginUseRecovery")}</span>
            </button>
          ) : null}

          <button
            type="button"
            className="auth-tab auth-back-btn"
            onClick={() => {
              setTwoFa(null);
              setCode("");
              setTwoFaError("");
              setTwoFaInfo("");
              setErrorDismissed(true);
            }}
          >
            <ArrowLeft size={16} />
            <span>{t("Back to login")}</span>
          </button>
        </form>
      ) : socialSignup ? (
        <SocialSignupStep
          provider={socialSignup.provider}
          birthDate={birthDate}
          onBirthDateChange={setBirthDate}
          termsAccepted={termsAccepted}
          onTermsChange={setTermsAccepted}
          onOpenLegal={setLegalModal}
          error={error}
          busy={loading || socialSigningUp}
          onSubmit={submitSocialSignup}
          onBack={() => setSocialSignup(null)}
          usernameInitial={socialSignup.suggestedUsername || ""}
          onUsernameState={setSignupUsername}
          usernameOk={signupUsername.ok}
        />
      ) : mode === "forgot" ? (
        <ForgotPasswordFlow onBack={() => setMode("login")} />
      ) : (
      <>
      <div
        className={`auth-tabs${glass ? " g-chip g-seg" : " gd-seg"}`}
        role="tablist"
      >
        <SegLens index={mode === "register" ? 1 : 0} />
        <button
          className={`auth-tab ${mode === "login" ? "active" : ""}`}
          onClick={() => { setMode("login"); setErrorDismissed(true); }}
          type="button"
          role="tab"
          aria-selected={mode === "login"}
        >
          <span>{t("Login")}</span>
        </button>
        <button
          className={`auth-tab ${mode === "register" ? "active" : ""}`}
          onClick={() => { setMode("register"); setErrorDismissed(true); }}
          type="button"
          role="tab"
          aria-selected={mode === "register"}
        >
          <span>{t("Register")}</span>
        </button>
      </div>

      {mode === "register" && (isNativeIOS() || isGoogleSignInOffered()) && (
        <p className="auth-field-hint auth-social-lead">
          {isNativeIOS() ? t("Fastest path: continue with Apple, then you’re in.") : t("Fastest path: continue with Google, then you’re in.")}
        </p>
      )}
      <AppleSignInButton
        disabled={loading}
        onApple={async (apple) => {
          const invitedBy = inviteRef || peekInviteRef();
          try {
            const res = await onAppleLogin?.(apple, {
              ...socialSignupExtra(),
              ...(invitedBy ? { invitedBy } : {}),
            });
            openTwoFa(res);
          } catch (err) {
            if (isSocialSignupRequired(err)) {
              const fromName = usernameFromName([apple?.givenName, apple?.familyName].filter(Boolean).join(""));
              setSocialSignup({ provider: "apple", credential: apple, suggestedUsername: err?.body?.suggestedUsername || fromName || "" });
              return;
            }
            throw err;
          }
        }}
      />
      <GoogleSignInButton
        appearance="glass"
        disabled={loading}
        onCredential={async (credential) => {
          const invitedBy = inviteRef || peekInviteRef();
          try {
            const res = await onGoogleLogin?.(credential, {
              ...socialSignupExtra(),
              ...(invitedBy ? { invitedBy } : {}),
            });
            openTwoFa(res);
          } catch (err) {
            // New Google account (also from the Login tab): Terms + date of birth first.
            if (isSocialSignupRequired(err)) {
              setSocialSignup({ provider: "google", credential });
              return;
            }
            /* other errors: App shows them via the error prop */
          }
        }}
      />
      {inviteRef && mode === "register" && (
        <p className="auth-field-hint" role="status">
          {t("Invited by @{username}", { username: inviteRef })}
        </p>
      )}

      {(isNativeIOS() || isGoogleSignInOffered()) && (
        <div className="auth-divider" aria-hidden="true">
          <span>{t("or")}</span>
        </div>
      )}

      <form onSubmit={submit} className="auth-form">
        <div className="input-wrapper">
          <User className="input-icon" size={20} />
          <input
            id="auth-username"
            type="text"
            placeholder={t("Username")}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            onBlur={() => checks.blur("username")}
            maxLength={24}
            autoComplete={mode === "login" ? PASSKEY_AUTOCOMPLETE : "username"}
            autoCapitalize="none"
            spellCheck={false}
            required
            aria-invalid={error || formError || fieldInvalid("username") ? "true" : undefined}
            aria-describedby={fieldInvalid("username") ? "auth-username-msg" : error || formError ? "auth-form-error" : undefined}
          />
        </div>
        {mode === "register" ? (
          <SignupFieldMessage id="auth-username-msg" kind="username" field={checks.fields.username} onPick={setUsername} />
        ) : null}

        <div className="input-wrapper has-toggle">
          <Lock className="input-icon" size={20} />
          <input
            id="auth-password"
            type={showPassword ? "text" : "password"}
            placeholder={t("Password")}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onBlur={() => checks.blur("password")}
            maxLength={72}
            autoComplete={mode === "register" ? "new-password" : "current-password"}
            required
            aria-invalid={error || formError || fieldInvalid("password") ? "true" : undefined}
            aria-describedby={fieldInvalid("password") ? "auth-password-msg" : error || formError ? "auth-form-error" : undefined}
          />
          <button
            type="button"
            className="auth-password-toggle"
            onClick={() => setShowPassword((open) => !open)}
            aria-label={showPassword ? t("Hide password") : t("Show password")}
            aria-pressed={showPassword}
            title={showPassword ? t("Hide password") : t("Show password")}
          >
            {showPassword ? <EyeOff size={18} strokeWidth={2} /> : <Eye size={18} strokeWidth={2} />}
          </button>
        </div>
        {mode === "register" ? <PasswordStrength password={password} /> : null}
        {mode === "register" && checks.fields.password?.code !== "password_short" ? (
          <SignupFieldMessage id="auth-password-msg" kind="password" field={checks.fields.password} />
        ) : null}

        {mode === "login" && (
          <div className="auth-forgot-row">
            <button type="button" className="auth-forgot-link" onClick={() => setMode("forgot")}>
              {t("Forgot your password?")}
            </button>
          </div>
        )}

        {mode === "register" && (
          <BirthDateInput idPrefix="auth-birth" value={birthDate} onChange={setBirthDate} />
        )}

        {mode === "register" && (
          <div className="input-wrapper">
            <Mail className="input-icon" size={20} />
            <input
              id="auth-email"
              type="email"
              placeholder={t("Email")}
              aria-label={t("Email")}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onBlur={() => checks.blur("email")}
              maxLength={254}
              autoComplete="email"
              required
              aria-invalid={fieldInvalid("email") ? "true" : undefined}
              aria-describedby={fieldInvalid("email") ? "auth-email-msg" : undefined}
            />
          </div>
        )}
        {mode === "register" ? (
          <SignupFieldMessage id="auth-email-msg" kind="email" field={checks.fields.email} />
        ) : null}
        {mode === "register" && (
          <p className="auth-field-hint">
            {t(SIGNUP_EMAIL_HINT)}
          </p>
        )}

        {mode === "register" && (
          <TermsConsent
            id="auth-terms-checkbox"
            checked={termsAccepted}
            onChange={setTermsAccepted}
            onOpenLegal={setLegalModal}
          />
        )}

        {(error || formError) && (
          <p id="auth-form-error" className="error-message" role="alert">
            {error || formError}
          </p>
        )}

        <button
          type="submit"
          className="auth-submit"
          disabled={loading || !username.trim() || !password || needsTerms}
          aria-busy={loading}
        >
          {loading ? (
            <span>{t("Please wait...")}</span>
          ) : mode === "login" ? (
            <span>{t("Login")}</span>
          ) : (
            <span>{t("Create Account")}</span>
          )}
        </button>
        {/* Draft A: the passkey way in is the second button under "Giris" (Face ID /
            fingerprint / Windows Hello by device); the password form stays as it is. */}
        {mode === "login" && onPasskeyLogin ? (
          <PasskeySignInButton
            disabled={loading}
            onSignedIn={handlePasskeyBody}
            onError={(err) => onPasskeyError?.(err)}
            onUsePassword={() => document.getElementById(username.trim() ? "auth-password" : "auth-username")?.focus()}
          />
        ) : null}
      </form>
      </>
      )}
    </>
  );

  // Uyarlanan kart (growth 1B): sign-in and sign-up are one adaptive card. The two-factor
  // step and the Apple / Google "finish your account" step keep their own screens below.
  if (!twoFa && !socialSignup) {
    const startGoogle = async (credential) => {
      const invitedBy = inviteRef || peekInviteRef();
      try {
        const res = await onGoogleLogin?.(credential, invitedBy ? { invitedBy } : {});
        openTwoFa(res);
      } catch (err) {
        if (isSocialSignupRequired(err)) setSocialSignup({ provider: "google", credential });
      }
    };
    const startApple = async (apple) => {
      const invitedBy = inviteRef || peekInviteRef();
      try {
        const res = await onAppleLogin?.(apple, invitedBy ? { invitedBy } : {});
        openTwoFa(res);
      } catch (err) {
        if (isSocialSignupRequired(err)) {
          const fromName = usernameFromName([apple?.givenName, apple?.familyName].filter(Boolean).join(""));
          setSocialSignup({ provider: "apple", credential: apple, suggestedUsername: err?.body?.suggestedUsername || fromName || "" });
        }
      }
    };
    return (
      <>
        <AdaptiveAuthShell
          phone={phoneLayout}
          desktopShell={isElectron}
          onOpenLegal={setLegalModal}
          renderCard={({ onStepChange, compact, phone }) => (
            <AdaptiveAuthCard
              intent={mode === "register" ? "register" : "login"}
              surface={cardSurface}
              compact={compact}
              phone={phone}
              onLogin={onLogin}
              onRegister={async (payload) => {
                const invitedBy = inviteRef || peekInviteRef();
                await onRegister({ ...payload, ...(invitedBy ? { invitedBy } : {}) });
              }}
              onGoogle={onGoogleLogin ? startGoogle : null}
              onApple={onAppleLogin ? startApple : null}
              onPasskeyLogin={onPasskeyLogin ? (body) => handlePasskeyBody(body) : null}
              onPasskeyError={(err) => (passkeyErrorForParent(err) ? onPasskeyError?.(normalizePasskeyError(err).cause || err) : handlePasskeyError(err))}
              onTwoFa={openTwoFa}
              loading={loading}
              error={error || formError}
              onDismissError={() => {
                setErrorDismissed(true);
                setFormError("");
              }}
              inviteRef={inviteRef}
              onOpenLegal={setLegalModal}
              onStepChange={onStepChange}
              onRegisterIntent={(info) =>
                Funnel.registerStart({ mode: "register", source: "native_auth", has_invite: Boolean(inviteRef), method: info?.method || "email" })
              }
            />
          )}
        />
        <LegalContentModal open={legalModal === "terms"} type="terms" onClose={() => setLegalModal(null)} />
        <LegalContentModal open={legalModal === "privacy"} type="privacy" onClose={() => setLegalModal(null)} />
      </>
    );
  }

  if (glass) {
    return (
      <main ref={glassRootRef} className="g-auth" data-gid="screen">
        <div className="g-ambient" aria-hidden="true" />
        <div className="g-auth-glow" aria-hidden="true" />
        <div className="g-auth-scroll">
          <header className="g-auth-head">
            <DescallBrand compact className="g-auth-mark" />
            <h1 className="g-auth-title" data-gid="title">{t("Descall")}</h1>
            <p className="g-auth-tagline" data-gid="tagline">{subtitle}</p>
          </header>
          <section
            ref={card.ref}
            className="g-glass g-heavy g-materialize g-auth-card"
            data-gid="card"
          >
            {cardBody}
          </section>
          {isLoginOrRegister && <div className="g-auth-legal">{legalFooter}</div>}
        </div>
        <LegalContentModal open={legalModal === "terms"} type="terms" onClose={() => setLegalModal(null)} />
        <LegalContentModal open={legalModal === "privacy"} type="privacy" onClose={() => setLegalModal(null)} />
      </main>
    );
  }

  return (
    <main ref={glassRootRef} className={`gd-auth${isElectron ? " is-electron" : ""}${isNativeApp ? " is-native" : ""}`}>
      <div className="gd-auth-glow" aria-hidden="true" />
      <div className="gd-auth-scroll">
        <header className="gd-auth-head">
          <DescallBrand compact className="gd-auth-mark" />
          <h1 className="gd-auth-title">{t("Descall")}</h1>
          <p className="gd-auth-tagline">{subtitle}</p>
        </header>
        <section className="gd-glass gd-heavy gd-auth-card">
          {cardBody}
        </section>
        {isLoginOrRegister && (
          <footer className="gd-auth-legal">
            <p>{t("By continuing, you agree to our Terms of Service")}</p>
            <p className="gd-auth-links">
              <button type="button" onClick={() => setLegalModal("terms")}>{t("Terms of Service")}</button>
              <span className="gd-dot" aria-hidden="true"> · </span>
              <button type="button" onClick={() => setLegalModal("privacy")}>{t("Privacy Policy")}</button>
              <span className="gd-dot" aria-hidden="true"> · </span>
              <span className="gd-auth-copy">© {new Date().getFullYear()} Demir Sarp Kurtlar</span>
            </p>
          </footer>
        )}
      </div>
      <LegalContentModal open={legalModal === "terms"} type="terms" onClose={() => setLegalModal(null)} />
      <LegalContentModal open={legalModal === "privacy"} type="privacy" onClose={() => setLegalModal(null)} />
    </main>
  );
}

/**
 * Glass segmented-control lens (Giriş / Kayıt ol). Slides on a critically
 * damped spring from wherever it is (interruptible); reduced motion jumps.
 */
function SegLens({ index }) {
  const ref = useRef(null);
  const animRef = useRef(null);
  if (!animRef.current) {
    animRef.current = createValueAnimator(
      index,
      (v) => ref.current?.style.setProperty("--g-seg-x", v.toFixed(4)),
      { scale: 0.001 }
    );
  }
  useEffect(() => {
    const anim = animRef.current;
    let reduced = false;
    try {
      reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch {
      /* ignore */
    }
    if (reduced) anim.set(index);
    else anim.to(index, { preset: SPRINGS.move });
  }, [index]);
  useEffect(() => () => animRef.current?.stop(), []);
  return <span ref={ref} className="g-lens g-seg-lens" aria-hidden="true" style={{ "--g-seg-x": index }} />;
}
