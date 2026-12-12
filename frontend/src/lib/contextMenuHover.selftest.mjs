import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rowHighlight } from "./contextMenuHover.js";

// Nothing open: only the hovered row is lit.
assert.deepEqual(rowHighlight(2, 2, null), { active: true, open: false });
assert.deepEqual(rowHighlight(1, 2, null), { active: false, open: false });

// Submenu of row 1 open, pointer on row 1: lit and open.
assert.deepEqual(rowHighlight(1, 1, 1), { active: true, open: true });

// Pointer moves to row 4 while row 1's submenu is still in its grace:
// row 4 lights at once, row 1 lets go of the highlight at once.
assert.deepEqual(rowHighlight(4, 4, 1), { active: true, open: false });
assert.deepEqual(rowHighlight(1, 4, 1), { active: false, open: false });

// Pointer left the root (active -1) while the submenu is open: parent stays open-lit.
assert.deepEqual(rowHighlight(1, -1, 1), { active: false, open: true });

// The menu uses the helper (never the old rule that hid the hovered row while a submenu was open).
const src = readFileSync(new URL("../components/ui/ContextMenu.jsx", import.meta.url), "utf8");
assert.match(src, /rowHighlight\(/);
assert.doesNotMatch(src, /i === active && !\(sub && sub\.index !== i\)/);
assert.match(src, /onMouseEnter=\{\(\) => \{\s*clearTimeout\(timers\.current\.close\);\s*if \(sub\) setActive\(sub\.index\);/);

console.log("contextMenuHover selftest ok");
