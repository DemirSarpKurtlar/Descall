/**
 * Ayarlar › Gizlilik › Hikâyeler: "Arkadaşlarımın Yılın'ında görünme" (GET / PUT /api/year/prefs).
 * On = in friends' recaps this account shows as "Bir arkadaşın" without photo; numbers stay.
 * Hidden before the migration (ready: false).
 */
import { useEffect, useState } from "react";
import { useLocale } from "../../context/LocaleContext";
import { getYearPrefs, saveYearPrefs } from "../../api/yearRecap.js";
import { S4gSwitch } from "../settings/v4/PrivacyTabParts";
import "../../styles/descall-year.css";

export default function YearPrivacyRow({ phone = false }) {
  const { t } = useLocale();
  const [state, setState] = useState(null);
  useEffect(() => {
    let off = false;
    getYearPrefs()
      .then((r) => {
        if (!off) setState(r && r.ready ? { hideMe: Boolean(r.hideMe) } : null);
      })
      .catch(() => {
        if (!off) setState(null);
      });
    return () => {
      off = true;
    };
  }, []);
  if (!state) return null;
  const set = (v) => {
    const before = state.hideMe;
    setState({ hideMe: v });
    saveYearPrefs({ hideMe: v }).catch(() => setState({ hideMe: before }));
  };
  const sw = <S4gSwitch on={state.hideMe} onChange={set} label={t("dyr.setHide")} testId="dyr-sw-hide" />;
  if (phone) {
    return (
      <div className="sto-pr" data-testid="dyr-row-hide">
        <span className="sto-pr-t"><b>{t("dyr.setHide")}</b><span>{t("dyr.setHideSub")}</span></span>
        {sw}
      </div>
    );
  }
  return (
    <div className="sto-cr" data-testid="dyr-row-hide">
      <div className="sto-ct"><b>{t("dyr.setHide")}</b><span>{t("dyr.setHideSub")}</span></div>
      {sw}
    </div>
  );
}
