/**
 * Pieces of the story composer (draft B, docs/design/in-app-stories/draft-b-composer.png):
 * the editable caption on the canvas, the panels of the right column and the pickers for the
 * streak / badge / now cards. Pure presentation; StoryComposer owns the state.
 */
import { useLayoutEffect, useRef, useState } from "react";
import Avatar from "../ui/Avatar.jsx";
import { SpecialBadgeIcon } from "../badges/specialBadgeArt.jsx";
import { StreakFlame } from "../streaks/StreakIcons.jsx";
import { TIERS as STREAK_TIERS } from "../../lib/dmStreakModel.js";
import { CAPTION_COLORS, CAPTION_STYLES, TEXT_BGS, TEXT_FONTS, captionColor, normalizeCaption, normalizeTextPos } from "../../lib/stories/viewerModel.js";
import { CAPTION_MAX, TEXT_MAX, handleCaption, nudgeCaption } from "../../lib/stories/composerModel.js";
import { createCanvasDrag } from "../../lib/stories/canvasDrag.js";
import { StoryCaption, textPosStyle } from "./StoryCards.jsx";
import { IcFlip, IcMusic, IcGame } from "./storyIcons.jsx";

const nameOf = (u) => String(u?.displayName || u?.display_name || u?.username || "").trim();

const NUDGE_KEYS = {
  ArrowLeft: { dx: -0.01 }, ArrowRight: { dx: 0.01 }, ArrowUp: { dy: -0.01 }, ArrowDown: { dy: 0.01 },
  "+": { scale: 0.1 }, "=": { scale: 0.1 }, "-": { scale: -0.1 }, "[": { rotate: -5 }, "]": { rotate: 5 },
};

/** React side of lib/stories/canvasDrag.js: one tracker per element, options refreshed each render. */
function useCanvasDrag({ get, onChange, canvasRef, onTap = null }) {
  const ref = useRef(null);
  if (!ref.current) ref.current = createCanvasDrag();
  const d = ref.current;
  d.opts = { get, onChange, onTap, rect: () => canvasRef.current?.getBoundingClientRect() || { left: 0, top: 0, width: 1, height: 1 } };
  return {
    onPointerDown: d.down,
    onPointerMove: d.move,
    onPointerUp: d.up,
    onPointerCancel: d.cancel,
    onLostPointerCapture: d.lost,
  };
}

/** The corner handle (desktop): scale + rotate around the centre of boxRef. */
function useCornerHandle({ get, onChange, boxRef }) {
  const hStart = useRef(null);
  const end = () => {
    hStart.current = null;
  };
  return {
    onPointerDown: (e) => {
      e.stopPropagation();
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      const b = boxRef.current.getBoundingClientRect();
      hStart.current = { cap: get(), cx: b.left + b.width / 2, cy: b.top + b.height / 2, p0: { x: e.clientX, y: e.clientY } };
    },
    onPointerMove: (e) => {
      const h = hStart.current;
      if (!h) return;
      onChange(handleCaption(h.cap, h.cx, h.cy, h.p0, { x: e.clientX, y: e.clientY }));
    },
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: (e) => {
      if (e.target === e.currentTarget) end();
    },
    // Keeps the focus where it is (the text being typed stays focused while it is turned).
    onMouseDown: (e) => e.preventDefault(),
  };
}

function Handles({ handle, title }) {
  return (
    <>
      <span className="stv-handle tl" aria-hidden="true" {...handle} />
      <span className="stv-handle br" role="presentation" title={title} {...handle} />
    </>
  );
}

/**
 * The caption on the canvas: drag to move, the corner dot (desktop) or two fingers to resize
 * and rotate, arrow keys / +- / [ ] when focused.
 */
