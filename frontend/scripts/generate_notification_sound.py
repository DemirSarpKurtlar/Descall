#!/usr/bin/env python3
"""
Generate the default notification sound: public/sounds/notification.mp3
(friend came online, gift, badge, admin popup).

4.8.10, owner report "aşırı derecede tiz", owner pick "Yumuşak ikili": the old
file had most of its energy above 2 kHz (strongest at 2092 Hz). This one is two
short rising notes, A4 then E5, with a small warm room and nothing audible
above 2 kHz, at the loudness of the old file. Synthesised here, no samples.

  python3 scripts/generate_notification_sound.py [out.mp3]   (needs numpy + ffmpeg)
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import numpy as np

SR = 48000
OUT = Path(__file__).resolve().parents[1] / "public" / "sounds" / "notification.mp3"
LENGTH_S = 0.6
LOUDNESS = 0.16  # A-weighted RMS of the loudest 120 ms, measured on the old file
PARTIALS = [(1, 1.0, 1.0), (2, 0.16, 0.5), (3, 0.05, 0.3)]  # ratio, gain, decay factor


def note(freq: float, dur: float, decay: float) -> np.ndarray:
    """Soft tone: 4 ms attack, exponential decay, quiet overtones that fade first."""
    t = np.arange(int(SR * dur)) / SR
    phase = 2 * np.pi * np.cumsum(np.full_like(t, freq)) / SR
    y = np.zeros_like(t)
    for ratio, gain, fade in PARTIALS:
        y += gain * np.sin(phase * ratio) * np.exp(-t / (decay * fade))
    attack = int(0.004 * SR)
    y[:attack] *= 0.5 - 0.5 * np.cos(np.pi * np.arange(attack) / attack)
    return y


def lowpass(x: np.ndarray, cutoff: float) -> np.ndarray:
    a = 1 - np.exp(-2 * np.pi * cutoff / SR)
    for _ in range(2):
        out, s = np.empty_like(x), 0.0
        for i, v in enumerate(x):
            s += a * (v - s)
            out[i] = s
        x = out
    return x


def room(x: np.ndarray, wet: float) -> np.ndarray:
    """Short warm room, a different noise tail per ear."""
    rng = np.random.default_rng(7)
    n = int(0.3 * SR)
    env = np.exp(-np.arange(n) / SR / 0.09)
    size = len(x) + n
    ears = []
    for _ in range(2):
        h = lowpass(rng.standard_normal(n) * env, 1800)
        h /= np.sqrt((h**2).sum())
        ears.append(np.fft.irfft(np.fft.rfft(x, size) * np.fft.rfft(h, size), size)[: len(x)] * wet + x)
    return np.stack(ears, 1)


def loudness(y: np.ndarray) -> float:
    mono = y.mean(1)
    f = np.fft.rfftfreq(len(mono), 1 / SR) + 1e-6
    a = 12194**2 * f**4 / ((f**2 + 20.6**2) * np.sqrt((f**2 + 107.7**2) * (f**2 + 737.9**2)) * (f**2 + 12194**2)) * 1.2589
    power = np.fft.irfft(np.fft.rfft(mono) * a, len(mono)) ** 2
    k = int(0.12 * SR)
    return float(np.sqrt(np.convolve(power, np.ones(k) / k, "valid").max()))


def main() -> None:
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else OUT
    y = np.zeros(int(SR * LENGTH_S))
    for at, freq, decay, gain in [(0.0, 440.0, 0.075, 0.8), (0.085, 659.26, 0.11, 1.0)]:
        i = int(at * SR)
        s = note(freq, 0.5, decay)[: len(y) - i]
        y[i : i + len(s)] += gain * s
    y = room(y, 0.22)
    fade = int(0.03 * SR)
    y[-fade:] *= np.linspace(1, 0, fade)[:, None]
    y *= LOUDNESS / loudness(y)
    pcm = (np.clip(y, -1, 1) * 32767).astype("<i2").tobytes()
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "s16le", "-ar", str(SR), "-ac", "2", "-i", "-", "-b:a", "192k", str(out)],
        input=pcm,
        check=True,
    )
    print(f"{out}: {LENGTH_S} s, peak {abs(y).max():.2f}")


if __name__ == "__main__":
    main()
