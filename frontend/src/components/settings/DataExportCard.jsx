/**
 * Ayarlar › Gizlilik › Verilerin (3.6.0, KVKK md. 11): download a copy of
 * everything Descall keeps about the account as one JSON file. The server asks
 * for the password again, the authenticator code when there is no password, and
 * otherwise a code sent to the verified e-mail (POST /api/auth/email/reauth,
 * security audit 29 Nov 2026). At most 3 exports a day.
 * Server: backend/routes/dataExport.js.
 */
import { useEffect, useState } from "react";
import { authedRequest } from "../../api/authedHttp";
import { getTwoFactorStatus, requestEmailReauth } from "../../api/security";
import { saveJsonFile } from "../../lib/saveFile";
import { useLocale } from "../../context/LocaleContext";
import { Download, FileText, Mail } from "../ui/Icon.jsx";
import "../../styles/data-export.css";

/** What the server will ask for: "password" | "code" (authenticator) | "email" | "none" (no way to confirm). */
export function exportNeeds(status) {
  if (!status) return "password";
  if (status.hasPassword) return "password";
  if (status.totpEnabled) return "code";
  if (status.emailAvailable) return "email";
  return "none";
}

export default function DataExportCard({ username, startOpen = false }) {
  const { t } = useLocale();
  const [open, setOpen] = useState(startOpen);
  const [needs, setNeeds] = useState(null); // "password" | "code" | "email" | "none"
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [sent, setSent] = useState(null); // e-mail code: { hint } once sent
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!open || needs) return;
    getTwoFactorStatus()
      .then((s) => setNeeds(exportNeeds(s)))
      .catch(() => setNeeds("password"));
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

  return (
    <div className="us-card stack dex-card">
      <div className="us-row">
        <div className="us-row-text">
          <span className="us-row-icon" aria-hidden>
            <FileText size={16} />
          </span>
          <div className="us-row-copy">
            <span className="us-row-title">{t("dex.title")}</span>
            <span className="us-row-desc">{t("dex.desc")}</span>
          </div>
        </div>
        {!open ? (
          <button type="button" className="us-btn" onClick={() => setOpen(true)}>
            <Download size={15} /> {t("dex.start")}
          </button>
        ) : null}
      </div>
      {open ? (
        <div className="dex-confirm">
          {needs === "email" ? (
            <div className="dex-email">
              <p className="us-row-desc">{sent ? t("dex.codeSent", { email: sent.hint }) : t("dex.emailLead")}</p>
              <button type="button" className="us-btn ghost dex-send" disabled={sending || busy} onClick={sendCode}>
                <Mail size={15} /> {sending ? t("dex.sending") : sent ? t("dex.resend") : t("dex.sendCode")}
              </button>
            </div>
          ) : null}
          {typed ? (
            <label className="dex-field">
              <span>{needs === "password" ? t("dex.password") : needs === "email" ? t("dex.emailCode") : t("dex.code")}</span>
              <input
                type={needs === "password" ? "password" : "text"}
                inputMode={needs === "password" ? undefined : "numeric"}
                autoComplete={needs === "password" ? "current-password" : "one-time-code"}
                maxLength={needs === "password" ? undefined : 6}
                value={secret}
                autoFocus={needs === "email"}
                onChange={(e) => setSecret(needs === "password" ? e.target.value : e.target.value.replace(/\D/g, "").slice(0, 6))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && canRun && !busy) run();
                }}
              />
            </label>
          ) : needs === "none" ? (
            <p className="us-row-desc">{t("dex.noFactor")}</p>
          ) : needs === "email" ? null : (
            <p className="us-row-desc">{t("Loading...")}</p>
          )}
          <p className="us-row-desc">{t("dex.contents")}</p>
          <div className="dex-actions">
            <button type="button" className="us-btn ghost" disabled={busy} onClick={close}>
              {t("Cancel")}
            </button>
            <button type="button" className="us-btn primary" disabled={busy || !canRun} onClick={run}>
              <Download size={15} /> {busy ? t("dex.preparing") : t("dex.download")}
            </button>
          </div>
        </div>
      ) : null}
      {msg ? (
        <p className={msg.ok ? "dex-ok" : "dex-err"} role={msg.ok ? "status" : "alert"}>
          {msg.text}
        </p>
      ) : null}
    </div>
  );
}
