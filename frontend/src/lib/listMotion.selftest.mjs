// List choreography decisions (motion phase 3). Run: node frontend/src/lib/listMotion.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ENTER_MS,
  MAX_ADDED,
  MAX_REMOVED,
  STAGGER_MAX_DELAY_MS,
  classifyChange,
  diffKeys,
  flipDelta,
  keysSignature,
  motionReduced,
  GLIDE_MS,
  glideFrom,
  glideKeyframes,
  hasPillPaint,
  originFromPoint,
  popIn,
  popInKeyframes,
  POP_MS,
  POP_SCALE,
  risePlan,
  RISE_BUBBLE_MAX_PX,
  rectVisible,
  relativeDelta,
  staggerDelay,
  visibleRange,
} from "./listMotion.js";

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, "listMotion.js"), "utf8");
const hook = readFileSync(join(here, "../hooks/useListMotion.js"), "utf8");

// keysSignature
assert.equal(keysSignature([]), "");
assert.equal(keysSignature(null), "");
assert.equal(keysSignature([1, "a"]), keysSignature(["1", "a"]));
assert.notEqual(keysSignature(["a", "b"]), keysSignature(["b", "a"]), "order matters");

// diffKeys
{
  const d = diffKeys(["a", "b", "c"], ["a", "c", "d"]);
  assert.deepEqual(d.added, ["d"]);
  assert.deepEqual(d.removed, ["b"]);
  assert.equal(d.appendedTail, true, "d lands after the last kept row");
}
{
  const d = diffKeys(["a", "b"], ["n", "a", "b"]);
  assert.deepEqual(d.added, ["n"]);
  assert.equal(d.appendedTail, false, "a chat on top is an insertion");
}
{
  const d = diffKeys(["a", "b"], ["b", "a"]);
  assert.deepEqual(d.added, []);
  assert.deepEqual(d.removed, []);
  assert.equal(d.appendedTail, false);
}
assert.deepEqual(diffKeys(undefined, ["x"]).added, ["x"]);

// classifyChange: a reload / search / history page is "bulk", left alone.
assert.equal(classifyChange(diffKeys(["a"], ["a", "b"])), "small");
assert.equal(classifyChange(diffKeys([], Array.from({ length: MAX_ADDED + 1 }, (_, i) => `k${i}`))), "bulk");
assert.equal(classifyChange(diffKeys(Array.from({ length: MAX_REMOVED + 1 }, (_, i) => `k${i}`), [])), "bulk");
assert.equal(classifyChange(null), "none");

// Stagger: capped so the whole entrance stays near 250 ms.
assert.equal(staggerDelay(0), 0);
assert.equal(staggerDelay(-3), 0);
assert.equal(staggerDelay(2), 24);
assert.equal(staggerDelay(100), STAGGER_MAX_DELAY_MS);
assert.ok(STAGGER_MAX_DELAY_MS + ENTER_MS <= 280, "stagger total stays short");

// flipDelta / relativeDelta
assert.equal(flipDelta({ left: 0, top: 10 }, { left: 0, top: 10.2 }), null, "sub pixel is noise");
assert.deepEqual(flipDelta({ left: 0, top: 100 }, { left: 0, top: 40 }), { dx: 0, dy: 60 });
assert.equal(flipDelta(null, { left: 0, top: 0 }), null);
assert.deepEqual(relativeDelta({ dx: 0, dy: 60 }, null), { dx: 0, dy: 60 });
assert.equal(relativeDelta({ dx: 0, dy: 60 }, { dx: 0, dy: 60 }), null, "moves with its group: nothing of its own");
assert.deepEqual(relativeDelta({ dx: 0, dy: 80 }, { dx: 0, dy: 60 }), { dx: 0, dy: 20 });

