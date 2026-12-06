/**
 * Composer voice bar, draft A "Dokun, kaydet, dinle, gönder" (Dec 2026,
 * docs/design/voice-message/draft-a.png). Replaces the text field while a
 * note is recorded or previewed:
 *   recording: Sil · dot · 0:07 / 5:00 · live waveform · Durdur · Gönder
 *   preview:   Sil · play/pause · scrubbable waveform · 0:04 / 0:12 · Devam et · Gönder
 * Desktop keys: Esc = Sil, Space = Durdur (then play / pause), Enter = Gönder.
 * The waveform and the timer are their own small components (canvas + their
 * own timers), so the composer does not re-render while someone talks.
 */
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Trash2, Square, Send, Play, Pause, CircleDot } from "../ui/Icon.jsx";
import { useLocale } from "../../context/LocaleContext";
import { formatClock, VOICE_MAX_MS, VOICE_WARN_MS } from "../../lib/voiceRecorderModel";

const MAX_LABEL = formatClock(VOICE_MAX_MS);

/** Live level meter: scrolling bars on a canvas, newest on the right. */
const VoiceLiveWave = memo(function VoiceLiveWave({ subscribe }) {
  const canvasRef = useRef(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof subscribe !== "function") return undefined;
    let size = { w: 0, h: 0, dpr: 1 };
    const measure = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      size = { w: Math.max(1, Math.round(r.width)), h: Math.max(1, Math.round(r.height)), dpr };
      canvas.width = size.w * dpr;
      canvas.height = size.h * dpr;
    };
    measure();
    let lastLevels = [];
    const draw = (levels) => {
      lastLevels = levels || [];
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const { w, h, dpr } = size;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const color = getComputedStyle(canvas).color || "#f2545b";
      const bar = 3;
      const gap = 2.5;
      const n = Math.max(1, Math.floor((w + gap) / (bar + gap)));
      const from = Math.max(0, lastLevels.length - n);
      const shown = lastLevels.slice(from);
      // Empty slots on the left read as a dotted "not yet" line.
      const pad = n - shown.length;
      ctx.fillStyle = color;
      for (let i = 0; i < n; i += 1) {
        const v = i < pad ? 0 : shown[i - pad];
        const bh = Math.max(3, Math.min(h, 3 + Math.sqrt(v) * (h - 3)));
        const x = i * (bar + gap);
        ctx.globalAlpha = i < pad ? 0.28 : 0.55 + 0.45 * ((i - pad + 1) / Math.max(1, shown.length));
        const y = (h - bh) / 2;
        const r = Math.min(1.5, bh / 2);
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x, y, bar, bh, r);
        else ctx.rect(x, y, bar, bh);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    let ro = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => { measure(); draw(lastLevels); });
      ro.observe(canvas);
    }
    const off = subscribe(draw);
    return () => { off?.(); ro?.disconnect(); };
  }, [subscribe]);
  return <canvas ref={canvasRef} className="vrec-wave vrec-wave-live" aria-hidden="true" />;
});

/** "0:07 / 5:00", ticking on its own; announces every 30 s and the 4:30 warning. */
const VoiceTimer = memo(function VoiceTimer({ getElapsed, running, onAnnounce }) {
  const [ms, setMs] = useState(() => getElapsed());
  const lastSpoken = useRef(0);
  useEffect(() => {
    setMs(getElapsed());
    if (!running) return undefined;
    const id = setInterval(() => {
      const v = getElapsed();
      setMs(v);
      const half = Math.floor(v / 30000);
      if (half > lastSpoken.current && v < VOICE_WARN_MS) {
        lastSpoken.current = half;
        onAnnounce?.(formatClock(v));
      }
    }, 250);
    return () => clearInterval(id);
  }, [getElapsed, running, onAnnounce]);
  return (
    <span className={`vrec-time tnum${ms >= VOICE_WARN_MS ? " is-warn" : ""}`} data-testid="vrec-time">
      <b>{formatClock(ms)}</b>
      <span className="vrec-of"> / {MAX_LABEL}</span>
    </span>
  );
});

