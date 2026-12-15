// node src/lib/stories/layout.selftest.mjs
import assert from "node:assert/strict";
import { viewerLayout, composerLayout, storyIdFromSearch, isPhoneLayout } from "./layout.js";

// Viewer: 9:16-ish card, neighbours only where they fit.
const wide = viewerLayout(1440, 900, 40);
assert.equal(wide.ch, 800);
assert.equal(wide.cw, Math.round((800 * 383) / 680));
assert.equal(wide.nb, 2);
assert.equal(wide.arrows, true);
const narrow = viewerLayout(800, 900, 0);
assert.ok(narrow.nb < 2);
const tiny = viewerLayout(360, 700, 0);
assert.equal(tiny.nb, 0);
assert.ok(tiny.cw <= 360 - 100 || tiny.cw === 220);

// Composer: canvas never under the panel, never left of the window, 9:16.
for (const [w, h] of [[1920, 1080], [1440, 900], [1280, 800], [1024, 768], [900, 700]]) {
  const l = composerLayout(w, h);
  const right = 17 + 58 + 24 + 340 + 22;
  assert.ok(l.kx + l.kw / 2 <= w - right + 1, `canvas clears the panel at ${w}x${h}`);
  assert.ok(l.kx - l.kw / 2 >= 21, `canvas inside the window at ${w}x${h}`);
  assert.ok(Math.abs(l.kw / l.kh - 9 / 16) < 0.01, `9:16 at ${w}x${h}`);
  assert.ok(l.kt === 18 || l.kt === 70);
}
assert.equal(composerLayout(1920, 1080).kt, 18);
assert.ok(composerLayout(1920, 1080).kh <= 760);

// Push link parameter.
assert.equal(storyIdFromSearch("?story=abc-123"), "abc-123");
assert.equal(storyIdFromSearch("?x=1&story=6f1c2e3a-9b"), "6f1c2e3a-9b");
assert.equal(storyIdFromSearch("?story="), null);
assert.equal(storyIdFromSearch("?story=../etc"), null);
assert.equal(storyIdFromSearch("?story=" + "a".repeat(65)), null);
assert.equal(storyIdFromSearch(""), null);
assert.equal(storyIdFromSearch(null), null);

assert.equal(isPhoneLayout(), false); // no window under node

console.log("stories layout selftest ok");
