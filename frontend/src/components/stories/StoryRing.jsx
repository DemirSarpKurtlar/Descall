/**
 * Story ring around an existing avatar (draft B "Tam ekran", docs/design/in-app-stories/draft-b-rings.png).
 *
 *   <StoryRing userId={id} size={32}><Avatar size={32} ... /></StoryRing>
 *
 * - "none" (no visible story, not a friend, stories not ready): renders `children` untouched,
 *   so every list looks exactly like before stories.
 * - "unseen": thick 4-stop gradient ring (#2FC1FF > #587AF5 > #9B5CFF > #FF4FA3) + a soft glow.
 * - "close": an unseen close-friends story (close-friends draft A "Instagram gibi"): the same ring
 *   in green (#7CF2A6 > #2FD27A > #17B36A > #0E9C5E) with a slightly stronger glow.
 * - "seen" (also muted people): thin grey ring.
 * - "own": own ring; "own-none": the small brand "+" badge (only where `own` is passed);
 *   "uploading": dashed gradient ring that turns while the upload runs.
 *
 * mode "outside" (default): the avatar keeps its size and the ring sits `out` px around it
 * (no layout shift). mode "inset": `size` is the whole balloon (story strip); the caller
 * renders the avatar at `ringGeometry(size, { mode: "inset" }).inner`.
 *
 * A click on a ringed avatar opens the viewer (`openStoryViewer`); "own-none" opens the
 * composer only when `addOnClick` is set. Right click / long press is never touched, so the
 * existing profile / row menus keep working.
 */
import { memo, useId } from "react";
import { Play, Plus } from "../ui/Icon.jsx";
import { useT } from "../../context/LocaleContext";
import { CLOSE_RING_STOPS, RING_STOPS, ringGeometry, ringIsNew, ringOpensViewer, unseenCount } from "../../lib/stories/model";
import { openStoryComposer, openStoryViewer, useStoryPerson, useStoryRing } from "../../lib/stories/store";

export function RingSvg({ state, size, mode = "outside" }) {
  const g = ringGeometry(size, { mode });
  const raw = useId();
  const id = `sto${raw.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  if (state === "none" || state === "own-none") return null;
  const S = g.outer;
  const c = S / 2;
  const rr = c - g.w / 2;
  const seen = state === "seen";
  const close = state === "close";
  const stops = close ? CLOSE_RING_STOPS : RING_STOPS;
  return (
    <svg className="sto-ring-svg" viewBox={`0 0 ${S} ${S}`} aria-hidden="true" focusable="false">
      {seen ? null : (
        <defs>
          <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1">
            {stops.map((s, k) => (
              <stop key={s} offset={k / (stops.length - 1)} stopColor={s} />
            ))}
          </linearGradient>
          {g.glow && state !== "uploading" ? (
            <filter id={`${id}b`} x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation={close ? g.w : g.w * 1.2} />
            </filter>
          ) : null}
        </defs>
      )}
      {seen ? (
        <circle className="sto-ring-seen" cx={c} cy={c} r={c - g.seenW / 2 - (g.w - g.seenW) / 2} fill="none" strokeWidth={g.seenW} />
      ) : (
        <>
          {g.glow && state !== "uploading" ? (
            <circle className="sto-ring-glow" cx={c} cy={c} r={rr} fill="none" stroke={`url(#${id}g)`} strokeWidth={close ? g.w : g.w * 2.2} opacity={close ? "0.28" : "0.22"} filter={`url(#${id}b)`} />
          ) : null}
          <circle className={state === "uploading" ? "sto-ring-arc is-loading" : "sto-ring-arc"} cx={c} cy={c} r={rr} fill="none" stroke={`url(#${id}g)`} strokeWidth={g.w} />
        </>
      )}
    </svg>
  );
}

/** The brand "+" badge of "own-none" (draft: r = max(7, 17 % of the balloon), knocked out of the surface). */
export function PlusBadge({ size, mode = "outside", onClick, label }) {
  const g = ringGeometry(size, { mode });
  const S = g.outer;
  const c = S / 2;
  const br = Math.max(7, S * 0.17);
  const center = c + (c - br * 0.55) * 0.72;
  // Position relative to the wrapper (the avatar box in "outside" mode).
  const shift = mode === "outside" ? g.out : 0;
  const style = {
    width: br * 2,
    height: br * 2,
    left: center - br - shift,
    top: center - br - shift,
    "--sto-plus-knock": "2px",
  };
  const icon = <Plus size={Math.round(br * 1.24)} weight="bold" aria-hidden="true" />;
  if (!onClick) {
    return (
      <span className="sto-plus" style={style} aria-hidden="true">
        {icon}
      </span>
    );
  }
  return (
    <button
      type="button"
      className="sto-plus is-btn"
      style={style}
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
      }}
      onContextMenu={(e) => e.stopPropagation()}
    >
      {icon}
    </button>
  );
}

