/**
 * Ayarlar v4 Hesabım + Güvenlik: the flows (draft A):
 *   EmailChangeFlow   change / verify the e-mail (password, or a code to the old address)
 *   PasswordFlow      6-digit code from the e-mail + current and new password, strength, match
 *   LinkDialog        link Google (web, Android) / Apple (iPhone app) after a step-up
 *   UnlinkDialog      remove Google / Apple (never the last way in, server checks too)
 *   FreezeDialog      freeze the account (password, or the username for Google / Apple accounts)
 *   DeleteDialog      close the account (same as the old Güvenlik page, 14-day grace)
 *   StatusMenu        Değiştir dropdown with the app's own status change
 */
import { useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { Check, ChevronDown, Eye, EyeOff, KeyRound, Lock, Mail } from "../../ui/Icon.jsx";
import GlassConfirm from "../../ui/GlassConfirm.jsx";
import GlassActionMenu from "../../ui/GlassActionMenu.jsx";
import Modal from "../../ui/Modal.jsx";
import GoogleSignInButton, { GoogleMark } from "../../auth/GoogleSignInButton.jsx";
import AppleSignInButton, { AppleLogo } from "../../auth/AppleSignInButton.jsx";
import { passwordStrength } from "../../auth/PasswordStrength.jsx";
import { requestEmailReauth, deleteAccount } from "../../../api/security";
import { linkProvider, unlinkProvider, freezeAccount } from "../../../api/accountSecurity";
import { STATUS_META } from "../../../lib/presence";
import { hapticError, hapticSuccess } from "../../../lib/fluid/haptics";
import { Btn, Pill } from "./SecurityTabKit.jsx";
import { errText } from "./SecurityTabData.js";

const digits = (v, n = 6) => String(v || "").replace(/\D/g, "").slice(0, n);

/** Six boxes over one real input (paste, autofill and screen readers see a normal field). */
export function CodeBoxes({ value, onChange, label, autoFocus, onEnter, testId }) {
  const v = digits(value);
  const focus = Math.min(v.length, 5);
  return (
    <div className="s4s-code6" data-testid={testId}>
      <input
        className="s4s-code6-in"
        value={v}
        onChange={(e) => onChange(digits(e.target.value))}
        onKeyDown={(e) => { if (e.key === "Enter") onEnter?.(); }}
        inputMode="numeric"
        autoComplete="one-time-code"
        aria-label={label}
        maxLength={6}
        autoFocus={autoFocus}
        spellCheck={false}
      />
      {Array.from({ length: 6 }).map((_, i) => (
        <span key={i} className={`s4s-code6-box${i === 3 ? " is-gap" : ""}${i === focus ? " is-at" : ""}`} aria-hidden="true">
          {v[i] || ""}
        </span>
      ))}
    </div>
  );
}

function PasswordField({ label, value, onChange, autoComplete, reveal = null, after = null, testId, icon: Icon = Lock }) {
  const [shown, setShown] = useState(false);
  return (
    <label className="s4s-field">
      <span className="s4s-field-l">{label}</span>
      <span className="s4s-inp">
        <Icon size={15} aria-hidden="true" />
        <input
          type={shown ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          maxLength={72}
          data-testid={testId}
        />
        {after}
        {reveal ? (
          <button type="button" className="s4s-eye" onClick={() => setShown((s) => !s)} aria-label={shown ? reveal.hide : reveal.show} aria-pressed={shown}>
            {shown ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        ) : null}
      </span>
    </label>
  );
}

export function EmailChangeFlow({ sec, me, t }) {
  const e = sec.email;
  const hasPassword = sec.hasPassword;
  return (
    <div className="s4s-flow" data-testid="s4s-email-flow">
      <input
        type="email"
        className="s4s-inp-plain"
        placeholder={e.editing ? t("authx.email.newPlaceholder") : t("you@example.com")}
        aria-label={t("s4acc.sec.newEmail")}
        value={e.draft}
        onChange={(ev) => e.setDraft(ev.target.value)}
        disabled={e.stage !== "idle"}
        autoComplete="email"
      />
      {e.stage === "idle" && hasPassword !== false ? (
        <input
          type="password"
          className="s4s-inp-plain"
          placeholder={t("Current password")}
          aria-label={t("Current password")}
          value={e.password}
          onChange={(ev) => e.setPassword(ev.target.value)}
          autoComplete="current-password"
        />
      ) : null}
      {e.stage === "reauth" ? (
        <CodeBoxes
          value={e.reauthCode}
          onChange={e.setReauthCode}
          label={t("authx.email.reauthLabel", { email: e.reauthHint || me?.email || "" })}
          autoFocus
          onEnter={() => e.reauthCode.length === 6 && e.send()}
        />
      ) : null}
      {e.stage === "code" ? (
        <>
          <p className="s4s-flow-h"><Mail size={14} aria-hidden="true" /><span>{t("s4acc.sec.emailCodeLead", { email: e.draft || me?.email || "" })}</span></p>
          <CodeBoxes value={e.code} onChange={e.setCode} label={t("Verification code")} autoFocus onEnter={() => e.code.length === 6 && e.verify()} />
        </>
      ) : null}
      <div className="s4s-flow-ft">
        {e.stage === "idle" ? (
          <Btn kind="pri" size="md" onClick={e.send} disabled={e.busy || !e.draft.trim() || (hasPassword === true && !e.password)}>
            {e.busy ? t("Sending…") : t("Send code")}
          </Btn>
        ) : e.stage === "reauth" ? (
          <Btn kind="pri" size="md" onClick={e.send} disabled={e.busy || e.reauthCode.length !== 6}>
            {e.busy ? t("Sending…") : t("Continue")}
          </Btn>
        ) : (
          <>
            <Btn kind="pri" size="md" onClick={e.verify} disabled={e.busy || e.code.length !== 6}>
              {e.busy ? t("Verifying…") : t("Verify")}
            </Btn>
            <button type="button" className="s4s-lnk" onClick={e.resend} disabled={e.busy}>{t("Resend code")}</button>
          </>
        )}
        {e.stage !== "idle" ? (
          <button type="button" className="s4s-lnk" onClick={e.editAddress} disabled={e.busy}>{t("authx.email.changeAddress")}</button>
        ) : null}
        <span className="s4s-sp" />
        {e.editing ? (
          <Btn kind="ghost" size="md" onClick={e.cancel} disabled={e.busy}>{t("Cancel")}</Btn>
        ) : null}
      </div>
      {e.notice ? <p className="s4s-flow-msg" role="status">{e.notice}</p> : null}
    </div>
  );
}

export function PasswordFlow({ sec, me, t }) {
  const p = sec.password;
  const eye = { show: t("s4acc.sec.showPassword"), hide: t("s4acc.sec.hidePassword") };
  const strength = passwordStrength(p.next);
  const bars = p.next ? Math.max(1, Math.min(4, strength.score - (strength.tooShort ? 2 : 0))) : 0;
  const tone = strength.tooShort || bars <= 1 ? "weak" : bars === 2 ? "mid" : "ok";
  const match = Boolean(p.confirm) && p.confirm === p.next;
  const hasPassword = sec.hasPassword !== false;
  return (
    <div className="s4s-flow" data-testid="s4s-password-flow">
      <p className="s4s-flow-h">
        <Mail size={14} aria-hidden="true" />
        <span>{t("s4acc.sec.pwCodeLead", { email: p.hint || me?.email || "" })}</span>
      </p>
      <CodeBoxes value={p.code} onChange={p.setCode} label={t("6-digit code")} autoFocus testId="s4s-pw-code" />
      <div className={`s4s-f2${hasPassword ? "" : " is-one"}`}>
        {hasPassword ? (
          <PasswordField label={t("Current password")} value={p.current} onChange={p.setCurrent} autoComplete="current-password" testId="s4s-pw-current" />
        ) : null}
        <PasswordField label={t("New password")} value={p.next} onChange={p.setNext} autoComplete="new-password" reveal={eye} icon={KeyRound} testId="s4s-pw-new" />
      </div>
      {p.next ? (
        <div className={`s4s-strength is-${tone}`} role="status">
          <div className="s4s-meter" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => <i key={i} className={i < bars ? "on" : ""} />)}
          </div>
          <span>{strength.tooShort ? t("Password must be at least 8 characters.") : t(`s4acc.sec.strength.${tone}`)}</span>
        </div>
      ) : null}
      <PasswordField
        label={t("Confirm new password")}
        value={p.confirm}
        onChange={p.setConfirm}
        autoComplete="new-password"
        icon={KeyRound}
        testId="s4s-pw-confirm"
        after={match ? <Pill tone="ok" icon={Check}>{t("s4acc.sec.matches")}</Pill> : null}
      />
      <div className="s4s-flow-ft">
        <Btn kind="pri" size="md" onClick={p.submit} disabled={p.busy || p.code.length !== 6 || !p.next || !p.confirm || (hasPassword && !p.current)}>
          {p.busy ? t("Please wait...") : t("s4acc.sec.changePassword")}
        </Btn>
        <button type="button" className="s4s-lnk" onClick={p.request} disabled={p.busy}>{t("Resend code")}</button>
        <span className="s4s-sp" />
        <Btn kind="ghost" size="md" onClick={p.cancel} disabled={p.busy}>{t("Cancel")}</Btn>
      </div>
      {p.notice ? <p className="s4s-flow-msg" role="status">{p.notice}</p> : null}
    </div>
  );
}

/**
 * Step-up fields for sign-in method changes: the password, or a 6-digit code sent to the
 * verified e-mail (accounts without a password). Returns the body to send.
 */
function useStepUp({ hasPassword, emailVerified }) {
  const [secret, setSecret] = useState("");
  const [codeSent, setCodeSent] = useState("");
  const [sending, setSending] = useState(false);
  const mode = hasPassword ? "password" : emailVerified ? "code" : "none";
  const body = mode === "password" ? { password: secret } : mode === "code" ? { code: secret.trim() } : {};
  const ready = mode === "none" || (mode === "password" ? Boolean(secret) : secret.trim().length === 6);
  const sendCode = async () => {
    setSending(true);
    try {
      const res = await requestEmailReauth();
      setCodeSent(res?.emailHint || "•");
      return null;
    } catch (err) {
      return err;
    } finally {
      setSending(false);
    }
  };
  return { mode, secret, setSecret, body, ready, codeSent, sending, sendCode, reset: () => { setSecret(""); setCodeSent(""); } };
}

function StepUpInputs({ step, t, onError }) {
  if (step.mode === "password") {
    return (
      <label className="s4s-dlg-field">
        <span>{t("s4acc.sec.stepPassword")}</span>
        <input type="password" autoComplete="current-password" value={step.secret} onChange={(e) => step.setSecret(e.target.value)} autoFocus data-testid="s4s-step-password" />
      </label>
    );
  }
  if (step.mode === "code") {
    return (
      <div className="s4s-dlg-field">
        <span>{step.codeSent ? t("s4acc.sec.stepCodeSent", { email: step.codeSent }) : t("s4acc.sec.stepCodeLead")}</span>
        {step.codeSent ? (
          <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={step.secret} onChange={(e) => step.setSecret(digits(e.target.value))} autoFocus aria-label={t("Verification code")} />
        ) : null}
        <Btn kind="sec" size="sm" icon={Mail} disabled={step.sending} onClick={async () => { const err = await step.sendCode(); if (err) onError(errText(err, t("Failed to send verification code."))); }}>
          {step.sending ? t("Sending…") : step.codeSent ? t("Resend code") : t("Send code")}
        </Btn>
      </div>
    );
  }
  return null;
}

const PROVIDER_NAME = { google: "Google", apple: "Apple" };

export function LinkDialog({ provider, open, onClose, onDone, sec, me, t }) {
  const step = useStepUp({ hasPassword: sec.hasPassword, emailVerified: Boolean(me?.email && sec.email.verified) });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const close = () => {
    if (busy) return;
    step.reset();
    setConfirmed(false);
    setError("");
    onClose();
  };
  const send = async (payload) => {
    setBusy(true);
    setError("");
    try {
      await linkProvider(provider, { ...payload, ...step.body });
      hapticSuccess();
      step.reset();
      setConfirmed(false);
      onDone?.();
      onClose();
    } catch (err) {
      hapticError();
      setError(errText(err, t("Could not save. Try again.")));
      if (err?.code === "wrong_password" || err?.code === "wrong_code" || err?.code === "password_required") setConfirmed(false);
    } finally {
      setBusy(false);
    }
  };
  const name = PROVIDER_NAME[provider] || "";
  return (
    <Modal open={open} onClose={close} title={t("s4acc.sec.linkTitle", { provider: name })} className="s4s-modal">
      <div className="s4s-dlg" data-testid="s4s-link-dialog">
        <p className="s4s-dlg-lead">{t("s4acc.sec.linkLead", { provider: name })}</p>
        {!confirmed ? (
          <>
            <StepUpInputs step={step} t={t} onError={setError} />
            <div className="s4s-dlg-ft">
              <Btn kind="ghost" size="md" onClick={close}>{t("Cancel")}</Btn>
              <Btn kind="pri" size="md" disabled={!step.ready} onClick={() => setConfirmed(true)} data-testid="s4s-link-next">{t("Continue")}</Btn>
            </div>
          </>
        ) : provider === "google" ? (
          <div className="s4s-dlg-provider">
            <GoogleSignInButton onCredential={(credential) => send({ credential })} disabled={busy} />
          </div>
        ) : (
          <div className="s4s-dlg-provider">
            <AppleSignInButton onApple={(apple) => send({ identityToken: apple?.identityToken, nonce: apple?.nonce })} disabled={busy} />
          </div>
        )}
        {error ? <p className="s4s-flow-msg is-err" role="alert">{error}</p> : null}
      </div>
    </Modal>
  );
}

export function UnlinkDialog({ provider, open, onClose, onDone, sec, me, t }) {
  const step = useStepUp({ hasPassword: sec.hasPassword, emailVerified: Boolean(me?.email && sec.email.verified) });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const name = PROVIDER_NAME[provider] || "";
  if (!open) return null;
  const close = () => {
    if (busy) return;
    step.reset();
    setError("");
    onClose();
  };
  return (
    <GlassConfirm
      title={t("s4acc.sec.unlinkTitle", { provider: name })}
      message={t("s4acc.sec.unlinkLead", { provider: name })}
      confirmLabel={busy ? t("Please wait...") : t("s4acc.sec.unlink")}
      cancelLabel={t("Cancel")}
      danger
      className="s4s-vars"
      busy={busy}
      error={error}
      confirmDisabled={!step.ready}
      onCancel={close}
      onConfirm={async () => {
        setBusy(true);
        setError("");
        try {
          await unlinkProvider(provider, step.body);
          hapticSuccess();
          step.reset();
          onDone?.();
          onClose();
        } catch (err) {
          hapticError();
          setError(errText(err, t("Could not save. Try again.")));
        } finally {
          setBusy(false);
        }
      }}
    >
      <StepUpInputs step={step} t={t} onError={setError} />
    </GlassConfirm>
  );
}

function SecretConfirm({ title, message, confirmLabel, busyLabel, hasPassword, username, t, onCancel, onSubmit, testId }) {
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const byName = hasPassword === false;
  return (
    <GlassConfirm
      title={title}
      message={message}
      confirmLabel={busy ? busyLabel : confirmLabel}
      cancelLabel={t("Cancel")}
      danger
      busy={busy}
      error={error}
      confirmDisabled={!secret.trim()}
      onCancel={() => { if (!busy) onCancel(); }}
      onConfirm={async () => {
        setBusy(true);
        setError("");
        try {
          await onSubmit(byName ? { confirmUsername: secret.trim().replace(/^@/, "") } : { password: secret });
        } catch (err) {
          hapticError();
          setError(errText(err, t("Could not save. Try again.")));
          setBusy(false);
        }
      }}
    >
      <label htmlFor={`${testId}-secret`}>
        {byName ? t("authx.del.usernameLabel", { username: username || "" }) : t("authx.del.passwordLabel")}
        <input
          id={`${testId}-secret`}
          type={byName ? "text" : "password"}
          autoComplete={byName ? "off" : "current-password"}
          autoCapitalize="none"
          spellCheck={false}
          placeholder={byName && username ? `@${username}` : undefined}
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          disabled={busy}
          autoFocus
          data-testid={`${testId}-secret`}
        />
      </label>
    </GlassConfirm>
  );
}

export function FreezeDialog({ open, onClose, onFrozen, sec, me, t }) {
  return (
    <AnimatePresence>
      {open ? (
        <SecretConfirm
          key="freeze"
          testId="s4a-freeze"
          title={t("s4acc.acc.freezeTitle")}
          message={t("s4acc.acc.freezeConfirm")}
          confirmLabel={t("s4acc.acc.freezeAction")}
          busyLabel={t("Please wait...")}
          hasPassword={sec.hasPassword}
          username={me?.username}
          t={t}
          onCancel={onClose}
          onSubmit={async (body) => {
            await freezeAccount(body);
            onFrozen?.();
          }}
        />
      ) : null}
    </AnimatePresence>
  );
}

export function DeleteDialog({ open, onClose, onDeleted, sec, me, t }) {
  return (
    <AnimatePresence>
      {open ? (
        <SecretConfirm
          key="delete"
          testId="s4-delete"
          title={t("Delete account")}
          message={t("Deleting your account signs you out everywhere right away. After 14 days your profile, email, friends and private data are permanently deleted. Messages you sent in shared chats stay as “Deleted user”. Signing in again within 14 days cancels the deletion.")}
          confirmLabel={t("Permanently delete my account")}
          busyLabel={t("Deleting…")}
          hasPassword={sec.hasPassword}
          username={me?.username}
          t={t}
          onCancel={onClose}
          onSubmit={async (body) => {
            await deleteAccount(body);
            onDeleted?.();
          }}
        />
      ) : null}
    </AnimatePresence>
  );
}

const STATUS_KEYS = ["online", "idle", "dnd", "invisible"];
export function statusLabel(t, key) {
  return t(key === "dnd" ? "Do Not Disturb" : STATUS_META[key]?.label || "Online");
}

export function StatusDot({ status, size = 9 }) {
  return <span className={`s4s-dot s4s-dot-${STATUS_KEYS.includes(status) ? status : "online"}`} style={{ width: size, height: size }} aria-hidden="true" />;
}

const STATUS_ICON = Object.fromEntries(
  STATUS_KEYS.map((key) => [key, function StatusIcon() { return <StatusDot status={key} size={10} />; }])
);

export function StatusMenu({ status, onChange, t }) {
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button ref={ref} type="button" className="s4s-btn s4s-btn-sec s4s-btn-sm" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} data-testid="s4a-status-change">
        {t("s4acc.acc.change")}
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      <GlassActionMenu
        open={open}
        anchorRef={ref}
        onClose={() => setOpen(false)}
        ariaLabel={t("s4acc.acc.status")}
        testId="s4a-status-menu"
        zIndex={100080}
        sections={[
          STATUS_KEYS.map((key) => ({
            id: key,
            label: statusLabel(t, key),
            icon: STATUS_ICON[key],
            onSelect: () => {
              setOpen(false);
              if (key !== status) onChange?.(key);
            },
          })),
        ]}
      />
    </>
  );
}

