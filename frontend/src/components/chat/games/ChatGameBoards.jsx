/**
 * The boards of a chat game card (draft A "Sohbet kartı"): XOX 3x3, Dört Bağla 7x6,
 * the word chain and the quiz. Pure drawing: the card decides who may click.
 */
import { memo } from "react";
import { X, Circle, ArrowRight, Send } from "../../ui/Icon";
import { Avatar } from "../../ui/Avatar";

export function Mark({ mark }) {
  if (mark === "x") return <X className="cgm-mk cgm-mk-x" weight="bold" aria-hidden="true" />;
  if (mark === "o") return <Circle className="cgm-mk cgm-mk-o" weight="bold" aria-hidden="true" />;
  return null;
}

const XOX_LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

/** The square the card suggests on your turn: win, block, centre, corner, any. */
export function xoxSuggest(board, mine) {
  const other = mine === "x" ? "o" : "x";
  const empty = (i) => !board[i];
  for (const who of [mine, other]) {
    for (const l of XOX_LINES) {
      const marks = l.map((i) => board[i]);
      if (marks.filter((m) => m === who).length === 2 && marks.some((m) => !m)) return l.find(empty);
    }
  }
  if (empty(4)) return 4;
  for (const c of [0, 2, 6, 8]) if (empty(c)) return c;
  return board.findIndex((m) => !m);
}

export const XoxBoard = memo(function XoxBoard({ board, line = [], last = null, hint = null, canPlay, onCell, glow, t }) {
  const win = new Set(line || []);
  return (
    <div className="cgm-xox" role="grid" aria-label={t("cgm.kind.xox")}>
      {board.map((m, i) => {
        const cls = [
          m ? "is-set" : "",
          win.has(i) ? `cgm-wl${glow ? " is-glow" : ""}` : "",
          last === i ? "is-last" : "",
          hint === i && !m ? "cgm-hint" : "",
          canPlay && !m ? "is-open" : "",
        ].filter(Boolean).join(" ");
        const label = `${t("cgm.cellAria", { n: i + 1 })}${m ? ` · ${t(`cgm.mark.${m}`)}` : ""}`;
        return canPlay && !m ? (
          <button key={i} type="button" className={cls} aria-label={label} onClick={() => onCell(i)} data-cell={i} />
        ) : (
          <span key={i} className={cls} role="gridcell" aria-label={label} data-cell={i}>
            <Mark mark={m} />
          </span>
        );
      })}
    </div>
  );
});

export const C4Board = memo(function C4Board({ board, cols = 7, rows = 6, line = [], canPlay, onCol, glow, mini, t }) {
  const win = new Set(line || []);
  const full = (c) => Boolean(board[c]);
  return (
    <div className={`cgm-c4${mini ? " is-mini" : ""}${canPlay ? " is-live" : ""}`} style={{ "--cgm-cols": cols }} role="group" aria-label={t("cgm.kind.c4")}>
      {Array.from({ length: rows * cols }, (_, i) => {
        const m = board[i];
        const cls = [m === "x" ? "a" : m === "o" ? "b" : "", win.has(i) ? `cgm-wl${glow ? " is-glow" : ""}` : ""].filter(Boolean).join(" ");
        return <i key={i} className={cls} data-cell={i} />;
      })}
      {canPlay ? (
        <div className="cgm-c4-cols">
          {Array.from({ length: cols }, (_, c) => (
            <button key={c} type="button" disabled={full(c)} aria-label={t("cgm.colAria", { n: c + 1 })} onClick={() => onCol(c)} data-col={c} />
          ))}
        </div>
      ) : null}
    </div>
  );
});

