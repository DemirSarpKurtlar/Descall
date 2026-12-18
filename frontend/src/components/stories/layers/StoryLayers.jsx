/**
 * Story editor, draft A "Sağ ray" (docs/design/story-editor/BUILD_SPEC_A.md): how the layers of a
 * story look (text, stickers, the drawing). The composer canvas, Önizle, the viewer and its side
 * cards all draw through these components, so what the person makes is what friends see.
 * Sizes are cqw of the story (the parent is a size container). Interactive stickers (poll,
 * slider, question, voice invite) answer only when `interact` is given (the viewer).
 *
 * Stickers polish (owner pick 18 Dec 2026, /mnt/.../toplu-surum/04-hikaye-sistemi: draft A "Cam"
 * look and motion + draft C voice-invite behaviour). Motion is transform / opacity only, finite
 * and replays once per story (`enter`, keyed by the story id); Reduce Motion (system or
 * html.reduce-motion) = a 120 ms fade, numbers jump to their value. The voice invite follows
 * lib/stories/voiceInvite.js (Katıl -> Katılıyorsun + Vazgeç -> "Şimdi canlı · Sese gir" -> Sona
 * erdi; the owner sees who comes + Gör). The slider sends only after a real drag (600 ms after
 * release, cancelled by grabbing it again) or Enter; tapping a sticker never turns the page.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useLocale } from "../../../context/LocaleContext";
import { formatTime, formatDate, upper } from "../../../i18n/format";
import { trLocativeTime } from "../../../lib/trSuffix.js";
import { motionReduced } from "../../../lib/listMotion.js";
import { storySerial } from "../../../lib/storyShare.js";
import { SpecialBadgeIcon } from "../../badges/specialBadgeArt.jsx";
import { useBadgeCopy } from "../../badges/SpecialBadge.jsx";
import { StreakFlame } from "../../streaks/StreakIcons.jsx";
import Avatar from "../../ui/Avatar.jsx";
import {
  DECOS, DRAW_H, RESPONSE_KINDS, countdownParts, inkFor, normalizeLayers, pollPercents, solidBox, strokePath, strokeWidth,
} from "../../../lib/stories/layers.js";
import { LIVE_MS, voiceStart, voiceView } from "../../../lib/stories/voiceInvite.js";
import { EdIcon } from "../editor/editorIcons.jsx";

const ANSWERABLE = new Set(RESPONSE_KINDS);
/** Stickers that own the taps on them in the viewer (a tap never turns the page). */
const HIT_KINDS = new Set(["poll", "slider", "question", "voice", "countdown", "mention"]);
const SLIDER_SEND_MS = 600;
const DRAG_PX = 6;
const DECO_ICON = Object.fromEntries(DECOS.map(([k, name]) => [k, name]));
const SLIDER_ICON = { fire: "Fire", heart: "Heart", star: "Star", sparkle: "Sparkle", smiley: "Smiley", lightning: "Lightning" };

/** Where a layer sits: centre x / y of the story, turned, scaled. */
export function layerStyle(l) {
  return {
    left: `${(Number(l.x) || 0.5) * 100}%`,
    top: `${(Number(l.y) || 0.5) * 100}%`,
    transform: `translate(-50%, -50%) rotate(${Number(l.rotation) || 0}deg) scale(${Number(l.scale) || 1})`,
  };
}

/** A text layer: font, colour, Yok / Dolu / Yarı saydam, alignment, size (cqw). */
export function TextArt({ layer, children = null }) {
  const bg = layer.bg || "none";
  const color = layer.color || "#FFFFFF";
  const style = { fontSize: `${layer.size || 7}cqw`, textAlign: layer.align || "center", "--tc": color };
  if (bg === "solid") {
    style["--tb"] = solidBox(color);
    style.color = color;
  } else style.color = layer.font === "neon" ? "#FFFFFF" : color;
  return (
    <div className={`ste-tx f-${layer.font || "bold"} bg-${bg}`} style={style}>
      <span className="ste-tx-in">{children ?? layer.text}</span>
    </div>
  );
}

function useTick(on, ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return undefined;
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [on, ms]);
  return now;
}

