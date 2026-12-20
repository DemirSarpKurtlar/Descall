/**
 * Draft A "Sohbet kartı" (docs/design/chat-games/draft-a.html): a chat game is a live card in
 * the message list. The board updates in place, the pill says whose turn it is, a bar runs the
 * turn clock, the footer keeps the pair's series, a finished card stays gold with Rövanş.
 * The server decides everything (routes/chatGames.js); a refused tap is silent. Points only.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale } from "../../../context/LocaleContext";
import { useToast } from "../../../context/ToastContext";
import { Avatar } from "../../ui/Avatar";
import { Check, Crown, Flag, RefreshCw, Trophy, Play } from "../../ui/Icon";
import { formatTime } from "../../../i18n/format";
import { trLocative } from "../../../lib/trSuffix";
import { confirmAction } from "../../../lib/glassConfirm";
import { actChatGame, rematchChatGame } from "../../../api/chatGames";
import { putGame, chatGamesMe } from "../../../lib/chatGames/store";
import {
  c4WinCells,
  clock,
  endGlowStep,
  isMyTurn,
  isPlayer,
  markOf,
  nameOf,
  opponentOf,
  pairWins,
  quizBoard,
  resultFor,
  roundOf,
  secondsLeft,
  timerFraction,
  xoxWinLine,
} from "../../../lib/chatGames/model";
import { useChatGame, useNow } from "./useChatGame";
import { C4Board, Mark, QuizBoard, QuizBody, WordChain, WordInput, XoxBoard, xoxSuggest } from "./ChatGameBoards";
import { openGameScore } from "./gameEvents";
import { noteGameEnded } from "./GameScore";
import { GameTile } from "./GameTile";
import "../../../styles/chat-games-card.css";

const SILENT = new Set(["NOT_YOUR_TURN", "CELL_TAKEN", "COLUMN_FULL", "TOO_LATE", "NOT_OPEN", "ALREADY_ANSWERED", "GAME_OVER", "NOT_A_PLAYER", "BAD_ACTION", "BAD_CELL", "BAD_COLUMN", "BAD_PICK", "ALREADY_IN", "ELIMINATED", "NOT_INVITE", "NOT_LOBBY"]);
const OPEN = new Set(["invite", "lobby", "active"]);

function personOf(game, id) {
  const p = game?.people?.[String(id)] || {};
  return { id, username: p.username, displayName: p.displayName, avatarUrl: p.avatarUrl };
}

function durationText(t, ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s >= 60 ? t("cgm.duration", { m: Math.floor(s / 60), s: s % 60 }) : t("cgm.durationS", { s });
}

/** Plays the moves of a finished XOX / Dört Bağla game back, one every 380 ms. */
function useReplay(game) {
  const [step, setStep] = useState(null);
  const timer = useRef(0);
  const moves = game?.game?.moves || [];
  const stop = useCallback(() => {
    window.clearTimeout(timer.current);
    setStep(null);
  }, []);
  const start = useCallback(() => {
    window.clearTimeout(timer.current);
    let i = 0;
    setStep(0);
    const next = () => {
      i += 1;
      setStep(i);
      if (i < moves.length) timer.current = window.setTimeout(next, 380);
      else timer.current = window.setTimeout(() => setStep(null), 900);
    };
    timer.current = window.setTimeout(next, 380);
  }, [moves.length]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const board = useMemo(() => {
    if (step == null || !game?.game) return null;
    const g = game.game;
    const out = Array((g.board || []).length).fill(null);
    for (let i = 0; i < step && i < moves.length; i += 1) out[moves[i]] = g.board[moves[i]];
    return out;
  }, [step, game, moves]);
  return { replaying: step != null, board, start, stop };
}

function ChatGameCard({ message, compact = false, scope, onOpenScore = openGameScore }) {
  const { t, locale } = useLocale();
  const { toast } = useToast();
  const { game, kind } = useChatGame(message);
  const meId = chatGamesMe() || null;
  const open = Boolean(game && OPEN.has(game.phase));
  const now = useNow(open);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(null);
  const [word, setWord] = useState("");
  const seenRef = useRef(null);
  const cardRef = useRef(null);
  const [glow, setGlow] = useState(false);
  const replay = useReplay(game);

  // The winning line glows gold once (600 ms) only when this card saw the game end live
  // (open -> ended) while it was on screen; a finished card from history stays still.
  useEffect(() => {
    if (!game) return undefined;
    if (game.phase === "ended") noteGameEnded(game);
    const el = cardRef.current;
    const box = el ? el.getBoundingClientRect() : null;
    const onScreen = Boolean(
      box && box.width > 0 && box.bottom > 0 && box.top < (window.innerHeight || 0)
      && (typeof document === "undefined" || document.visibilityState !== "hidden")
    );
    const step = endGlowStep(seenRef.current, game, onScreen);
    seenRef.current = step.seen;
    if (!step.glow) return undefined;
    setGlow(true);
    const id = window.setTimeout(() => setGlow(false), 700);
    return () => window.clearTimeout(id);
  }, [game]);

  useEffect(() => {
    setPending(null);
  }, [game?.version]);

  const act = useCallback(
    async (op, payload) => {
      if (!game || busy) return false;
      setBusy(true);
      const res = op === "rematch" ? await rematchChatGame(game.id, { lang: locale }) : await actChatGame(game.id, op, payload);
      setBusy(false);
      if (res.game) putGame(res.game);
      if (!res.ok) {
        setPending(null);
        if (!SILENT.has(res.code)) {
          const key = `cgm.err.${res.code}`;
          const text = t(key, { letter: String(game?.game?.need || "").toLocaleUpperCase() });
          toast(text && text !== key ? text : t("cgm.err.failed"), "error");
        }
        return false;
      }
      return true;
    },
    [game, busy, locale, t, toast],
  );

  const kindName = t(`cgm.kind.${kind || "xox"}`);
  if (!game) {
    return (
      <div className={`cgm-card is-loading${compact ? " is-compact" : ""}`} data-testid="cgm-card" aria-busy="true">
        <div className="cgm-gh">
          <GameTile kind={kind} />
          <div className="cgm-tt">
            <b>{kindName}</b>
            <span>&nbsp;</span>
          </div>
        </div>
        <div className="cgm-gbody">
          <div className="cgm-skel" />
        </div>
      </div>
    );
  }

  const g = game.game || {};
  const two = kind === "xox" || kind === "c4";
  const me = String(meId || "");
  const amPlayer = isPlayer(game, me);
  const myTurn = isMyTurn(game, me);
  const result = resultFor(game, me);
  const other = opponentOf(game, me) || (game.players || []).find((p) => p !== game.creatorId) || null;
  const nameFor = (id) => (String(id) === me ? t("cgm.you") : nameOf(game, id, ""));
  const left = secondsLeft(game, now);
  const frac = timerFraction(game, now);
  const ended = game.phase === "ended";
  const winners = (game.result?.winners || []).map(String);
  const outcome = game.result?.outcome || null;

  // ---- header
  let title = kindName;
  if (two && game.phase === "active") title = t("cgm.round", { game: kindName, n: roundOf(game) });
  let sub = "";
  if (game.phase === "invite") {
    const invited = (game.invited || []).map(String);
    if (invited.includes(me)) sub = t("cgm.invitedYou", { name: nameOf(game, game.creatorId) });
    else if (game.creatorId === me) sub = invited.length ? t("cgm.waitingFor", { name: nameOf(game, invited[0]) }) : t("cgm.openInvite");
    else sub = invited.length ? t("cgm.startedBy", { name: nameOf(game, game.creatorId), time: formatTime(game.createdAt, locale) }) : t("cgm.openInvite");
  } else if (game.phase === "lobby") {
    sub = t("cgm.lobby", { n: (game.players || []).length });
  } else if (game.phase === "active") {
    if (kind === "words") sub = t("cgm.wordsSub", { n: (g.alive || game.players || []).length });
    else if (kind === "quiz") sub = t("cgm.quizSub", { i: (g.index || 0) + 1, total: g.total || 5, n: (game.players || []).length });
    else sub = t(game.creatorId === me ? "cgm.startedByYou" : "cgm.startedBy", { name: nameOf(game, game.creatorId), time: formatTime(game.createdAt, locale) });
  } else if (ended) {
    const moves = Number(g.moveCount) || 0;
    if (outcome === "expired" || outcome === "declined" || outcome === "cancelled") sub = t(`cgm.pill.${outcome}`);
    else if (kind === "xox") sub = t("cgm.endedMoves", { n: moves });
    else sub = t("cgm.endedMovesTime", { n: moves, time: durationText(t, (game.endedAt || 0) - (game.startedAt || game.createdAt || 0)) });
  }

  let pill = null;
  if (game.phase === "invite" || game.phase === "lobby") {
    pill = <span className="cgm-pill is-wait">{left != null ? clock(left) : t("cgm.pill.live")}</span>;
  } else if (game.phase === "active") {
    if (myTurn) pill = <span className="cgm-pill is-turn">{t("cgm.pill.turn")}</span>;
    else if (kind === "quiz" && amPlayer && g.mine != null) pill = <span className="cgm-pill is-wait">{t("cgm.pill.answered")}</span>;
    else if (kind === "words" && amPlayer && !(g.alive || []).includes(me)) pill = <span className="cgm-pill is-wait">{t("cgm.pill.out")}</span>;
    else if (g.turn) pill = <span className="cgm-pill is-wait">{t("cgm.pill.thinking", { name: nameOf(game, g.turn) })}</span>;
    else pill = <span className="cgm-pill is-wait">{t("cgm.pill.live")}</span>;
  } else if (ended) {
    if (result === "won") pill = <span className="cgm-pill is-win"><Crown weight="fill" aria-hidden="true" />{t("cgm.pill.won")}</span>;
    else if (outcome === "win" && winners.length) pill = <span className="cgm-pill is-win"><Crown weight="fill" aria-hidden="true" />{t("cgm.pill.wonBy", { name: nameOf(game, winners[0]) })}</span>;
    else if (outcome === "draw") pill = <span className="cgm-pill is-wait">{t("cgm.pill.draw")}</span>;
    else if (outcome) pill = <span className="cgm-pill is-wait">{t(`cgm.pill.${outcome}`)}</span>;
  }

  // ---- series (2-player games)
  const pairMe = amPlayer ? me : (game.players || [])[0];
  const pairOther = (game.players || []).find((p) => p !== pairMe) || other;
  const series = two || (game.players || []).length === 2 ? pairWins(game, pairMe, pairOther) : null;
  const seriesName = nameOf(game, pairOther);

  // ---- body
  let body = null;
  const showTimer = game.phase === "active" && kind !== "quiz" ? true : game.phase === "active" && g.phase === "q";
  const timer = showTimer ? (
    <div className={`cgm-timer${left != null && left <= 5 ? " is-low" : ""}`} aria-hidden="true">
      <i style={{ width: `${Math.round(frac * 1000) / 10}%` }} />
    </div>
  ) : null;

  if (two && (game.phase === "invite" || (ended && !g.board))) {
    const empty = Array(kind === "xox" ? 9 : 42).fill(null);
    const starter = game.creatorId;
    const firstText = String(starter) === me
      ? t("cgm.firstMoveYou")
      : t("cgm.firstMove", { name: nameOf(game, starter), nameLoc: trLocative(nameOf(game, starter)) });
    body = (
      <div className="cgm-gbody cgm-invite">
        {kind === "xox" ? <div className="cgm-mini-xox"><XoxBoard board={empty} canPlay={false} t={t} /></div> : <C4Board board={empty} mini canPlay={false} t={t} />}
        <div className="cgm-invite-tx">{game.phase === "invite" ? firstText : t("cgm.pointsOnly")}</div>
      </div>
    );
  } else if (kind === "xox") {
    const mine = markOf(game, me);
    const board = replay.board || (pending != null && mine ? g.board.map((m, i) => (i === pending ? mine : m)) : g.board || Array(9).fill(null));
    const line = replay.board ? [] : g.end?.line?.length ? g.end.line : ended ? xoxWinLine(g.board || []) || [] : [];
    const canPlay = myTurn && !busy && pending == null && !replay.replaying;
    body = (
      <div className="cgm-gbody">
        <div className="cgm-board-wrap">
          <XoxBoard
            board={board}
            line={line}
            last={game.phase === "active" ? pending ?? g.last : replay.board ? null : null}
            hint={canPlay && mine ? xoxSuggest(board, mine) : null}
            canPlay={canPlay}
            glow={glow}
            onCell={(cell) => {
              setPending(cell);
              act("move", { cell });
            }}
            t={t}
          />
          {ended && !compact ? <ReplayButton replay={replay} t={t} /> : null}
        </div>
        {timer}
        {game.phase === "active" ? (
          <div className="cgm-trow">
            <span>{myTurn ? t("cgm.hintCell") : t("cgm.hintWait", { name: nameOf(game, g.turn) })}</span>
            <span>{left != null ? t("cgm.seconds", { n: left }) : ""}</span>
          </div>
        ) : null}
      </div>
    );
  } else if (kind === "c4") {
    const board = replay.board || g.board || Array(42).fill(null);
    const line = replay.board ? [] : g.end?.line?.length ? g.end.line : ended ? c4WinCells(g.board || []) || [] : [];
    const canPlay = myTurn && !busy && !replay.replaying;
    body = (
      <div className="cgm-gbody cgm-center">
        <div className="cgm-board-wrap">
          <C4Board board={board} line={line} canPlay={canPlay} glow={glow} onCol={(col) => act("move", { col })} t={t} />
          {ended && !compact ? <ReplayButton replay={replay} t={t} /> : null}
        </div>
        {timer}
        {game.phase === "active" ? (
          <div className="cgm-trow">
            <span>{myTurn ? t("cgm.hintCol") : t("cgm.hintWait", { name: nameOf(game, g.turn) })}</span>
            <span>{left != null ? t("cgm.seconds", { n: left }) : ""}</span>
          </div>
        ) : null}
      </div>
    );
  } else if (kind === "words") {
    const words = g.words || [];
    body = (
      <div className="cgm-gbody">
        {game.phase === "lobby" ? <LobbyPeople game={game} t={t} /> : <WordChain words={words} meId={me} people={game.people} t={t} />}
        {myTurn ? (
          <WordInput
            letter={g.need}
            value={word}
            onChange={setWord}
            busy={busy}
            onSend={async () => {
              const w = word.trim();
              if (!w) return;
              if (await act("move", { word: w })) setWord("");
            }}
            t={t}
          />
        ) : null}
        {timer}
      </div>
    );
  } else if (kind === "quiz") {
    if (game.phase === "lobby") body = <div className="cgm-gbody"><LobbyPeople game={game} t={t} /></div>;
    else if (ended && outcome !== "expired" && outcome !== "cancelled") body = <div className="cgm-gbody"><QuizBoard rows={quizBoard(game)} meId={me} people={game.people} t={t} /></div>;
    else if (game.phase === "active") {
      body = (
        <div className="cgm-gbody">
          <QuizBody g={g} meId={me} canAnswer={myTurn && !busy} onPick={(pick) => act("move", { pick })} t={t} />
          {timer}
        </div>
      );
    }
  }

  // ---- vs row (2-player, live)
  let vs = null;
  if (two && game.phase === "active" && (game.players || []).length === 2) {
    const order = amPlayer ? [me, (game.players || []).find((p) => p !== me)] : game.players;
    vs = (
      <div className="cgm-vs">
        {order.map((id, i) => {
          const mk = markOf(game, id);
          const wins = series ? (String(id) === String(pairMe) ? series.me : series.them) : 0;
          return (
            <span key={id} className="cgm-vs-cell">
              {i === 1 ? <span className="cgm-mid">{t("cgm.vs")}</span> : null}
              <span className={`cgm-p${String(g.turn) === String(id) ? " is-on" : ""}`}>
                <Avatar user={personOf(game, id)} size={28} animate="never" frame={false} />
                <span className="cgm-nm">
                  {nameFor(id)}
                  <small>{t("cgm.wins", { mark: t(`cgm.mark.${mk || "x"}`), n: wins })}</small>
                </span>
                <span className="cgm-mkbox"><Mark mark={mk} /></span>
              </span>
            </span>
          );
        })}
      </div>
    );
  }

  // ---- footer
  let foot = null;
  const invited = (game.invited || []).map(String);
  if (game.phase === "invite") {
    if (game.creatorId === me) {
      foot = <div className="cgm-foot"><span className="cgm-sc">{t("cgm.pointsOnly")}</span><button type="button" className="cgm-btn is-gh is-sm" disabled={busy} onClick={() => act("cancel")}>{t("cgm.cancel")}</button></div>;
    } else if (!invited.length || invited.includes(me)) {
      foot = (
        <div className="cgm-foot">
          {invited.includes(me) ? (
            <button type="button" className="cgm-btn is-gh is-sm is-grow" disabled={busy} onClick={() => act("decline")} data-testid="cgm-decline">{t("cgm.decline")}</button>
          ) : null}
          <button type="button" className="cgm-btn is-sm is-grow" disabled={busy} onClick={() => act("accept")} data-testid="cgm-accept">
            <Check aria-hidden="true" />
            {t("cgm.accept")}
          </button>
        </div>
      );
    }
  } else if (game.phase === "lobby") {
    const joined = isPlayer(game, me);
    foot = (
      <div className="cgm-foot">
        <span className="cgm-sc">{joined ? (game.creatorId === me ? t("cgm.pointsOnly") : t("cgm.waitStart", { name: nameOf(game, game.creatorId) })) : t("cgm.pointsOnly")}</span>
        {game.creatorId === me ? (
          <>
            <button type="button" className="cgm-btn is-gh is-sm" disabled={busy} onClick={() => act("cancel")}>{t("cgm.cancel")}</button>
            <button type="button" className="cgm-btn is-sm" disabled={busy || (game.players || []).length < 2} onClick={() => act("begin")} data-testid="cgm-begin">{t("cgm.begin")}</button>
          </>
        ) : joined ? (
          <button type="button" className="cgm-btn is-gh is-sm" disabled={busy} onClick={() => act("leave")}>{t("cgm.leave")}</button>
        ) : (
          <button type="button" className="cgm-btn is-sm" disabled={busy} onClick={() => act("join")} data-testid="cgm-join">{t("cgm.join")}</button>
        )}
      </div>
    );
  } else if (game.phase === "active") {
    if (kind === "words") {
      const alive = g.alive || [];
      const outN = (g.out || []).length;
      foot = (
        <div className="cgm-foot">
          <span className="cgm-sc">
            <span className="cgm-avs">
              {alive.slice(0, 6).map((id) => <Avatar key={id} user={personOf(game, id)} size={22} animate="never" frame={false} />)}
            </span>
            <b>{outN ? t("cgm.someOut", { n: outN }) : t("cgm.noneOut")}</b>
          </span>
          <span className="cgm-secs">{left != null ? t("cgm.seconds", { n: left }) : ""}</span>
        </div>
      );
    } else if (kind === "quiz") {
      foot = (
        <div className="cgm-foot">
          <span className="cgm-sc">{t("cgm.answeredCount", { n: (g.answered || []).length, total: (game.players || []).length - (g.left || []).length })}</span>
          <span className="cgm-secs">{left != null ? t("cgm.seconds", { n: left }) : ""}</span>
        </div>
      );
    } else {
      foot = (
        <div className="cgm-foot">
          <span className="cgm-sc">
            <Trophy aria-hidden="true" />
            {t("cgm.series")}{" "}
            <b>{series ? t("cgm.seriesLine", { me: series.me, them: series.them, name: seriesName }) : ""}</b>
          </span>
          {amPlayer ? (
            <button
              type="button"
              className="cgm-btn is-gh is-sm"
              disabled={busy}
              onClick={async () => {
                const ok = await confirmAction({ title: t("cgm.forfeit"), message: t("cgm.forfeitAsk"), confirmLabel: t("cgm.forfeit"), cancelLabel: t("cgm.cancel"), danger: true });
                if (ok) act("forfeit");
              }}
              data-testid="cgm-forfeit"
            >
              <Flag aria-hidden="true" />
              {t("cgm.forfeit")}
            </button>
          ) : null}
        </div>
      );
    }
  } else if (ended && (outcome === "win" || outcome === "draw")) {
    const pts = outcome === "draw" ? t("cgm.drawPoints") : result === "won" ? t("cgm.plusPoints", { n: 3 }) : t("cgm.otherPoints", { name: nameOf(game, winners[0]), n: 3 });
    const line = series ? (compact && result === "won" ? `${series.me} – ${series.them}` : t("cgm.seriesLine", { me: series.me, them: series.them, name: seriesName })) : "";
    const canScore = (scope || game.scope) === "dm" && amPlayer && !compact && typeof onOpenScore === "function";
    foot = (
      <div className="cgm-foot">
        <span className="cgm-sc">
          {pts}
          {line ? <> · <b>{line}</b></> : null}
        </span>
        {canScore ? <button type="button" className="cgm-btn is-gh is-sm" onClick={() => onOpenScore(other)}>{t("cgm.score")}</button> : null}
        {amPlayer ? (
          <button type="button" className="cgm-btn is-sm" disabled={busy} onClick={() => act("rematch")} data-testid="cgm-rematch">
            <RefreshCw aria-hidden="true" />
            {t("cgm.rematch")}
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div
      className={`cgm-card${compact ? " is-compact" : ""}${ended ? " is-ended" : ""}${myTurn ? " is-myturn" : ""}`}
      data-testid="cgm-card"
      data-kind={kind}
      data-phase={game.phase}
      data-game-id={game.id}
      ref={cardRef}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="cgm-gh">
        <GameTile kind={kind} />
        <div className="cgm-tt">
          <b>{title}</b>
          <span>{sub}</span>
        </div>
        {pill}
      </div>
      {vs}
      {body}
      {foot}
    </div>
  );
}

function ReplayButton({ replay, t }) {
  return (
    <button type="button" className="cgm-replay cgm-btn is-gh is-sm" onClick={replay.replaying ? replay.stop : replay.start} data-testid="cgm-replay">
      <Play weight="fill" aria-hidden="true" />
      {t("cgm.replay")}
    </button>
  );
}

function LobbyPeople({ game, t }) {
  return (
    <div className="cgm-lobby">
      <span className="cgm-avs">
        {(game.players || []).slice(0, 8).map((id) => <Avatar key={id} user={personOf(game, id)} size={26} animate="never" frame={false} />)}
      </span>
      <span className="cgm-lobby-tx">{t("cgm.lobby", { n: (game.players || []).length })}</span>
    </div>
  );
}

export default memo(ChatGameCard);
export { openGameScore, GameTile };
