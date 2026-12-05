import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocale } from "../../context/LocaleContext";
import { formatTime } from "../../i18n/format";
import { X } from "../ui/Icon.jsx";
import { HourglassIcon } from "./StreakIcons.jsx";
import PokeButton from "./PokeButton.jsx";
import { dayFraction, RISK_FRACTION, nameVars, todayLabelLayout, todayMarkLayout } from "./streakUi";
import { initials as initialsFor } from "../../lib/initials.js";
import "../../styles/dm-streak-surfaces.css";

const IST = { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" };
const NOMINAL_TRACK_PX = 360; // before the first measure (server render, tests)

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Width of the day track's label row in px, kept current with a ResizeObserver. */
function useTrackWidth(ref, on) {
  const [width, setWidth] = useState(0);
  useIsoLayoutEffect(() => {
    const el = ref.current;
    if (!on || !el) return undefined;
    const read = () => setWidth(Math.round(el.clientWidth || 0));
    read();
    if (typeof ResizeObserver !== "function") return undefined;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, on]);
  return width;
}

function initials(name) {
  return initialsFor(name, { fallback: "" });
}

/**
 * Draft C "Bugünün kartı": pinned above the messages while the chain is alive and today is not
 * done. A 00:00 to 24:00 Istanbul-day track with who wrote today and when, the 20:00 risk zone
 * and a "now" line. On phones it folds to one line with the time left and a Dürt button.
 * `firsts` = { me, peer } first-message times today (ms) when the rows are loaded.
 */
export default function TodayCard({ view, peerName = "", meName = "", firsts = { me: null, peer: null }, now = Date.now(), timeLeft = "", compact = false, socket = null, peerId = null, pokeSeenAt = 0, onOpen, onHide }) {
  const { t, locale } = useLocale();
  const lblRef = useRef(null);
  const trackWidth = useTrackWidth(lblRef, Boolean(view) && !compact);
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
        {!peerDone && socket ? <PokeButton socket={socket} peerId={peerId} peerName={peerName} variant="today" prominent short seenAt={pokeSeenAt} /> : null}
        <button type="button" className="dms-today-x" onClick={onHide} aria-label={t("dms.today.hide")} title={t("dms.today.hide")}>
          <X size={14} />
        </button>
      </div>
    );
  }

  const marks = [];
  if (firsts.me) marks.push({ k: "me", at: firsts.me, label: t("dms.today.you", { time: formatTime(firsts.me, locale, IST) }), who: meName });
  if (firsts.peer) marks.push({ k: "peer", at: firsts.peer, label: t("dms.today.them", { name: peerName, time: formatTime(firsts.peer, locale, IST) }), who: peerName });
  // Two writes minutes apart: the dots are spread so they never sit on top of each other.
  const markPos = todayMarkLayout(marks.map((m) => ({ k: m.k, pos: dayFraction(m.at) })), trackWidth || NOMINAL_TRACK_PX);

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
          {marks.map((m, i) => (
            <span key={m.k} className={`dms-today-mk is-${m.k}`} style={{ left: `${markPos[i].pos * 100}%` }} title={m.label}>
              {initials(m.who)}
            </span>
          ))}
          <span className="dms-today-now" style={{ left: `${nowPos * 100}%` }} />
          <span className="dms-today-end" />
        </div>
        <div ref={lblRef} className="dms-today-lbl" aria-hidden="true">
          {todayLabelLayout(
            marks.map((m) => ({ k: m.k, pos: dayFraction(m.at), label: m.label })),
            trackWidth || NOMINAL_TRACK_PX
          ).map((l) => (
            <span key={l.k} className={l.cls || undefined} style={{ left: `${l.x}px` }}>
              {l.text}
            </span>
          ))}
        </div>
      </div>
      <button type="button" className="dms-today-x" onClick={onHide} aria-label={t("dms.today.hide")} title={t("dms.today.hide")}>
        <X size={14} />
      </button>
    </div>
  );
}