const stop = (e) => e.stopPropagation();
/** Keys stay with the control, except Escape (the viewer still closes from a focused sticker). */
const stopKey = (e) => {
  if (e.key !== "Escape") e.stopPropagation();
};
/** Props for a control inside the story: the viewer's tap / hold layer never sees it. */
const ctl = { onPointerDown: stop, onPointerUp: stop, onClick: stop, onKeyDown: stopKey };

/** A number that counts up to `target` once (rAF, ~420 ms); Reduce Motion jumps there. */
function useCountUp(target, { run = true, ms = 420 } = {}) {
  const [v, setV] = useState(run ? 0 : target);
  const from = useRef(run ? 0 : target);
  useEffect(() => {
    if (!run || motionReduced() || typeof requestAnimationFrame !== "function") {
      from.current = target;
      setV(target);
      return undefined;
    }
    const a = from.current;
    const t0 = performance.now();
    let id = 0;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / ms);
      const e = 1 - (1 - k) ** 3;
      setV(Math.round(a + (target - a) * e));
      if (k < 1) id = requestAnimationFrame(step);
      else from.current = target;
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [target, run, ms]);
  return v;
}

/** 0 on the first paint, then `target` (so a transform transition really plays from empty). */
function useGrowIn(target) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (typeof requestAnimationFrame !== "function") {
      setV(target);
      return undefined;
    }
    let id = requestAnimationFrame(() => {
      id = requestAnimationFrame(() => setV(target));
    });
    return () => cancelAnimationFrame(id);
  }, [target]);
  return v;
}

/** Up to three small faces (the shared Avatar: GIFs held still, coloured initials as fallback). */
function Faces({ users }) {
  const list = (Array.isArray(users) ? users : []).filter(Boolean).slice(0, 3);
  if (!list.length) return null;
  return (
    <span className="ste-faces" aria-hidden="true">
      {list.map((u) => (
        <span key={u.id || u.username} className="ste-face">
          <Avatar user={u} name={u.displayName || u.username || ""} size={40} frame={false} animate="never" />
        </span>
      ))}
    </span>
  );
}

/** A polite live region for one sticker (results, "you joined"). */
function Live({ text }) {
  return <span className="ste-sr" role="status" aria-live="polite">{text || ""}</span>;
}

function PollBar({ pct }) {
  const v = useGrowIn(pct);
  return <i className="ste-bar" style={{ transform: `scaleX(${v / 100})` }} />;
}

function PollPct({ pct }) {
  const v = useCountUp(pct);
  return <b className="ste-op-p">{`%${v}`}</b>;
}

function PollArt({ layer, interact, t, sample }) {
  const q = layer.question || (sample ? t("stoe.stk.sample.poll") : "");
  const o = layer.options || ["", ""];
  const opts = [o[0] || t("stoe.stk.sample.yes"), o[1] || t("stoe.stk.sample.no")];
  const res = interact?.result || null;
  const showPct = Boolean(interact && (interact.own || (res && res.mine != null)) && res && res.counts);
  const pct = showPct ? pollPercents(res.counts) : null;
  const pend = Boolean(interact?.pending?.[layer.id]);
  const can = Boolean(interact && !interact.own && interact.ready && !pend);
  const voted = Boolean(res && res.mine != null);
  let meta = null;
  if (interact?.own && res) meta = t("stoe.res.votes", { n: res.total || 0 });
  else if (voted && res?.total) meta = t("stkp.poll.votes", { n: res.total });
  else if (interact && !interact.own) meta = t("stkp.poll.hint");
  return (
    <div className="ste-sk-card">
      <div className="ste-q">{q}</div>
      {opts.map((label, i) => {
        const mine = res && res.mine === i;
        const inner = (
          <>
            {pct ? <PollBar pct={pct[i]} /> : null}
            <span className="ste-op-l">
              {mine ? <EdIcon name="CheckCircle" weight="fill" /> : null}
              <span>{label}</span>
            </span>
            {pct ? <PollPct pct={pct[i]} /> : null}
          </>
        );
        const aria = pct ? t("stkp.poll.option", { label, pct: pct[i] }) : label;
        return can ? (
          <button key={i} type="button" className={`ste-op is-btn${mine ? " mine" : ""}${pct ? " res" : ""}`} {...ctl} onClick={(e) => { e.stopPropagation(); interact.onAnswer(layer.id, { choice: i }); }} aria-pressed={mine} aria-label={aria} data-testid={`ste-poll-${i}`}>
            {inner}
          </button>
        ) : (
          <div key={i} className={`ste-op${mine ? " mine" : ""}${pct ? " res" : ""}`} role="group" aria-label={aria}>{inner}</div>
        );
      })}
      {meta ? <div className="ste-meta">{meta}</div> : null}
      {interact ? <Live text={pct ? opts.map((l, i) => t("stkp.poll.option", { label: l, pct: pct[i] })).join(", ") : ""} /> : null}
    </div>
  );
}

