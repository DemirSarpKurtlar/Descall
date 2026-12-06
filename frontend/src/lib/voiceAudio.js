/**
 * Audio helpers for voice notes (draft A, Dec 2026): real waveform peaks, the
 * WAV that joins takes after "Devam et", decoding a recorded blob, and a small
 * peaks cache so a sent note shows its real waveform (seeded by the sender at
 * record time, computed on first play for everyone else).
 *
 * The math (peaks, resampling, WAV) is pure and covered by
 * voiceRecorderModel.selftest.mjs; decodeVoiceBlob / peaksForUrl need a browser.
 */
import { VOICE_PEAK_BARS } from "./voiceRecorderModel.js";

const MIN_BAR = 0.08;

/** Shape levels 0..1: square root lifts quiet speech, the loudest bar is 1. */
function shape(values) {
  let max = 0;
  for (const v of values) if (v > max) max = v;
  if (max <= 0) return values.map(() => MIN_BAR);
  return values.map((v) => Math.round(Math.max(MIN_BAR, Math.min(1, Math.sqrt(v / max))) * 100) / 100);
}

/** Peak per bucket of PCM samples, shaped to 0..1. */
export function peaksFromSamples(samples, bars = VOICE_PEAK_BARS) {
  const n = samples?.length || 0;
  const count = Math.max(1, bars | 0);
  if (!n) return Array(count).fill(MIN_BAR);
  const out = [];
  for (let b = 0; b < count; b += 1) {
    const from = Math.floor((b * n) / count);
    const to = Math.max(from + 1, Math.floor(((b + 1) * n) / count));
    let peak = 0;
    for (let i = from; i < to && i < n; i += 1) {
      const v = Math.abs(samples[i]);
      if (v > peak) peak = v;
    }
    out.push(peak);
  }
  return shape(out);
}

/** Resample a list of live levels (one per animation tick) to `bars`, shaped to 0..1. */
export function peaksFromLevels(levels, bars = VOICE_PEAK_BARS) {
  const list = Array.isArray(levels) ? levels : [];
  const count = Math.max(1, bars | 0);
  if (!list.length) return Array(count).fill(MIN_BAR);
  const out = [];
  for (let b = 0; b < count; b += 1) {
    const from = Math.floor((b * list.length) / count);
    const to = Math.max(from + 1, Math.floor(((b + 1) * list.length) / count));
    let peak = 0;
    for (let i = from; i < to && i < list.length; i += 1) peak = Math.max(peak, Number(list[i]) || 0);
    out.push(peak);
  }
  return shape(out);
}

/** Cleaned peaks from storage / the network: numbers 0..1, a sane length, else null. */
export function sanitizePeaks(peaks) {
  if (!Array.isArray(peaks) || peaks.length < 4 || peaks.length > 200) return null;
  const out = peaks.map((v) => Math.max(0, Math.min(1, Number(v) || 0)));
  return out;
}

