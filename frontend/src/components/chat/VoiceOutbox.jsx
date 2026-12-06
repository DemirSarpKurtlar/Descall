/**
 * Voice notes on their way (draft A, Dec 2026): drawn at the bottom of their
 * own chat, under the last message, while lib/voiceOutbox.js uploads them.
 *   uploading: progress ring with X (stops the upload, the note stays), "%64"
 *   failed:    Gönderilemedi · Tekrar dene · Sil, "Kayıt bu cihazda saklandı"
 * When the server has the message the bubble is replaced by the real one.
 */
import { memo } from "react";
import { X, AlertCircle, RefreshCw, Trash2, HardDrive, Upload } from "../ui/Icon.jsx";
import { useLocale } from "../../context/LocaleContext";
import { formatNumber } from "../../i18n/format";
import { formatClock } from "../../lib/voiceRecorderModel";
import { useVoiceOutbox, retryVoiceNote, cancelVoiceNote, deleteVoiceNote } from "../../lib/voiceOutbox";

function Ring({ progress }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  const p = Math.max(0.03, Math.min(1, progress || 0));
  return (
    <svg viewBox="0 0 36 36" aria-hidden="true">
      <circle cx="18" cy="18" r={r} className="vob-ring-track" />
      <circle cx="18" cy="18" r={r} className="vob-ring-fill" strokeDasharray={c} strokeDashoffset={c * (1 - p)} />
    </svg>
  );
}

function errorText(item, t) {
  if (item.status === "cancelled") return t("vrec.out.cancelled");
  if (item.error === "INTERRUPTED") return t("vrec.out.interrupted");
  if (item.error === "TOO_LARGE") return t("msg5.upload.tooLarge", { max: 100 });
  if (item.offline) return t("vrec.out.failedOffline");
  return t("vrec.out.failed");
}

const OutboxRow = memo(function OutboxRow({ item }) {
  const { t, locale } = useLocale();
  const up = item.status === "uploading" || item.status === "queued";
  const peaks = item.peaks?.length ? item.peaks : Array(32).fill(0.3);
  const pct = formatNumber(Math.max(0, Math.min(1, item.progress || 0)), locale, { style: "percent", maximumFractionDigits: 0 });
  return (
    <div className={`vob-row${up ? " is-up" : " is-fail"}`} data-testid="vob-row" data-status={item.status}>
      <div className="vob-bubble">
        {up ? (
          <span className="vob-ring">
            <Ring progress={item.upload ? 1 : item.progress} />
            <button
              type="button"
              className="vob-cancel"
              onClick={() => cancelVoiceNote(item.id)}
              aria-label={t("vrec.out.cancel")}
              title={t("vrec.out.cancel")}
              data-testid="vob-cancel"
            >
              <X size={14} />
            </button>
          </span>
        ) : (
          <span className="vob-alert" aria-hidden="true"><AlertCircle size={18} /></span>
        )}
        <span className="vob-wave" aria-hidden="true">
          {peaks.map((v, i) => <i key={i} style={{ height: `${Math.round(18 + v * 82)}%` }} />)}
        </span>
        <span className="vob-side">
          <span className="vob-dur tnum">{formatClock(item.ms)}</span>
          {up ? <span className="vob-pct tnum">{pct}</span> : null}
        </span>
      </div>
      {up ? (
        <div className="vob-note" role="status">
          <Upload size={12} aria-hidden="true" />
          <span>{t("vrec.out.sending")}</span>
        </div>
      ) : (
        <>
          <div className="vob-failrow" role="alert">
            <span>{errorText(item, t)}</span>
            <button type="button" className="vob-retry" onClick={() => retryVoiceNote(item.id)} data-testid="vob-retry">
              <RefreshCw size={13} />
              {t("vrec.out.retry")}
            </button>
            <button type="button" className="vob-del" onClick={() => deleteVoiceNote(item.id)} aria-label={t("vrec.delete")} data-testid="vob-delete">
              <Trash2 size={13} />
              <span className="vob-del-label">{t("vrec.delete")}</span>
            </button>
          </div>
          <div className="vob-note">
            <HardDrive size={12} aria-hidden="true" />
            <span>{item.status === "cancelled" ? t("vrec.out.saved") : t("vrec.out.savedRetry")}</span>
          </div>
        </>
      )}
    </div>
  );
});

function VoiceOutbox({ convKey }) {
  const list = useVoiceOutbox(convKey);
  if (!list.length) return null;
  return (
    <div className="vob-list" data-testid="voice-outbox">
      {list.map((item) => <OutboxRow key={item.id} item={item} />)}
    </div>
  );
}

export default memo(VoiceOutbox);