function SliderArt({ layer, interact, t, sample }) {
  const q = layer.question || (sample ? t("stoe.stk.sample.slider") : "");
  const res = interact?.result || null;
  const answered = res && res.mine != null;
  const avg = res && res.average != null && (interact?.own || answered) ? res.average : null;
  // Own story: the knob sits on the average (the middle before anyone answers).
  const shown = interact?.own ? (avg != null ? avg : 50) : null;
  const [val, setVal] = useState(answered ? res.mine : 50);
  const [drag, setDrag] = useState(false);
  const [queued, setQueued] = useState(false);
  const g = useRef({ x: 0, moved: false, start: 50, timer: 0, paused: false, down: false });
  useEffect(() => {
    if (answered) setVal(res.mine);
  }, [answered, res]);
  const typing = interact?.onTyping;
  const typingRef = useRef(typing);
  typingRef.current = typing;
  useEffect(() => () => {
    window.clearTimeout(g.current.timer);
    // Gone mid-drag (next story, viewer closed): never leave the story paused.
    if (g.current.paused) typingRef.current?.(false);
  }, []);
  const pend = Boolean(interact?.pending?.[layer.id]);
  const can = Boolean(interact && !interact.own && interact.ready && !answered && !pend);
  // The story holds still while the knob is held and until the value is sent.
  const pause = useCallback((on) => {
    g.current.paused = on;
    typing?.(on);
  }, [typing]);
  const send = useCallback((v) => {
    window.clearTimeout(g.current.timer);
    setQueued(false);
    Promise.resolve(interact?.onAnswer(layer.id, { value: v })).finally(() => pause(false));
  }, [interact, layer.id, pause]);
  const down = (e) => {
    e.stopPropagation();
    window.clearTimeout(g.current.timer);
    setQueued(false);
    g.current.x = e.clientX;
    g.current.moved = false;
    g.current.start = val;
    g.current.down = true;
    setDrag(true);
    pause(true);
  };
  // A ref, not the state: pointer events can arrive before React re-renders with drag = true.
  const move = (e) => {
    if (g.current.down && Math.abs(e.clientX - g.current.x) > DRAG_PX) g.current.moved = true;
  };
  const up = (e) => {
    e.stopPropagation();
    if (!g.current.down) return;
    g.current.down = false;
    setDrag(false);
    const v = Number(e.currentTarget.value);
    // A tap (no real drag) is not an answer: put the knob back where it was.
    if (!g.current.moved) {
      setVal(g.current.start);
      pause(false);
      return;
    }
    setQueued(true);
    g.current.timer = window.setTimeout(() => send(v), SLIDER_SEND_MS);
  };
  const icon = <EdIcon name={SLIDER_ICON[layer.icon] || "Fire"} weight="fill" />;
  const v = shown != null ? shown : val;
  let meta = null;
  if (interact?.own) meta = avg != null ? `${t("stoe.res.average", { n: avg })} · ${t("stoe.res.people", { n: res.total || 0 })}` : interact.loaded ? t("stoe.res.none") : null;
  else if (answered) meta = avg != null ? t("stkp.slider.result", { mine: res.mine, avg, n: res.total || 1 }) : t("stoe.res.answered");
  else if (pend) meta = t("stkp.slider.sending");
  else if (interact) meta = drag || queued ? t("stkp.slider.release") : t("stkp.slider.hint");
  return (
    <div className={`ste-sk-card${drag ? " is-drag" : ""}${answered ? " is-done" : ""}`}>
      <div className="ste-q">{q}</div>
      <div className="ste-rng" style={{ "--v": `${v}%` }}>
        <i className="ste-rng-fill" />
        {avg != null ? <i className="ste-rng-avg" style={{ left: `${avg}%` }} title={t("stoe.res.average", { n: avg })} /> : null}
        <span className="ste-rng-knob">{icon}</span>
        {drag || queued || pend ? <span className="ste-rng-tip" aria-hidden="true">{`%${v}`}</span> : null}
        {can ? (
          <input
            type="range"
            className="ste-range"
            min="0"
            max="100"
            value={val}
            {...ctl}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            onChange={(e) => setVal(Number(e.target.value))}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") {
                e.preventDefault();
                send(Number(e.currentTarget.value));
              }
            }}
            aria-label={q || t("stoe.stk.slider")}
            aria-valuetext={t("stkp.slider.value", { n: val })}
            aria-describedby={undefined}
            data-testid="ste-slider"
          />
        ) : null}
      </div>
      {meta ? <div className="ste-meta" data-testid="ste-slider-meta">{meta}</div> : null}
      {interact ? <Live text={answered && avg != null ? t("stkp.slider.result", { mine: res.mine, avg, n: res.total || 1 }) : ""} /> : null}
    </div>
  );
}

