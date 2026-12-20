/**
 * Günlük çark sounds (draft A "Ses"): a short air sound at the start, a soft tick at each slice
 * border, two notes at the end, three for the rare slice. Off by default (this device,
 * localStorage descall:wheelSound = "1" turns them on). The AudioContext lives only for one
 * spin and is closed two seconds after the last sound (no idle audio graph, AGENTS idle CPU).
 */
const KEY = "descall:wheelSound";
let ctx = null;
let closeTimer = null;

export function wheelSoundOn() {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}
export function setWheelSound(on) {
  try {
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode */
  }
}

function context() {
  if (ctx) return ctx;
  const C = typeof window !== "undefined" ? window.AudioContext || window.webkitAudioContext : null;
  if (!C) return null;
  ctx = new C();
  return ctx;
}
function scheduleClose() {
  if (closeTimer) clearTimeout(closeTimer);
  closeTimer = setTimeout(() => {
    try {
      ctx?.close?.();
    } catch {
      /* already closed */
    }
    ctx = null;
  }, 2000);
}

export function wheelSound(kind) {
  if (!wheelSoundOn()) return;
  try {
    const a = context();
    if (!a) return;
    const t = a.currentTime;
    const play = (freq, dur, gain, type = "sine", at = 0) => {
      const o = a.createOscillator();
      const v = a.createGain();
      o.type = type;
      o.frequency.value = freq;
      v.gain.setValueAtTime(0, t + at);
      v.gain.linearRampToValueAtTime(gain, t + at + 0.004);
      v.gain.exponentialRampToValueAtTime(0.0001, t + at + dur);
      o.connect(v).connect(a.destination);
      o.start(t + at);
      o.stop(t + at + dur + 0.02);
    };
    if (kind === "tick") play(2200, 0.03, 0.05, "triangle");
    else if (kind === "whoosh") play(320, 0.35, 0.04);
    else if (kind === "win") {
      play(784, 0.5, 0.08);
      play(1175, 0.7, 0.07, "sine", 0.12);
    } else if (kind === "rare") {
      play(784, 0.6, 0.08);
      play(988, 0.6, 0.07, "sine", 0.1);
      play(1319, 0.9, 0.07, "sine", 0.22);
    }
    scheduleClose();
  } catch {
    /* audio unavailable */
  }
}