// rectVisible
assert.equal(rectVisible({ top: 10, bottom: 50, width: 10, height: 40 }, 800), true);
assert.equal(rectVisible({ top: 2000, bottom: 2050, width: 10, height: 50 }, 800), false);
assert.equal(rectVisible({ top: 10, bottom: 10, width: 0, height: 0 }, 800), false, "not rendered");

// visibleRange: binary search over sorted rows.
{
  const rows = Array.from({ length: 500 }, (_, i) => ({ top: i * 50 - 5000, bottom: i * 50 - 5000 + 48 }));
  let reads = 0;
  const [first, last] = visibleRange(rows.length, (i) => { reads += 1; return rows[i]; }, 800, 0);
  assert.equal(first, 100);
  assert.equal(last, 115);
  assert.ok(reads < 40, `measures a few rows only (${reads})`);
  assert.deepEqual(visibleRange(0, () => null, 800), [0, -1]);
}

// risePlan: the list slides by what the re-pin scrolled, the bubble makes up the rest.
assert.deepEqual(risePlan({ scrolled: 56, bubbleHeight: 40, gap: 16 }), { list: 56, bubble: 0 });
assert.deepEqual(risePlan({ scrolled: 0, bubbleHeight: 40, gap: 16 }), { list: 0, bubble: 56 }, "short chat: the bubble rises alone");
assert.deepEqual(risePlan({ scrolled: 3000, bubbleHeight: 40 }), { list: 0, bubble: 56 }, "a long jump lands, only the bubble rises");
assert.deepEqual(risePlan({ scrolled: 0, bubbleHeight: 900 }), { list: 0, bubble: RISE_BUBBLE_MAX_PX }, "tall media rises a capped distance");
assert.deepEqual(risePlan({ scrolled: 20, bubbleHeight: 40, gap: 16 }), { list: 20, bubble: 36 });
assert.deepEqual(risePlan({}), { list: 0, bubble: 16 });
assert.deepEqual(risePlan({ scrolled: NaN, bubbleHeight: NaN, gap: 0 }), { list: 0, bubble: 0 });

// Reduced motion: the in-app switch and the system setting.
assert.equal(motionReduced(null), true);
assert.equal(motionReduced({ document: { documentElement: { classList: { contains: (c) => c === "reduce-motion" } } }, matchMedia: () => ({ matches: false }) }), true);
assert.equal(motionReduced({ document: { documentElement: { classList: { contains: () => false } } }, matchMedia: () => ({ matches: true }) }), true);
assert.equal(motionReduced({ document: { documentElement: { classList: { contains: () => false } } }, matchMedia: () => ({ matches: false }) }), false);

// Compositor only: list animations touch transform / opacity, nothing that lays out.
const keyframes = src.match(/\[\{[^\]]*\}\]/g) || [];
assert.ok(keyframes.length >= 3, "keyframes found");
for (const k of keyframes) {
  assert.doesNotMatch(k, /height|width|top|left|margin|padding/, `layout property in ${k}`);
}
// framer-motion's commit-on-cancel shim matches only its own option shape: ours must differ.
assert.doesNotMatch(src, /iterations\s*:/);
// The hook measures the old layout in render (before React commits) and skips bulk changes.
assert.match(hook, /snapshot\(container, nested\)/);
assert.match(hook, /classifyChange\(diff\) !== "small"/);
assert.match(hook, /motionReduced\(\)/);
// A copy that fades out never takes clicks, focus or screen reader time.
assert.match(src, /setAttribute\("aria-hidden", "true"\)/);
assert.match(src, /setAttribute\("inert", ""\)/);
assert.match(src, /pointerEvents = "none"/);