/** Preview: play / pause, a waveform to scrub, current / total time. */
const VoicePreview = memo(function VoicePreview({ url, peaks, ms, playRef, t }) {
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0); // ms
  const rafRef = useRef(0);
  const total = Math.max(1, ms || 0);

  const follow = useCallback(() => {
    const a = audioRef.current;
    if (!a) return;
    setPos(Math.min(total, (a.currentTime || 0) * 1000));
    rafRef.current = requestAnimationFrame(follow);
  }, [total]);

  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);
  useEffect(() => { setPos(0); setPlaying(false); }, [url]);

  const toggle = useCallback(() => {
    const a = audioRef.current;
    if (!a) return;
    if (!a.paused) { a.pause(); return; }
    if ((a.currentTime || 0) * 1000 >= total - 60) { try { a.currentTime = 0; } catch { /* ignore */ } }
    a.play().catch(() => setPlaying(false));
  }, [total]);

  useEffect(() => {
    if (playRef) playRef.current = toggle;
    return () => { if (playRef) playRef.current = null; };
  }, [playRef, toggle]);

  const seekTo = useCallback((nextMs) => {
    const a = audioRef.current;
    const v = Math.max(0, Math.min(total, nextMs));
    setPos(v);
    if (a) { try { a.currentTime = v / 1000; } catch { /* ignore */ } }
  }, [total]);

  const waveRef = useRef(null);
  const fromPointer = (e) => {
    const r = waveRef.current?.getBoundingClientRect();
    if (!r || r.width <= 0) return;
    seekTo(((e.clientX - r.left) / r.width) * total);
  };
  const onPointerDown = (e) => {
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    fromPointer(e);
  };
  const onPointerMove = (e) => {
    if (e.buttons === 0 && e.pointerType === "mouse") return;
    if (!e.currentTarget.hasPointerCapture?.(e.pointerId)) return;
    fromPointer(e);
  };
  const onKeyDown = (e) => {
    if (e.key === "ArrowRight") { e.preventDefault(); seekTo(pos + 1000); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); seekTo(pos - 1000); }
    else if (e.key === "Home") { e.preventDefault(); seekTo(0); }
    else if (e.key === "End") { e.preventDefault(); seekTo(total); }
  };

  const ratio = Math.min(1, pos / total);
  const bars = peaks?.length ? peaks : [];
  const played = Math.round(ratio * bars.length);
  return (
    <>
      <audio
        ref={audioRef}
        src={url || undefined}
        preload="auto"
        playsInline
        onPlay={() => { setPlaying(true); cancelAnimationFrame(rafRef.current); rafRef.current = requestAnimationFrame(follow); }}
        onPause={() => { setPlaying(false); cancelAnimationFrame(rafRef.current); }}
        onEnded={() => { setPlaying(false); cancelAnimationFrame(rafRef.current); setPos(0); }}
      />
      <button
        type="button"
        className="vrec-play"
        onClick={toggle}
        aria-label={playing ? t("vrec.pause") : t("vrec.play")}
        title={playing ? t("vrec.pause") : t("vrec.play")}
        data-testid="vrec-play"
      >
        {playing ? <Pause size={16} weight="fill" /> : <Play size={16} weight="fill" />}
      </button>
      <div
        ref={waveRef}
        className="vrec-wave vrec-wave-preview"
        role="slider"
        tabIndex={0}
        aria-label={t("vrec.seek")}
        aria-valuemin={0}
        aria-valuemax={Math.round(total / 1000)}
        aria-valuenow={Math.round(pos / 1000)}
        aria-valuetext={`${formatClock(pos)} / ${formatClock(total)}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onKeyDown={onKeyDown}
        data-testid="vrec-scrub"
      >
        {bars.map((v, i) => (
          <i key={i} className={i < played ? "p" : undefined} style={{ height: `${Math.round(18 + v * 82)}%` }} />
        ))}
        <span className="vrec-knob" style={{ left: `${ratio * 100}%` }} aria-hidden="true" />
      </div>
      <span className="vrec-time tnum" data-testid="vrec-preview-time">
        <b>{formatClock(pos)}</b>
        <span className="vrec-of"> / {formatClock(total)}</span>
      </span>
    </>
  );
});

function isTypingTarget(el) {
  if (!el || el === document.body) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

function VoiceRecorderBar({
  voice,
  canSend = true,
  canContinue = false,
  sendHint = "",
  onDelete,
  onStop,
  onContinue,
  onSend,
}) {
  const { t } = useLocale();
  const { state, preview } = voice;
  const phase = state.phase;
  const isPreview = phase === "preview";
  const recording = phase === "recording";
  const playRef = useRef(null);
  const [said, setSaid] = useState("");
  const rootRef = useRef(null);

  const announce = useCallback((time) => setSaid(t("vrec.sr.elapsed", { time })), [t]);

  // Screen readers hear the state changes (polite), not every second.
  useEffect(() => {
    if (phase === "recording") setSaid(t("vrec.sr.started"));
    else if (phase === "preview") setSaid(t("vrec.sr.preview", { time: formatClock(state.segments.reduce((n, s) => n + s.ms, 0)) }));
  }, [phase, state.segments, t]);
  useEffect(() => {
    if (state.notice === "limitSoon") setSaid(t("vrec.limitSoon"));
  }, [state.notice, t]);

  // Keyboard (desktop): Esc deletes, Space stops / plays, Enter sends.
  const handlers = useRef({});
  handlers.current = { onDelete, onStop, onSend, isPreview, recording, canSend };
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.target;
      if (isTypingTarget(target)) return;
      // A focused button handles Space / Enter itself (its own click).
      const inBar = rootRef.current?.contains(target);
      const onButton = target?.tagName === "BUTTON" || target?.getAttribute?.("role") === "slider";
      if (e.key !== "Escape" && inBar && onButton) return;
      if (!inBar && target && target !== document.body && target.closest?.("[role=dialog],[role=menu],.giphy-overlay")) return;
      const h = handlers.current;
      if (e.key === "Escape") { e.preventDefault(); h.onDelete?.(); }
      else if (e.key === " " || e.code === "Space") {
        e.preventDefault();
        if (h.recording) h.onStop?.();
        else if (h.isPreview) playRef.current?.();
      } else if (e.key === "Enter" && h.canSend) { e.preventDefault(); h.onSend?.(); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Focus moves into the bar (the text field is gone), so keys and screen readers follow.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const active = document.activeElement;
    if (!active || active === document.body || !document.contains(active) || active.classList?.contains("composer-input")) {
      try { el.focus({ preventScroll: true }); } catch { /* ignore */ }
    }
  }, [isPreview]);

  const previewMs = state.segments.reduce((n, s) => n + s.ms, 0);
  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      className={`vrec-bar ${isPreview ? "is-preview" : "is-rec"}${phase === "starting" ? " is-starting" : ""}`}
      role="group"
      aria-label={isPreview ? t("vrec.previewLabel") : t("vrec.recLabel")}
      data-testid="vrec-bar"
      data-phase={phase}
    >
      <button type="button" className="vrec-del" onClick={onDelete} aria-label={t("vrec.delete")} title={t("vrec.delete")} data-testid="vrec-delete">
        <Trash2 size={17} />
      </button>
      <div className="vrec-field">
        {isPreview ? (
          <>
            <VoicePreview url={preview?.url} peaks={preview?.peaks} ms={previewMs} playRef={playRef} t={t} />
            {canContinue ? (
              <button type="button" className="vrec-pill vrec-continue" onClick={onContinue} title={t("vrec.continue")} aria-label={t("vrec.continue")} data-testid="vrec-continue">
                <CircleDot size={16} />
                <span className="vrec-pill-label">{t("vrec.continue")}</span>
              </button>
            ) : null}
          </>
        ) : (
          <>
            <span className={`vrec-dot${recording ? " is-live" : ""}`} aria-hidden="true" />
            <VoiceTimer getElapsed={voice.getElapsed} running={recording} onAnnounce={announce} />
            <VoiceLiveWave subscribe={voice.subscribeLevels} />
            <button
              type="button"
              className="vrec-pill vrec-stop"
              onClick={onStop}
              disabled={!recording}
              title={t("vrec.stop")}
              aria-label={t("vrec.stop")}
              data-testid="vrec-stop"
            >
              <Square size={12} weight="fill" />
              <span className="vrec-pill-label">{t("vrec.stop")}</span>
            </button>
          </>
        )}
      </div>
      <button
        type="button"
        className="vrec-send"
        onClick={onSend}
        disabled={!canSend || phase === "starting" || phase === "stopping"}
        aria-label={t("vrec.send")}
        title={sendHint || t("vrec.send")}
        data-testid="vrec-send"
      >
        <Send size={18} />
      </button>
      <div className="vrec-keys" aria-hidden="true">
        <span><kbd>{t("vrec.keys.esc")}</kbd>{t("vrec.keys.delete")}</span>
        <span><kbd>{t("vrec.keys.space")}</kbd>{isPreview ? t("vrec.keys.play") : t("vrec.keys.stop")}</span>
        <span><kbd>{t("vrec.keys.enter")}</kbd>{t("vrec.keys.send")}</span>
      </div>
      <span className="vrec-sr" aria-live="polite" role="status">{said}</span>
    </div>
  );
}

export default memo(VoiceRecorderBar);
