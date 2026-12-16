/**
 * Story editor, draft A "Sağ ray" (docs/design/story-editor/BUILD_SPEC_A.md): how the layers of a
 * story look (text, stickers, the drawing). The composer canvas, Önizle, the viewer and its side
 * cards all draw through these components, so what the person makes is what friends see.
 * Sizes are cqw of the story (the parent is a size container). Interactive stickers (poll,
 * slider, question, voice invite) answer only when `interact` is given (the viewer).
 */
import { useEffect, useId, useMemo, useState } from "react";
import { useLocale } from "../../../context/LocaleContext";
import { formatTime, formatDate, upper } from "../../../i18n/format";
import { SpecialBadgeIcon } from "../../badges/specialBadgeArt.jsx";
import { StreakFlame } from "../../streaks/StreakIcons.jsx";
import {
  DECOS, DRAW_H, RESPONSE_KINDS, countdownParts, inkFor, normalizeLayers, pollPercents, solidBox, strokePath, strokeWidth,
} from "../../../lib/stories/layers.js";
import { EdIcon } from "../editor/editorIcons.jsx";

const ANSWERABLE = new Set(RESPONSE_KINDS);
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
/** Props for a control inside the story: the viewer's tap / hold layer never sees it. */
const ctl = { onPointerDown: stop, onPointerUp: stop, onClick: stop, onKeyDown: stop };

function PollArt({ layer, interact, t, sample }) {
  const q = layer.question || (sample ? t("stoe.stk.sample.poll") : "");
  const o = layer.options || ["", ""];
  const opts = [o[0] || t("stoe.stk.sample.yes"), o[1] || t("stoe.stk.sample.no")];
  const res = interact?.result || null;
  const showPct = Boolean(interact && (interact.own || (res && res.mine != null)) && res && res.counts);
  const pct = showPct ? pollPercents(res.counts) : null;
  const can = Boolean(interact && !interact.own && interact.ready && !interact.busy);
  return (
    <div className="ste-sk-card">
      <div className="ste-q">{q}</div>
      {opts.map((label, i) => {
        const mine = res && res.mine === i;
        const inner = (
          <>
            {pct ? <i className="ste-bar" style={{ width: `${pct[i]}%` }} /> : null}
            <span className="ste-op-l">{label}</span>
            {pct ? <b className="ste-op-p">{`%${pct[i]}`}</b> : null}
          </>
        );
        return can ? (
          <button key={i} type="button" className={`ste-op is-btn${mine ? " mine" : ""}${pct ? " res" : ""}`} {...ctl} onClick={(e) => { e.stopPropagation(); interact.onAnswer(layer.id, { choice: i }); }} aria-pressed={mine} data-testid={`ste-poll-${i}`}>
            {inner}
          </button>
        ) : (
          <div key={i} className={`ste-op${mine ? " mine" : ""}${pct ? " res" : ""}`}>{inner}</div>
        );
      })}
      {interact?.own && res ? <div className="ste-meta">{t("stoe.res.votes", { n: res.total || 0 })}</div> : null}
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
  const [val, setVal] = useState(answered ? res.mine : 62);
  useEffect(() => {
    if (answered) setVal(res.mine);
  }, [answered, res]);
  const can = Boolean(interact && !interact.own && interact.ready && !answered && !interact.busy);
  const icon = <EdIcon name={SLIDER_ICON[layer.icon] || "Fire"} weight="fill" />;
  return (
    <div className="ste-sk-card">
      <div className="ste-q">{q}</div>
      <div className="ste-rng" style={{ "--v": `${shown != null ? shown : val}%` }}>
        <i className="ste-rng-fill" />
        {avg != null ? <i className="ste-rng-avg" style={{ left: `${avg}%` }} title={t("stoe.res.average", { n: avg })} /> : null}
        <span className="ste-rng-knob">{icon}</span>
        {can ? (
          <input
            type="range"
            className="ste-range"
            min="0"
            max="100"
            value={val}
            {...ctl}
            onChange={(e) => setVal(Number(e.target.value))}
            onPointerUp={(e) => { e.stopPropagation(); interact.onAnswer(layer.id, { value: Number(e.currentTarget.value) }); }}
            onKeyUp={(e) => { e.stopPropagation(); if (e.key === "Enter") interact.onAnswer(layer.id, { value: Number(e.currentTarget.value) }); }}
            aria-label={q || t("stoe.stk.slider")}
            data-testid="ste-slider"
          />
        ) : null}
      </div>
      {avg != null ? <div className="ste-meta">{t("stoe.res.average", { n: avg })}{interact?.own ? ` · ${t("stoe.res.people", { n: res.total || 0 })}` : ""}</div> : null}
      {interact?.own && avg == null && interact.loaded ? <div className="ste-meta">{t("stoe.res.none")}</div> : null}
    </div>
  );
}

function QuestionArt({ layer, interact, t, owner, sample }) {
  const q = layer.prompt || (sample ? t("stoe.stk.sample.question") : "");
  const res = interact?.result || null;
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const can = Boolean(interact && !interact.own && interact.ready);
  const send = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const v = text.trim();
    if (!v || interact.busy) return;
    interact.onAnswer(layer.id, { text: v }).then?.((ok) => {
      if (ok !== false) {
        setOpen(false);
        setText("");
      }
    });
  };
  let field;
  if (interact?.own) field = <div className="ste-in">{t("stoe.res.answers", { n: res?.total || 0 })}</div>;
  else if (res && res.mine) field = <div className="ste-in done">{t("stoe.res.answered")}</div>;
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
        <button type="submit" disabled={!text.trim() || interact.busy} aria-label={t("stoe.send")}>
          <EdIcon name="PaperPlaneRight" weight="fill" />
        </button>
      </form>
    );
  } else if (can) {
    field = (
      <button type="button" className="ste-in is-btn" {...ctl} onClick={(e) => { e.stopPropagation(); setOpen(true); }} data-testid="ste-question-open">
        {t("stoe.stk.answerPh")}
      </button>
    );
  } else field = <div className="ste-in">{t("stoe.stk.answerPh")}</div>;
  return (
    <div className="ste-sk-card has-av">
      <div className="ste-av">{owner?.avatarUrl ? <img src={owner.avatarUrl} alt="" draggable={false} /> : <span>{String(owner?.displayName || owner?.username || "?").slice(0, 1).toUpperCase()}</span>}</div>
      <div className="ste-q">{q}</div>
      {field}
    </div>
  );
}

