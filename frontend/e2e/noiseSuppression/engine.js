// Runs the shipped mic pipeline (acquireVoiceMicStream) on the fake microphone and reports
// which suppressor really runs. Driven by e2e/noiseSuppression/run.mjs.
import { acquireVoiceMicStream, getNoiseSuppressionEngine, getNoiseSuppressionDiagnostics, disposeNoiseSuppressionSession } from "../../src/lib/noiseSuppression.js";

window.__engine = async () => {
  let wasm = "ok";
  try {
    await WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
  } catch (e) {
    wasm = `${e.name}`;
  }
  const stream = await acquireVoiceMicStream();
  await new Promise((r) => setTimeout(r, Number(new URLSearchParams(location.search).get("wait") || 6000)));
  const engine = getNoiseSuppressionEngine();
  const reasonNow = (() => { try { return getNoiseSuppressionDiagnostics()?.engineReason ?? null; } catch { return null; } })();
  let diag = null;
  try { diag = getNoiseSuppressionDiagnostics?.() || null; } catch { /* ignore */ }
  stream.getTracks().forEach((t) => t.stop());
  try { disposeNoiseSuppressionSession?.({ stopRaw: true }); } catch { /* ignore */ }
  return {
    wasm,
    engine,
    reason: reasonNow ?? diag?.nsEngineReason ?? null,
    legacyCap: localStorage.getItem("descall:noiseSuppressionEngineCap"),
    cap: localStorage.getItem("descall:noiseSuppressionEngineCap.v2"),
  };
};
window.__ready = true;