/**
 * Google / Apple row with Bağla / Kaldır. Linking needs the provider's own sign-in sheet:
 * Google Identity Services runs on web and Android (not in the desktop app or on iPhone), Sign in
 * with Apple only in the iPhone app; elsewhere the row says where to link it.
 */
export function ProviderRow({ provider, overview, sec, me, t, onChanged, linkable, Row: RowC }) {
  const [dialog, setDialog] = useState(null);
  const linked = Boolean(overview?.providers?.[provider]?.linked);
  const name = PROVIDER_NAME[provider];
  const logo = provider === "google" ? <GoogleMark /> : <AppleLogo />;
  const sub = linked ? t("s4acc.prov.linked") : linkable ? t("s4acc.prov.notLinked") : t(provider === "google" ? "s4acc.prov.googleWhere" : "s4acc.prov.appleWhere");
  return (
    <>
      <RowC
        iconNode={<span className={`s4s-acc s4s-acc-${provider}`} aria-hidden="true">{logo}</span>}
        title={name}
        sub={sub}
        testId={`s4-provider-${provider}`}
      >
        {linked ? (
          <Btn kind="ghost" onClick={() => setDialog("unlink")} data-testid={`s4-unlink-${provider}`}>{t("s4acc.sec.unlink")}</Btn>
        ) : linkable ? (
          <Btn kind="sec" onClick={() => setDialog("link")} data-testid={`s4-link-${provider}`}>{t("s4acc.prov.link")}</Btn>
        ) : null}
      </RowC>
      <LinkDialog provider={provider} open={dialog === "link"} onClose={() => setDialog(null)} onDone={onChanged} sec={sec} me={me} t={t} />
      <AnimatePresence>
        {dialog === "unlink" ? (
          <UnlinkDialog key="unlink" provider={provider} open onClose={() => setDialog(null)} onDone={onChanged} sec={sec} me={me} t={t} />
        ) : null}
      </AnimatePresence>
    </>
  );
}
