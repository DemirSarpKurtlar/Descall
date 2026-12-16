/**
 * Story editor (draft A): a photo / video drawn with its edits (body.media): filter + intensity +
 * adjustments (CSS filter), crop zoom / pan, 90° turns, fine angle, mirror (CSS transform),
 * Sığdır / Doldur and the background behind a fitted picture (a blurred copy or a colour),
 * vignette. Without edits it is the plain picture, exactly as before the editor.
 */
import { filterCss, mediaTransform, vignetteOf, normalizeMedia } from "../../../lib/stories/layers.js";

/**
 * kind = "photo" | "video"; src / poster; edit = body.media (normalised here);
 * mediaRef gets the <video>; still = draw the poster of a video.
 */
export default function MediaFrame({ kind, src, poster = undefined, edit = null, mediaRef = null, muted = true, autoPlay = false, loop = false, onReady, onError, still = false, className = "" }) {
  const m = normalizeMedia(edit);
  const filter = m ? filterCss(m) : "none";
  const transform = m ? mediaTransform(m) : "none";
  const fit = m?.fit === "fit";
  const turned = m && (m.crop.rot === 90 || m.crop.rot === 270);
  const style = {};
  if (filter !== "none") style.filter = filter;
  if (transform !== "none") style.transform = transform;
  const cls = `stv-c-media${fit ? " contain" : ""}${turned ? " turned" : ""}${className ? ` ${className}` : ""}`;
  const back = m && fit ? (m.bg === "blur" ? "blur" : m.bg) : null;
  const pic = kind === "video" && !still ? (
    <video
      ref={mediaRef}
      className={cls}
      style={style}
      src={src}
      poster={poster}
      muted={muted}
      autoPlay={autoPlay}
      loop={loop}
      playsInline
      preload="auto"
      onLoadedData={onReady}
      onError={onError}
    />
  ) : (kind === "video" ? poster : src || poster) ? (
    <img className={cls} style={style} src={kind === "video" ? poster : src || poster} alt="" draggable={false} onLoad={onReady} onError={onError} />
  ) : null;
  const vig = m ? vignetteOf(m) : 0;
  const blurSrc = kind === "video" ? poster : src || poster;
  return (
    <>
      {back === "blur" && blurSrc ? (
        <img className="ste-mbg" src={blurSrc} alt="" draggable={false} aria-hidden="true" style={filter !== "none" ? { filter: `${filter} blur(24px)` } : undefined} />
      ) : back ? (
        <div className="ste-mbg solid" style={{ background: back === "blur" ? "#0b0c12" : back }} aria-hidden="true" />
      ) : null}
      {pic}
      {vig > 0 ? <div className="ste-vig" style={{ opacity: vig }} aria-hidden="true" /> : null}
    </>
  );
}
