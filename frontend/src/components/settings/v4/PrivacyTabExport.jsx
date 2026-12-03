/**
 * Ayarlar › Gizlilik › Verilerin, "Verilerimi indir" (KVKK md. 11), draft B open-state flow:
 * the row opens a panel in the card that asks for the password again (the authenticator
 * code when there is no password, otherwise a code sent to the verified e-mail), then
 * downloads one JSON file. At most 3 exports a day (server: backend/routes/dataExport.js).
 */
import { useEffect, useRef, useState } from "react";
import { authedRequest } from "../../../api/authedHttp";
import { getTwoFactorStatus, requestEmailReauth } from "../../../api/security";
import { saveJsonFile } from "../../../lib/saveFile";
import { exportNeeds } from "../DataExportCard.jsx";
import { useLocale } from "../../../context/LocaleContext";
import { Download, FileText, KeyRound, Mail } from "../../ui/Icon.jsx";
import { S4gRow } from "./PrivacyTabParts";

export default function PrivacyTabExport({ username }) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const [needs, setNeeds] = useState(null); // "password" | "code" | "email" | "none"
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [sent, setSent] = useState(null); // e-mail code: { hint } once sent
  const [sending, setSending] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open || needs) return;
    getTwoFactorStatus()
      .then((s) => setNeeds(exportNeeds(s)))
      .catch(() => setNeeds("password"));
  }, [open, needs]);

  useEffect(() => {
    if (open && (needs === "password" || needs === "code")) inputRef.current?.focus({ preventScroll: true });
  }, [open, needs]);

  const close = () => {
    setOpen(false);
    setSecret("");
    setSent(null);
  };

  const sendCode = async () => {
    setSending(true);
    setMsg(null);
    try {
      const res = await requestEmailReauth();
      setSent({ hint: res?.emailHint || "" });
      setSecret("");
    } catch (e) {
      setMsg({ ok: false, text: e?.message || t("dex.failed") });
    } finally {
      setSending(false);
    }
  };

  const run = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const body =
        needs === "password" ? { password: secret } : needs === "code" ? { code: secret } : needs === "email" ? { emailCode: secret.trim() } : {};
      const data = await authedRequest("/api/me/data-export", { method: "POST", body });
      const day = new Date().toISOString().slice(0, 10);
      const name = `descall-verilerim-${String(username || data?.account?.username || "hesap").replace(/[^A-Za-z0-9_.-]/g, "_")}-${day}.json`;
      const how = await saveJsonFile(name, data);
      if (how !== "cancelled") {
        setMsg({ ok: true, text: t("dex.done") });
        close();
      }
    } catch (e) {
      const code = e?.code;
      // The status said otherwise (an old answer): follow what the server asks for now.
      if (code === "reauth_required") setNeeds("email");
      else if (code === "reauth_unavailable") setNeeds("none");
      if (code === "bad_code" || code === "code_locked") setSecret("");
      setMsg({ ok: false, text: e?.message || t("dex.failed") });
    } finally {
      setBusy(false);
    }
  };

  const typed = needs === "password" || needs === "code" || (needs === "email" && sent);
  const canRun = Boolean(needs) && needs !== "none" && (!typed || Boolean(secret.trim())) && (needs !== "email" || Boolean(sent));
  const fieldLabel = needs === "password" ? t("dex.password") : needs === "email" ? t("dex.emailCode") : t("dex.code");

  return (
    <div className="s4g-card s4g-blk" data-testid="s4g-export">
      <S4gRow icon={FileText} title={t("dex.title")} desc={t("dex.desc")}>
        {!open ? (
          <button type="button" className="s4g-btn is-sec" onClick={() => { setMsg(null); setOpen(true); }} data-testid="s4g-export-open">
            <Download size={15} aria-hidden="true" />
            {t("dex.start")}
          </button>
        ) : null}
      </S4gRow>
      {open ? (
        <div className="s4g-dex" data-testid="s4g-export-panel">
          {needs === "email" ? (
            <div className="s4g-dex-email">
              <p className="s4g-hint">{sent ? t("dex.codeSent", { email: sent.hint }) : t("dex.emailLead")}</p>
              <button type="button" className="s4g-btn is-ghost" disabled={sending || busy} onClick={sendCode}>
                <Mail size={15} aria-hidden="true" />
                {sending ? t("dex.sending") : sent ? t("dex.resend") : t("dex.sendCode")}
              </button>
            </div>
          ) : null}
          {typed ? (
            <label className="s4g-field">
              <span className="s4g-lab">{fieldLabel}</span>
              <span className="s4g-inp">
                <KeyRound size={16} aria-hidden="true" />
                <input
                  ref={inputRef}
                  type={needs === "password" ? "password" : "text"}
                  inputMode={needs === "password" ? undefined : "numeric"}
                  autoComplete={needs === "password" ? "current-password" : "one-time-code"}
                  maxLength={needs === "password" ? undefined : 6}
                  value={secret}
                  autoFocus={needs === "email"}
                  data-testid="s4g-export-secret"
                  onChange={(e) => setSecret(needs === "password" ? e.target.value : e.target.value.replace(/\D/g, "").slice(0, 6))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && canRun && !busy) run();
                  }}
                />
              </span>
            </label>
          ) : needs === "none" ? (
            <p className="s4g-hint">{t("dex.noFactor")}</p>
          ) : needs === "email" ? null : (
            <p className="s4g-hint">{t("Loading...")}</p>
          )}
          <p className="s4g-hint">{t("dex.contents")}</p>
          <div className="s4g-dex-acts">
            <button type="button" className="s4g-btn is-sec" disabled={busy} onClick={close}>
              {t("Cancel")}
            </button>
            <button type="button" className="s4g-btn is-pri" disabled={busy || !canRun} onClick={run} data-testid="s4g-export-run">
              <Download size={15} aria-hidden="true" />
              {busy ? t("dex.preparing") : t("dex.download")}
            </button>
          </div>
        </div>
      ) : null}
      {msg ? (
        <p className={`s4g-msg ${msg.ok ? "is-ok" : "is-err"}`} role={msg.ok ? "status" : "alert"}>
          {msg.text}
        </p>
      ) : null}
    </div>
  );
}
