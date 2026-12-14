/**
 * Yönetici güvenliği (3.2.0, passkey Dec 2026): the confirmation prompt for admin changes and
 * the "add a second step first" gate. Mounted once inside AdminPanel (in-app and the Electron
 * window). lib/adminStepUp.js dispatches the events.
 *
 * Step-up: GET /admin/step-up/methods says what the account has. With a passkey and a place to
 * use it here (inAppAssertionPath: web, iPhone / Android app, Windows app; not the Electron
 * browser handoff), the passkey prompt starts at once; cancelled or failed = "Try again" plus
 * "Use a code instead" when the authenticator app is on. Without a usable passkey: the code
 * field, or, for a passkey-only admin on a device without passkeys, a clear message.
 * Gate: a passkey OR the authenticator app opens the panel (backend requireAdmin2fa).
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { KeyRound, Shield, Smartphone } from "../ui/Icon.jsx";
import Modal from "../ui/Modal.jsx";
import { useT } from "../../context/LocaleContext";
import { adminStepUpMethods, adminStepUpPasskey, adminStepUpPasskeyOptions, adminStepUpRequest } from "../../api/adminHttp";
import { ADMIN_2FA_EVENT, STEP_UP_EVENT, setStepUpToken } from "../../lib/adminStepUp";
import { assertWithPasskey, inAppAssertionPath, isAvailable, loadCenter, normalizePasskeyError, passkeyErrorKey } from "../../lib/passkeys/index.js";
import { ADMIN_MODAL_FOCUS, autoFocusText } from "../../lib/focusPolicy.js";
import TwoFactorCard from "../settings/TwoFactorCard.jsx";
import "../../styles/two-factor.css";

const AddPanel = lazy(() =>
  Promise.all([import("../passkeys/center/AddPanel.jsx"), import("../../styles/passkey-center.css")]).then(([m]) => m),
);

/** Text for a failed passkey step-up, or "" when nothing should be shown (cancel / abort). */
function passkeyFailText(err, t) {
  const key = passkeyErrorKey(err);
  if (!key) return "";
  const e = normalizePasskeyError(err);
  if (key === "passkey.err.server" && e.message && e.status && e.status < 500) return e.message;
  return t(key);
}

