import { useLocale } from "../../context/LocaleContext";
import { StreakFlame, HourglassIcon } from "./StreakIcons.jsx";
import PokeButton from "./PokeButton.jsx";
import { nameVars } from "./streakUi";
import "../../styles/dm-streak-surfaces.css";

/**
 * Draft B risk strip, right above the composer from 20:00 while today is open: the flame, a
 * wiggling hourglass, "Elif ile 12 günlük serin bitmek üzere", who still has to write, the
 * time left to 00:00 and a big shaking "Elif'i dürt". The shake restarts once a minute
 * (`minute` parity) and runs a few times: never an infinite animation at rest.
 * `compact` (phones, draft B): the line under the title is only the time left ("Bugün 2 sa 20 dk
 * kaldı") and the button is the bare "Dürt"; the long desktop line was cut before the time.
 */
export default function StreakRiskStrip({ view, peerName = "", timeLeft = "", firsts = { me: null, peer: null }, socket = null, peerId = null, pokeSeenAt = 0, minute = 0, compact = false, onOpen }) {
  const { t, locale } = useLocale();
  if (!view || view.status !== "risk") return null;
  const names = nameVars(peerName, locale);
  const meDone = Boolean(view.meToday || firsts.me);
  const peerDone = Boolean(view.peerToday || firsts.peer);
  const who = !meDone && !peerDone ? t("dms.risk.both") : !peerDone ? t("dms.risk.peer", names) : t("dms.risk.me");
  return (
    <div className={`dms-risk shake-${minute % 2 ? "a" : "b"}${compact ? " is-compact" : ""}`} role="group" aria-label={t("dms.risk.title", { ...names, n: view.count })}>
      <button type="button" className="dms-risk-main" onClick={onOpen}>
        <span className="dms-risk-ic" aria-hidden="true">
          <StreakFlame tier={view.tier} size={30} animate />
          <span className="dms-risk-hg">
            <HourglassIcon size={11} />
          </span>
        </span>
        <span className="dms-risk-tx">
          <b>{t("dms.risk.title", { ...names, n: view.count })}</b>
          <small>{compact ? t("dms.card.left", { time: timeLeft }) : `${who} · ${t("dms.risk.ends", { left: timeLeft })}`}</small>
        </span>
      </button>
      {socket && peerId ? (
        <PokeButton socket={socket} peerId={peerId} peerName={peerName} variant="strip" prominent short={compact} seenAt={pokeSeenAt} shake={minute} />
      ) : null}
    </div>
  );
}
