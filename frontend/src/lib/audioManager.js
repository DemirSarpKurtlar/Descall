/**
 * AudioManager - Centralized audio system for Descall
 * 
 * Features:
 * - Preload all sounds on init
 * - Play/stop sounds by type
 * - Loop support for ringtone
 * - Global and per-type mute controls
 * - Cooldown system to prevent spam
 * - Electron-safe (HTML5 Audio API)
 * - Automatic cleanup and memory management
 */

import { getSoundSettings, setSoundSettings } from "./storage.js";
import { isDesktopShell } from "./desktopShell.js";
import { SOFT_CUE_TYPES, softCueVolume } from "./voiceProfile.js";
import { getOutputSinkId, onOutputSinkChange, routeToSink } from "./callAudioDevices.js";
import {
  isKnownSoundPack,
  playSoundPackCue,
  preloadSoundPack,
  startSoundPackLoop,
  unlockSoundPackAudio,
} from "./soundPackSynth.js";
import { startRingLoop, webRingSupported } from "./ringLoop.js";
import { isNativeAndroid, isNativeIOS } from "./platform.js";

// Detect Electron environment
const isElectron = isDesktopShell();

const SYNTH_TYPES = new Set(["message", "notification", "incomingCall", "outgoingCall", "callStart"]);

/**
 * Sounds of a call you are in: the ringback while the other side rings,
 * connect / hang-up, mute / deafen, join / leave, screen share. They play on
 * the call's speaker (call menus / Settings, callAudioDevices.js), like the
 * call itself. The incoming ringtone, messages and notifications stay on the
 * system default (or the Descall+ notification output), so they are heard
 * without the headset on.
 */
export const CALL_OUTPUT_TYPES = new Set([
  "outgoingCall",
  "callStart",
  "callAccept",
  "callReject",
  "mute",
  "unmute",
  "deafen",
  "undeafen",
  "channelJoin",
  "channelLeave",
  "userJoin",
  "userLeave",
  "screenShareStart",
  "screenShareStop",
  "disconnect",
]);

/** Call rings: never softened by the background volume (see effectiveVolume). */
export const RING_TYPES = new Set(["incomingCall", "outgoingCall"]);

/** Output a sound plays on: the hook's choice, else the call speaker for call sounds, else the default. */
export function soundSinkId(type, hookSinkId = null) {
  if (typeof hookSinkId === "string") return hookSinkId;
  return CALL_OUTPUT_TYPES.has(type) ? getOutputSinkId() : "";
}

// Get correct sound path based on environment
function getSoundPath(filename) {
  if (isElectron) {
    // In Electron, use relative path from the app root
    // Sounds are in the resources/sounds folder
    return `sounds/${filename}`;
  }
  // Web: use absolute path from public
  return `/sounds/${filename}`;
}

/** URL of a bundled sound (Settings > Ses ve Görüntü "Test sesi çal"). */
export function soundAssetUrl(filename) {
  return getSoundPath(filename);
}

// Default sound URLs - can be replaced with actual file paths
const DEFAULT_SOUNDS = {
  incomingCall: getSoundPath("incoming-call.mp3"),
  outgoingCall: getSoundPath("outgoing-call.mp3"),
  callStart: getSoundPath("call-accept.mp3"),
  callAccept: getSoundPath("call-accept.mp3"),
  callReject: getSoundPath("call-reject.mp3"),
  message: getSoundPath("message.mp3"),
  notification: getSoundPath("notification.mp3"),
  mute: getSoundPath("mute.mp3"),
  unmute: getSoundPath("unmute.mp3"),
  deafen: getSoundPath("deafen.mp3"),
  undeafen: getSoundPath("undeafen.mp3"),
  channelJoin: getSoundPath("channel-join.mp3"),
  channelLeave: getSoundPath("channel-leave.mp3"),
  userJoin: getSoundPath("user-join.mp3"),
  userLeave: getSoundPath("user-leave.mp3"),
  screenShareStart: getSoundPath("screenshare-start.mp3"),
  screenShareStop: getSoundPath("screenshare-stop.mp3"),
  disconnect: getSoundPath("disconnect.mp3"),
};

// Android app: only these are loaded at boot. The other cues (mute, join,
// screen share, ...) are registered with preload="none" and fetched on their
// first play: 18 preloading <audio> elements meant 18 media players and about
// 380 KB read and decoded while the app was opening, on the slowest phones.
// The files sit in the APK, so a first play starts within a few ms.
const BOOT_SOUND_TYPES = new Set(["incomingCall", "outgoingCall", "message", "notification"]);

