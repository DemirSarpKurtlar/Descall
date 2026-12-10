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

console.log("listMotion.selftest: ok");
