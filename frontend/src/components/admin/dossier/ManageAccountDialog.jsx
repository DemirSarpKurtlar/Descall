/**
 * Hesabı yönet (Dec 2026, owner request): the owner account fixes the sign-in details of a
 * member who cannot get in (forgot the password or the username, no e-mail). Only shown to
 * the owner (dossierModel actionAllowed), never on an admin; the server checks the same
 * (routes/adminAccountManage.js: requireSuperAdmin, admin targets refused, step-up, audit).
 *
 *   - username, display name and e-mail: saved directly, no cooldown, no e-mail code;
 *   - a temporary password: made by the server, shown here ONCE, 24 hours; the person picks a
 *     new password at the next sign-in. Open sessions are not signed out.
 */
import { useCallback, useEffect, useState } from "react";
import { adminFetch } from "../../../api/adminHttp";
import { useLocale } from "../../../context/LocaleContext";
import { copyText } from "../../../lib/copyText.js";
import GlassCheckbox from "../../ui/GlassCheckbox";
import { AlertTriangle, Check, Copy, KeyRound, UserGear } from "../../ui/Icon.jsx";
import DossierDialog, { DialogActions, DialogError, Field } from "./DossierDialog.jsx";
import { shortWhen } from "./dossierFormat.js";

const enc = encodeURIComponent;
const ERR_KEYS = Object.freeze({
  username_reserved: "dossier.ma_err_reserved",
  display_name_reserved: "dossier.ma_err_reserved",
  username_taken: "dossier.ma_err_usernameTaken",
  email_taken: "dossier.ma_err_emailTaken",
  ADMIN_PROTECTED: "dossier.ma_err_protected",
});

function handleOf(user) {
  return user?.username ? `@${user.username}` : user?.displayName || "";
}

