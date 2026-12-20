/**
 * The pair score of chat games (draft A): the trophy chip in the DM header ("4 – 3 Skor")
 * and the score sheet it opens (wins per game, last five games). Points only, just between
 * the two people; no money, DesCoin or bets.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import OverlayPortal from "../../ui/OverlayPortal";
import { X, Trophy } from "../../ui/Icon";
import { useLocale } from "../../../context/LocaleContext";
import useModalFocus from "../../../hooks/useModalFocus";
import { getGameScore } from "../../../api/chatGames";
import { chatGamesMe, gamesReady, subscribeReady, loadReady, openDmGameWith } from "../../../lib/chatGames/store";
import { useGamesVersion } from "./useChatGame";
import { createEndTracker, scoreBars } from "../../../lib/chatGames/model";
import { GAME_SCORE_EVENT } from "./gameEvents";

const cache = new Map(); // peerId -> { data, at }
const inflight = new Map();
const scoreSubs = new Set();
const endTracker = createEndTracker();

function notify() {
  for (const fn of [...scoreSubs]) fn();
}

function fetchScore(peerId) {
  if (inflight.has(peerId)) return inflight.get(peerId);
  const p = getGameScore(peerId)
    .then((data) => {
      cache.set(peerId, { data: data || null, at: Date.now() });
      notify();
    })
    .catch(() => {})
    .finally(() => inflight.delete(peerId));
  inflight.set(peerId, p);
  return p;
}

/** A finished DM game refreshes the cached score of its pair (header chip). */
export function noteGameEnded(game) {
  if (!game || game.phase !== "ended" || game.scope !== "dm") return;
  // Per pair: an end in one DM never hides a later end in another.
  if (!endTracker.note(game)) return;
  const me = chatGamesMe();
  for (const p of game.players || []) {
    if (String(p) !== String(me) && cache.has(String(p))) fetchScore(String(p));
  }
}

function useScore(peerId, enabled) {
  const subscribe = useCallback((fn) => {
    scoreSubs.add(fn);
    return () => scoreSubs.delete(fn);
  }, []);
  const read = useCallback(() => (peerId ? cache.get(String(peerId))?.data || null : null), [peerId]);
  const data = useSyncExternalStore(subscribe, read, read);
  useEffect(() => {
    if (enabled && peerId && !cache.has(String(peerId))) fetchScore(String(peerId));
  }, [peerId, enabled]);
  return data;
}

function useReady() {
  const ready = useSyncExternalStore(subscribeReady, gamesReady, gamesReady);
  useEffect(() => {
    loadReady();
  }, []);
  return ready === true;
}

/** DM header chip: trophy, "4 – 3", "Skor"; hidden until the pair has played. */
export function GameScoreChip({ peerId, peerName }) {
  const { t } = useLocale();
  const ready = useReady();
  const data = useScore(peerId, ready);
  useGamesVersion();
  if (!ready || !data || data.ready === false || !data.total?.games) return null;
  // While a game is open in this DM the chip shows that game's series (the card footer's),
  // otherwise every game together.
  const open = openDmGameWith(peerId);
  const k = open && data.byKind?.[open.kind]?.games ? data.byKind[open.kind] : data.total;
  const me = Number(k.me) || 0;
  const them = Number(k.them) || 0;
  return (
    <button
      type="button"
      className="cgm-hdsc"
      onClick={() => window.dispatchEvent(new CustomEvent(GAME_SCORE_EVENT, { detail: { peerId: String(peerId) } }))}
      aria-label={t("cgm.scoreChip", { me, them, name: peerName || "" })}
      data-testid="cgm-score-chip"
    >
      <Trophy weight="fill" aria-hidden="true" />
      {me} – {them}
      <small>{t("cgm.score")}</small>
    </button>
  );
}

function ScoreSheet({ peerId, peerName, onClose }) {
  const { t } = useLocale();
  const ref = useRef(null);
  const data = useScore(peerId, true);
  useModalFocus(true, ref);
  const total = data?.total || { me: 0, them: 0, games: 0 };
  const bars = scoreBars(data);
  const recent = data?.recent || [];
  return (
    <OverlayPortal>
      <div
        className="cgm-scrim"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
        data-testid="cgm-score-sheet"
      >
        <div
          ref={ref}
          className="cgm-sheet"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cgm-score-title"
          tabIndex={-1}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            }
          }}
        >
          <div className="cgm-sheet-hd">
            <Trophy aria-hidden="true" />
            <h3 id="cgm-score-title">{t("cgm.scoreTitle", { name: peerName || "" })}</h3>
            <button type="button" className="cgm-sheet-x" onClick={onClose} aria-label={t("cgm.close")}>
              <X aria-hidden="true" />
            </button>
          </div>
          {!data ? (
            <div className="cgm-skel is-sheet" aria-busy="true" />
          ) : !total.games ? (
            <p className="cgm-sheet-empty">{t("cgm.scoreEmpty")}</p>
          ) : (
            <>
              <div className="cgm-sbd">
                <div>
                  <div className="cgm-big is-me">{total.me}</div>
                  <div className="cgm-lbl">{t("cgm.you")}</div>
                </div>
                <div className="cgm-sbd-mid">{t("cgm.games", { n: total.games })}</div>
                <div>
                  <div className="cgm-big is-them">{total.them}</div>
                  <div className="cgm-lbl">{peerName}</div>
                </div>
              </div>
              <div className="cgm-bars">
                {bars.map((b) => {
                  const sum = b.total || 1;
                  return (
                    <div key={b.kind} className="cgm-bars-r">
                      <span>{t(`cgm.kind.${b.kind}`)}</span>
                      <span className="cgm-bars-t" aria-hidden="true">
                        {b.total ? (
                          <>
                            <i className="a" style={{ width: `${(b.me / sum) * 100}%` }} />
                            <i className="d" style={{ width: `${(b.draws / sum) * 100}%` }} />
                            <i className="b" style={{ width: `${(b.them / sum) * 100}%` }} />
                          </>
                        ) : null}
                      </span>
                      <span>
                        {b.me} – {b.them}
                      </span>
                    </div>
                  );
                })}
              </div>
              {recent.length ? (
                <div className="cgm-last5">
                  {t("cgm.last5")}
                  <div className="cgm-dots">
                    {recent.map((r, i) => (
                      <i key={i} className={r.r} title={`${t(`cgm.kind.${r.kind}`)} · ${t(`cgm.resLong.${r.r}`)}`}>
                        {t(`cgm.res.${r.r}`)}
                      </i>
                    ))}
                  </div>
                </div>
              ) : null}
            </>
          )}
          <p className="cgm-sheet-note">{t("cgm.scoreNote")}</p>
        </div>
      </div>
    </OverlayPortal>
  );
}

/** One host per DM view: opens the sheet for `descall:game-score`. */
export function GameScoreHost({ peerId, peerName }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = (e) => {
      if (String(e.detail?.peerId || "") === String(peerId || "")) {
        fetchScore(String(peerId));
        setOpen(true);
      }
    };
    window.addEventListener(GAME_SCORE_EVENT, on);
    return () => window.removeEventListener(GAME_SCORE_EVENT, on);
  }, [peerId]);
  if (!open || !peerId) return null;
  return <ScoreSheet peerId={String(peerId)} peerName={peerName} onClose={() => setOpen(false)} />;
}