function QuestionArt({ layer, interact, t, owner, sample }) {
  const q = layer.prompt || (sample ? t("stoe.stk.sample.question") : "");
  const res = interact?.result || null;
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const pend = Boolean(interact?.pending?.[layer.id]);
  const can = Boolean(interact && !interact.own && interact.ready);
  const send = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const v = text.trim();
    if (!v || pend) return;
    interact.onAnswer(layer.id, { text: v }).then?.((ok) => {
      if (ok !== false) {
        setOpen(false);
        setText("");
      }
    });
  };
  let field;
  if (interact?.own) field = <div className="ste-in">{t("stoe.res.answers", { n: res?.total || 0 })}</div>;
  else if (can && open) {
    field = (
      <form className="ste-in-form" onSubmit={send} {...ctl} onClick={stop}>
        <input
          autoFocus
          maxLength={200}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => interact.onTyping?.(true)}
          onBlur={() => interact.onTyping?.(false)}
          placeholder={t("stoe.stk.answerPh")}
          aria-label={q || t("stoe.stk.question")}
          data-testid="ste-question-input"
        />
        <button type="submit" disabled={!text.trim() || pend} aria-label={t("stoe.send")}>
          <EdIcon name="PaperPlaneRight" weight="fill" />
        </button>
      </form>
    );
  } else if (res && res.mine) {
    // Sent: a green line; tapping it writes a new answer (the server keeps one per person).
    field = can ? (
      <button type="button" className="ste-in done is-btn" {...ctl} onClick={(e) => { e.stopPropagation(); setText(String(res.mine || "")); setOpen(true); }} data-testid="ste-question-done">
        <EdIcon name="CheckCircle" weight="fill" />
        <span>{t("stkp.question.sent")}</span>
        <span className="ste-in-sub">{t("stoe.edit")}</span>
      </button>
    ) : <div className="ste-in done"><EdIcon name="CheckCircle" weight="fill" /><span>{t("stkp.question.sent")}</span></div>;
  } else if (can) {
    field = (
      <button type="button" className="ste-in is-btn" {...ctl} onClick={(e) => { e.stopPropagation(); setOpen(true); }} data-testid="ste-question-open">
        {t("stoe.stk.answerPh")}
      </button>
    );
  } else field = <div className="ste-in">{t("stoe.stk.answerPh")}</div>;
  const name = String(owner?.displayName || owner?.display_name || owner?.username || "");
  return (
    <div className="ste-sk-card has-av">
      <div className="ste-av">
        {owner ? <Avatar user={owner} name={name} size={64} frame={false} animate="never" /> : <span>{(name || "?").slice(0, 1).toUpperCase()}</span>}
      </div>
      <div className="ste-q">{q}</div>
      {field}
      {interact ? <Live text={res && res.mine ? t("stkp.question.sent") : ""} /> : null}
    </div>
  );
}