// Menus open from the anchor corner: scale + fade, fade only when reduced.
{
  const k = popInKeyframes({ origin: "right bottom" });
  assert.equal(k.length, 2);
  assert.deepEqual(k[0], { opacity: 0, transform: `scale(${POP_SCALE})`, transformOrigin: "right bottom" });
  assert.deepEqual(k[1], { opacity: 1, transform: "none", transformOrigin: "right bottom" });
  assert.deepEqual(popInKeyframes({ reduced: true }), [{ opacity: 0 }, { opacity: 1 }]);
  assert.equal(popInKeyframes({ origin: "url(x)" })[0].transformOrigin, "left top", "junk origin falls back");
  assert.equal(popInKeyframes({ origin: "12px 40px" })[0].transformOrigin, "12px 40px");
  assert.equal(popInKeyframes({ scale: 7 })[0].transform, `scale(${POP_SCALE})`);
  assert.ok(POP_MS >= 150 && POP_MS <= 250, "iOS-like small-thing timing");
  assert.equal(originFromPoint(110, 220, 100, 200, 50, 80), "10px 20px");
  assert.equal(originFromPoint(500, -10, 100, 200, 50, 80), "50px 0px", "clamped inside the box");
  assert.equal(originFromPoint(NaN, NaN, 0, 0, 10, 10), "0px 0px");
  // DOM: one WAAPI animation on the element, no layout property.
  const calls = [];
  const el = { animate: (frames, opts) => { calls.push({ frames, opts }); return { cancel() {} }; } };
  popIn(el, { origin: "left bottom", reduced: false });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].opts.duration, POP_MS);
  assert.equal(calls[0].frames[0].transformOrigin, "left bottom");
  popIn(el, { reduced: true });
  assert.deepEqual(calls[1].frames, [{ opacity: 0 }, { opacity: 1 }]);
  assert.equal(popIn(null), null);
  assert.equal(popIn({}), null);
}

// Segmented controls: the selected pill glides from the old choice (FLIP).
{
  const a = { left: 0, top: 0, width: 80, height: 30 };
  const b = { left: 80, top: 0, width: 100, height: 30 };
  assert.deepEqual(glideFrom(a, b), { dx: -80, dy: 0, sx: 0.8, sy: 1 });
  assert.equal(glideFrom(a, a), null, "same place: nothing to glide");
  assert.equal(glideFrom(null, b), null);
  assert.equal(glideFrom(a, { left: 0, top: 0, width: 0, height: 30 }), null, "a collapsed target never divides by zero");
  assert.deepEqual(glideKeyframes({ dx: -80, dy: 0, sx: 0.8, sy: 1 }), [{ transform: "translate(-80px, 0px) scale(0.8, 1)" }, { transform: "none" }]);
  assert.deepEqual(glideKeyframes({ dx: 40, dy: 0, sx: 1, sy: 1 }), [{ transform: "translate(40px, 0px)" }, { transform: "none" }], "equal widths: no scale");
  assert.equal(glideKeyframes(null), null);
  assert.ok(GLIDE_MS >= 200 && GLIDE_MS <= 300);
  assert.equal(hasPillPaint({ backgroundColor: "rgba(0, 0, 0, 0)", backgroundImage: "none" }), false);
  assert.equal(hasPillPaint({ backgroundColor: "transparent", backgroundImage: "none" }), false);
  assert.equal(hasPillPaint({ backgroundColor: "rgba(255, 255, 255, 0.2)", backgroundImage: "none" }), true);
  assert.equal(hasPillPaint({ backgroundColor: "rgba(0, 0, 0, 0)", backgroundImage: "linear-gradient(red, blue)" }), true);
  assert.equal(hasPillPaint({ backgroundColor: "rgb(88, 122, 245)" }), true);
  assert.equal(hasPillPaint(null), false);
  const glide = readFileSync(join(here, "../hooks/useSegmentGlide.js"), "utf8");
  // The copy sits under the labels and never takes a click; reduced motion switches at once.
  assert.match(glide, /pointerEvents = "none"/);
  assert.match(glide, /zIndex = "-1"/);
  assert.match(glide, /isolation = "isolate"/);
  assert.match(glide, /motionReduced\(\)/);
  assert.doesNotMatch(glide, /\.animate\([^)]*(left|top|width|height)/);
}

console.log("listMotion.selftest: ok");
