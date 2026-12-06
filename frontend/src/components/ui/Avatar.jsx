import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { resolveAvatarUrl, resolveDisplayName } from "../../lib/userProfile";
import { getStaticAvatarFrame, isAnimatedAvatarUrl } from "../../lib/gifAvatar";
import { avatarEffectClass } from "./Cosmetics";
import { avatarEffectStyle } from "../../lib/avatarEffectGeometry.js";
import { avatarColor, avatarInitials, avatarKey } from "../../lib/avatarFallback.js";
import { Shop2FrameOverlay, shop2FrameSrc } from "../shop/Shop2Cosmetics.jsx";
import { avifSiblingUrl, preferAvif } from "../../lib/avifImage.js";

function imgIsReady(img) {
  return Boolean(img && img.complete && img.naturalWidth > 0);
}

// Pictures this page already painted once. A row that mounts again (DM list, chat
// switch, tab change) draws the photo in its first frame instead of initials while the
// fresh <img> decodes (Dec 2026 owner report: initials first on every platform).
const PAINTED_MAX = 600;
const painted = new Set();
export function rememberPaintedAvatar(src) {
  if (!src || typeof src !== "string" || src.startsWith("data:")) return;
  if (painted.has(src)) return;
  painted.add(src);
  if (painted.size > PAINTED_MAX) painted.delete(painted.values().next().value);
}
export function wasAvatarPainted(src) {
  return Boolean(src) && painted.has(src);
}
// Layout effects run before paint, so a cached picture never shows the letter for a frame.
const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Discord-like avatar.
 *
 * animate:
 *  - "hover" (default): GIFs play while hovered (message avatars)
 *  - "always": GIFs always loop (nav rail profile)
 *  - "speaking": GIFs play while isSpeaking is true (voice chat)
 *  - "never": never animate GIFs
 */