function CountdownArt({ layer, t, live, interact }) {
  const now = useTick(live, 1000);
  const p = countdownParts(layer.endsAt, now);
  const cells = p.d > 0 ? [[p.d, "d"], [p.h, "h"], [p.m, "m"]] : [[p.h, "h"], [p.m, "m"], [p.s, "s"]];
  const res = interact?.result || null;
  const on = Boolean(res && res.mine);
  const pend = Boolean(interact?.pending?.[layer.id]);
  // Hatırlat only where the backend can remind (features.remind), never on your own story.
  const canRemind = Boolean(interact && !interact.own && interact.features?.remind && !p.done);
  return (
    <div className="ste-sk-card cd">
      <div className="ste-hd">{layer.title || t("stoe.stk.sample.countdown")}</div>
      {p.done ? (
        <div className="ste-cd-done">{t("stoe.stk.countdownDone")}</div>
      ) : (
        <>
          <div className="ste-digits">{cells.map(([v, k]) => <span key={k}>{String(v).padStart(2, "0")}</span>)}</div>
          <div className="ste-dl">{cells.map(([, k]) => <span key={k}>{t(`stoe.stk.unit.${k}`)}</span>)}</div>
        </>
      )}
      {canRemind ? (
        <button
          type="button"
          className={`ste-cd-rem${on ? " on" : ""}`}
          {...ctl}
          disabled={pend}
          aria-pressed={on}
          aria-label={on ? t("stkp.countdown.offA11y") : t("stkp.countdown.remind")}
          onClick={(e) => {
            e.stopPropagation();
            if (on) interact.onLeave(layer.id);
            else interact.onAnswer(layer.id, { remind: true });
          }}
          data-testid="ste-countdown-remind"
        >
          <EdIcon name="Bell" weight={on ? "fill" : "bold"} />
          <span>{on ? t("stkp.countdown.on") : t("stkp.countdown.remind")}</span>
        </button>
      ) : null}
    </div>
  );
}

/** Re-render once when the invite changes phase (start, start + 2 h); only while on screen. */
function usePhaseClock(layer, story, on) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!on) return undefined;
    const start = voiceStart(layer, story);
    if (start == null) return undefined;
    const now = Date.now();
    const next = [start, start + LIVE_MS].find((x) => x > now);
    if (next == null) return undefined;
    const id = window.setTimeout(() => setN((n) => n + 1), Math.min(2 ** 31 - 1, next - now + 250));
    return () => window.clearTimeout(id);
  }, [layer, story, on]);
}

