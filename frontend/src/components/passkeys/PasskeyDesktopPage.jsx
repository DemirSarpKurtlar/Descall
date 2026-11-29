/**
 * https://descall.com/passkey/desktop#c=<one-time code>: the browser half of the desktop
 * passkey handoff (lib/passkeys/handoff.js). The Descall desktop app (Electron, or the Tauri app
 * on Windows older than 1903) opened this page in the default browser and waits; this page runs
 * the passkey ceremony at the real origin, the app collects the result with its own poll secret.
 *
 * The code is read from the fragment and removed from the address bar at once (never sent to a
 * server in a URL, not left in history). The browser itself is never signed in by this page.
 *
 * Security audit 29 Nov 2026: someone could start a handoff in their own app and send the link;
 * approving it would sign their app in to the approver's account. So the page first asks for
 * the 6-character code the app shows (the server never sends it here) and sends it with every
 * passkey step; five wrong codes end the link.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, KeyRound, ShieldCheck } from "../ui/Icon.jsx";
import { useT } from "../../context/LocaleContext";
import { passkeyApi } from "../../lib/passkeys/api.js";
import { toCreationOptions, toRequestOptions, registrationToJSON, authenticationToJSON } from "../../lib/passkeys/codec.js";
import { normalizePasskeyError, passkeyErrorKey, isSilentPasskeyError } from "../../lib/passkeys/errors.js";
import { webAuthnSupported, hostMatchesRpId } from "../../lib/passkeys/platform.js";
import "../../styles/passkeys.css";

/** The one-time code from "#c=<43 base64url chars>", or "". */
export function handoffCodeFromHash(hash) {
  const m = /(?:^#|&)c=([A-Za-z0-9_-]{43})(?:&|$)/.exec(String(hash || ""));
  return m ? m[1] : "";
}

/** What the person typed, as the server compares it: letters and digits, uppercase. */
export function cleanConfirmInput(raw, length = 6) {
  return String(raw || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, length);
}

/** "4:05" for the time left, or "" once it is over. */
export function formatLeft(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const SERVER_CODE_KEYS = {
  HANDOFF_CODE_REQUIRED: "passkey.desktop.codeRequired",
  HANDOFF_LOCKED: "passkey.desktop.codeLocked",
};

export default function PasskeyDesktopPage() {
  const t = useT();
  const code = useMemo(() => (typeof window !== "undefined" ? handoffCodeFromHash(window.location.hash) : ""), []);
  const [info, setInfo] = useState(null);
  // loading | code | checking | ready | busy | done | expired | locked | nocode | unsupported
  const [state, setState] = useState(code ? "loading" : "nocode");
  const [error, setError] = useState("");
  const [typed, setTyped] = useState("");
  const [confirmed, setConfirmed] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const started = useRef(false);
  // Options fetched as soon as the code is confirmed, so the click opens the passkey sheet at
  // once (Safari only allows it while the click is fresh).
  const optionsRef = useRef(null);
  const length = Number(info?.confirmLength) || 6;

  useEffect(() => {
    try {
      document.documentElement.setAttribute("data-react-ready", "1");
      window.__descallDismissBootSplash?.({ minMs: 0 });
      if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
    } catch {
      /* ignore */
    }
    if (!code) return;
    if (!webAuthnSupported(window) || !hostMatchesRpId(window.location.hostname, "descall.com")) {
      setState("unsupported");
      return;
    }
    let alive = true;
    passkeyApi
      .handoffInfo(code)
      .then((res) => {
        if (!alive) return;
        setInfo(res);
        setState("code");
      })
      .catch(() => alive && setState("expired"));
    return () => {
      alive = false;
    };
  }, [code]);

  // Countdown to the link's end; past it the page says so instead of failing on the next click.
  const expiresAtMs = info?.expiresAt ? Date.parse(info.expiresAt) : NaN;
  const live = ["code", "checking", "ready", "busy"].includes(state);
  useEffect(() => {
    if (!live || !Number.isFinite(expiresAtMs)) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [live, expiresAtMs]);
  useEffect(() => {
    if (live && state !== "busy" && Number.isFinite(expiresAtMs) && now >= expiresAtMs) setState("expired");
  }, [live, state, now, expiresAtMs]);

  const prefetch = (confirmCode, kind) =>
    (kind === "register" ? passkeyApi.handoffRegisterOptions(code, confirmCode) : passkeyApi.handoffAuthOptions(code, confirmCode))
      .then((o) => {
        optionsRef.current = o;
      })
      .catch(() => {
        optionsRef.current = null; // fetched again on click
      });

  const showServerError = (err) => {
    const e = normalizePasskeyError(err);
    const sc = e.serverCode;
    if (sc === "HANDOFF_EXPIRED" || sc === "HANDOFF_USED") {
      setState("expired");
      return true;
    }
    if (sc === "HANDOFF_LOCKED") {
      setState("locked");
      return true;
    }
    if (sc === "HANDOFF_CODE_WRONG") {
      const left = Number(e.body?.attemptsLeft);
      setError(Number.isFinite(left) ? t("passkey.desktop.codeWrong", { count: left }) : t("passkey.desktop.codeRequired"));
      return true;
    }
    if (SERVER_CODE_KEYS[sc]) {
      setError(t(SERVER_CODE_KEYS[sc]));
      return true;
    }
    return false;
  };

  const confirmTyped = async (value = typed) => {
    const clean = cleanConfirmInput(value, length);
    if (clean.length !== length || state === "checking") return;
    setState("checking");
    setError("");
    try {
      await passkeyApi.handoffConfirm(code, clean);
      setConfirmed(clean);
      setState("ready");
      prefetch(clean, info?.kind);
    } catch (err) {
      setTyped("");
      setState("code");
      if (!showServerError(err)) {
        const key = passkeyErrorKey(err);
        setError(t(key || "passkey.err.server"));
      }
    }
  };

  const onType = (e) => {
    const next = cleanConfirmInput(e.target.value, length);
    setTyped(next);
    if (error) setError("");
    if (next.length === length) confirmTyped(next);
  };

  const run = async () => {
    if (started.current && state === "busy") return;
    started.current = true;
    setState("busy");
    setError("");
    try {
      const ready = optionsRef.current;
      optionsRef.current = null; // single use
      if (info.kind === "register") {
        const options = ready || (await passkeyApi.handoffRegisterOptions(code, confirmed));
        const cred = await navigator.credentials.create({ publicKey: toCreationOptions(options) });
        await passkeyApi.handoffRegisterVerify(code, confirmed, registrationToJSON(cred));
      } else {
        const options = ready || (await passkeyApi.handoffAuthOptions(code, confirmed));
        const cred = await navigator.credentials.get({ publicKey: toRequestOptions(options) });
        await passkeyApi.handoffAuthVerify(code, confirmed, authenticationToJSON(cred));
      }
      setState("done");
    } catch (err) {
      if (showServerError(err)) {
        if (normalizePasskeyError(err).serverCode === "HANDOFF_CODE_WRONG") setState("ready");
        return;
      }
      setState("ready");
      // Fresh options for the next click.
      prefetch(confirmed, info.kind);
      const e = normalizePasskeyError(err);
      if (!isSilentPasskeyError(e)) {
        const key = passkeyErrorKey(e);
        if (key) setError(t(key));
      }
    }
  };

  const lead = info?.kind === "register" ? t("passkey.desktop.registerLead", { username: info.username || "" }) : t("passkey.desktop.signinLead");
  const left = Number.isFinite(expiresAtMs) ? formatLeft(expiresAtMs - now) : "";
  const cells = Array.from({ length }, (_, i) => typed[i] || "");

  return (
    <main className="pk-desktop-page">
      <section className="pk-desktop-card" aria-live="polite">
        <span className="pk-desktop-icon" aria-hidden="true">
          {state === "done" ? <CheckCircle2 size={28} weight="fill" /> : <KeyRound size={28} weight="bold" />}
        </span>
        <h1>{t("passkey.desktop.title")}</h1>
        {state === "loading" ? <p className="pk-note">{t("passkey.desktop.loading")}</p> : null}
        {state === "nocode" ? <p className="pk-note">{t("passkey.desktop.noCode")}</p> : null}
        {state === "unsupported" ? <p className="pk-error">{t("passkey.desktop.unsupported")}</p> : null}
        {state === "expired" ? <p className="pk-error">{t("passkey.desktop.expired")}</p> : null}
        {state === "locked" ? <p className="pk-error">{t("passkey.desktop.codeLocked")}</p> : null}
        {state === "done" ? (
          <p className="pk-ok">{info?.kind === "register" ? t("passkey.desktop.doneRegister") : t("passkey.desktop.doneSignin")}</p>
        ) : null}
        {state === "code" || state === "checking" ? (
          <>
            <p className="pk-note">{lead}</p>
            <form
              className="pk-code-step"
              onSubmit={(e) => {
                e.preventDefault();
                confirmTyped();
              }}
            >
              <label className="pk-code-entry">
                <span className="pk-code-label">{t("passkey.desktop.codeLabel")}</span>
                <span className="pk-code-box">
                  <span className="pk-code-cells" aria-hidden="true">
                    {cells.map((c, i) => (
                      <span
                        key={i}
                        className={`pk-code-cell${c ? " is-filled" : ""}${i === typed.length ? " is-caret" : ""}${i === Math.floor(length / 2) ? " is-split" : ""}`}
                      >
                        {c}
                      </span>
                    ))}
                  </span>
                  <input
                    className="pk-code-input"
                    value={typed}
                    onChange={onType}
                    maxLength={length + 4}
                    autoComplete="one-time-code"
                    autoCapitalize="characters"
                    autoCorrect="off"
                    spellCheck={false}
                    inputMode="text"
                    enterKeyHint="go"
                    aria-label={t("passkey.desktop.codeAria", { length })}
                    aria-describedby="pk-code-hint"
                    aria-invalid={error ? "true" : undefined}
                    disabled={state === "checking"}
                    autoFocus
                  />
                </span>
              </label>
              <p className="pk-note" id="pk-code-hint">
                {t("passkey.desktop.codeHint")}
              </p>
              {error ? (
                <p className="pk-error" role="alert">
                  {error}
                </p>
              ) : null}
              <button type="submit" className="pk-signin-btn" disabled={state === "checking" || typed.length !== length}>
                <span>{state === "checking" ? t("passkey.desktop.codeChecking") : t("passkey.desktop.codeContinue")}</span>
              </button>
            </form>
          </>
        ) : null}
        {state === "ready" || state === "busy" ? (
          <>
            <p className="pk-note">{lead}</p>
            <p className="pk-code-ok">
              <ShieldCheck size={16} weight="bold" aria-hidden="true" />
              <span>{t("passkey.desktop.codeConfirmed")}</span>
            </p>
            <button type="button" className="pk-signin-btn" onClick={run} disabled={state === "busy"}>
              <KeyRound size={18} weight="bold" aria-hidden="true" />
              <span>
                {state === "busy" ? t("passkey.signIn.busy") : info?.kind === "register" ? t("passkey.desktop.registerButton") : t("passkey.desktop.signinButton")}
              </span>
            </button>
            {error ? (
              <p className="pk-error" role="alert">
                {error}
              </p>
            ) : null}
          </>
        ) : null}
        {live && left ? <p className="pk-desktop-left tnum">{t("passkey.desktop.expiresIn", { time: left })}</p> : null}
      </section>
    </main>
  );
}