export function AdminStepUpHost() {
  const t = useT();
  const [open, setOpen] = useState(false);
  // loading | passkey (prompt running) | failed (retry) | code | unavailable
  const [mode, setMode] = useState("loading");
  const [methods, setMethods] = useState({ totp: false, passkey: false });
  const [passkeyHere, setPasskeyHere] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const waiters = useRef([]);
  const run = useRef(0); // bumps on open / close: a late passkey answer of an old prompt is ignored
  const ctl = useRef(null);
  const prepared = useRef(null);

  const settle = useCallback((ok, value) => {
    const list = waiters.current.splice(0);
    for (const w of list) (ok ? w.resolve : w.reject)(value);
  }, []);

  const finish = useCallback(
    (res) => {
      setStepUpToken(res.token, res.expiresInSec || 900, Date.now(), { renewable: res.renewable === true });
      run.current += 1;
      setOpen(false);
      settle(true, res.token);
    },
    [settle],
  );

  const prefetch = useCallback(async (id) => {
    prepared.current = null;
    try {
      // Safari wants the browser sheet inside the click: fetch the next challenge before "Try again".
      if ((await inAppAssertionPath()) !== "web" || run.current !== id) return;
      prepared.current = { options: await adminStepUpPasskeyOptions("web"), at: Date.now() };
    } catch {
      prepared.current = null;
    }
  }, []);

  const runPasskey = useCallback(async () => {
    const id = run.current;
    ctl.current?.abort?.();
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    ctl.current = controller;
    setMode("passkey");
    setError("");
    const ready = prepared.current;
    prepared.current = null;
    try {
      const res = await assertWithPasskey({
        getOptions: (platform) => adminStepUpPasskeyOptions(platform),
        verify: (response, platform) => adminStepUpPasskey(response, platform),
        prepared: ready,
        signal: controller?.signal,
      });
      if (run.current !== id) return;
      finish(res);
    } catch (err) {
      if (run.current !== id) return;
      setError(passkeyFailText(err, t));
      setMode("failed");
      prefetch(id);
    }
  }, [finish, prefetch, t]);

  const start = useCallback(async () => {
    const id = run.current;
    let m;
    try {
      const res = await adminStepUpMethods();
      m = { totp: res?.totp === true, passkey: res?.passkey === true };
    } catch {
      m = { totp: true, passkey: false }; // the code path still works (and reports its own error)
    }
    if (run.current !== id) return;
    setMethods(m);
    const path = m.passkey ? await inAppAssertionPath().catch(() => null) : null;
    if (run.current !== id) return;
    setPasskeyHere(Boolean(path));
    if (path) runPasskey();
    else setMode(m.totp || !m.passkey ? "code" : "unavailable");
  }, [runPasskey]);

  useEffect(() => {
    const onAsk = (e) => {
      e.detail.handled = true;
      waiters.current.push({ resolve: e.detail.resolve, reject: e.detail.reject });
      if (waiters.current.length > 1) return; // already open: the same answer settles every waiter
      run.current += 1;
      prepared.current = null;
      setCode("");
      setError("");
      setMode("loading");
      setOpen(true);
      start();
    };
    window.addEventListener(STEP_UP_EVENT, onAsk);
    return () => window.removeEventListener(STEP_UP_EVENT, onAsk);
  }, [start]);

  useEffect(() => () => ctl.current?.abort?.(), []);

  const cancel = useCallback(() => {
    run.current += 1;
    ctl.current?.abort?.();
    setOpen(false);
    settle(false, Object.assign(new Error(t("Cancel")), { code: "STEP_UP_CANCELLED" }));
  }, [settle, t]);

  const pickCode = () => {
    run.current += 1;
    ctl.current?.abort?.();
    setError("");
    setCode("");
    setMode("code");
  };

  const pickPasskey = () => {
    run.current += 1;
    runPasskey();
  };

  const submit = async () => {
    const value = code.trim();
    if (!value || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await adminStepUpRequest(value);
      finish(res);
    } catch (err) {
      setError(err?.message || t("tfa.wrongCode"));
      setCode("");
    } finally {
      setBusy(false);
    }
  };

  const passkeyTitle = mode === "passkey" || mode === "failed" || mode === "loading" || mode === "unavailable";

  return (
    <Modal open={open} onClose={cancel} title={passkeyTitle ? t("passkey.admin.title") : t("tfa.stepUpTitle")} className="tfa-sheet" focusOptions={ADMIN_MODAL_FOCUS}>
      <div className="tfa-body" data-mode={mode}>
        {mode === "loading" ? <p className="tfa-lead" aria-busy="true">{t("Loading...")}</p> : null}

        {mode === "passkey" || mode === "failed" ? (
          <>
            <p className="tfa-lead">{t("passkey.admin.lead")}</p>
            {mode === "passkey" ? (
              <p className="tfa-lead" role="status" aria-live="polite">
                <KeyRound size={16} aria-hidden="true" /> {t("passkey.admin.waiting")}
              </p>
            ) : null}
            {mode === "failed" && error ? <p className="tfa-error" role="alert">{error}</p> : null}
            <div className="tfa-row between">
              <button type="button" className="us-link-btn" onClick={cancel}>{t("Cancel")}</button>
              <span className="tfa-row">
                {methods.totp ? (
                  <button type="button" className="us-link-btn" onClick={pickCode}>{t("passkey.admin.useCode")}</button>
                ) : null}
                {mode === "failed" ? (
                  <button type="button" className="us-btn primary" onClick={pickPasskey}>{t("passkey.admin.retry")}</button>
                ) : null}
              </span>
            </div>
          </>
        ) : null}

        {mode === "unavailable" ? (
          <>
            <p className="tfa-error" role="alert">{t("passkey.admin.noPasskeyHere")}</p>
            <div className="tfa-row between">
              <span />
              <button type="button" className="us-btn primary" onClick={cancel}>{t("Cancel")}</button>
            </div>
          </>
        ) : null}

        {mode === "code" ? (
          <>
            <p className="tfa-lead">{t("tfa.stepUpLead")}</p>
            <input
              className="tfa-code"
              value={code}
              onChange={(e) => setCode(e.target.value.slice(0, 16))}
              onKeyDown={(e) => { if (e.key === "Enter") submit(); }}
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus={autoFocusText()}
              placeholder="123456"
              aria-label={t("tfa.codeLabel")}
              spellCheck={false}
            />
            {error ? <p className="tfa-error" role="alert">{error}</p> : null}
            <div className="tfa-row between">
              <button type="button" className="us-link-btn" onClick={cancel}>{t("Cancel")}</button>
              <span className="tfa-row">
                {methods.passkey && passkeyHere ? (
                  <button type="button" className="us-link-btn" onClick={pickPasskey}>{t("passkey.admin.usePasskey")}</button>
                ) : null}
                <button type="button" className="us-btn primary" disabled={busy || !code.trim()} onClick={submit}>
                  {busy ? t("Loading...") : t("tfa.stepUpConfirm")}
                </button>
              </span>
            </div>
          </>
        ) : null}
      </div>
    </Modal>
  );
}

