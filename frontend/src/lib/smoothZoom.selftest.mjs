import assert from "node:assert/strict";
import { installSmoothZoom, createZoomPhysics, wheelPixels, clampZoom, previewScale, MIN_ZOOM, MAX_ZOOM, maxZoomForWindow, effectiveZoom, FIT_CSS_WIDTH, FIT_MIN_ZOOM } from "./smoothZoom.js";

const run = (p, seconds) => { let z = p.zoom; for (let t = 0; t < seconds; t += 1 / 60) z = p.step(1 / 60); return z; };

// One notch down zooms out about 10 %, gliding (not a jump), then stops.
{
  const p = createZoomPhysics(1);
  p.push(100);
  const first = p.step(1 / 60);
  assert.ok(first < 1 && first > 0.98, `first frame moves only a little (${first})`);
  const end = run(p, 3);
  assert.ok(end > 0.87 && end < 0.93, `one notch ~10 % (${end})`);
  assert.equal(p.moving, false, "comes to rest");
}
// A fast flick (three quick notches) travels further than one notch.
{
  const a = createZoomPhysics(1); a.push(-100); const one = run(a, 3);
  const b = createZoomPhysics(1); b.push(-100); b.push(-100); b.push(-100); const three = run(b, 3);
  assert.ok(three > one * 1.2, `flick goes further (${one} vs ${three})`);
}
// Clamped to 50 % .. 200 %.
{
  const p = createZoomPhysics(1);
  for (let i = 0; i < 40; i++) p.push(-500);
  assert.equal(Math.round(run(p, 5) * 1000) / 1000, MAX_ZOOM);
  const q = createZoomPhysics(1);
  for (let i = 0; i < 40; i++) q.push(500);
  assert.equal(Math.round(run(q, 5) * 1000) / 1000, MIN_ZOOM);
}
// Ctrl+0 eases back to exactly 100 %; Ctrl+= steps ~10 %.
{
  const p = createZoomPhysics(1.6);
  p.easeTo(1);
  assert.equal(run(p, 1), 1);
  p.nudge(1);
  const up = run(p, 1);
  assert.ok(up > 1.09 && up < 1.12, `nudge ~10 % (${up})`);
}
// The glide is short: one notch settles within 0.8 s.
{
  const p = createZoomPhysics(1);
  p.push(100);
  run(p, 0.8);
  assert.equal(p.moving, false, "settles within 0.8 s");
}
// GPU preview scale is relative to the applied zoom; ~1 means no transform.
assert.equal(previewScale(1.1, 1.1), 1);
assert.ok(Math.abs(previewScale(1.2, 1) - 1.2) < 1e-9);
assert.ok(Math.abs(previewScale(0.75, 1.5) - 0.5) < 1e-9);
assert.equal(previewScale(9, 1), MAX_ZOOM);
assert.equal(wheelPixels({ deltaY: 3, deltaMode: 1 }), 48);
assert.equal(clampZoom("x"), 1);
assert.equal(clampZoom(9), MAX_ZOOM);
// Polish pass: the zoom ceiling keeps the page at least 960 x 600 CSS px.
assert.equal(maxZoomForWindow({ dipWidth: 1280, dipHeight: 800 }), 1.33);
assert.equal(maxZoomForWindow({ dipWidth: 3840, dipHeight: 2160 }), MAX_ZOOM);
assert.equal(maxZoomForWindow({ dipWidth: 800, dipHeight: 500 }), 1, "never below 100 %");
assert.equal(maxZoomForWindow({}), MAX_ZOOM);
// Narrow windows (portrait monitor, owner Dec 2026): zoom out so the page keeps the desktop layout.
assert.equal(maxZoomForWindow({ dipWidth: 720, dipHeight: 900 }), 0.9, "1080 px portrait at 150 %: 720 DIP -> 90 %");
assert.equal(720 / 0.9, FIT_CSS_WIDTH, "which keeps 800 CSS px");
assert.ok(720 / maxZoomForWindow({ dipWidth: 720, dipHeight: 900 }) > 768, "never the phone layout (<= 768 CSS px)");
assert.equal(maxZoomForWindow({ dipWidth: 640, dipHeight: 1000 }), 0.8);
assert.equal(maxZoomForWindow({ dipWidth: 400, dipHeight: 1000 }), FIT_MIN_ZOOM, "floor");
assert.equal(maxZoomForWindow({ dipWidth: 864, dipHeight: 740 }), 1, "864 DIP (125 %) keeps 100 %");
assert.equal(effectiveZoom(1, maxZoomForWindow({ dipWidth: 1080, dipHeight: 930 })), 1, "1080 DIP portrait keeps 100 %");
// What is shown = the user's zoom lowered to the ceiling; the user's own zoom is kept.
assert.equal(effectiveZoom(1, 0.9), 0.9);
assert.equal(effectiveZoom(1.2, 1.33), 1.2);
assert.equal(effectiveZoom(0.8, 0.9), 0.8, "a smaller own zoom stays");
assert.equal(effectiveZoom(undefined, 2), 1);
// Only the user's own changes are stored; the window fitting itself never is.
const src = (await import("node:fs")).readFileSync(new URL("./smoothZoom.js", import.meta.url), "utf8");
assert.match(src, /if \(userMotion\) \{[\s\S]{0,120}preferred = physics\.zoom;[\s\S]{0,120}store\(preferred\)/, "store only after a user zoom");
assert.match(src, /effectiveZoom\(preferred, ceiling\)/, "a wider window eases back to the user's zoom");
{
  const p = createZoomPhysics(1.2);
  p.setMax(1.33);
  for (let i = 0; i < 20; i++) p.push(-400);
  assert.ok(run(p, 3) <= 1.3301, "wheel stops at the window ceiling");
  p.nudge(1);
  assert.ok(run(p, 1) <= 1.3301, "Ctrl+= stops at the ceiling");
  assert.equal(p.setMax(1.1), true, "a smaller window lowers the ceiling");
  assert.ok(Math.abs(run(p, 1) - 1.1) < 0.002, "an over-large zoom eases back down");
}

// A zoom changed under the window (Electron shared one zoom per origin: a narrow admin window
// zoomed itself to 75 % and the main window shrank too) is noticed and undone.
{
  const listeners = {};
  const docListeners = {};
  let frames = [];
  const store = new Map();
  let real = 1;
  // A 1535 DIP wide window: CSS px = DIP / zoom.
  const win = {
    get innerWidth() { return 1535 / real; },
    get innerHeight() { return 820 / real; },
    addEventListener: (t, fn) => { listeners[t] = fn; },
    removeEventListener: () => {},
  };
  globalThis.window = win;
  globalThis.document = {
    body: { style: { removeProperty() {} } },
    head: { appendChild() {} },
    documentElement: { appendChild() {}, lang: "tr" },
    visibilityState: "visible",
    createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, setAttribute() {} }),
    addEventListener: (t, fn) => { docListeners[t] = fn; },
    removeEventListener: () => {},
  };
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  globalThis.requestAnimationFrame = (fn) => { frames.push(fn); return frames.length; };
  globalThis.cancelAnimationFrame = () => {};
  const realSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn) => { fn(); return 0; };
  const flush = () => { let t = 0; for (let i = 0; i < 300 && frames.length; i++) { const f = frames; frames = []; t += 16; f.forEach((fn) => fn(t)); } };
  const bridge = { get: () => real, set: (f) => { real = f; } };
  const off = installSmoothZoom(bridge);
  assert.equal(real, 1, "wide window starts at 100 %");
  real = 0.75; // another window of the same origin zoomed out
  listeners.resize();
  flush();
  assert.ok(Math.abs(real - 1) < 0.002, `resize undoes a foreign zoom (${real})`);
  real = 0.75;
  listeners.focus();
  flush();
  assert.ok(Math.abs(real - 1) < 0.002, `focus undoes it too (${real})`);
  off();
  globalThis.setTimeout = realSetTimeout;
}

console.log("smoothZoom.selftest ok");
