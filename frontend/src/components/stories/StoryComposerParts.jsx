/**
 * Pieces of the story composer (draft B, docs/design/in-app-stories/draft-b-composer.png):
 * the editable caption on the canvas, the panels of the right column and the pickers for the
 * streak / badge / now cards. Pure presentation; StoryComposer owns the state.
 */
import { useRef } from "react";
import Avatar from "../ui/Avatar.jsx";
import { SpecialBadgeIcon } from "../badges/specialBadgeArt.jsx";
import { StreakFlame } from "../streaks/StreakIcons.jsx";
import { TIERS as STREAK_TIERS } from "../../lib/dmStreakModel.js";
import { CAPTION_COLORS, CAPTION_STYLES, TEXT_BGS, TEXT_FONTS, captionColor, normalizeCaption } from "../../lib/stories/viewerModel.js";
import { CAPTION_MAX, TEXT_MAX, moveCaption, pinchCaption, handleCaption, nudgeCaption } from "../../lib/stories/composerModel.js";
import { StoryCaption } from "./StoryCards.jsx";
import { IcFlip, IcMusic, IcGame } from "./storyIcons.jsx";

const nameOf = (u) => String(u?.displayName || u?.display_name || u?.username || "").trim();

/**
 * The caption on the canvas: drag to move, the corner dot (desktop) or two fingers to resize
 * and rotate, arrow keys / +- / [ ] when focused.
 */
export function CaptionEditor({ caption, onChange, canvasRef, selected, onSelect, t }) {
  const boxRef = useRef(null);
  const pointers = useRef(new Map());
  const start = useRef(null);
  const hStart = useRef(null);
  const c = normalizeCaption(caption);
  if (!c) return null;

  const rect = () => canvasRef.current?.getBoundingClientRect() || { left: 0, top: 0, width: 1, height: 1 };

  const onDown = (e) => {
    e.stopPropagation();
    onSelect?.();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    start.current = { cap: { ...caption, ...c }, pts: pts.map((p) => ({ ...p })), last: { x: e.clientX, y: e.clientY }, mode: pts.length >= 2 ? "pinch" : "move" };
  };
  const onMove = (e) => {
    if (!pointers.current.has(e.pointerId) || !start.current) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    const r = rect();
    if (start.current.mode === "pinch" && pts.length >= 2 && start.current.pts.length >= 2) {
      const [a0, b0] = start.current.pts;
      onChange(pinchCaption(start.current.cap, a0, b0, pts[0], pts[1]));
    } else if (start.current.mode === "move") {
      const dx = e.clientX - start.current.last.x;
      const dy = e.clientY - start.current.last.y;
      start.current.last = { x: e.clientX, y: e.clientY };
      onChange((prev) => moveCaption(prev, dx, dy, r.width, r.height));
    }
  };
  const onUp = (e) => {
    pointers.current.delete(e.pointerId);
    if (!pointers.current.size) start.current = null;
    else if (start.current) {
      // One finger left: keep moving from here.
      const [p] = [...pointers.current.values()];
      start.current = { cap: start.current.cap, pts: [p], last: { ...p }, mode: "move" };
    }
  };

  // Corner handle: scale + rotate around the caption centre.
  const onHandleDown = (e) => {
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const b = boxRef.current.getBoundingClientRect();
    hStart.current = { cap: { ...caption, ...c }, cx: b.left + b.width / 2, cy: b.top + b.height / 2, p0: { x: e.clientX, y: e.clientY } };
  };
  const onHandleMove = (e) => {
    const h = hStart.current;
    if (!h) return;
    onChange(handleCaption(h.cap, h.cx, h.cy, h.p0, { x: e.clientX, y: e.clientY }));
  };
  const onHandleUp = () => {
    hStart.current = null;
  };

  const onKey = (e) => {
    const map = {
      ArrowLeft: { dx: -0.01 }, ArrowRight: { dx: 0.01 }, ArrowUp: { dy: -0.01 }, ArrowDown: { dy: 0.01 },
      "+": { scale: 0.1 }, "=": { scale: 0.1 }, "-": { scale: -0.1 }, "[": { rotate: -5 }, "]": { rotate: 5 },
    };
    const step = map[e.key];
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
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onKeyDown={onKey}
      data-testid="stv-caption"
    >
      <StoryCaption caption={{ ...c, x: 0.5, y: 0.5, rotation: 0, scale: 1 }} style={{ position: "static", transform: "none" }} />
      {selected ? (
        <>
          <span className="stv-handle tl" aria-hidden="true" onPointerDown={onHandleDown} onPointerMove={onHandleMove} onPointerUp={onHandleUp} onPointerCancel={onHandleUp} />
          <span
            className="stv-handle br"
            role="presentation"
            title={t("stov.c.resizeCaption")}
            onPointerDown={onHandleDown}
            onPointerMove={onHandleMove}
            onPointerUp={onHandleUp}
            onPointerCancel={onHandleUp}
          />
        </>
      ) : null}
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

/** Textarea for a text story, drawn over the coloured canvas. */
export function TextEditor({ value, onChange, font, t, inputRef }) {
  const n = String(value || "").length;
  const size = n > 140 ? " xlong" : n > 70 ? " long" : "";
  return (
    <>
      <textarea
        ref={inputRef}
        className={`stv-textin f-${font}${size}`}
        value={value}
        maxLength={TEXT_MAX}
        placeholder={t("stov.c.panel.textPh")}
        onChange={(e) => onChange(e.target.value)}
        aria-label={t("stov.c.panel.text")}
        data-testid="stv-text-input"
      />
      <span className="stv-tcount" aria-hidden="true">{t("stov.c.panel.count", { n, max: TEXT_MAX })}</span>
    </>
  );
}
