/**
 * Ayarlar v4 Güvenlik > Uygulama kilidi. Only where it really works: the desktop app's PIN lock
 * (Electron + Tauri premium bridge, electron/premium/features/app_lock.cjs: salted scrypt PIN,
 * encrypted at rest, asks the PIN at start and after the idle time). The card is not drawn when
 * the bridge does not answer (web, iPhone, Android, or the feature not active on this computer).
 * There is no Face ID / Windows Hello plugin in the app, so none is offered.
 */
import { useCallback, useEffect, useState } from "react";
import { Lock } from "../../ui/Icon.jsx";
import { isDesktop, pinvoke } from "../../../premium/gaming/bridge.js";
import { Btn, Card, Row, Seg, Switch } from "./SecurityTabKit.jsx";

const PIN_RE = /^\d{4,12}$/;
const IDLE = [1, 5, 15, 60];

export default function SecurityTabAppLock({ t }) {
  const [st, setSt] = useState(null);
  const [pin, setPin] = useState("");
  const [msg, setMsg] = useState("");
  const desktop = isDesktop();

  const reload = useCallback(async () => {
    const r = await pinvoke("premium:app_lock:status");
    setSt(r?.ok ? r : false);
  }, []);
  useEffect(() => {
    if (desktop) reload();
    else setSt(false);
  }, [desktop, reload]);

  if (!st) return null;
  const c = st.config || {};
  const config = async (patch) => {
    const r = await pinvoke("premium:app_lock:config", { ...c, ...patch });
    if (r?.ok) setSt(r);
    else setMsg(t("Could not save. Try again."));
  };
  const savePin = async () => {
    if (!PIN_RE.test(pin)) {
      setMsg(t("premiumGaming.appLock.invalid"));
      return;
    }
    const r = await pinvoke("premium:app_lock:set-pin", pin, "");
    if (r?.ok) {
      setPin("");
      setMsg(t("premiumGaming.appLock.saved"));
      await reload();
    } else setMsg(t("Could not save. Try again."));
  };
  const idle = Number(c.idleMinutes) || 0;
  const options = (IDLE.includes(idle) || !idle ? IDLE : [...IDLE, idle].sort((a, b) => a - b)).map((m) => ({
    value: m,
    label: m >= 60 && m % 60 === 0 ? t("s4acc.sec.lockHours", { n: m / 60 }) : t("s4acc.sec.lockMinutes", { n: m }),
  }));
  return (
    <Card title={t("s4acc.sec.lockTitle")} icon={Lock} tone="purple" className="s4s-side" testId="s4s-applock">
      <Row title={t("s4acc.sec.lockAsk")} sub={st.hasPin ? t("s4acc.sec.lockAskSub") : t("s4acc.sec.lockNoPin")}>
        <Switch checked={Boolean(c.enabled)} disabled={!st.hasPin} onChange={(enabled) => config({ enabled })} label={t("s4acc.sec.lockAsk")} testId="s4s-applock-on" />
      </Row>
      {!st.hasPin ? (
        <div className="s4s-sidepad s4s-pin">
          <input
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={12}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 12))}
            aria-label={t("premiumGaming.appLock.newPin")}
            placeholder={t("premiumGaming.appLock.newPin")}
            className="s4s-inp-plain"
          />
          <Btn kind="pri" size="md" onClick={savePin} disabled={pin.length < 4}>{t("premiumGaming.appLock.setPin")}</Btn>
        </div>
      ) : null}
      <div className="s4s-sidepad">
        <span className="s4s-kicker">{t("s4acc.sec.lockIdle")}</span>
        <Seg value={idle} options={options} onChange={(m) => config({ idleMinutes: Number(m) })} label={t("s4acc.sec.lockIdle")} disabled={!c.enabled} testId="s4s-applock-idle" />
        {msg ? <p className="s4s-flow-msg" role="status">{msg}</p> : null}
      </div>
    </Card>
  );
}
