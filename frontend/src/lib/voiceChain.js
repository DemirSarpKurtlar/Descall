/**
 * Voice chain wiring, shared by noiseSuppression.js (live calls) and the
 * offline harness e2e/voice-crackle/quiet.js, so the harness measures the
 * graph the app ships:
 *
 *   source → [inputGain] → highpass → [suppressor] → [gate] → [compressor] → destination
 *
 * Meters hang off it: `raw` = the source, `suppressed` = suppressor output,
 * `gated` = gate output, `out` = the last node; `monitor` (Descall+ hear
 * yourself) also takes the last node. Any AudioNode works as a meter.
 *
 * `linkVoiceChain` (re)connects everything from the stage fields, so a stage
 * can be swapped or dropped mid-call (engine step-down, dead gate, Descall+
 * gate change) without the meters or the monitor losing their input.
 */

export function createHighpass(ctx) {
  const highpass = ctx.createBiquadFilter();
  highpass.type = "highpass";
  highpass.frequency.value = 80;
  highpass.Q.value = 0.7;
  return highpass;
}

/** DynamicsCompressor from agcCompressorSettings(); null without settings. */
export function createCompressor(ctx, settings) {
  if (!settings) return null;
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = settings.threshold;
  compressor.knee.value = settings.knee;
  compressor.ratio.value = settings.ratio;
  compressor.attack.value = settings.attack;
  compressor.release.value = settings.release;
  return compressor;
}

/** Main-path nodes in order (no source / destination / meters). */
export function chainStages(g) {
  return [g.inputGain, g.highpass, g.suppressor, g.gate, g.compressor].filter(Boolean);
}

/**
 * Connect `g.source` through the present stages to `g.destination`, plus the
 * meters and the monitor. Returns the last node of the main path (the tail).
 */
export function linkVoiceChain(g) {
  const path = chainStages(g);
  for (const n of [g.source, ...path]) {
    try { n.disconnect(); } catch { /* not connected */ }
  }
  let prev = g.source;
  for (const n of path) {
    prev.connect(n);
    prev = n;
  }
  if (g.destination) prev.connect(g.destination);
  const m = g.meters || {};
  if (m.raw) g.source.connect(m.raw);
  if (m.suppressed && g.suppressor) g.suppressor.connect(m.suppressed);
  if (m.gated && g.gate) g.gate.connect(m.gated);
  if (m.out) prev.connect(m.out);
  if (g.monitor) prev.connect(g.monitor);
  return prev;
}