/** Join mono takes into one Float32Array. */
export function concatSamples(parts) {
  const list = (parts || []).filter(Boolean);
  const total = list.reduce((n, p) => n + p.length, 0);
  const out = new Float32Array(total);
  let at = 0;
  for (const p of list) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** 16-bit PCM mono WAV. */
export function encodeWav(samples, sampleRate) {
  const n = samples?.length || 0;
  const rate = Math.max(1, Math.round(Number(sampleRate) || 0));
  const buffer = new ArrayBuffer(44 + n * 2);
  const view = new DataView(buffer);
  const str = (o, s) => { for (let i = 0; i < s.length; i += 1) view.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF");
  view.setUint32(4, 36 + n * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  str(36, "data");
  view.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i += 1) {
    const v = Math.max(-1, Math.min(1, samples[i] || 0));
    view.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  return buffer;
}

/** Mono samples of an AudioBuffer (channels averaged). */
export function monoOf(audioBuffer) {
  if (!audioBuffer) return null;
  const ch = audioBuffer.numberOfChannels || 1;
  if (ch === 1) return audioBuffer.getChannelData(0);
  const len = audioBuffer.length;
  const out = new Float32Array(len);
  for (let c = 0; c < ch; c += 1) {
    const d = audioBuffer.getChannelData(c);
    for (let i = 0; i < len; i += 1) out[i] += d[i] / ch;
  }
  return out;
}

/** Sample rate the takes are decoded to (small WAV when takes are joined, plenty for speech). */
export const DECODE_RATE = 24000;

/**
 * Decode a recorded blob: { samples (mono Float32Array), sampleRate, ms } or null.
 * Uses an OfflineAudioContext, so it needs no user gesture and no running context.
 */
export async function decodeVoiceBlob(blob) {
  if (!blob || typeof window === "undefined") return null;
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Offline) return null;
  try {
    const data = await blob.arrayBuffer();
    const ctx = new Offline(1, 1, DECODE_RATE);
    const audio = await new Promise((resolve, reject) => {
      const p = ctx.decodeAudioData(data, resolve, reject);
      if (p && typeof p.then === "function") p.then(resolve, reject);
    });
    const samples = monoOf(audio);
    if (!samples || !samples.length) return null;
    return { samples, sampleRate: audio.sampleRate, ms: (audio.length / audio.sampleRate) * 1000 };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Peaks cache: key = media URL without its query (signed URLs change token).

const CACHE_KEY = "descall:voicePeaks";
const CACHE_MAX = 400;
let cache = null;

/**
 * Cache key of a media URL: the stored object's file name (unique per upload), so a
 * re-signed URL, a storage ref and the M4A compat copy ("<name>.webm.m4a") all match.
 */
export function peaksKeyOf(url) {
  const path = String(url || "").split(/[?#]/)[0];
  const name = path.split("/").filter(Boolean).pop() || "";
  return name.replace(/\.(webm|ogg|opus)\.m4a$/i, ".$1");
}

function loadCache() {
  if (cache) return cache;
  cache = new Map();
  try {
    const raw = JSON.parse(localStorage.getItem(CACHE_KEY) || "[]");
    if (Array.isArray(raw)) for (const [k, v] of raw) { const p = sanitizePeaks(v); if (k && p) cache.set(k, p); }
  } catch { /* ignore */ }
  return cache;
}

function saveCache() {
  try {
    const entries = [...loadCache().entries()].slice(-CACHE_MAX);
    localStorage.setItem(CACHE_KEY, JSON.stringify(entries));
  } catch { /* ignore */ }
}

const listeners = new Set();
export function subscribePeaks(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getCachedPeaks(url) {
  const key = peaksKeyOf(url);
  return key ? loadCache().get(key) || null : null;
}

export function rememberPeaks(url, peaks) {
  const key = peaksKeyOf(url);
  const clean = sanitizePeaks(peaks);
  if (!key || !clean) return;
  const c = loadCache();
  c.delete(key);
  c.set(key, clean);
  while (c.size > CACHE_MAX) c.delete(c.keys().next().value);
  saveCache();
  for (const fn of listeners) { try { fn(key); } catch { /* ignore */ } }
}

const inflight = new Map();
/**
 * Real peaks of a note that is played for the first time (fetch + decode once).
 * The browser's HTTP cache usually serves the same bytes to the <audio> element.
 */
export function peaksForUrl(url, { fetchImpl = globalThis.fetch } = {}) {
  const key = peaksKeyOf(url);
  if (!key) return Promise.resolve(null);
  const known = getCachedPeaks(url);
  if (known) return Promise.resolve(known);
  if (inflight.has(key)) return inflight.get(key);
  const job = (async () => {
    try {
      const res = await fetchImpl(url);
      if (!res?.ok) return null;
      const blob = await res.blob();
      if (blob.size > 12 * 1024 * 1024) return null;
      const decoded = await decodeVoiceBlob(blob);
      if (!decoded) return null;
      const peaks = peaksFromSamples(decoded.samples, VOICE_PEAK_BARS);
      rememberPeaks(url, peaks);
      return peaks;
    } catch {
      return null;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, job);
  return job;
}