// Cooldown configuration (ms)
const COOLDOWNS = {
  message: 350,
  notification: 500,
  disconnect: 1500,
};

class AudioManager {
  constructor() {
    this.sounds = {};
    this.activeLoops = new Set();
    this.settings = {
      globalMute: false,
      incomingCall: true,
      outgoingCall: true,
      callStart: true,
      callAccept: true,
      callReject: true,
      message: true,
      notification: true,
      mute: true,
      unmute: true,
      deafen: true,
      undeafen: true,
      channelJoin: true,
      channelLeave: true,
      userJoin: true,
      userLeave: true,
      screenShareStart: true,
      screenShareStop: true,
      disconnect: true,
      volume: 1.0,
      backgroundVolume: 0.5,
    };
    this.cooldowns = new Map();
    this.lastPlayed = new Map();
    this.isBackgrounded = false;
    this.preloadComplete = false;
    this.soundPackKey = null;
    this.synthLoops = new Map();
    // Call rings played as gapless Web Audio loops (ringLoop.js), by type.
    this.webLoops = new Map();

    // Bind methods
    this.handleVisibilityChange = this.handleVisibilityChange.bind(this);
    this.handleWindowBlur = this.handleWindowBlur.bind(this);
    this.handleWindowFocus = this.handleWindowFocus.bind(this);
    this.unlockAudio = this.unlockAudio.bind(this);
    this.rerouteCallLoops = this.rerouteCallLoops.bind(this);
    this.offSinkChange = null;
  }

  /** The call speaker changed: a ringback that is playing moves with it. */
  rerouteCallLoops(sinkId) {
    this.activeLoops.forEach((type) => {
      if (!CALL_OUTPUT_TYPES.has(type)) return;
      const el = this.synthLoops.get(type)?.element || this.webLoops.get(type) || this.sounds[type];
      routeToSink(el, sinkId);
    });
  }

