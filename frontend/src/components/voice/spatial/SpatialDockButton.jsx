/**
 * 3D Ses dock button (draft A frame 1: cube icon + "YENİ" until first use; blue while the
 * mode is on). Tauri desktop only: renders nothing elsewhere.
 */
import { useState, useSyncExternalStore } from "react";
import { Box } from "../../ui/Icon.jsx";
import { useT } from "../../../context/LocaleContext";
import { getSpatialState, spatialSupported, subscribeSpatial } from "../../../lib/spatialVoice.js";

const SEEN_KEY = "descall:spatialVoice:seen";

function readSeen() {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return true;
  }
}

export function markSpatialSeen() {
  try {
    localStorage.setItem(SEEN_KEY, "1");
  } catch {
    /* ignore */
  }
}

export function useSpatialEnabled() {
  return useSyncExternalStore(subscribeSpatial, () => getSpatialState().enabled, () => false);
}

/** `className` = the dock's own button class (server voice or call dock). */
export default function SpatialDockButton({ open, onToggle, className = "", size = 18, style = undefined, children = null }) {
  const t = useT();
  const enabled = useSpatialEnabled();
  const [seen, setSeen] = useState(readSeen);
  if (!spatialSupported()) return null;
  return (
    <button
      type="button"
      className={`${className} sv3d-dock-btn${enabled || open ? " is-on" : ""}`}
      aria-pressed={Boolean(open)}
      aria-label={t("sv3d.dockLabel")}
      title={t("sv3d.dockHint")}
      data-testid="sv3d-dock"
      style={style}
      onClick={() => {
        if (!seen) {
          markSpatialSeen();
          setSeen(true);
        }
        onToggle?.();
      }}
    >
      {children || <Box size={size} weight="bold" />}
      {!seen ? <span className="sv3d-newdot">{t("sv3d.newBadge")}</span> : null}
    </button>
  );
}
