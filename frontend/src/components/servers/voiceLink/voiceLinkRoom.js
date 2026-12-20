/**
 * Doğrudan ses linki, inside the room: who came in through a link ("YENİ" next to their
 * voice row for 10 minutes, this device only) and the copy-submenu choices of this device.
 */
import { useSyncExternalStore } from "react";
import { createNewcomerStore, DEFAULT_EXPIRY, DEFAULT_USES, EXPIRY_OPTIONS, USES_OPTIONS } from "../../../lib/voiceLink.js";

export const voiceLinkNewcomers = createNewcomerStore();

/** True while a voice member is marked as having come in through a link. */
export function useVoiceLinkNewcomer(userId) {
  return useSyncExternalStore(
    voiceLinkNewcomers.subscribe,
    () => voiceLinkNewcomers.has(userId),
    () => false
  );
}

const PREFS_KEY = "descall:voiceLinkPrefs";

/** Last Geçerlilik / Kullanım / Sessiz başlat choices (defaults: 7 days, unlimited, silent). */
export function readVoiceLinkPrefs() {
  const out = { maxAgeSeconds: DEFAULT_EXPIRY, maxUses: DEFAULT_USES, silent: true };
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || "null");
    if (raw && EXPIRY_OPTIONS.includes(raw.maxAgeSeconds)) out.maxAgeSeconds = raw.maxAgeSeconds;
    if (raw && USES_OPTIONS.includes(raw.maxUses)) out.maxUses = raw.maxUses;
    if (raw && typeof raw.silent === "boolean") out.silent = raw.silent;
  } catch {
    /* ignore */
  }
  return out;
}

export function writeVoiceLinkPrefs(prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore */
  }
}