  /**
   * Initialize the audio manager
   * - Load settings from storage
   * - Preload all sounds
   * - Set up visibility/background handlers
   */
  async init(customSounds = {}) {
    // Load saved settings
    const saved = getSoundSettings();
    if (saved) {
      this.settings = { ...this.settings, ...saved };
    }

    // Merge default and custom sounds
    const soundUrls = { ...DEFAULT_SOUNDS, ...customSounds };

    // Preload all sounds
    await this.preload(soundUrls);

    // Set up visibility/background detection
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.handleVisibilityChange);
    }
    if (typeof window !== "undefined") {
      window.addEventListener("blur", this.handleWindowBlur);
      window.addEventListener("focus", this.handleWindowFocus);
    }
    if (!this.offSinkChange) this.offSinkChange = onOutputSinkChange(this.rerouteCallLoops);

    this.preloadComplete = true;

    // Unlock Web Audio on first gesture (required for catalog synth packs)
    if (typeof window !== "undefined") {
      window.addEventListener("pointerdown", this.unlockAudio, { once: true, passive: true });
      window.addEventListener("keydown", this.unlockAudio, { once: true, passive: true });
    }

    console.log("[AudioManager] Initialized with", Object.keys(this.sounds).length, "sounds");
  }

  async unlockAudio() {
    await unlockSoundPackAudio();
  }

  /**
   * Equip a catalog sound_pack effect_key (or null to use default MP3s).
   */
  setSoundPack(effectKey) {
    const next = isKnownSoundPack(effectKey) ? effectKey : null;
    if (this.soundPackKey === next) return;
    // Stop pack-based loops before switching
    this.synthLoops.forEach((stop) => {
      try {
        stop();
      } catch {
        /* ignore */
      }
    });
    this.synthLoops.clear();
    this.soundPackKey = next;
    if (next) preloadSoundPack(next);
  }

  getSoundPack() {
    return this.soundPackKey;
  }

  /**
   * Volume of `type` now. The background multiplier softens chat pings while
   * the window is not in front; the call rings are exempt: the ringtone
   * rang at half volume exactly when the app was minimised / behind another
   * window, and the ringback halved as soon as the caller switched apps.
   */
  effectiveVolume(override, type) {
    if (override !== undefined) return override;
    if (RING_TYPES.has(type)) return this.settings.volume;
    return this.isBackgrounded
      ? this.settings.volume * this.settings.backgroundVolume
      : this.settings.volume;
  }

  playSynth(type, { loop = false, volume, sinkId = "" } = {}) {
    const pack = this.soundPackKey;
    if (!pack) return false;
    const vol = this.effectiveVolume(volume, type);
    const role = type === "callStart" ? "outgoingCall" : type;

    if (loop) {
      if (this.synthLoops.has(type)) return true;
      // Prefer synth ringtone; also stop HTML5 loop of same type
      try {
        this.sounds[type]?.pause?.();
      } catch {
        /* ignore */
      }
      const stop = startSoundPackLoop(pack, role, vol, { sinkId });
      this.synthLoops.set(type, stop);
      this.activeLoops.add(type);
      return true;
    }

    const ok = playSoundPackCue(pack, role, vol, { sinkId });
    if (ok && COOLDOWNS[type]) this.lastPlayed.set(type, Date.now());
    return ok;
  }

  /**
   * Preload all sound files
   */
  // Native apps: only the boot sounds load now, the rest on first play (local files,
  // instant). On iOS the 20 eager <audio> loads competed with the sign-in screen's
  // first paint (29 Nov 2026 start-up report).
  async preload(soundUrls, { lazy = isNativeAndroid() || isNativeIOS() } = {}) {
    const promises = Object.entries(soundUrls).map(([type, url]) => {
      if (lazy && !BOOT_SOUND_TYPES.has(type) && typeof Audio !== "undefined") {
        const audio = new Audio();
        audio.preload = "none";
        audio.src = url;
        this.sounds[type] = audio;
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        const audio = new Audio();
        audio.preload = "auto";
        
        audio.addEventListener("canplaythrough", () => {
          this.sounds[type] = audio;
          resolve();
        }, { once: true });

        audio.addEventListener("error", () => {
          console.warn(`[AudioManager] Failed to load sound: ${type}`);
          resolve(); // Resolve anyway to not block initialization
        }, { once: true });

        // Set a timeout in case loading hangs
        setTimeout(() => {
          if (!this.sounds[type]) {
            console.warn(`[AudioManager] Timeout loading sound: ${type}`);
            resolve();
          }
        }, 5000);

        audio.src = url;
      });
    });

    await Promise.all(promises);
  }

  /**
   * Handle page visibility change (tab switch)
   */
  handleVisibilityChange() {
    this.isBackgrounded = document.hidden;
    if (this.isBackgrounded) {
      // Reduce volume for background sounds
      this.updateVolume();
    } else {
      this.updateVolume();
    }
  }

  /**
   * Handle window blur (Electron unfocused)
   */
  handleWindowBlur() {
    this.isBackgrounded = true;
    this.updateVolume();
  }

  /**
   * Handle window focus (Electron focused)
   */
  handleWindowFocus() {
    this.isBackgrounded = false;
    this.updateVolume();
  }

  /**
   * Update volume for all sounds based on background state
   */
  updateVolume() {
    Object.entries(this.sounds).forEach(([type, audio]) => {
      if (audio) audio.volume = this.effectiveVolume(undefined, type);
    });
    // Sound-pack loops play on their own clone.
    this.synthLoops.forEach((stop, type) => {
      if (stop?.element) stop.element.volume = this.effectiveVolume(undefined, type);
    });
    this.webLoops.forEach((loop, type) => loop.setVolume(this.effectiveVolume(undefined, type)));
  }

  /**
   * Check if sound is allowed to play (cooldown + settings check)
   */
  canPlay(type) {
    // Check global mute
    if (this.settings.globalMute) return false;
    // Descall+ pop-out window: the main window plays every sound (no double ring).
    if (typeof document !== "undefined" && document.documentElement.classList.contains("descall-popout")) return false;

    // Check per-type mute
    if (this.settings[type] === false) return false;

    // Soft cues (join, leave, mute) may overlap; a cooldown would cut the next one off.
    if (COOLDOWNS[type] && !SOFT_CUE_TYPES.has(type)) {
      const now = Date.now();
      const lastPlayed = this.lastPlayed.get(type) || 0;
      if (now - lastPlayed < COOLDOWNS[type]) return false;
    }

    return true;
  }

  /**
   * Play a sound
   * @param {string} type - Sound type ('incomingCall', 'outgoingCall', 'message', 'notification')
   * @param {Object} options - Play options
   * @param {boolean} options.loop - Whether to loop the sound
   * @param {number} options.volume - Override volume (0-1)
   */
  play(type, options = {}) {
    if (!this.preloadComplete) {
      console.warn("[AudioManager] Not initialized yet");
      return false;
    }
    // Descall+ (focus mode / profiles / audio routing). No hook for free users.
    let sinkId = null;
    if (audioPlayHook) {
      try {
        const r = audioPlayHook(type);
        if (r && r.block) return false;
        sinkId = r && typeof r.sinkId === "string" ? r.sinkId : null;
      } catch {
        /* never block a sound on a hook error */
      }
    }

    let { loop = false, volume } = options;
    if (SOFT_CUE_TYPES.has(type)) {
      const base =
        volume !== undefined
          ? volume
          : this.isBackgrounded
            ? this.settings.volume * this.settings.backgroundVolume
            : this.settings.volume;
      volume = softCueVolume(base);
    }

    if (!this.canPlay(type)) return false;

    // Call sounds (ringback, cues) follow the call speaker; the rest the default.
    const outputId = soundSinkId(type, sinkId);

    // Catalog sound packs: unique Web Audio voices per effect_key
    if (this.soundPackKey && SYNTH_TYPES.has(type)) {
      void unlockSoundPackAudio();
      const synthOk = this.playSynth(type, { loop, volume, sinkId: outputId });
      if (synthOk) return true;
      // fall through to MP3 defaults if synth fails
    }

    // Call rings: one full ring cycle per file, looped gaplessly through Web
    // Audio. The element loop below stalls ~0.1 s at every wrap in Chromium.
    // Falls back to the element when Web Audio cannot start.
    if (loop && RING_TYPES.has(type) && !options.elementOnly && webRingSupported()) {
      if (this.activeLoops.has(type)) return true;
      const url = this.sounds[type]?.src || DEFAULT_SOUNDS[type];
      this.activeLoops.add(type);
      const ring = startRingLoop({
        url,
        volume: this.effectiveVolume(volume, type),
        sinkId: outputId,
        onFail: () => {
          if (this.webLoops.get(type) !== ring) return;
          this.webLoops.delete(type);
          // Stopped meanwhile (answered at once): nothing to fall back to.
          if (!this.activeLoops.has(type)) return;
          this.activeLoops.delete(type);
          this.play(type, { ...options, volume, elementOnly: true });
        },
      });
      this.webLoops.set(type, ring);
      return true;
    }

    // Check if already playing (for looping sounds)
    if (loop && this.activeLoops.has(type)) {
      // Already playing, just ensure it's not paused
      const audio = this.sounds[type];
      if (audio && audio.paused) {
        audio.play().catch(() => {});
      }
      return true;
    }

    const audio = this.sounds[type];
    if (!audio) {
      console.warn(`[AudioManager] Sound not found: ${type}`);
      return false;
    }

    // Clone audio for overlapping sounds (except looping sounds)
    const playAudio = loop ? audio : audio.cloneNode();

    // Set volume
    playAudio.volume = this.effectiveVolume(volume, type);

    // Set loop
    playAudio.loop = loop;

    // Reset and play
    playAudio.currentTime = 0;

    // Track looping sounds (before a deferred start, so stop() can cancel it)
    if (loop) {
      this.activeLoops.add(type);
    }

    const start = () => {
      const playPromise = playAudio.play();
      if (playPromise) {
        playPromise.catch((err) => {
          console.warn(`[AudioManager] Play failed for ${type}:`, err.message);
        });
      }
    };
    // Switch the output first, so the ringback does not start on the old
    // device. A loop stopped meanwhile (answered at once) never starts.
    const routing = routeToSink(playAudio, outputId);
    if (routing) {
      routing.then(() => {
        if (loop && (!this.activeLoops.has(type) || this.synthLoops.has(type))) return;
        start();
      });
    } else {
      start();
    }

    // Update cooldown timestamp
    if (!loop) {
      this.lastPlayed.set(type, Date.now());
    }

    // Clean up cloned audio when done
    if (!loop) {
      playAudio.addEventListener("ended", () => {
        playAudio.remove();
      }, { once: true });
    }

    return true;
  }

  /**
   * Stop a playing sound
   * @param {string} type - Sound type to stop
   */
  stop(type) {
    const webLoop = this.webLoops.get(type);
    if (webLoop) {
      this.webLoops.delete(type);
      this.activeLoops.delete(type);
      try {
        webLoop.stop();
      } catch {
        /* ignore */
      }
    }
    const synthStop = this.synthLoops.get(type);
    if (synthStop) {
      try {
        synthStop();
      } catch {
        /* ignore */
      }
      this.synthLoops.delete(type);
      this.activeLoops.delete(type);
    }

    const audio = this.sounds[type];
    if (!audio) return;

    const wasLooping = this.activeLoops.has(type);
    const wasPlaying = !audio.paused || wasLooping;

    // Stop the audio
    audio.pause();
    audio.currentTime = 0;

    // Remove from active loops
    this.activeLoops.delete(type);

    if (wasPlaying) {
      console.log(`[AudioManager] Stopped: ${type}`);
    }
  }

  /**
   * Stop all looping sounds (useful when call ends)
   */
  stopAllLoops() {
    this.activeLoops.forEach((type) => {
      this.stop(type);
    });
    this.activeLoops.clear();
  }

  /**
   * Set global mute state
   */
  setGlobalMute(muted) {
    this.settings.globalMute = muted;
    this.saveSettings();

    if (muted) {
      // Stop all sounds immediately when muting
      this.stopAllLoops();
    }
  }

  /**
   * Set per-type mute state
   */
  setTypeMute(type, enabled) {
    this.settings[type] = enabled;
    this.saveSettings();

    if (!enabled) {
      // Stop this type if currently playing
      this.stop(type);
    }
  }

  /**
   * Set master volume
   */
  setVolume(volume) {
    this.settings.volume = Math.max(0, Math.min(1, volume));
    this.updateVolume();
    this.saveSettings();
  }

  /**
   * Set background volume multiplier
   */
  setBackgroundVolume(volume) {
    this.settings.backgroundVolume = Math.max(0, Math.min(1, volume));
    this.updateVolume();
    this.saveSettings();
  }

  /**
   * Get current settings
   */
  getSettings() {
    return { ...this.settings };
  }

  /**
   * Save settings to storage
   */
  saveSettings() {
    setSoundSettings(this.settings);
  }

  /**
   * Cleanup and destroy
   */
  destroy() {
    // Stop all sounds
    this.stopAllLoops();
    Object.keys(this.sounds).forEach((type) => this.stop(type));

    // Remove event listeners
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.handleVisibilityChange);
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("blur", this.handleWindowBlur);
      window.removeEventListener("focus", this.handleWindowFocus);
    }
    this.offSinkChange?.();
    this.offSinkChange = null;

    // Clear references
    this.sounds = {};
    this.activeLoops.clear();
    this.cooldowns.clear();
    this.lastPlayed.clear();

    console.log("[AudioManager] Destroyed");
  }
}

