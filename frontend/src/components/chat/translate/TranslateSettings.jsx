/**
 * Ayarlar › Dil › "Mesaj çevirisi" (draft A): show the Translate button (on), translate
 * other languages automatically (off by default), languages never to translate, and the
 * privacy note. Stored on this device (lib/messageTranslate.js prefs).
 */
import { useState } from "react";
import { useLocale } from "../../../context/LocaleContext";
import { displayName } from "../../../i18n/format.js";
import { baseLang } from "../../../lib/langDetect.js";
import { writePrefs } from "../../../lib/messageTranslate.js";
import { Plus, Shield, X } from "../../ui/Icon.jsx";
import { useTranslateAvailable, useTranslatePrefs } from "./MessageTranslate.jsx";
import "../../../styles/message-translate.css";

/** Languages the on-device detector can name (the button is decided on these). */
const DETECTABLE = ["en", "tr", "de", "es", "fr", "pt", "ru"];

function Switch({ value, onChange, label, testId }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      aria-label={label}
      data-testid={testId}
      className={`us-toggle ${value ? "active" : ""}`}
      onClick={() => onChange(!value)}
    >
      <span className="us-toggle-knob" />
    </button>
  );
}

export default function TranslateSettings() {
  const { t, locale } = useLocale();
  const prefs = useTranslatePrefs();
  const available = useTranslateAvailable();
  const [adding, setAdding] = useState(false);
  const reader = baseLang(locale);
  const name = (code) => displayName(code, locale, "language");
  const choices = DETECTABLE.filter((c) => c !== reader && !prefs.skip.includes(c));

  return (
    <section className="us-section mtr-settings" data-testid="mtr-settings">
      <h4 className="us-section-label">{t("mtr.settingsTitle")}</h4>
      <p className="us-row-desc" style={{ margin: "0 0 10px" }}>{t("mtr.settingsLead")}</p>
      {!available ? <p className="mtr-set-off" role="status">{t("mtr.unavailable")}</p> : null}
      <div className="us-card stack">
        <div className="us-row">
          <div className="us-row-text">
            <div className="us-row-copy">
              <span className="us-row-title">{t("mtr.button")}</span>
              <span className="us-row-desc">{t("mtr.buttonHint")}</span>
            </div>
          </div>
          <div className="us-row-control">
            <Switch value={prefs.showButton} label={t("mtr.button")} testId="mtr-pref-button" onChange={(v) => writePrefs({ showButton: v })} />
          </div>
        </div>
        <div className="us-row">
          <div className="us-row-text">
            <div className="us-row-copy">
              <span className="us-row-title">{t("mtr.auto")}</span>
              <span className="us-row-desc">{t("mtr.autoHint")}</span>
            </div>
          </div>
          <div className="us-row-control">
            <Switch value={prefs.auto} label={t("mtr.auto")} testId="mtr-pref-auto" onChange={(v) => writePrefs({ auto: v })} />
          </div>
        </div>
        <div className="us-row mtr-skip-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}>
          <div className="us-row-copy">
            <span className="us-row-title">{t("mtr.skip")}</span>
            <span className="us-row-desc">{t("mtr.skipHint")}</span>
          </div>
          <div className="mtr-chips">
            {prefs.skip.length === 0 ? <span className="mtr-chip-empty">{t("mtr.noSkip")}</span> : null}
            {prefs.skip.map((code) => (
              <button
                key={code}
                type="button"
                className="mtr-chip"
                aria-label={t("mtr.removeLang", { lang: name(code) })}
                onClick={() => writePrefs({ skip: prefs.skip.filter((c) => c !== code) })}
              >
                {name(code)}
                <X size={12} aria-hidden="true" />
              </button>
            ))}
            {choices.length ? (
              <button type="button" className="mtr-chip is-add" aria-expanded={adding} data-testid="mtr-add-lang" onClick={() => setAdding((v) => !v)}>
                <Plus size={12} aria-hidden="true" />
                {t("mtr.addLang")}
              </button>
            ) : null}
          </div>
          {adding && choices.length ? (
            <div className="mtr-lang-pick" role="group" aria-label={t("mtr.addLang")}>
              {choices.map((code) => (
                <button
                  key={code}
                  type="button"
                  className="mtr-chip"
                  onClick={() => {
                    writePrefs({ skip: [...prefs.skip, code] });
                    setAdding(false);
                  }}
                >
                  {name(code)}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      <p className="mtr-privacy" style={{ marginTop: 12 }}>
        <Shield size={14} aria-hidden="true" />
        <span>{t("mtr.privacy")}</span>
      </p>
    </section>
  );
}
