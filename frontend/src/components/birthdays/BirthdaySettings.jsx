/**
 * Ayarlar › Gizlilik › Doğum günü: who sees the birthday (Arkadaşlar / Kimse) and whether the year
 * shows. Renders nothing before the migration (ready:false). Same choice as the first-open sheet.
 */
import { useEffect, useState } from "react";
import { useLocale } from "../../context/LocaleContext";
import { getBirthdaySettings } from "../../api/birthdays.js";
import { formatDate } from "../../i18n/format.js";
import { dayMonthLabel } from "../../lib/birthdays/model.js";
import { saveBirthdayPrivacy } from "../../lib/birthdays/store.js";
import { showToast } from "../../lib/toastBus.js";
import { S4gSectionLabel, S4gSeg, S4gSwitch } from "../settings/v4/PrivacyTabParts.jsx";
import "../../styles/birthday.css";

export default function BirthdaySettingsCard() {
  const { t, locale } = useLocale();
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    getBirthdaySettings().then((d) => live && setState(d)).catch(() => live && setState({ ready: false }));
    return () => {
      live = false;
    };
  }, []);
  if (!state || !state.ready) return null;
  const s = state.settings || { visibility: "none", showYear: false };
  const date = state.date ? dayMonthLabel(state.date, locale, formatDate) : "";
  const save = async (patch) => {
    const prev = state;
    setState({ ...state, settings: { ...s, ...patch, asked: true } });
    setBusy(true);
    try {
      const next = await saveBirthdayPrivacy(patch);
      if (next) setState((v) => ({ ...v, settings: next }));
    } catch {
      setState(prev);
      showToast(t("bday.err.generic"), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="s4g-blk bday-set" id="birthday-settings" aria-labelledby="bday-set-h" data-testid="bday-settings">
      <S4gSectionLabel id="bday-set-h">{t("bday.settings.title")}</S4gSectionLabel>
      <div className="s4g-card">
        <div className="s4g-row">
          <div className="s4g-rl">
            <b>{t("bday.settings.who")}</b>
            <small>{date ? t("bday.settings.sub", { date }) : t("bday.settings.noDate")}</small>
          </div>
          <S4gSeg
            label={t("bday.settings.who")}
            value={s.visibility}
            onChange={(v) => save({ visibility: v })}
            options={[
              { value: "friends", label: t("bday.ask.friends"), title: t("bday.ask.friendsSub"), disabled: !date },
              { value: "none", label: t("bday.ask.none"), title: t("bday.ask.noneSub") },
            ]}
            testId="bday-set-who"
          />
        </div>
        <div className="s4g-row">
          <div className="s4g-rl">
            <b>{t("bday.ask.year")}</b>
            <small>{t("bday.ask.yearSub")}</small>
          </div>
          <S4gSwitch on={s.showYear} onChange={(v) => save({ showYear: v })} label={t("bday.ask.year")} busy={busy} disabled={s.visibility !== "friends"} testId="bday-set-year" />
        </div>
      </div>
    </section>
  );
}