export default function ManageAccountDialog({ open, user, onClose, onDone }) {
  const { t, locale } = useLocale();
  const [account, setAccount] = useState(null);
  const [loadErr, setLoadErr] = useState("");
  const [form, setForm] = useState({ username: "", displayName: "", email: "", emailVerified: true });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [temp, setTemp] = useState(null); // { password, expiresAt } shown once
  const [tempAsk, setTempAsk] = useState(false);
  const [copied, setCopied] = useState(false);

  const errText = useCallback(
    (e) => {
      const key = ERR_KEYS[e?.code];
      return key ? t(key) : e?.message || t("dossier.err_generic");
    },
    [t]
  );

  const fill = (a) => {
    setAccount(a);
    setForm({ username: a.username || "", displayName: a.displayName || "", email: a.email || "", emailVerified: a.email ? Boolean(a.emailVerified) : true });
  };

  useEffect(() => {
    if (!open || !user?.id) return undefined;
    let gone = false;
    setAccount(null);
    setLoadErr("");
    setErr("");
    setTemp(null);
    setTempAsk(false);
    setCopied(false);
    adminFetch(`/people/${enc(user.id)}/account`)
      .then((r) => {
        if (!gone) fill(r.account);
      })
      .catch((e) => {
        if (!gone) setLoadErr(ERR_KEYS[e?.code] ? t(ERR_KEYS[e.code]) : t("dossier.ma_loadError"));
      });
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, user?.id]);

  const changes = {};
  if (account) {
    if (form.username.trim() !== account.username) changes.username = form.username.trim();
    if (form.displayName.trim() !== (account.displayName || "")) changes.displayName = form.displayName.trim();
    const email = form.email.trim().toLowerCase();
    if (email && (email !== (account.email || "") || form.emailVerified !== Boolean(account.emailVerified))) {
      changes.email = email;
      changes.emailVerified = form.emailVerified;
    }
  }
  const dirty = Object.keys(changes).length > 0;

  const save = async () => {
    if (!dirty || busy) return;
    setBusy(true);
    setErr("");
    try {
      const r = await adminFetch(`/people/${enc(user.id)}/account`, { method: "PATCH", body: JSON.stringify(changes) });
      fill(r.account);
      onDone?.(t("dossier.ma_saved", { user: r.account?.username ? `@${r.account.username}` : handleOf(user) }), { keepOpen: true });
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const makeTemp = async () => {
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      const r = await adminFetch(`/people/${enc(user.id)}/account/temp-password`, { method: "POST", body: "{}" });
      setTemp({ password: r.password, expiresAt: r.expiresAt });
      setTempAsk(false);
      setAccount((a) => (a ? { ...a, hasPassword: true, tempPassword: { ...a.tempPassword, active: true, expired: false, expiresAt: r.expiresAt } } : a));
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!temp?.password) return;
    const ok = await copyText(temp.password).catch(() => false);
    setCopied(Boolean(ok));
  };

  // Leaving with a password on screen: say once more that it will not be shown again.
  const close = () => {
    if (busy) return;
    if (temp) onDone?.(t("dossier.ma_tempDone", { user: handleOf(user) }));
    onClose?.();
  };

  const tp = account?.tempPassword || {};
  return (
    <DossierDialog open={open} onClose={close} busy={busy} icon={UserGear} tone="amber" title={t("dossier.ma_title", { user: handleOf(user) })} subtitle={t("dossier.ma_sub")} width={520} testId="dsr-manageAccount">
      {!account && !loadErr ? <p className="dsr-hint">{t("dossier.ma_loading")}</p> : null}
      <DialogError text={loadErr} />
      {account ? (
        <>
          <Field label={t("dossier.ma_username")} id="dsr-ma-user">
            <input id="dsr-ma-user" className="dsr-input" value={form.username} maxLength={24} autoCapitalize="none" spellCheck={false} autoComplete="off" onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))} data-testid="dsr-ma-username" />
          </Field>
          <Field label={t("dossier.ma_displayName")} id="dsr-ma-name">
            <input id="dsr-ma-name" className="dsr-input" value={form.displayName} maxLength={32} autoComplete="off" onChange={(e) => setForm((f) => ({ ...f, displayName: e.target.value }))} />
          </Field>
          <Field label={t("dossier.ma_email")} id="dsr-ma-email" hint={account.email ? null : t("dossier.ma_noEmail")}>
            <input id="dsr-ma-email" className="dsr-input" type="email" inputMode="email" value={form.email} maxLength={254} autoCapitalize="none" spellCheck={false} autoComplete="off" onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
          </Field>
          {form.email.trim() ? (
            <>
              <label className="dsr-check">
                <GlassCheckbox checked={form.emailVerified} onChange={(e) => setForm((f) => ({ ...f, emailVerified: e.target.checked }))} />
                <span>{t("dossier.ma_emailVerified")}</span>
              </label>
              <p className="dsr-hint">{t("dossier.ma_emailVerifiedHint")}</p>
            </>
          ) : null}
          <DialogError text={err} />
          <DialogActions onCancel={close} cancelLabel={t("dossier.close")} busy={busy} disabled={!dirty} onSubmit={save} submitLabel={busy ? t("dossier.working") : t("dossier.ma_save")} icon={Check} />

          <Field label={t("dossier.ma_tempTitle")}>
            <p className="dsr-hint">{t("dossier.ma_tempSub")}</p>
          </Field>
          {temp ? (
            <div className="dsr-warn is-ok" role="status" data-testid="dsr-ma-temp">
              <KeyRound size={16} aria-hidden="true" />
              <span>
                <b className="dsr-ma-pw" translate="no">{temp.password}</b>
                <br />
                {t("dossier.ma_tempShown")}
              </span>
              <button type="button" className="dsr-btn" onClick={copy}>
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? t("dossier.ma_copied") : t("dossier.ma_copy")}
              </button>
            </div>
          ) : !tp.ready ? (
            <p className="dsr-warn">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>{t("dossier.ma_tempNotReady")}</span>
            </p>
          ) : (
            <>
              {tp.active && tp.expiresAt ? <p className="dsr-hint">{t("dossier.ma_tempActive", { when: shortWhen(tp.expiresAt, locale) })}</p> : null}
              {tp.expired ? <p className="dsr-hint">{t("dossier.ma_tempExpired")}</p> : null}
              {tempAsk ? (
                <div className="dsr-warn is-bad" role="alert">
                  <AlertTriangle size={16} aria-hidden="true" />
                  <span>{account.hasPassword ? t("dossier.ma_tempWarn") : t("dossier.ma_tempWarnNoPw")}</span>
                  <button type="button" className="dsr-btn" onClick={makeTemp} disabled={busy} data-testid="dsr-ma-temp-confirm">
                    {busy ? t("dossier.working") : t("dossier.ma_tempConfirm")}
                  </button>
                </div>
              ) : (
                <button type="button" className="dsr-btn" onClick={() => setTempAsk(true)} disabled={busy} data-testid="dsr-ma-temp-create">
                  <KeyRound size={14} />
                  {tp.active ? t("dossier.ma_tempRecreate") : t("dossier.ma_tempCreate")}
                </button>
              )}
            </>
          )}
        </>
      ) : null}
    </DossierDialog>
  );
}