/** Word chain: the last words as chips, the last letter of the newest one in the accent. */
export function WordChain({ words, meId, people, t }) {
  const shown = words.slice(-4);
  return (
    <div className="cgm-chain">
      {shown.length === 0 ? <span className="cgm-chain-empty">{t("cgm.wordFirst")}</span> : null}
      {shown.map((w, i) => {
        const lastOne = i === shown.length - 1;
        const word = String(w.w || "");
        const who = people?.[w.by];
        const name = String(w.by) === String(meId) ? t("cgm.you") : who?.displayName || who?.username || "";
        return (
          <span key={`${i}-${word}`} className="cgm-chain-row">
            {i > 0 ? <ArrowRight className="cgm-ar" aria-hidden="true" /> : null}
            <span className={`cgm-w${String(w.by) === String(meId) ? " is-me" : ""}`}>
              <span className="cgm-w-t">
                {lastOne && word.length > 1 ? (
                  <>
                    {word.slice(0, -1)}
                    <b>{word.slice(-1)}</b>
                  </>
                ) : (
                  word
                )}
              </span>
              <small>{name}</small>
            </span>
          </span>
        );
      })}
    </div>
  );
}

export function WordInput({ letter, value, onChange, onSend, busy, t }) {
  const up = String(letter || "").toLocaleUpperCase();
  const ph = up ? t("cgm.wordPlaceholder", { letter: up }) : t("cgm.wordFirst");
  return (
    <form
      className="cgm-ginp"
      onSubmit={(e) => {
        e.preventDefault();
        onSend();
      }}
    >
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={40}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        aria-label={ph}
        data-testid="cgm-word-input"
      />
      {!value ? (
        <span className="cgm-ginp-ph" aria-hidden="true">
          {up ? (
            <>
              {ph.slice(0, Math.max(0, ph.indexOf(up)))}
              <b>{up}</b>
              {ph.slice(Math.max(0, ph.indexOf(up)) + up.length)}
            </>
          ) : (
            ph
          )}
        </span>
      ) : null}
      <button type="submit" className="cgm-ginp-send" disabled={busy || !value.trim()} aria-label={t("cgm.wordSend")}>
        <Send weight="fill" aria-hidden="true" />
      </button>
    </form>
  );
}

const LETTERS = ["A", "B", "C", "D"];

export function QuizBody({ g, meId, canAnswer, onPick, t }) {
  const q = g.question;
  if (!q) return null;
  const reveal = g.correct != null;
  // The broadcast view of a revealed question has everyone's picks but no `mine`.
  const own = g.mine != null ? g.mine : reveal && g.picks && meId ? g.picks[String(meId)] : null;
  return (
    <div className="cgm-quiz">
      <div className="cgm-q">{q.q}</div>
      <div className="cgm-ans">
        {q.options.map((opt, i) => {
          const mine = own === i;
          const cls = [
            mine ? "is-me" : "",
            reveal && i === g.correct ? "is-ok" : "",
            reveal && mine && i !== g.correct ? "is-no" : "",
          ].filter(Boolean).join(" ");
          return (
            <button
              key={i}
              type="button"
              className={cls}
              disabled={!canAnswer}
              onClick={() => onPick(i)}
              aria-pressed={mine}
              aria-label={t("cgm.optAria", { letter: LETTERS[i], text: opt })}
              data-pick={i}
            >
              <span className="cgm-ans-l">{LETTERS[i]}</span>
              <span className="cgm-ans-t">{opt}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function QuizBoard({ rows, meId, people, t }) {
  return (
    <div className="cgm-lb" role="group" aria-label={t("cgm.leaderboard")}>
      {rows.slice(0, 5).map((r) => {
        const p = people?.[r.id];
        const me = String(r.id) === String(meId);
        return (
          <div key={r.id} className={`cgm-lb-r${me ? " is-me" : ""}`}>
            <span className={`cgm-lb-n${r.rank === 1 ? " is-g1" : ""}`}>{r.rank}</span>
            <Avatar user={{ id: r.id, username: p?.username, displayName: p?.displayName, avatarUrl: p?.avatarUrl }} size={22} animate="never" frame={false} />
            <span className="cgm-lb-nm">{me ? t("cgm.you") : p?.displayName || p?.username || ""}</span>
            <span className="cgm-lb-pt">{t("cgm.points", { n: r.score })}</span>
          </div>
        );
      })}
    </div>
  );
}