function CountdownArt({ layer, t, live }) {
  const now = useTick(live, 1000);
  const p = countdownParts(layer.endsAt, now);
  const cells = p.d > 0 ? [[p.d, "d"], [p.h, "h"], [p.m, "m"]] : [[p.h, "h"], [p.m, "m"], [p.s, "s"]];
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
    </div>
  );
}

function VoiceArt({ layer, interact, t }) {
  const res = interact?.result || null;
  const joined = Boolean(res && res.mine);
  const sub = [layer.title || t("stoe.stk.sample.voiceTitle"), layer.at].filter(Boolean).join(" · ");
  const can = Boolean(interact && !interact.own && interact.ready && !joined && !interact.busy);
  return (
    <div className="ste-sk-voice">
      <span className="ste-vi"><EdIcon name="Microphone" weight="fill" /></span>
      <div>
        <b>{joined ? t("stoe.stk.joined") : t("stoe.stk.voiceJoin")}</b>
        <small>{interact?.own && res ? `${sub} · ${t("stoe.res.joins", { n: res.total || 0 })}` : sub}</small>
      </div>
      {can ? (
        <button type="button" className="ste-join" {...ctl} onClick={(e) => { e.stopPropagation(); interact.onAnswer(layer.id, { join: true }); }} data-testid="ste-voice-join">
          {t("stoe.stk.join")}
        </button>
      ) : null}
    </div>
  );
}

/** One sticker. story = { createdAt } (clock / date), owner = the author (question avatar). */
export function StickerArt({ layer, story = null, owner = null, interact = null, live = false, sample = true }) {
  const { t, locale } = useLocale();
  const style = layer.style || "color";
  const at = Date.parse(story?.createdAt || "") || Date.now();
  let body = null;
  switch (layer.kind) {
    case "mention":
      body = (
        <div className="ste-sk-men">
          <EdIcon name="At" weight="bold" />
          <b>{layer.name || t("stoe.stk.mentionPh")}</b>
        </div>
      );
      break;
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
      body = <CountdownArt layer={layer} t={t} live={live} />;
      break;
    case "voice":
      body = <VoiceArt layer={layer} interact={interact} t={t} />;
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
    case "badge":
      body = (
        <div className="ste-sk-badge">
          <SpecialBadgeIcon id={layer.badgeId} size={80} />
          {layer.name ? <b>{layer.name}</b> : null}
        </div>
      );
      break;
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
 * Every layer of a story, positioned. interact = { own, ready, busy, results: { [id]: result },
 * onAnswer(id, answer) -> Promise<boolean>, onTyping(bool) } in the viewer; null elsewhere.
 * live = countdowns tick (the story is on screen).
 */
export default function StoryLayers({ layers, story = null, owner = null, interact = null, live = false, className = "" }) {
  const { t } = useLocale();
  const list = useMemo(() => normalizeLayers(layers), [layers]);
  if (!list.length) return null;
  return (
    <div className={`ste-layers${className ? ` ${className}` : ""}`}>
      {list.map((l) => {
        if (l.type === "draw") return <DrawArt key={l.id} layer={l} />;
        const it = interact ? { ...interact, result: interact.results?.[l.id] || null } : null;
        const art = <LayerArt layer={l} story={story} owner={owner} interact={it} live={live} sample={false} />;
        // Own story: a poll / slider / question / voice invite opens who answered what (Instagram).
        const opens = Boolean(interact?.own && interact.onOpenResults && l.type === "sticker" && ANSWERABLE.has(l.kind));
        return (
          <div key={l.id} className={`ste-ly t-${l.type}${l.kind ? ` k-${l.kind}` : ""}`} style={layerStyle(l)} data-layer={l.id}>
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
