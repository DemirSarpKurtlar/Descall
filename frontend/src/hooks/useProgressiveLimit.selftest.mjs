// Long sidebar lists mount in steps (hooks/useProgressiveLimit.js).
// Perf pass Nov 2026: opening Sohbetler / Arkadaşlar with 300 rows took
// 600 to 900 ms from tap to paint; the first rows now paint with the tap.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PROGRESSIVE_FIRST, PROGRESSIVE_STEP, nextProgressiveLimit, progressiveSlice } from "./useProgressiveLimit.js";

const here = path.dirname(fileURLToPath(import.meta.url));

// The first step fills a tall window (desktop rows are about 56 px, 1440 px tall screens).
assert.ok(PROGRESSIVE_FIRST >= 30, "first step covers a full window of rows");
assert.ok(PROGRESSIVE_STEP >= PROGRESSIVE_FIRST, "later steps are larger");

// Steps walk to the end and then stay complete.
let limit = PROGRESSIVE_FIRST;
const seen = [];
while (limit !== Infinity) {
  seen.push(limit);
  limit = nextProgressiveLimit(limit, 300);
}
assert.deepEqual(seen, [40, 120, 200, 280], "300 rows: 40 with the tap, then three steps");
assert.equal(nextProgressiveLimit(Infinity, 5), Infinity, "a complete list stays complete");
assert.equal(nextProgressiveLimit(40, 100, 80), Infinity, "the step that reaches the end completes it");

// Slicing never copies a list that fits, and keeps order.
const rows = Array.from({ length: 300 }, (_, i) => i);
assert.equal(progressiveSlice(rows, Infinity), rows, "complete: same array");
const short = rows.slice(0, 10);
assert.equal(progressiveSlice(short, 40), short, "shorter than the step: same array");
assert.deepEqual(progressiveSlice(rows, 40), rows.slice(0, 40));
assert.deepEqual(progressiveSlice(null, 40), []);
assert.deepEqual(progressiveSlice(rows, 0), [], "friends: the offline list waits while the online one fills the step");

// Hook: steps after a painted frame, as interruptible transitions; nothing loaded = wait.
const src = fs.readFileSync(path.join(here, "useProgressiveLimit.js"), "utf8");
assert.match(src, /requestAnimationFrame\(\(\) => \{\s*timer = setTimeout/, "next step after the frame with the first rows");
assert.match(src, /startTransition\(\(\) => setLimit/, "steps are transitions (input interrupts them)");
assert.match(src, /count === 0\) return undefined/, "an empty (still loading) list does not mark itself complete");

// Wiring: the long sidebar lists use it.
const sidebar = fs.readFileSync(path.join(here, "../components/layout/ServerSidebar.jsx"), "utf8");
// The sliced rows are named once (list motion keys use the same slice) and then mapped.
assert.match(sidebar, /const shownDms = progressiveSlice\(safeDms, rowLimit\);/, "DM list");
assert.match(sidebar, /shownDms\.map\(/, "DM list rows");
assert.match(sidebar, /const shownGroups = progressiveSlice\(safeGroups, groupLimit\);/, "group list");
assert.match(sidebar, /shownGroups\.map\(/, "group list rows");
assert.equal((sidebar.match(/\{onlineRows\.map\(/g) || []).length, 2, "friends, online (both layouts)");
assert.equal((sidebar.match(/\{offlineRows\.map\(/g) || []).length, 2, "friends, offline (both layouts)");
assert.match(sidebar, /t\("Offline, \{count\}", \{ count: offlineShown\.length \}\)/, "section counts stay the full ones");

console.log("useProgressiveLimit selftest ok");
