import { useState, useRef, useCallback, useEffect, useSyncExternalStore } from "react";
import { Play, Pause } from "../ui/Icon.jsx";
import { useLocale } from "../../context/LocaleContext";
import { formatNumber } from "../../i18n/format";
import { needsVoiceCompat, fetchVoiceCompatUrl } from "../../lib/voiceCompat";
import { getCachedPeaks, subscribePeaks, peaksForUrl, peaksKeyOf } from "../../lib/voiceAudio";
import { VOICE_PEAK_BARS } from "../../lib/voiceRecorderModel";

/** Playback speeds of the chip (draft A): 1x -> 1.5x -> 2x -> 1x. The last pick is kept. */
export const VOICE_RATES = [1, 1.5, 2];
const RATE_KEY = "descall:voiceRate";
function readRate() {
  try {
    const n = Number(localStorage.getItem(RATE_KEY));
    return VOICE_RATES.includes(n) ? n : 1;
  } catch {
    return 1;
  }
}
export function nextVoiceRate(rate) {
  const i = VOICE_RATES.indexOf(rate);
  return VOICE_RATES[(i + 1) % VOICE_RATES.length];
}
/** Until a note has been played once its real shape is unknown: a flat, quiet row. */
const FLAT_BARS = Array(VOICE_PEAK_BARS).fill(0.18);

/** Only one voice note plays at a time across the app */
const stopBus = typeof window !== "undefined" ? new EventTarget() : null;

function formatTime(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  if (!Number.isFinite(s)) return "0:00";
  const mins = Math.floor(s / 60);
  const secs = Math.floor(s % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

/**
 * Chrome/Firefox often report MediaRecorder webm duration as Infinity until seeked.
 */
function resolveAudioDuration(audio) {
  return new Promise((resolve) => {
    if (!audio) {
      resolve(0);
      return;
    }

    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      cleanup();
      const n = Number(value);
      resolve(Number.isFinite(n) && n > 0 ? n : 0);
    };

    const cleanup = () => {
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("durationchange", onMeta);
      audio.removeEventListener("timeupdate", onTimeUpdate);
    };

    const onTimeUpdate = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0 && audio.duration !== Infinity) {
        try {
          audio.currentTime = 0;
        } catch {
          /* ignore */
        }
        finish(audio.duration);
      }
    };

    const tryInfinityHack = () => {
      if (audio.duration === Infinity || !Number.isFinite(audio.duration) || audio.duration <= 0) {
        audio.addEventListener("timeupdate", onTimeUpdate);
        try {
          // Seek far ahead forces browser to compute real duration for webm
          audio.currentTime = 1e101;
        } catch {
          finish(0);
        }
        // Safety timeout
        window.setTimeout(() => finish(0), 1500);
        return;
      }
      finish(audio.duration);
    };

    const onMeta = () => tryInfinityHack();

    if (audio.readyState >= 1) {
      tryInfinityHack();
    } else {
      audio.addEventListener("loadedmetadata", onMeta);
      audio.addEventListener("durationchange", onMeta);
      try {
        audio.load();
      } catch {
        /* ignore */
      }
      window.setTimeout(() => finish(Number.isFinite(audio.duration) ? audio.duration : 0), 2000);
    }
  });
}

