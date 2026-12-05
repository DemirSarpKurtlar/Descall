// The flame body carries a CSS transform-origin (flicker animation, styles/dm-streak.css). A CSS
// origin also moves an SVG transform attribute, so the ember scale must live on a wrapper group,
// never on .dms-fl-body itself (owner report: the small flame sat right and low in its ring).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("./StreakIcons.jsx", import.meta.url), "utf8");
assert.doesNotMatch(src, /className="dms-fl-body"[^>]*transform=/, "no transform attribute on .dms-fl-body");
assert.match(src, /<g transform=\{tier === 0 \|\| burnt \? "translate\(32 32\) scale\(\.82\) translate\(-32 -32\)" : undefined\}>\s*<g className="dms-fl-body">/, "ember scale on a wrapper, centred");
const css = readFileSync(new URL("../../styles/dm-streak.css", import.meta.url), "utf8");
assert.match(css, /\.dms-flame \.dms-fl-body \{[^}]*transform-origin/, "the body keeps its flicker origin");
console.log("streakIcons selftest ok");