function VoiceArt({ layer, interact, t, story, owner, live }) {
  const { locale } = useLocale();
  usePhaseClock(layer, story, live || Boolean(interact));
  const res = interact?.result || null;
  const own = Boolean(interact?.own);
  const view = voiceView({ layer, story, result: res, own, now: Date.now(), features: interact?.features || null });
  const pend = interact?.pending?.[layer.id] || null;
  const title = layer.title || t("stoe.stk.sample.voiceTitle");
  const start = voiceStart(layer, story);
  const time = start != null ? formatTime(start, locale, { hour: "2-digit", minute: "2-digit" }) : layer.at || "";
  const timeAt = locale === "tr" ? trLocativeTime(time) : time;
  const faces = own ? (res?.people || []).map((p) => p.user) : res?.faces || [];
  const n = view.total;
  // Joined just now (optimistic or answered): the ✓ morph + one green glow.
  const [flash, setFlash] = useState(false);
  const wasJoined = useRef(view.joined);
  useEffect(() => {
    if (view.joined && !wasJoined.current) {
      setFlash(true);
      const id = window.setTimeout(() => setFlash(false), 700);
      wasJoined.current = true;
      return () => window.clearTimeout(id);
    }
    wasJoined.current = view.joined;
    return undefined;
  }, [view.joined]);

  const head = view.state === "joined" ? t("stkp.voice.joined") : view.state === "owner" && time ? `${title} · ${time}` : title;
  let line = null;
  if (!interact) line = [time ? <span key="c" className="ste-vt"><EdIcon name="Clock" weight="bold" />{time}</span> : null, <span key="h">{t("stkp.voice.host")}</span>];
  else if (view.line === "ended") line = <span>{time ? t("stkp.voice.endedAt", { time }) : t("stkp.voice.ended")}</span>;
  else if (view.line === "remind") line = [<Faces key="f" users={faces} />, <span key="r">{t("stkp.voice.remind", { time: timeAt })}</span>];
  else if (view.line === "count") {
    line = [
      view.chip === "live" ? <span key="l" className="ste-chip-live">{t("stkp.voice.live")}</span> : null,
      <Faces key="f" users={faces} />,
      // "Henüz katılan yok" only once the totals are in (never a flash of it while they load).
      <span key="n">{n ? t(view.chip === "live" ? "stkp.voice.people" : "stkp.voice.count", { n }) : interact.loaded ? t("stkp.voice.noOne") : t("stkp.voice.host")}</span>,
    ];
  }
  else if (view.line === "time") {
    line = [
      <span key="c" className="ste-vt"><EdIcon name="Clock" weight="bold" />{time}</span>,
      n ? <span key="d" className="ste-vdot">·</span> : null,
      n ? <Faces key="f" users={faces} /> : null,
      n ? <span key="n">{t("stkp.voice.people", { n })}</span> : null,
    ];
  } else {
    line = [
      view.chip === "live" ? <span key="l" className="ste-chip-live">{t("stkp.voice.live")}</span> : null,
      <Faces key="f" users={faces} />,
      <span key="h">{n ? t("stkp.voice.people", { n }) : t("stkp.voice.host")}</span>,
    ];
  }

  const enter = async (e) => {
    e.stopPropagation();
    if (!view.joined) {
      const ok = await interact.onAnswer(layer.id, { join: true, ...(start != null ? { startsAt: new Date(start).toISOString() } : {}) });
      if (ok === false) return;
    }
    interact.onEnterVoice?.(owner);
  };
  let btn = null;
  if (interact && view.action) {
    const common = { type: "button", ...ctl, disabled: Boolean(pend) || (!interact.ready && view.action !== "results"), "aria-busy": pend ? "true" : undefined };
    if (view.action === "join") {
      btn = (
        <button {...common} className="ste-join" onClick={(e) => { e.stopPropagation(); interact.onAnswer(layer.id, { join: true, ...(start != null ? { startsAt: new Date(start).toISOString() } : {}) }); }} data-testid="ste-voice-join">
          {t("stkp.voice.join")}
        </button>
      );
    } else if (view.action === "leave") {
      btn = (
        <button {...common} className="ste-join ghost" onClick={(e) => { e.stopPropagation(); interact.onLeave(layer.id); }} data-testid="ste-voice-leave">
          {t("stkp.voice.leave")}
        </button>
      );
    } else if (view.action === "enter") {
      btn = (
        <button {...common} className="ste-join live" onClick={enter} data-testid="ste-voice-enter">
          <EdIcon name="Microphone" weight="fill" />
          {t("stkp.voice.enter")}
        </button>
      );
    } else if (view.action === "results" && interact.onOpenResults) {
      btn = (
        <button {...common} className="ste-join ghost" onClick={(e) => { e.stopPropagation(); interact.onOpenResults(layer.id); }} data-testid="ste-voice-see">
          {t("stkp.voice.see")}
        </button>
      );
    }
  }
  const iconName = view.state === "joined" ? "Check" : view.state === "ended" ? "MicrophoneSlash" : "Microphone";
  return (
    <div className={`ste-sk-voice st-${view.state}${pend ? " is-pend" : ""}${flash ? " is-flash" : ""}`} data-state={view.state} data-testid="ste-voice">
      <span className={`ste-vi${view.state === "joined" ? " ok" : ""}`} key={iconName}><EdIcon name={iconName} weight={view.state === "joined" ? "bold" : "fill"} /></span>
      <div className="ste-vb">
        <b>
          <span className="ste-vh">{head}</span>
        </b>
        <small>{line}</small>
      </div>
      {btn}
      {interact ? <Live text={view.joined ? t("stkp.voice.didJoin") : ""} /> : null}
    </div>
  );
}

