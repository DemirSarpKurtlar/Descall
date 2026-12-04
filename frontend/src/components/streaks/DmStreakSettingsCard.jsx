import { useEffect, useState } from "react";
import { useT } from "../../context/LocaleContext";
import { getDmStreakSettings, saveDmStreakSettings } from "../../api/dmStreaks";
import { refreshDmStreaks, setDmStreakSettings, useDmStreaks } from "../../lib/dmStreakStore";
import { liveView } from "../../lib/dmStreakModel";
import { StreakBestView } from "./StreakBest.jsx";
import { StreakFlame } from "./StreakIcons.jsx";
import "../../styles/dm-streak-list.css";

/**
 * Ayarlar › Seri ve görevler: the small "DM serisi" card (owner pick B + C). Own best + active
 * chains, then three switches (show my best on my profile, tell me before it ends, tell me when
 * it broke) saved through PUT /api/dm-streaks/settings. Before the migration the switches stay
 * read-only with a short note (503 not_ready).
 */

const KEYS = [
  { key: "showBest", title: "dmsx.settings.showBest", desc: "dmsx.settings.showBestDesc" },
  { key: "notifyRisk", title: "dmsx.settings.notifyRisk", desc: "dmsx.settings.notifyRiskDesc" },
  { key: "notifyBreak", title: "dmsx.settings.notifyBreak", desc: "dmsx.settings.notifyBreakDesc" },
];

export function activeStreakCount(byPeer, now = Date.now()) {
  let n = 0;
  for (const v of Object.values(byPeer || {})) {
    const live = liveView(v, now);
    if (live && live.status !== "broken" && Number(live.count) > 0) n += 1;
  }
  return n;
}

/** Pure card (render tests): settings + best + active, onToggle(key, value). */
export function DmStreakSettingsView({ settings, best = 0, active = 0, ready = true, busyKey = null, error = null, onToggle }) {
  const t = useT();
  return (
    <section className="dmsx-set" aria-labelledby="dmsx-set-h" data-testid="dm-streak-settings">
      <div className="dmsx-set-h">
        <span className="dmsx-set-ic" aria-hidden="true">
          <StreakFlame tier={2} size={18} />
        </span>
        <div className="dmsx-set-hx">
          <h3 id="dmsx-set-h">{t("dmsx.settings.title")}</h3>
          <p>{t("dmsx.settings.lead")}</p>
        </div>
      </div>
      {best > 0 ? (
        <StreakBestView best={best} className="dmsx-set-best" />
      ) : (
        <div className="dmsx-set-none">
          <StreakFlame tier={0} size={20} dim />
          <span>{t("dmsx.settings.none")}</span>
        </div>
      )}
      {active > 0 ? <div className="dmsx-set-active">{t("dmsx.settings.active", { n: active })}</div> : null}
      <div className="dmsx-set-rows">
        {KEYS.map(({ key, title, desc }) => {
          const on = settings?.[key] !== false;
          return (
            <div className="dmsx-set-row" key={key}>
              <div className="dmsx-set-tx">
                <b>{t(title)}</b>
                <span>{t(desc)}</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-label={t(title)}
                className={`dmsx-sw${on ? " is-on" : ""}`}
                disabled={!ready || busyKey === key}
                onClick={() => onToggle?.(key, !on)}
                data-testid={`dm-streak-setting-${key}`}
              />
            </div>
          );
        })}
      </div>
      {!ready ? <p className="dmsx-set-note">{t("dmsx.settings.notReady")}</p> : null}
      {error ? (
        <p className="dmsx-set-err" role="alert">
          {t(error)}
        </p>
      ) : null}
      <p className="dmsx-set-foot">{t("dmsx.settings.badges")}</p>
    </section>
  );
}

export default function DmStreakSettingsCard() {
  const snap = useDmStreaks();
  const [ready, setReady] = useState(true);
  const [busyKey, setBusyKey] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let alive = true;
    refreshDmStreaks();
    getDmStreakSettings()
      .then((out) => {
        if (!alive || !out) return;
        if (out.ready === false) setReady(false);
        const { ready: _r, ...rest } = out;
        setDmStreakSettings(rest);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const onToggle = async (key, value) => {
    const prev = snap.settings?.[key] !== false;
    setError(null);
    setBusyKey(key);
    setDmStreakSettings({ [key]: value });
    try {
      const out = await saveDmStreakSettings({ [key]: value });
      if (out && typeof out === "object") {
        const { ready: _r, ...rest } = out;
        setDmStreakSettings(rest);
      }
    } catch (e) {
      setDmStreakSettings({ [key]: prev });
      const notReady = e?.status === 503 || e?.code === "not_ready" || e?.data?.error === "not_ready";
      if (notReady) setReady(false);
      setError(notReady ? "dmsx.settings.notReady" : "dmsx.settings.saveFailed");
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <DmStreakSettingsView
      settings={snap.settings}
      best={snap.ready ? snap.best : 0}
      active={activeStreakCount(snap.byPeer)}
      ready={ready}
      busyKey={busyKey}
      error={error && !(error === "dmsx.settings.notReady" && !ready) ? error : null}
      onToggle={onToggle}
    />
  );
}
