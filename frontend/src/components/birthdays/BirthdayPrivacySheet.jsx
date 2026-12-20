/**
 * "Doğum gününü kimler görsün?" (draft B screen 2, iPhone): asked once when the feature first
 * opens. Arkadaşlar / Kimse + "Doğum yılını göster" (off), Kaydet. Phone = bottom sheet, desktop =
 * the same content as a centred card. Closing without saving answers "Kimse" (the default), so
 * the question is not asked again on another device.
 */
import { useRef, useState } from "react";
import { useLocale } from "../../context/LocaleContext";
import OverlayPortal from "../ui/OverlayPortal.jsx";
import { Cake } from "../ui/Icon.jsx";
import useModalFocus from "../../hooks/useModalFocus.js";
import { formatDate } from "../../i18n/format.js";
import { dayMonthLabel } from "../../lib/birthdays/model.js";
import { saveBirthdayPrivacy } from "../../lib/birthdays/store.js";
import { showToast } from "../../lib/toastBus.js";
import { Confetti } from "./BirthdayArt.jsx";
import "../../styles/birthday.css";

export default function BirthdayPrivacySheet({ date, phone = false, onClose }) {
  const { t, locale } = useLocale();
  const ref = useRef(null);
  const [visibility, setVisibility] = useState("friends");
  const [showYear, setShowYear] = useState(false);
  const [busy, setBusy] = useState(false);
  useModalFocus(true, ref, { allowTextFocus: false });
  const label = dayMonthLabel(date, locale, formatDate);

  const submit = async (patch) => {
    if (busy) return;
    setBusy(true);
    try {
      await saveBirthdayPrivacy(patch);
      onClose();
    } catch {
      showToast(t("bday.err.generic"), "error");
      setBusy(false);
    }
  };
  const dismiss = () => submit({ visibility: "none" });

  const opt = (value, title, sub) => (
    <button type="button" role="radio" aria-checked={visibility === value} className={`bday-opt${visibility === value ? " is-on" : ""}`} onClick={() => setVisibility(value)} data-testid={`bday-ask-${value}`}>
      <span className={`bday-radio${visibility === value ? " is-on" : ""}`} aria-hidden="true" />
      <span className="bday-t">
        <b>{title}</b>
        <small>{sub}</small>
      </span>
    </button>
  );

  return (
    <OverlayPortal>
      <div className={`bday-scrim${phone ? " is-phone" : ""}`} onMouseDown={(e) => e.target === e.currentTarget && dismiss()}>
        <div
          className={`bday-sheet bday-ask${phone ? " is-phone" : " is-desk"}`}
          role="dialog"
          aria-modal="true"
          aria-labelledby="bday-ask-title"
          ref={ref}
          tabIndex={-1}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              dismiss();
            }
          }}
          data-testid="bday-ask"
        >
          {phone ? <div className="bday-grab" aria-hidden="true" /> : null}
          <div className="bday-ask-hero">
            <Confetti width={360} height={84} count={26} seed={31} className="bday-cf bday-cf-ask" />
            <span className="bday-tile is-gold is-xl" aria-hidden="true">
              <Cake size={34} />
            </span>
          </div>
          <h2 id="bday-ask-title">{t("bday.ask.title")}</h2>
          <p className="bday-ask-sub">{t("bday.ask.sub", { date: label })}</p>
          <div role="radiogroup" aria-labelledby="bday-ask-title">
            {opt("friends", t("bday.ask.friends"), t("bday.ask.friendsSub"))}
            {opt("none", t("bday.ask.none"), t("bday.ask.noneSub"))}
          </div>
          <div className="bday-lrow">
            <span className="bday-t">
              <b>{t("bday.ask.year")}</b>
              <small>{t("bday.ask.yearSub")}</small>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={showYear}
              aria-label={t("bday.ask.year")}
              className={`bday-tog${showYear ? " is-on" : ""}`}
              disabled={visibility !== "friends"}
              onClick={() => setShowYear((v) => !v)}
              data-testid="bday-ask-year"
            />
          </div>
          <button type="button" className="bday-btn is-brand is-lg is-block" onClick={() => submit({ visibility, showYear: visibility === "friends" && showYear })} disabled={busy} aria-busy={busy || undefined} data-testid="bday-ask-save">
            {t("bday.ask.save")}
          </button>
          <p className="bday-ask-later">{t("bday.ask.later")}</p>
        </div>
      </div>
    </OverlayPortal>
  );
}