/** One sticker. story = { createdAt } (clock / date), owner = the author (question avatar). */
export function StickerArt({ layer, story = null, owner = null, interact = null, live = false, sample = true }) {
  const { t, locale } = useLocale();
  const copy = useBadgeCopy();
  const style = layer.style || "color";
  const at = Date.parse(story?.createdAt || "") || Date.now();
  let body = null;
  switch (layer.kind) {
    case "mention": {
      const name = layer.name || t("stoe.stk.mentionPh");
      const inner = (
        <>
          <EdIcon name="At" weight="bold" />
          <b>{name}</b>
        </>
      );
      // Viewer: the mention opens that person's profile (Instagram); elsewhere it is a label.
      body = interact?.onMention && layer.userId ? (
        <button type="button" className="ste-sk-men is-btn" {...ctl} onClick={(e) => { e.stopPropagation(); interact.onMention({ id: layer.userId, displayName: layer.name || "" }); }} aria-label={t("stkp.mention.open", { name })} data-testid="ste-mention">
          {inner}
        </button>
      ) : <div className="ste-sk-men">{inner}</div>;
      break;
    }
    case "question":
      body = <QuestionArt layer={layer} interact={interact} t={t} owner={owner} sample={sample} />;
      break;
    case "poll":
      body = <PollArt layer={layer} interact={interact} t={t} sample={sample} />;
      break;
    case "slider":
      body = <SliderArt layer={layer} interact={interact} t={t} sample={sample} />;
      break;
    case "countdown":
      body = <CountdownArt layer={layer} t={t} live={live} interact={interact} />;
      break;
    case "voice":
      body = <VoiceArt layer={layer} interact={interact} t={t} story={story} owner={owner} live={live} />;
      break;
    case "now":
      body = (
        <div className="ste-sk-now">
          <span className={layer.act === "game" ? "game" : ""}><EdIcon name={layer.act === "game" ? "GameController" : "MusicNotes"} weight="fill" /></span>
          <div>
            <b>{layer.title}</b>
            <small>{[layer.subtitle, t("stoe.stk.nowLive")].filter(Boolean).join(" · ")}</small>
          </div>
        </div>
      );
      break;
    case "streak":
      body = (
        <div className="ste-sk-streak">
          <StreakFlame tier={Number(layer.tier) || 0} size={40} />
          <span>{Number(layer.count) || 0}</span>
        </div>
      );
      break;
    case "badge": {
      // Tier + serial under the art ("EFSANEVİ · #0042"); never the name again (#001's art already
      // says it, the old sticker read "#001 / #001").
      const tierLabel = copy.tierLabel(layer.tier || layer.badgeId);
      const label = [tierLabel ? upper(tierLabel, locale) : "", Number(layer.serial) > 0 ? storySerial(layer.serial) : ""].filter(Boolean).join(" · ");
      body = (
        <div className={`ste-sk-badge${layer.tier ? ` t-${layer.tier}` : ""}`}>
          <SpecialBadgeIcon id={layer.badgeId} size={80} />
          {label ? <b>{label}</b> : null}
        </div>
      );
      break;
    }
    case "clock":
      body = <div className="ste-sk-time">{formatTime(at, locale, { hour: "2-digit", minute: "2-digit" })}</div>;
      break;
    case "date":
      body = (
        <div className="ste-sk-date">
          <i>{upper(formatDate(at, locale, { month: "short" }).replace(/\.$/, ""), locale)}</i>
          <span>{formatDate(at, locale, { day: "numeric" })}</span>
        </div>
      );
      break;
    case "word":
      body = <div className="ste-sk-word" style={{ background: layer.color, color: inkFor(layer.color) }}>{layer.text}</div>;
      break;
    case "deco":
      body = <div className="ste-sk-deco" style={{ color: layer.color }}><EdIcon name={DECO_ICON[layer.icon] || "Heart"} weight="fill" /></div>;
      break;
    default:
      return null;
  }
  return <div className={`ste-sk k-${layer.kind} s-${style}`}>{body}</div>;
}

/**
 * The drawing: strokes in order; Silgi strokes mask everything drawn before them (only the
 * drawing, never the photo or the other layers). Neon = a glow under a white core.
 */
