// Offline band check of the noise suppressor worklets (Dec 2026, "ses boğuk geliyor").
// Runs each library worklet processor in Node at 48 kHz on a clean voiced test signal
// (harmonics up to 16 kHz, syllable envelope, no noise) and prints the level change per
// band (<2k, 2-4k, 4-7.5k, >7.5k), the delay, and the worst 128-sample process() time.
// Usage: node e2e/voice-crackle/bands.mjs [distDir] [engines]
//   distDir defaults to node_modules/@sapphi-red/web-noise-suppressor/dist
// Measured 18 Dec 2026: rnnoise -0.1 / -0.6 / -3.2 / -11.9 dB, ~21 ms;
//   gtcrn -3.9 / -19.3 / -30.7 / -35.0 dB, ~32 ms (16 kHz model: muffled voice).
import { readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = process.argv[2] || path.join(here, "../../node_modules/@sapphi-red/web-noise-suppressor/dist");
const engines = (process.argv[3] || "speex,rnnoise,gtcrn").split(",");
const SR = 48000;
globalThis.sampleRate = SR;
globalThis.__dirname = "/";
globalThis.AudioWorkletProcessor = class { constructor() { this.port = { addEventListener() {}, start() {} }; } };

function voiced(secs) {
  const L = SR * secs, x = new Float32Array(L);
  let ph = 0;
  for (let n = 0; n < L; n++) {
    const t = n / SR, f0 = 140 + 30 * Math.sin(2 * Math.PI * 0.7 * t);
    ph += 2 * Math.PI * f0 / SR;
    let s = 0;
    for (let h = 1; h * f0 < 16000; h++) s += Math.sin(h * ph) / Math.sqrt(h);
    x[n] = 0.05 * s * (0.5 + 0.5 * Math.sin(2 * Math.PI * 3 * t));
  }
  return x;
}

function bands(sig, from, len) {
  const N = 2048, b = [0, 0, 0, 0];
  for (let s = from; s + N < from + len; s += N) {
    for (let k = 1; k < N / 2; k += 3) {
      let re = 0, im = 0;
      for (let n = 0; n < N; n++) { const a = 2 * Math.PI * k * n / N; re += sig[s + n] * Math.cos(a); im -= sig[s + n] * Math.sin(a); }
      const f = k * SR / N;
      b[f < 2000 ? 0 : f < 4000 ? 1 : f < 7500 ? 2 : 3] += re * re + im * im;
    }
  }
  return b;
}

async function run(which) {
  let Proc;
  globalThis.registerProcessor = (_n, c) => { Proc = c; };
  await import(pathToFileURL(path.join(dist, which, "workletProcessor.js")).href + `?${which}`);
  const wasm = which === "rnnoise" ? "rnnoise_simd.wasm" : `${which}.wasm`;
  const p = new Proc({ processorOptions: { wasmBinary: (await readFile(path.join(dist, wasm))).buffer, maxChannels: 1 } });
  for (let i = 0; i < 200 && !p.processor; i++) await new Promise((r) => setTimeout(r, 20));
  if (!p.processor) throw new Error(`${which}: processor not ready`);
  const x = voiced(4), y = new Float32Array(x.length);
  let worst = 0;
  for (let k = 0; k < x.length / 128; k++) {
    const o = new Float32Array(128);
    const t0 = process.hrtime.bigint();
    p.process([[x.subarray(k * 128, k * 128 + 128)]], [[o]]);
    worst = Math.max(worst, Number(process.hrtime.bigint() - t0) / 1e6);
    y.set(o, k * 128);
  }
  let best = 0, lag = 0;
  for (let d = 0; d < 4800; d += 8) { let c = 0; for (let n = SR; n < SR * 2; n++) c += x[n] * y[n + d]; if (c > best) { best = c; lag = d; } }
  const bi = bands(x, SR, SR * 2), bo = bands(y, SR + lag, SR * 2);
  const db = bi.map((v, i) => (10 * Math.log10((bo[i] + 1e-12) / v)).toFixed(1));
  console.log(`${which}: dB <2k ${db[0]} | 2-4k ${db[1]} | 4-7.5k ${db[2]} | >7.5k ${db[3]} | delay ${(lag / 48).toFixed(1)} ms | worst quantum ${worst.toFixed(2)} ms (budget 2.67)`);
}

for (const e of engines) await run(e);
