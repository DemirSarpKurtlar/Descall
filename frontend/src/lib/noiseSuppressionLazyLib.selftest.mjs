/**
 * The noise suppressor library is loaded only where AudioWorkletNode exists.
 *
 * Production (Hata Kayıtları, Dec 2026): "Can't find variable: AudioWorkletNode" at
 * `module code@capacitor://localhost/assets/vendor-noise-*.js:1:171`, iPhone app 4.2.4 and
 * 4.4.13, every event on iOS 18.7. @sapphi-red/web-noise-suppressor declares its worklet
 * node classes as `class extends AudioWorkletNode` at module level, so on a WebKit without
 * the global (no AudioWorklet in that WKWebView) the chunk throws while it is evaluated, and
 * with a static import every chunk that imported noiseSuppression.js (the call hooks, the
 * voice panel, Settings) failed with it. noiseSuppression.js now imports the library
 * dynamically behind a `typeof AudioWorkletNode` check (`loadSuppressorLib`), and without it
 * the pipeline returns the raw mic (wrapStreamWithNoiseSuppression) or the DSP chain. The
 * build also kept the library in a chunk noiseSuppression.js imported statically (see 4).
 *
 * Run: node src/lib/noiseSuppressionLazyLib.selftest.mjs
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "..");
const LIB = "@sapphi-red/web-noise-suppressor";

// 1. The hazard is real: evaluating the library without the global throws.
assert.equal(typeof globalThis.AudioWorkletNode, "undefined");
await assert.rejects(() => import(LIB), (err) => err instanceof ReferenceError && /AudioWorkletNode/.test(err.message));

// 2. No app file imports the library's main entry statically (asset `?url` subpaths are fine:
//    they are only URLs).
function files(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) files(p, out);
    else if (/\.(jsx?|mjs)$/.test(e.name) && !/\.selftest\./.test(e.name)) out.push(p);
  }
  return out;
}
const staticMain = new RegExp(`(?:^|\\n)\\s*import[^;]*?from\\s*["']${LIB.replace(/[/\\-]/g, "\\$&")}["']`);
const offenders = files(src).filter((f) => staticMain.test(readFileSync(f, "utf8"))).map((f) => relative(src, f));
assert.deepEqual(offenders, [], `static import of ${LIB} (throws where AudioWorkletNode is missing): ${offenders.join(", ")}`);

// 3. noiseSuppression.js loads it through the guarded loader only.
const ns = readFileSync(join(here, "noiseSuppression.js"), "utf8");
const loader = ns.match(/export function loadSuppressorLib\(\) \{[\s\S]*?\n\}/)?.[0] || "";
assert.ok(loader, "loadSuppressorLib missing");
assert.ok(
  loader.indexOf('typeof AudioWorkletNode === "undefined"') >= 0 &&
    loader.indexOf('typeof AudioWorkletNode === "undefined"') < loader.indexOf(`import("${LIB}")`),
  "the AudioWorkletNode check must come before the dynamic import"
);
assert.equal(ns.split(`import("${LIB}")`).length - 1, 1, "one dynamic import, inside loadSuppressorLib");
assert.match(loader, /\.catch\(/, "a chunk that fails to load must resolve to null, not reject");
// Every worklet node is built from the loaded module, never a top-level binding.
for (const name of ["GtcrnWorkletNode", "RnnoiseWorkletNode", "SpeexWorkletNode"]) {
  assert.ok(ns.includes(`new a.lib.${name}(`), `${name} must come from the loaded module`);
  assert.ok(!new RegExp(`new ${name}\\(`).test(ns), `${name} used as a top-level binding`);
}
for (const name of ["loadGtcrn", "loadRnnoise", "loadSpeex"]) {
  assert.ok(ns.includes(`lib.${name}(`), `${name} must come from the loaded module`);
}

// 4. The web build keeps the library chunk lazy. The production chunk started with the `?url`
//    asset strings (`const m="/assets/gtcrn-....wasm",...`) and then, at column 171, the
//    `class extends AudioWorkletNode`: manualChunks put those asset modules in vendor-noise, so
//    noiseSuppression.js imported the chunk statically for its URLs and evaluated the library.
const vite = readFileSync(join(src, "..", "vite.config.js"), "utf8");
const rule = vite.split("\n").find((l) => l.includes('return "vendor-noise"')) || "";
assert.ok(rule, "vendor-noise manualChunks rule missing");
assert.match(rule, /!id\.includes\("\?"\)/, "vendor-noise must not take `?url` asset modules");

// 5. The loader resolves to null without the global (run it on its own).
const run = new Function(`let suppressorLibPromise = null; ${loader.replace("export ", "")}; return loadSuppressorLib();`);
assert.equal(await run(), null);

console.log("noiseSuppressionLazyLib selftest OK");