/** Full-panel gate until the admin has a passkey or the authenticator app. */
export function useAdmin2faGate() {
  const [required, setRequired] = useState(false);
  useEffect(() => {
    const on = () => setRequired(true);
    window.addEventListener(ADMIN_2FA_EVENT, on);
    return () => window.removeEventListener(ADMIN_2FA_EVENT, on);
  }, []);
  return [required, setRequired];
}

/** "Add a passkey" inside the gate: the Settings add flow (re-auth, then the system window). */
function GatePasskey({ onAdded }) {
  const t = useT();
  const [state, setState] = useState({ status: "loading", path: null, methods: [], fresh: false });
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    let live = true;
    Promise.all([isAvailable().catch(() => ({ available: false })), loadCenter().catch((err) => ({ error: normalizePasskeyError(err) }))]).then(([avail, data]) => {
      if (!live) return;
      if (data?.error) {
        const sc = data.error.serverCode;
        setState({ status: sc === "PASSKEYS_UNAVAILABLE" || sc === "PASSKEYS_DISABLED" ? "hidden" : "unavailable" });
        return;
      }
      if (!avail?.available) return setState({ status: "unavailable" });
      setState({ status: "ready", path: avail.path, methods: data?.reauthMethods || [], fresh: Boolean(data?.freshSignIn) });
    });
    return () => {
      live = false;
    };
  }, []);

  if (state.status === "hidden") return null;
  return (
    <div className="tfa-gate-card tfa-gate-option" data-testid="admin-gate-passkey">
      <h3><KeyRound size={16} aria-hidden="true" /> {t("passkey.admin.gatePasskey")}</h3>
      <p>{t("passkey.admin.gatePasskeyLead")}</p>
      {state.status === "loading" ? <p aria-busy="true">{t("Loading...")}</p> : null}
      {state.status === "unavailable" ? <p className="tfa-error">{t("passkey.admin.gateUnavailable")}</p> : null}
      {state.status === "ready" && !adding ? (
        <button type="button" className="us-btn primary" onClick={() => setAdding(true)}>{t("passkey.admin.gateAddPasskey")}</button>
      ) : null}
      {state.status === "ready" && adding ? (
        <Suspense fallback={<p aria-busy="true">{t("Loading...")}</p>}>
          <AddPanel path={state.path} methods={state.methods} fresh={state.fresh} onAdded={() => onAdded?.()} onCancel={() => setAdding(false)} />
        </Suspense>
      ) : null}
    </div>
  );
}

export function Admin2faGate({ onReady }) {
  const t = useT();
  return (
    <div className="tfa-gate">
      <span className="tfa-gate-icon" aria-hidden="true"><Shield size={26} /></span>
      <h2>{t("passkey.admin.gateTitle")}</h2>
      <p>{t("passkey.admin.gateLead")}</p>
      <GatePasskey onAdded={onReady} />
      <div className="tfa-gate-card tfa-gate-option" data-testid="admin-gate-totp">
        <h3><Smartphone size={16} aria-hidden="true" /> {t("passkey.admin.gateTotp")}</h3>
        <p>{t("passkey.admin.gateTotpLead")}</p>
        <TwoFactorCard onChanged={onReady} />
      </div>
    </div>
  );
}