export function CaptionEditor({ caption, onChange, canvasRef, selected, onSelect, t }) {
  const boxRef = useRef(null);
  const c = normalizeCaption(caption);
  const get = () => ({ ...caption, ...normalizeCaption(caption) });
  const drag = useCanvasDrag({ get, onChange, canvasRef });
  const handle = useCornerHandle({ get, onChange, boxRef });
  if (!c) return null;

  const onKey = (e) => {
    const step = NUDGE_KEYS[e.key];
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    onChange((prev) => nudgeCaption({ ...prev, ...normalizeCaption(prev) }, step));
  };

  return (
    <div
      ref={boxRef}
      className={`stv-capbox${selected ? " sel" : ""}`}
      style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%`, transform: `translate(-50%, -50%) rotate(${c.rotation}deg) scale(${c.scale})` }}
      role="button"
      tabIndex={0}
      aria-label={t("stov.c.moveCaption")}
      {...drag}
      onPointerDown={(e) => {
        e.stopPropagation();
        onSelect?.();
        drag.onPointerDown(e);
      }}
      onKeyDown={onKey}
      data-testid="stv-caption"
    >
      <StoryCaption caption={{ ...c, x: 0.5, y: 0.5, rotation: 0, scale: 1 }} style={{ position: "static", transform: "none" }} />
      {selected ? <Handles handle={handle} title={t("stov.c.resizeCaption")} /> : null}
    </div>
  );
}

export function ColorDots({ value, onPick, t, big = false, bg = false }) {
  if (bg) {
    return (
      <div className="stv-dots big" role="radiogroup" aria-label={t("stov.c.panel.bg")}>
        {TEXT_BGS.map((b, i) => (
          <button key={b.key} type="button" role="radio" aria-checked={value === b.key} aria-label={`${t("stov.c.panel.bg")} ${i + 1}`} className={`stv-dot${value === b.key ? " on" : ""}`} style={{ background: b.css }} onClick={() => onPick(b.key)} />
        ))}
      </div>
    );
  }
  const cur = captionColor(value).key;
  return (
    <div className={`stv-dots${big ? " big" : ""}`} role="radiogroup" aria-label={t("stov.c.panel.color")}>
      {CAPTION_COLORS.map((c, i) => (
        <button key={c.key} type="button" role="radio" aria-checked={cur === c.key} aria-label={`${t("stov.c.panel.color")} ${i + 1}`} className={`stv-dot${cur === c.key ? " on" : ""}`} style={{ background: c.hex }} onClick={() => onPick(c.key)} />
      ))}
    </div>
  );
}

export function Seg({ value, items, onPick, label }) {
  return (
    <div className="stv-segc" role="radiogroup" aria-label={label}>
      {items.map((it) => (
        <button key={it.key} type="button" role="radio" aria-checked={value === it.key} className={value === it.key ? "on" : ""} onClick={() => onPick(it.key)}>{it.label}</button>
      ))}
    </div>
  );
}

export function captionStyleItems(t) {
  const label = { label: t("stov.c.panel.label"), plain: t("stov.c.panel.plain"), accent: t("stov.c.panel.accent") };
  return CAPTION_STYLES.map((key) => ({ key, label: label[key] }));
}
export function fontItems(t) {
  const label = { bold: t("stov.c.panel.fontBold"), plain: t("stov.c.panel.fontPlain"), mono: t("stov.c.panel.fontMono") };
  return TEXT_FONTS.map((key) => ({ key, label: label[key] }));
}

/** Caption panel (photo / video): text, style, colour, media row. */
export function CaptionPanel({ caption, setCaption, media, onChangeMedia, onRemoveMedia, t, focusRef, colorOnly = false }) {
  const text = caption?.text || "";
  return (
    <>
      {colorOnly ? null : (
        <>
          <div className="stv-opt-h">{t("stov.c.panel.text")}<span>{t("stov.c.panel.count", { n: text.length, max: CAPTION_MAX })}</span></div>
          <input
            ref={focusRef}
            className="stv-cfield"
            value={text}
            maxLength={CAPTION_MAX}
            placeholder={t("stov.c.panel.captionPh")}
            onChange={(e) => {
              const v = e.target.value;
              setCaption((c) => ({ ...c, text: v }));
            }}
            aria-label={t("stov.c.panel.text")}
            data-testid="stv-caption-input"
          />
          <div className="stv-opt-sep" />
        </>
      )}
      <div className="stv-opt-h">{t("stov.c.panel.styleHead")}</div>
      <Seg value={caption?.style || "label"} items={captionStyleItems(t)} onPick={(style) => setCaption((c) => ({ ...c, style }))} label={t("stov.c.panel.styleHead")} />
      <div className="stv-opt-sep" />
      <div className="stv-opt-h">{t("stov.c.panel.color")}</div>
      <ColorDots value={caption?.color} onPick={(color) => setCaption((c) => ({ ...c, color }))} t={t} />
      {media && !colorOnly ? (
        <>
          <div className="stv-opt-sep" />
          <div className="stv-opt-h">{t("stov.c.panel.media")}</div>
          <div className="stv-crow" style={{ alignItems: "center", flexWrap: "wrap" }}>
            <button type="button" className="stv-cbtn" onClick={onChangeMedia}><IcFlip size={14} />{t("stov.c.panel.change")}</button>
            <button type="button" className="stv-cbtn" onClick={onRemoveMedia}>{t("stov.c.panel.remove")}</button>
          </div>
          <p className="stv-chint">{t("stov.c.panel.mediaNote")}</p>
        </>
      ) : null}
      {text && !colorOnly ? <p className="stv-chint">{t("stov.c.panel.captionHint")}</p> : null}
    </>
  );
}

export function TextPanel({ bg, setBg, font, setFont, t }) {
  return (
    <>
      <div className="stv-opt-h">{t("stov.c.panel.bg")}</div>
      <ColorDots bg value={bg} onPick={setBg} t={t} />
      <div className="stv-opt-sep" />
      <div className="stv-opt-h">{t("stov.c.panel.font")}</div>
      <Seg value={font} items={fontItems(t)} onPick={setFont} label={t("stov.c.panel.font")} />
      <p className="stv-chint">{t("stov.c.panel.captionHint")}</p>
    </>
  );
}

export function StreakList({ items, value, onPick, t }) {
  if (!items.length) return <p className="stv-chint">{t("stov.c.streakPick.empty")}</p>;
  return (
    <div role="radiogroup" aria-label={t("stov.c.panel.streak")}>
      {items.map((it) => {
        const tier = STREAK_TIERS[it.tier] || STREAK_TIERS[0];
        const on = value === it.peerId;
        return (
          <button key={it.peerId} type="button" role="radio" aria-checked={on} className={`stv-pk${on ? " on" : ""}`} onClick={() => onPick(it.peerId)}>
            <Avatar user={it.peer} name={nameOf(it.peer)} size={36} frame={false} animate="never" />
            <span className="stv-pk-t">
              <b>{t("stov.c.streakPick.with", { name: nameOf(it.peer) })}</b>
              <span>{t("stov.c.streakPick.days", { n: it.count, tier: t(`dms.tier.${tier.key}`) })}</span>
            </span>
            <StreakFlame tier={it.tier} size={26} />
            <span className="stv-radio" aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}

export function BadgeGrid({ items, value, onPick, copy, t }) {
  if (!items.length) return <p className="stv-chint">{t("stov.c.badgePick.empty")}</p>;
  return (
    <div className="stv-bgrid" role="radiogroup" aria-label={t("stov.c.panel.badge")}>
      {items.map((b) => {
        const on = value === b.id;
        return (
          <button key={b.id} type="button" role="radio" aria-checked={on} className={`stv-bcell${on ? " on" : ""}`} onClick={() => onPick(b.id)}>
            <SpecialBadgeIcon id={b.id} size={54} />
            <b>{copy.name(b.id)}</b>
            <span>{copy.tierLabel(b.id)}</span>
          </button>
        );
      })}
    </div>
  );
}

export function NowList({ now, t }) {
  if (!now) {
    return <p className="stv-chint">{t("stov.c.nowPick.empty")}</p>;
  }
  const game = now.type === "game";
  return (
    <>
      <div className={`stv-pk on stv-nowc${game ? " game" : ""}`} role="radio" aria-checked="true">
        <span className="stv-nowart">{game ? <IcGame size={22} weight="fill" /> : <IcMusic size={22} weight="fill" />}</span>
        <span className="stv-pk-t">
          <b>{now.title}</b>
          <span>{[now.subtitle, t(game ? "stov.c.nowPick.game" : "stov.c.nowPick.music")].filter(Boolean).join(" · ")}</span>
        </span>
        <span className="stv-radio" aria-hidden="true" />
      </div>
      <p className="stv-chint">{t("stov.c.nowPick.hint")}</p>
    </>
  );
}

/**
 * The text of a text story on the coloured canvas: a box placed like the caption
 * ({ x, y, scale, rotation }, drawn by the viewer through textPosStyle), holding the textarea.
 * Not typing: drag the text to move it, tap it to type, two fingers (phone) or the corner dots
 * (desktop) to resize and turn. Typing: the textarea works as usual (caret, selection); the
 * dashed frame around it and the corner dots still move / turn it. Alt + arrows / + - / [ ]
 * nudge it from the keyboard.
 */
export function TextEditor({ value, onChange, font, t, inputRef, pos, onPos, canvasRef, handles = true }) {
  const boxRef = useRef(null);
  const ownRef = useRef(null);
  const fieldRef = inputRef || ownRef;
  const [typing, setTyping] = useState(false);
  const p = normalizeTextPos(pos);
  const get = () => normalizeTextPos(pos);
  const drag = useCanvasDrag({
    get,
    onChange: onPos,
    canvasRef,
    // A tap starts typing: focus() inside the pointer handler, so the phone keyboard comes up.
    onTap: () => fieldRef.current?.focus(),
  });
  const handle = useCornerHandle({ get, onChange: onPos, boxRef });
  const n = String(value || "").length;
  const size = n > 140 ? " xlong" : n > 70 ? " long" : "";

  // Height follows the text: CSS field-sizing where the engine has it, else measured here
  // (again on resize, the font size is a share of the canvas).
  useLayoutEffect(() => {
    const el = fieldRef.current;
    if (!el || (typeof CSS !== "undefined" && CSS.supports?.("field-sizing", "content"))) return undefined;
    const fit = () => {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [value, font, size, fieldRef]);

  const onDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    // While typing, a press on the text itself is the textarea's (caret, selection).
    if (typing && e.target === fieldRef.current) return;
    e.stopPropagation();
    drag.onPointerDown(e);
  };
  const onKey = (e) => {
    const step = e.altKey ? NUDGE_KEYS[e.key] : null;
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    onPos((prev) => nudgeCaption(normalizeTextPos(prev), step));
  };

  return (
    <>
      <div
        ref={boxRef}
        className={`stv-tbox is-edit${typing ? " is-typing" : ""}`}
        style={textPosStyle(p)}
        {...drag}
        onPointerDown={onDown}
        onMouseDown={(e) => {
          // Dragging the frame while typing keeps the caret; a press on the text when not typing
          // waits for the tap instead of focusing at once.
          if (e.target !== fieldRef.current || !typing) e.preventDefault();
        }}
        title={typing ? undefined : t("stov.c.moveCaption")}
        data-testid="stv-text-box"
      >
        <span className="stv-tframe" aria-hidden="true" />
        <textarea
          ref={fieldRef}
          className={`stv-textin f-${font}${size}`}
          value={value}
          rows={1}
          maxLength={TEXT_MAX}
          placeholder={t("stov.c.panel.textPh")}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => setTyping(true)}
          onBlur={() => setTyping(false)}
          onKeyDown={onKey}
          aria-label={t("stov.c.panel.text")}
          data-testid="stv-text-input"
        />
        {handles ? <Handles handle={handle} title={t("stov.c.resizeCaption")} /> : null}
      </div>
      <span className="stv-tcount" aria-hidden="true">{t("stov.c.panel.count", { n, max: TEXT_MAX })}</span>
    </>
  );
}