export function DrawArt({ layer }) {
  const raw = useId().replace(/[^a-zA-Z0-9]/g, "");
  const tree = useMemo(() => {
    let content = [];
    let masks = [];
    (layer.strokes || []).forEach((s, i) => {
      const d = strokePath(s.pts || []);
      if (!d) return;
      const w = strokeWidth(s.size, s.brush);
      if (s.brush === "eraser") {
        const id = `${raw}m${i}`;
        masks.push(
          <mask key={id} id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="1000" height={DRAW_H}>
            <rect x="0" y="0" width="1000" height={DRAW_H} fill="#fff" />
            <path d={d} stroke="#000" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </mask>,
        );
        content = [<g key={`g${i}`} mask={`url(#${id})`}>{content}</g>];
        return;
      }
      if (s.brush === "neon") {
        content.push(
          <g key={i}>
            <path d={d} stroke={s.color} strokeWidth={w * 2.2} strokeLinecap="round" strokeLinejoin="round" fill="none" opacity="0.55" filter={`url(#${raw}glow)`} />
            <path d={d} stroke="#FFFFFF" strokeWidth={Math.max(2, w * 0.45)} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </g>,
        );
        return;
      }
      if (s.brush === "marker") {
        content.push(<path key={i} d={d} stroke={s.color} strokeWidth={w} strokeLinecap="butt" strokeLinejoin="round" fill="none" opacity="0.5" />);
        return;
      }
      content.push(<path key={i} d={d} stroke={s.color} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" fill="none" />);
    });
    return { content, masks };
  }, [layer.strokes, raw]);
  return (
    <svg className="ste-draw" viewBox={`0 0 1000 ${DRAW_H}`} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <filter id={`${raw}glow`} x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="12" /></filter>
        {tree.masks}
      </defs>
      {tree.content}
    </svg>
  );
}

/** One layer's look (no position). */
export function LayerArt({ layer, story, owner, interact, live, sample }) {
  if (layer.type === "text") return <TextArt layer={layer} />;
  if (layer.type === "sticker") return <StickerArt layer={layer} story={story} owner={owner} interact={interact} live={live} sample={sample} />;
  if (layer.type === "draw") return <DrawArt layer={layer} />;
  return null;
}

/**
 * Every layer of a story, positioned. interact = { own, ready, pending: { [id]: kind },
 * features: { leave, remind }, results: { [id]: result }, onAnswer(id, answer) -> Promise<boolean>,
 * onLeave(id), onTyping(bool), onMention(user), onEnterVoice(owner), onOpenResults(id) } in the
 * viewer; null elsewhere. live = countdowns tick (the story is on screen). enter = the stickers
 * rise in one after another (60 ms apart) when this story opens.
 */
export default function StoryLayers({ layers, story = null, owner = null, interact = null, live = false, enter = false, className = "" }) {
  const { t } = useLocale();
  const list = useMemo(() => normalizeLayers(layers), [layers]);
  if (!list.length) return null;
  let order = 0;
  return (
    <div key={enter ? `e-${story?.id || ""}` : "still"} className={`ste-layers${enter ? " is-enter" : ""}${className ? ` ${className}` : ""}`}>
      {list.map((l) => {
        if (l.type === "draw") return <DrawArt key={l.id} layer={l} />;
        const it = interact ? { ...interact, result: interact.results?.[l.id] || null } : null;
        const art = <LayerArt layer={l} story={story} owner={owner} interact={it} live={live} sample={false} />;
        // Own story: a poll / slider / question opens who answered what (Instagram); the voice
        // invite has its own Gör button.
        const opens = Boolean(interact?.own && interact.onOpenResults && l.type === "sticker" && ANSWERABLE.has(l.kind) && l.kind !== "voice");
        const hit = Boolean(interact && l.type === "sticker" && HIT_KINDS.has(l.kind));
        const style = { ...layerStyle(l), "--i": order };
        order += 1;
        return (
          <div key={l.id} className={`ste-ly t-${l.type}${l.kind ? ` k-${l.kind}` : ""}${hit ? " is-hit" : ""}`} style={style} data-layer={l.id} {...(hit ? ctl : {})}>
            {opens ? (
              <button
                type="button"
                className="ste-own-open"
                {...ctl}
                onClick={(e) => {
                  e.stopPropagation();
                  interact.onOpenResults(l.id);
                }}
                aria-label={t("stoe.res.tab")}
                data-testid="ste-own-open"
              >
                {art}
              </button>
            ) : art}
          </div>
        );
      })}
    </div>
  );
}