export function Avatar({
  name,
  size = 36,
  imageUrl,
  user,
  onClick,
  animate = "hover",
  isSpeaking = false,
  className = "",
  loading: loadingProp,
  frame = true,
}) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [staticFrame, setStaticFrame] = useState(null);
  const [useBareUrl, setUseBareUrl] = useState(false);
  // The smaller AVIF copy failed to load once: stay on the original for this URL.
  const [avifFailed, setAvifFailed] = useState(false);
  const [stickySrc, setStickySrc] = useState(null);
  const imgRef = useRef(null);
  const reduceMotion = useReducedMotion();

  const displayName = name || resolveDisplayName(user);
  // Fallback: two initials on a flat colour picked from the user id (ai-look 04).
  const letter = avatarInitials(displayName || user?.username);
  const fallbackBg = avatarColor(avatarKey(user, displayName));

  const source = useMemo(() => {
    if (user) {
      const hasAvatar = Boolean(user.avatarUrl || user.avatar_url || user.initiatorAvatarUrl);
      if (hasAvatar) return user;
      if (imageUrl) return { ...user, avatarUrl: imageUrl };
      return user;
    }
    if (imageUrl) return { avatarUrl: imageUrl };
    return null;
  }, [user, imageUrl]);

  const resolvedUrl = source ? resolveAvatarUrl(source) : null;
  const bareUrl = resolvedUrl ? resolvedUrl.split("?")[0] : null;
  const originalUrl = useBareUrl && bareUrl ? bareUrl : resolvedUrl;
  const animated = isAnimatedAvatarUrl(originalUrl || resolvedUrl);
  // Still avatars with an AVIF copy load that copy where AVIF decodes (lib/avifImage.js).
  const activeUrl = !animated && !avifFailed && originalUrl ? preferAvif(originalUrl) : originalUrl;
  const usingAvif = Boolean(activeUrl && activeUrl !== originalUrl);

  const shouldAnimate = useMemo(() => {
    if (!animated) return false;
    if (animate === "always") return true;
    if (animate === "never") return false;
    if (animate === "speaking") return Boolean(isSpeaking);
    return hovered || Boolean(isSpeaking);
  }, [animated, animate, hovered, isSpeaking]);

  const identityKey = String(user?.id || user?.userId || "") + "|" + String(resolvedUrl || imageUrl || "");
  // stickySrc is only valid for the identity that produced it, never paint
  // peer A's bitmap while React is committing peer B (DM switch).
  const stickyIdentityRef = useRef(null);

  // Always keep a concrete src when avatar URL is known, never letter-only "loading gap".
  // Never reuse another user's stickySrc.
  const displaySrc = useMemo(() => {
    const stickyOk = stickyIdentityRef.current === identityKey ? stickySrc : null;
    if (!activeUrl) return stickyOk;
    if (!animated) return activeUrl;
    if (shouldAnimate) return activeUrl;
    if (staticFrame) return staticFrame;
    return activeUrl;
  }, [identityKey, activeUrl, animated, shouldAnimate, staticFrame, stickySrc]);

  const knownPainted = wasAvatarPainted(displaySrc);

  useEffect(() => {
    setFailed(false);
    setUseBareUrl(false);
    setAvifFailed(false);
    setStaticFrame(null);
  }, [resolvedUrl]);

  useEffect(() => {
    if (!activeUrl || !animated || shouldAnimate) return undefined;
    let cancelled = false;
    getStaticAvatarFrame(activeUrl).then((frame) => {
      if (cancelled || !frame) return;
      setStaticFrame(frame);
    });
    return () => {
      cancelled = true;
    };
  }, [activeUrl, animated, shouldAnimate]);

  const noteGoodSrc = useCallback((src) => {
    if (!src || src.startsWith("data:")) return;
    const origin = (resolvedUrl || activeUrl || "").split("?")[0];
    const avifOrigin = origin ? (avifSiblingUrl(origin) || "") : "";
    const base = src.split("?")[0];
    if (origin && !(src === resolvedUrl || src === activeUrl || base === origin || (avifOrigin && base === avifOrigin))) {
      return;
    }
    stickyIdentityRef.current = identityKey;
    rememberPaintedAvatar(src);
    setStickySrc(src);
  }, [resolvedUrl, activeUrl, identityKey]);

  const syncLoadedFromEl = useCallback(
    (el) => {
      if (!el) return;
      if (imgIsReady(el)) {
        noteGoodSrc(el.currentSrc || el.src);
        setLoaded(true);
        setFailed(false);
      }
    },
    [noteGoodSrc]
  );

  const setImgNode = useCallback(
    (el) => {
      imgRef.current = el;
      syncLoadedFromEl(el);
    },
    [syncLoadedFromEl]
  );

  useBeforePaint(() => {
    stickyIdentityRef.current = null;
    setStickySrc(null);
    setStaticFrame(null);
    setUseBareUrl(false);
    setAvifFailed(false);
    setFailed(false);
    setLoaded(false);
  }, [identityKey]);

  // Critical: cached images often skip onLoad after React updates.
  // Re-read img.complete whenever src changes so we never stick on the letter.
  useBeforePaint(() => {
    const el = imgRef.current;
    if (!el || !displaySrc) {
      setLoaded(false);
      return undefined;
    }
    if (imgIsReady(el)) {
      noteGoodSrc(el.currentSrc || el.src || displaySrc);
      setLoaded(true);
      return undefined;
    }
    setLoaded(false);
    const id = requestAnimationFrame(() => syncLoadedFromEl(imgRef.current));
    return () => cancelAnimationFrame(id);
  }, [displaySrc, noteGoodSrc, syncLoadedFromEl]);

  // Avatars are small (AVIF copies ~10 KB): fetch at once. Lazy loading waited for layout
  // and the viewport check, so list rows painted initials first. A caller can still ask
  // for "lazy" (very long lists).
  const eager = loadingProp !== "lazy" && loadingProp !== false;

  const showImage = Boolean(displaySrc) && !failed;
  // Painted before on this page: show it now; the load / error handlers still correct it.
  const visible = loaded || (showImage && knownPainted);
  // Frames from before 2.10.114 stay removed; only Market 2.0 ("s2-") frames are painted.
  const frameSrc = frame ? shop2FrameSrc(user, size) : null;
  const effectClass = avatarEffectClass(user);

  const avatarClass = `ui-avatar ${isSpeaking ? "is-speaking" : ""} ${className}`.trim();
  const avatarStyle = {
    width: size,
    height: size,
    minWidth: size,
    minHeight: size,
    maxWidth: size,
    maxHeight: size,
    aspectRatio: "1 / 1",
    fontSize: size,
    "--avatar-bg": fallbackBg,
  };
  const avatarHandlers = {
    onClick,
    onMouseEnter: () => setHovered(true),
    onMouseLeave: () => setHovered(false),
    role: onClick ? "button" : undefined,
  };

  // Framer is only used by voice avatars. Chat / header avatars stay plain
  // divs so Electron DM→group switches cannot leave projected letter ghosts.
  // Voice avatars (animate="speaking") stay a motion.div for their whole
  // life: swapping div <-> motion.div on every speaking toggle remounted the
  // avatar subtree (fresh <img>, async decode) and blinked the call tile.
  const speakingCapable = animate === "speaking";
  const Root = speakingCapable || isSpeaking ? motion.div : "div";
  const motionProps = reduceMotion
    ? { layout: false, animate: { scale: 1 }, transition: { duration: 0 } }
    : isSpeaking
    ? {
        layout: false,
        // `null` = start from the current scale (no jump when speech resumes
        // mid-settle); "mirror" keeps every loop boundary continuous.
        animate: { scale: [null, 1.1, 1.03, 1.1, 1] },
        transition: { duration: 0.85, repeat: Infinity, repeatType: "mirror", ease: "easeInOut" },
      }
    : speakingCapable
      ? {
          layout: false,
          animate: { scale: 1 },
          transition: { duration: 0.22, ease: "easeOut" },
        }
      : {};

  return (
    <Root
      className={avatarClass}
      style={avatarStyle}
      {...avatarHandlers}
      {...motionProps}
    >
      {effectClass && (
        <div
          className={effectClass}
          aria-hidden
          // One shared ring geometry for every effect (see avatarEffectGeometry).
          style={avatarEffectStyle(size)}
        />
      )}
      <div className="ui-avatar-inner">
        {!(showImage && visible) ? (
          <span className={`ui-avatar-letter${letter.length > 1 ? " is-two" : ""}`}>{letter}</span>
        ) : null}
        {showImage ? (
          <img
            key={identityKey}
            ref={setImgNode}
            src={displaySrc}
            alt={visible ? displayName || "Descall" : ""}
            className="ui-avatar-img"
            loading={eager ? "eager" : "lazy"}
            decoding={knownPainted ? "sync" : "async"}
            referrerPolicy="no-referrer"
            draggable={false}
            onLoad={(e) => {
              const el = e.currentTarget;
              if (!imgIsReady(el)) {
                setStickySrc(null);
                setFailed(true);
                setLoaded(false);
                return;
              }
              noteGoodSrc(el.currentSrc || el.src || displaySrc);
              setLoaded(true);
              setFailed(false);
            }}
            onError={() => {
              if (usingAvif && displaySrc === activeUrl) {
                // AVIF copy missing or undecodable: retry the original right away.
                setAvifFailed(true);
                setFailed(false);
                return;
              }
              if (!useBareUrl && bareUrl && displaySrc !== bareUrl) {
                setUseBareUrl(true);
                setFailed(false);
                return;
              }
              setStickySrc(null);
              setFailed(true);
              setLoaded(false);
            }}
            style={{
              position: visible ? "relative" : "absolute",
              inset: visible ? undefined : 0,
              opacity: visible || (imgRef.current && imgIsReady(imgRef.current)) ? 1 : 0,
              transition: knownPainted ? "none" : "opacity 0.12s ease",
            }}
          />
        ) : null}
      </div>
      <Shop2FrameOverlay src={frameSrc} eager={eager} />
    </Root>
  );
}

export default Avatar;