export default function VoiceMessagePlayer({ audioUrl: originalUrl, duration: durationProp = 0, isOwn = false }) {
  const { t, locale } = useLocale();
  // Playable source: the original, or an AAC/M4A copy when this platform (iOS/Safari)
  // cannot decode a WebM/Opus note recorded on Electron/Chromium.
  const [compatUrl, setCompatUrl] = useState(null);
  const compatTriedRef = useRef(false);
  const audioUrl = compatUrl || originalUrl;
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [resolvedDuration, setResolvedDuration] = useState(
    Number(durationProp) > 0 ? Number(durationProp) : 0
  );
  const [error, setError] = useState("");
  const audioRef = useRef(null);
  const idRef = useRef(`vm-${Math.random().toString(36).slice(2)}`);
  // Real peaks: the sender's own notes carry the ones measured while recording
  // (lib/voiceOutbox.js remembers them per stored file); everybody else's are
  // decoded once on the first play and cached on this device (lib/voiceAudio.js).
  const peaksKey = peaksKeyOf(originalUrl);
  const peaks = useSyncExternalStore(
    subscribePeaks,
    () => (peaksKey ? getCachedPeaks(originalUrl) : null),
    () => null,
  );
  const bars = peaks || FLAT_BARS;
  const [rate, setRate] = useState(readRate);

  const switchToCompat = useCallback(async () => {
    if (compatTriedRef.current || !originalUrl) return null;
    compatTriedRef.current = true;
    const url = await fetchVoiceCompatUrl(originalUrl);
    if (url) setCompatUrl(url);
    return url;
  }, [originalUrl]);

  useEffect(() => {
    setCompatUrl(null);
    compatTriedRef.current = false;
  }, [originalUrl]);

  // Known-undecodable original (WebM on iOS): fetch the M4A copy up front.
  useEffect(() => {
    if (!originalUrl || compatUrl) return;
    if (needsVoiceCompat(originalUrl, audioRef.current)) switchToCompat();
  }, [originalUrl, compatUrl, switchToCompat]);

  const duration = resolvedDuration > 0 ? resolvedDuration : Number(durationProp) > 0 ? Number(durationProp) : 0;

  useEffect(() => {
    setResolvedDuration(Number(durationProp) > 0 ? Number(durationProp) : 0);
    setCurrentTime(0);
    setIsPlaying(false);
    setError("");
  }, [originalUrl, durationProp]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !audioUrl) return undefined;

    let cancelled = false;
    resolveAudioDuration(audio).then((d) => {
      if (cancelled) return;
      if (d > 0) setResolvedDuration((prev) => (prev > 0 ? prev : d));
    });

    const onTimeUpdate = () => {
      const cur = audio.currentTime || 0;
      const cap = Number.isFinite(audio.duration) && audio.duration > 0 && audio.duration !== Infinity
        ? audio.duration
        : duration > 0
          ? duration
          : null;
      if (cap != null && cur >= cap - 0.05) {
        audio.pause();
        try {
          audio.currentTime = 0;
        } catch {
          /* ignore */
        }
        setIsPlaying(false);
        setCurrentTime(0);
        return;
      }
      setCurrentTime(cur);
    };

    const onEnded = () => {
      setIsPlaying(false);
      setCurrentTime(0);
      try {
        audio.currentTime = 0;
      } catch {
        /* ignore */
      }
    };

    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onError = () => {
      setIsPlaying(false);
      if (!compatTriedRef.current && audioUrl === originalUrl) {
        switchToCompat().then((url) => {
          if (!url) setError(t("Can't play this voice note"));
        });
        return;
      }
      setError(t("Can't play this voice note"));
    };

    audio.addEventListener("timeupdate", onTimeUpdate);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("error", onError);

    return () => {
      cancelled = true;
      audio.removeEventListener("timeupdate", onTimeUpdate);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("error", onError);
      audio.pause();
    };
  }, [audioUrl, originalUrl, duration, t, switchToCompat]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    try {
      audio.playbackRate = rate;
      audio.defaultPlaybackRate = rate;
      // Keep voices natural at 1.5x / 2x.
      if ("preservesPitch" in audio) audio.preservesPitch = true;
    } catch { /* ignore */ }
  }, [rate, audioUrl]);

  const cycleRate = useCallback(() => {
    setRate((cur) => {
      const next = nextVoiceRate(cur);
      try { localStorage.setItem(RATE_KEY, String(next)); } catch { /* ignore */ }
      return next;
    });
  }, []);

  // Stop when another voice note starts
  useEffect(() => {
    if (!stopBus) return undefined;
    const onStop = (e) => {
      if (e.detail === idRef.current) return;
      const audio = audioRef.current;
      if (!audio) return;
      audio.pause();
      setIsPlaying(false);
    };
    stopBus.addEventListener("descall-voice-stop", onStop);
    return () => stopBus.removeEventListener("descall-voice-stop", onStop);
  }, []);

  const togglePlay = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio || !audioUrl) return;
    setError("");

    if (!audio.paused) {
      audio.pause();
      setIsPlaying(false);
      return;
    }

    stopBus?.dispatchEvent(new CustomEvent("descall-voice-stop", { detail: idRef.current }));
    if (!peaks && audioUrl) peaksForUrl(audioUrl);

    try {
      if (!Number.isFinite(audio.duration) || audio.duration === Infinity || audio.duration <= 0) {
        const d = await resolveAudioDuration(audio);
        if (d > 0) setResolvedDuration((prev) => (prev > 0 ? prev : d));
      }
      await audio.play();
      setIsPlaying(true);
    } catch (err) {
      console.error("[VoiceMessage] play failed:", err);
      setIsPlaying(false);
      setError(t("Tap again to play"));
    }
  }, [audioUrl, peaks, t]);

  const seekFromClick = useCallback(
    (e) => {
      const audio = audioRef.current;
      if (!audio || duration <= 0) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      const next = ratio * duration;
      try {
        audio.currentTime = next;
        setCurrentTime(next);
      } catch {
        /* ignore */
      }
    },
    [duration]
  );

  const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const playedBars = Math.floor((progressPercent / 100) * bars.length);
  const displayTime = isPlaying || currentTime > 0
    ? formatTime(Math.min(currentTime, duration || currentTime))
    : formatTime(duration);

  if (!audioUrl) {
    return <div className="voice-message-bubble is-broken">{t("Voice unavailable")}</div>;
  }

  return (
    <div className={`voice-message-bubble ${isOwn ? "own" : "other"}${error ? " has-error" : ""}${peaks ? " has-peaks" : ""}`}>
      <audio ref={audioRef} src={audioUrl} preload="metadata" playsInline />

      <button
        type="button"
        className="voice-play-btn"
        onClick={togglePlay}
        title={isPlaying ? t("Pause") : t("Play")}
        aria-label={isPlaying ? t("Pause voice message") : t("Play voice message")}
      >
        {isPlaying ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
      </button>

      <button
        type="button"
        className="voice-waveform-container"
        onClick={seekFromClick}
        aria-label={t("Seek voice message")}
      >
        <div className="voice-waveform-bars" aria-hidden>
          {bars.map((height, index) => (
            <span
              key={index}
              className={`voice-bar${index < playedBars ? " played" : ""}`}
              style={{ height: `${Math.round(14 + height * 86)}%` }}
            />
          ))}
        </div>
        <div className="voice-progress" style={{ width: `${progressPercent}%` }} />
      </button>

      <span className="voice-side">
        {error ? null : (
          <button
            type="button"
            className="voice-speed"
            onClick={cycleRate}
            aria-label={t("vrec.speedLabel", { rate: formatNumber(rate, locale, { maximumFractionDigits: 1 }) })}
            data-testid="voice-speed"
          >
            {formatNumber(rate, locale, { maximumFractionDigits: 1 })}x
          </button>
        )}
        <span className="voice-duration">{error || displayTime}</span>
      </span>
    </div>
  );
}
