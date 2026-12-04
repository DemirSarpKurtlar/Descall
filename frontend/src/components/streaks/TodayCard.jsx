import { useLocale } from "../../context/LocaleContext";
import { formatTime } from "../../i18n/format";
import { X } from "../ui/Icon.jsx";
import { HourglassIcon } from "./StreakIcons.jsx";
import PokeButton from "./PokeButton.jsx";
import { dayFraction, RISK_FRACTION, nameVars } from "./streakUi";
import "../../styles/dm-streak-surfaces.css";

const IST = { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" };

function initials(name) {
  return String(name || "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => Array.from(w)[0] || "")
    .join("")
    .toLocaleUpperCase();
}

/**
 * Draft C "Bugünün kartı": pinned above the messages while the chain is alive and today is not
 * done. A 00:00 to 24:00 Istanbul-day track with who wrote today and when, the 20:00 risk zone
 * and a "now" line. On phones it folds to one line with the time left and a Dürt button.
 * `firsts` = { me, peer } first-message times today (ms) when the rows are loaded.
 */
export default function TodayCard({ view, peerName = "", meName = "", firsts = { me: null, peer: null }, now = Date.now(), timeLeft = "", compact = false, socket = null, peerId = null, pokeSeenAt = 0, onOpen, onHide }) {
  const { t, locale } = useLocale();
  if (!view) return null;
  const meDone = Boolean(view.meToday || firsts.me);
  const peerDone = Boolean(view.peerToday || firsts.peer);
  const names = nameVars(peerName, locale);
  const sub = !meDone && !peerDone ? t("dms.today.waitingBoth") : !peerDone ? t("dms.today.waitingPeer", names) : t("dms.today.waitingMe");
  const risk = view.status === "risk";
  const nowPos = dayFraction(now);

  if (compact) {
    return (
      <div className={`dms-today is-compact${risk ? " is-risk" : ""}`} role="group" aria-label={t("dms.today.title")}>
        <button type="button" className="dms-today-main" onClick={onOpen}>
          <b>{sub}</b>
          <small>
            <HourglassIcon size={11} />
            {t("dms.card.left", { time: timeLeft })}
          </small>
        </button>
        {!peerDone && socket ? <PokeButton socket={socket} peerId={peerId} peerName={peerName} variant="today" prominent seenAt={pokeSeenAt} /> : null}
        <button type="button" className="dms-today-x" onClick={onHide} aria-label={t("dms.today.hide")} title={t("dms.today.hide")}>
          <X size={14} />
        </button>
      </div>
    );
  }

  const marks = [];
  if (firsts.me) marks.push({ k: "me", at: firsts.me, label: t("dms.today.you", { time: formatTime(firsts.me, locale, IST) }), who: meName });
  if (firsts.peer) marks.push({ k: "peer", at: firsts.peer, label: t("dms.today.them", { name: peerName, time: formatTime(firsts.peer, locale, IST) }), who: peerName });

  return (
    <div className={`dms-today${risk ? " is-risk" : ""}`} role="group" aria-label={t("dms.today.title")}>
      <button type="button" className="dms-today-head" onClick={onOpen}>
        <b>{t("dms.today.title")}</b>
        <small>{sub}</small>
      </button>
      <div className="dms-today-track">
        <div className="dms-today-bar">
          <span className="dms-today-zone" style={{ left: `${RISK_FRACTION * 100}%` }} />
          <span className="dms-today-fill" style={{ width: `${nowPos * 100}%` }} />
          {marks.map((m) => (
            <span key={m.k} className={`dms-today-mk is-${m.k}`} style={{ left: `${dayFraction(m.at) * 100}%` }} title={m.label}>
              {initials(m.who)}
            </span>
          ))}
          <span className="dms-today-now" style={{ left: `${nowPos * 100}%` }} />
          <span className="dms-today-end" />
        </div>
        <div className="dms-today-lbl" aria-hidden="true">
          <span style={{ left: 0 }}>00:00</span>
          {marks.map((m) => (
            <span key={m.k} className={`is-${m.k}`} style={{ left: `${Math.min(74, Math.max(10, dayFraction(m.at) * 100))}%` }}>
              {m.label}
            </span>
          ))}
          <span className="is-risk" style={{ left: `${RISK_FRACTION * 100}%` }}>20:00</span>
          <span style={{ left: "100%" }}>24:00</span>
        </div>
      </div>
      <button type="button" className="dms-today-x" onClick={onHide} aria-label={t("dms.today.hide")} title={t("dms.today.hide")}>
        <X size={14} />
      </button>
    </div>
  );
}