// Create singleton instance
const audioManager = new AudioManager();

/** Descall+ hook: fn(type) -> { block?, sinkId? } | null. */
let audioPlayHook = null;
export function setAudioPlayHook(fn) {
  audioPlayHook = typeof fn === "function" ? fn : null;
}

/**
 * Would `type` play right now (mutes, per-type switch, pop-out, Descall+ focus hook)?
 * Market 2.0 join sounds play outside the manager and ask this first. Returns
 * { ok, volume, sinkId } with the effective soft-cue volume and output.
 */
export function soundGate(type) {
  if (!audioManager.canPlay(type)) return { ok: false, volume: 0, sinkId: "" };
  let sinkId = null;
  if (audioPlayHook) {
    try {
      const r = audioPlayHook(type);
      if (r && r.block) return { ok: false, volume: 0, sinkId: "" };
      sinkId = r && typeof r.sinkId === "string" ? r.sinkId : null;
    } catch {
      /* never block a sound on a hook error */
    }
  }
  const base = audioManager.isBackgrounded
    ? audioManager.settings.volume * audioManager.settings.backgroundVolume
    : audioManager.settings.volume;
  const volume = SOFT_CUE_TYPES.has(type) ? softCueVolume(base) : base;
  return { ok: true, volume, sinkId: soundSinkId(type, sinkId) };
}

export default audioManager;

// Convenience exports
export const playSound = (type, options) => audioManager.play(type, options);
export const stopSound = (type) => audioManager.stop(type);
export const stopAllSounds = () => audioManager.stopAllLoops();
export const setGlobalMute = (muted) => audioManager.setGlobalMute(muted);
export const setSoundEnabled = (type, enabled) => audioManager.setTypeMute(type, enabled);
export const setSoundVolume = (volume) => audioManager.setVolume(volume);
export const getAudioSettings = () => audioManager.getSettings();
export const initAudioManager = (customSounds) => audioManager.init(customSounds);
export const destroyAudioManager = () => audioManager.destroy();
export const setEquippedSoundPack = (effectKey) => audioManager.setSoundPack(effectKey);
export const previewSoundPack = (effectKey, volume) => {
  void unlockSoundPackAudio();
  if (!isKnownSoundPack(effectKey)) return false;
  // Shop preview: play the notification clip (short, recognizable)
  return playSoundPackCue(effectKey, "notification", volume ?? audioManager.getSettings().volume);
};
