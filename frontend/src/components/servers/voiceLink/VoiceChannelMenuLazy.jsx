/**
 * Doğrudan ses linki: the voice channel menu (right click / kebab rows + "Bağlantıyı kopyala"
 * side menu) and the iPhone sheet are a lazy chunk (VoiceChannelMenu.jsx + voice-link.css).
 * The channel list preloads it at idle time while a voice channel is on screen; if a menu is
 * opened before it is in, the menu re-measures once the items arrive (useVoiceMenuLoaded).
 */
import { Suspense, useEffect, useState } from "react";
import { preloadableLazy } from "../../../lib/preloadableLazy";

const load = () => import("./VoiceChannelMenu.jsx");
const ItemsChunk = preloadableLazy(() => load().then((m) => ({ default: m.VoiceChannelMenuItems })));
const SheetChunk = preloadableLazy(() => load().then((m) => ({ default: m.VoiceChannelSheet })));

export function preloadVoiceChannelMenu() {
  return Promise.all([ItemsChunk.preload(), SheetChunk.preload()]).catch(() => {});
}

/** false until the chunk is in; while `wanted` it fetches it (a menu is open). */
export function useVoiceMenuLoaded(wanted) {
  const [state, setLoaded] = useState(() => ItemsChunk.isLoaded());
  const loaded = state || ItemsChunk.isLoaded();
  useEffect(() => {
    if (loaded || !wanted) return undefined;
    let live = true;
    void preloadVoiceChannelMenu().then(() => {
      if (live && ItemsChunk.isLoaded()) setLoaded(true);
    });
    return () => {
      live = false;
    };
  }, [loaded, wanted]);
  return loaded;
}

export function VoiceChannelMenuItems(props) {
  return (
    <Suspense fallback={null}>
      <ItemsChunk {...props} />
    </Suspense>
  );
}

export function VoiceChannelSheet(props) {
  return (
    <Suspense fallback={null}>
      <SheetChunk {...props} />
    </Suspense>
  );
}
