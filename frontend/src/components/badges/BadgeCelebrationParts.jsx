// Pieces of the "Rozet kazandın" popup (draft B): the collectible card, sparkles, the locked
// "Sıradaki" card, the story-size share preview and the real Descall mark / tile.
import { forwardRef } from "react";
import { DescallMark } from "../social/AdminBadge.jsx";
import { ART_BY_ID, SpecialBadgeIcon, tierPalette } from "./specialBadgeArt.jsx";
import { DESCALL_MARK_PATH, faceBackground, tierLook } from "../../lib/badgeCelebration.js";

/** The app tile, exactly frontend/public/brand/descall-mark.svg. */
export function DescallTile({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 1024 1024" aria-hidden="true" focusable="false" style={{ display: "block", flex: "none" }}>
      <rect x="0" y="0" width="1024" height="1024" rx="230" fill="#393C4D" />
      <path transform="translate(87.07 87.07) scale(8.5)" fill="#587AF5" d={DESCALL_MARK_PATH} />
    </svg>
  );
}

const STAR = "M12 1.5c.6 5.6 4.9 9.9 10.5 10.5-5.6.6-9.9 4.9-10.5 10.5C11.4 16.9 7.1 12.6 1.5 12 7.1 11.4 11.4 7.1 12 1.5z";
// Draft B positions, relative to the card's top-left (px at the 236 px card, scaled with it).
const SPARKS = [
  [-52, 42, 22, "#cfe0ff", 0.9], [268, 22, 16, "#ffe7a6", 1], [298, 182, 26, "#cfe0ff", 1.05], [-72, 222, 14, "#cfe0ff", 1.1],
  [-2, 332, 18, "#ffe7a6", 1.15], [248, 322, 12, "#cfe0ff", 1.2], [78, -28, 12, "#cfe0ff", 1], [188, -38, 9, "#ffe7a6", 1.12],
];

/** Stars that sparkle once around a card that just flipped (delays follow the flip). */
export function Sparkles({ offset = 0 }) {
  return SPARKS.map(([x, y, s, c, d], i) => (
    <span
      key={i}
      className="bcel-spk"
      aria-hidden="true"
      style={{ left: `${x / 16}em`, top: `${y / 16}em`, color: c, animationDelay: `${Math.max(0, d + offset)}s` }}
    >
      <svg width={`${s / 16}em`} height={`${s / 16}em`} viewBox="0 0 24 24"><path d={STAR} /></svg>
    </span>
  ));
}

/**
 * The collectible card: face (tier ribbon, serial, badge art, name, sub line, "DESCALL
 * ROZETİ" + mark, watermark mark, glint) and back (mark, "DOKUN, ÇEVİR").
 * state: "down" (closed) | "flip" (flips now, after `delay` s) | "open" (at rest).
 */
export const BadgeCard = forwardRef(function BadgeCard(
  { id, ribbon, serial, name, sub, footer, tapLabel, state = "open", delay = 0.35, wobble = false, width = 236, sparkles = false, sparkOffset = 0, onFlip, ariaLabel, artRef },
  ref,
) {
  const palette = tierPalette(id);
  const tl = tierLook(ART_BY_ID[id]?.tier);
  const down = state === "down";
  const cls = `bcel-card${down ? " is-down" : ""}${state === "flip" ? " is-flip" : ""}${down && wobble ? " is-wobble" : ""}`;
  const style = { "--w": `${width}px`, "--bcel-gl": tl.glow, "--bcel-delay": `${delay}s` };
  const inner = (
    <>
      <span className="bcel-card-in">
        <span className="bcel-face" style={{ background: faceBackground(palette) }} aria-hidden={down ? "true" : undefined}>
          <span className="bcel-face-top">
            <span className="bcel-rib" style={{ background: `linear-gradient(180deg,${tl.ribbon[0]},${tl.ribbon[1]})` }}>{ribbon}</span>
            <span className="bcel-ser">{serial}</span>
          </span>
          <span className="bcel-face-art" ref={artRef}><SpecialBadgeIcon id={id} size={128} label="" /></span>
          <span className="bcel-face-nm">{name}</span>
          <span className="bcel-face-sub">{sub || " "}</span>
          <span className="bcel-face-ft"><span>{footer}</span><DescallMark size={Math.round(width * 20 / 236)} /></span>
          <span className="bcel-face-wm"><DescallMark size={Math.round(width * 151 / 236)} /></span>
          <span className="bcel-glint" />
        </span>
        <span className="bcel-back" aria-hidden={down ? undefined : "true"}>
          <DescallMark size={Math.round(width * 108 / 236)} />
          {down && tapLabel ? <span className="bcel-back-q">{tapLabel}</span> : null}
        </span>
      </span>
      {sparkles ? <Sparkles offset={sparkOffset} /> : null}
    </>
  );
  if (down && onFlip) {
    return (
      <button ref={ref} type="button" className={cls} style={style} onClick={onFlip} aria-label={ariaLabel}>
        {inner}
      </button>
    );
  }
  return (
    <div ref={ref} className={cls} style={style} role="img" aria-label={ariaLabel}>
      {inner}
    </div>
  );
});

/** B5: the locked next automatic badge (dashed frame, greyed art, one-line hint, progress bar). */
export function LockedNext({ id, title, name, hint, progress }) {
  return (
    <div className="bcel-next" role="note">
      <span className="bcel-next-k">{title}</span>
      <span className="bcel-next-art"><SpecialBadgeIcon id={id} size={46} label="" /></span>
      <span className="bcel-next-nm">{name}</span>
      <small>{hint}</small>
      {progress ? (
        <span className="bcel-bar" aria-hidden="true"><i style={{ width: `${Math.round((progress.value / progress.max) * 100)}%` }} /></span>
      ) : null}
    </div>
  );
}

/** B1: the story-size share card as it will be saved (the PNG is drawn from the same data). */
export function StoryPreview({ card, title, line, url }) {
  return (
    <div className="bcel-story" aria-hidden="true">
      <span className="bcel-rays" />
      <BadgeCard {...card} state="open" width={170} />
      <div className="bcel-story-who">{title}<small>{line}</small></div>
      <div className="bcel-story-brand"><DescallTile size={18} />{url.replace(/^https:\/\//, "")}</div>
    </div>
  );
}