function StoryRing({ userId, size = 40, mode = "outside", own = false, addOnClick = false, plusButton = false, className = "", children, testId, onOpen, passive = false }) {
  const t = useT();
  const state = useStoryRing(userId);
  const showPlus = own && state === "own-none";
  if (state === "none" || (state === "own-none" && !showPlus)) return children;
  const g = ringGeometry(size, { mode });
  const opens = !passive && ringOpensViewer(state);
  const onClick = (e) => {
    if (opens) {
      e.preventDefault();
      e.stopPropagation();
      onOpen?.();
      openStoryViewer({ userId });
    } else if (showPlus && addOnClick) {
      e.preventDefault();
      e.stopPropagation();
      openStoryComposer();
    }
  };
  const style = mode === "inset" ? { width: size, height: size, "--sto-out": "0px" } : { "--sto-out": `${g.out}px` };
  return (
    <span
      className={`sto-ring is-${state} sto-ring--${mode}${opens ? " is-open" : ""} ${className}`.trim()}
      style={style}
      data-story-ring={state}
      data-testid={testId}
      title={opens ? t("sto.ring.open") : undefined}
      data-close={state === "close" ? "" : undefined}
      onClick={opens || (showPlus && addOnClick) ? onClick : undefined}
    >
      {children}
      <RingSvg state={state} size={size} mode={mode} />
      {showPlus ? <PlusBadge size={size} mode={mode} onClick={plusButton ? () => openStoryComposer() : null} label={t("sto.add")} /> : null}
    </span>
  );
}

/**
 * " · yeni hikâye" / " · 2 yeni hikâye" after a presence line (DM header, friends rows) while
 * the person has unseen stories. `count` shows the number (draft: Arkadaşlar rows).
 */
export function StoryNewTag({ userId, count = false, sep = " · ", className = "sto-new-tag" }) {
  const t = useT();
  const state = useStoryRing(userId);
  const person = useStoryPerson(userId);
  if (!ringIsNew(state)) return null;
  if (state === "close") return <span className={`${className} is-close`} data-testid="sto-new-tag">{sep}{t("clf.newTag")}</span>;
  const n = unseenCount(person);
  const text = count && n > 0 ? t("sto.newCount", { n }) : t("sto.newStory");
  return <span className={className} data-testid="sto-new-tag">{sep}{text}</span>;
}

/** Brand chip "2 yeni hikâye" (hover card). Renders nothing unless the person has unseen stories. */
export function StoryNewChip({ userId, className = "" }) {
  const t = useT();
  const state = useStoryRing(userId);
  const person = useStoryPerson(userId);
  if (state !== "unseen") return null;
  const n = Math.max(1, unseenCount(person));
  return (
    <button
      type="button"
      className={`sto-chip-new ${className}`.trim()}
      data-testid="sto-chip-new"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        openStoryViewer({ userId });
      }}
    >
      <Play size={12} weight="fill" aria-hidden="true" />
      {t("sto.newCount", { n })}
    </button>
  );
}

/** Primary "Hikâyeyi gör" button (profile window / sheet). Only while a story is visible. */
export function StorySeeButton({ userId, className = "", onOpen }) {
  const t = useT();
  const state = useStoryRing(userId);
  if (!ringOpensViewer(state)) return null;
  return (
    <button
      type="button"
      className={`sto-see-btn ${className}`.trim()}
      data-testid="sto-see"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onOpen?.();
        openStoryViewer({ userId });
      }}
    >
      <Play size={14} weight="fill" aria-hidden="true" />
      {t("sto.see")}
    </button>
  );
}

/**
 * Own user / voice panel subtitle: "Hikâye ekle" (opens the composer) while I have no story
 * and nothing else to say (no game). Returns null otherwise so the panel keeps its line.
 */
export function OwnStoryAddLine({ meId, className = "sto-own-add" }) {
  const t = useT();
  const state = useStoryRing(meId);
  if (state !== "own-none") return null;
  return (
    <button
      type="button"
      className={className}
      data-testid="sto-own-add"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        openStoryComposer();
      }}
    >
      {t("sto.panel.add")}
    </button>
  );
}

/**
 * Story editor draft A: the blue "+" left of the microphone in the user panel. Opens the composer
 * every time (a first, second or third story); shown only once the stories feed is ready.
 */
export function OwnStoryPlusButton({ meId, className = "sto-panel-add" }) {
  const t = useT();
  const state = useStoryRing(meId);
  if (state !== "own-none" && state !== "own" && state !== "uploading") return null;
  return (
    <button
      type="button"
      className={className}
      data-testid="sto-panel-add"
      aria-label={t("sto.panel.add")}
      title={t("sto.panel.add")}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        openStoryComposer();
      }}
    >
      <Plus size={16} weight="bold" aria-hidden="true" />
    </button>
  );
}

export function useOwnStoryAdd(meId) {
  return useStoryRing(meId) === "own-none";
}

export default memo(StoryRing);
