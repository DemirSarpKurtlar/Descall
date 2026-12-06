import { useState } from "react";
import { groupAvatarUrl } from "../../lib/avatarFile";
import { useHoverGif } from "../../lib/useHoverGif";
import { preferAvif } from "../../lib/avifImage.js";
import { avatarColor, avatarInitials, avatarKey } from "../../lib/avatarFallback.js";
import "./GroupIcon.css";

export function groupInitials(name) {
  return avatarInitials(name);
}

/**
 * Group photo tile. GIF group photos animate on hover like profile avatars.
 * Falls back to initials when there is no photo or it fails to load.
 */
export default function GroupIcon({ group, size = 36, radius, className = "", initials, hoverTarget = "self" }) {
  const url = groupAvatarUrl(group);
  const [failedUrl, setFailedUrl] = useState(null);
  // The small AVIF copy where this browser decodes it (the original group photo can be
  // close to 1 MB; it loaded late in the chat list). Back to the original on an error.
  const [avifFailedUrl, setAvifFailedUrl] = useState(null);
  const original = url && failedUrl !== url ? url : null;
  const candidate = original && avifFailedUrl !== original ? preferAvif(original) : original;
  const { src, hoverProps } = useHoverGif(candidate);
  const r = radius ?? Math.round(size * 0.3);
  const label = initials ?? groupInitials(group?.name);
  return (
    <span
      className={`group-photo-icon ${src ? "has-photo" : ""} ${className}`.trim()}
      style={{ width: size, height: size, borderRadius: r, fontSize: Math.max(11, Math.round(size * 0.36)), "--avatar-bg": avatarColor(avatarKey(group, group?.name)) }}
      {...(hoverTarget === "self" ? hoverProps : {})}
      aria-hidden="true"
    >
      {src ? (
        <img
          src={src}
          alt=""
          draggable={false}
          loading="eager"
          decoding="async"
          onError={() => {
            if (candidate && candidate !== original) setAvifFailedUrl(original);
            else setFailedUrl(url);
          }}
        />
      ) : (
        <span className="group-photo-initials">{label}</span>
      )}
    </span>
  );
}
