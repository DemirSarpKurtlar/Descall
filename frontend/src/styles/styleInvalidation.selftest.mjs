// Run: node src/styles/styleInvalidation.selftest.mjs
// Selectors that make Chromium / WebKit restyle a whole subtree on every class change.
//
// Style invalidation works from the rightmost compound of a selector (the "subject"): a class,
// id, attribute or tag there lets the engine restyle only the matching descendants when an
// ancestor changes. A subject with none of these (`*`, `::before`, `:is(*)`, `> :first-child`)
// means "every descendant". Two shapes turn that into a page-wide cost:
//  1. An attribute test on `class` (`[class*="..."]`) in an ancestor compound: the engine
//     treats every class change on EVERY element as a change of that attribute, so with a
//     featureless subject any class toggle restyled the toggled element's whole subtree.
//     `:root:root .has-pcolor.pcolor-s2[class*="pc-s2-set-"] .pcolor-name-bare > *`
//     (shop2-c2.css) made an html class toggle cost ~42 ms at 4x CPU on the iPhone chat
//     instead of ~13 (keyboard open / close toggles kb-open, kb-bar-hidden ... every time).
//  2. A class on <html> that the app toggles at runtime, with a featureless subject:
//     `html.app-idle *` restyled every element when idle began (every 15 s) and on the first
//     touch after it (lib/appVisibility.js installIdleLoopPause marks the loops instead).
// Measured with e2e/iosSmoothness/run.cjs --trace --trace-inval + traceSummary.cjs.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("..", import.meta.url));
const files = [];
(function walk(d) {
  for (const f of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, f.name);
    if (f.isDirectory()) { if (f.name !== "node_modules") walk(p); } else if (f.name.endsWith(".css")) files.push(p);
  }
})(SRC);

function splitTop(s, ch) {
  const out = []; let d = 0; let q = null; let cur = "";
  for (const c of s) {
    if (q) { cur += c; if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if (c === "(" || c === "[") d++;
    if (c === ")" || c === "]") d--;
    if (c === ch && d === 0) { out.push(cur); cur = ""; } else cur += c;
  }
  out.push(cur);
  return out;
}
function compounds(sel) {
  const out = []; let d = 0; let q = null; let cur = "";
  const s = sel.trim();
  for (const c of s) {
    if (q) { cur += c; if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if (c === "(" || c === "[") d++;
    if (c === ")" || c === "]") d--;
    if (d === 0 && (/\s/.test(c) || c === ">" || c === "+" || c === "~")) { if (cur) out.push(cur); cur = ""; continue; }
    cur += c;
  }
  if (cur) out.push(cur);
  return out;
}
/** Does the compound give the invalidation a feature (class, id, attribute, tag)? */
export function hasFeatures(c) {
  const rest = c.replace(/::?[a-zA-Z-]+(\((?:[^()]|\([^()]*\))*\))?/g, (m) => {
    const arg = m.match(/^:(is|where|matches)\((.*)\)$/);
    if (arg) {
      const ok = splitTop(arg[2], ",").every((p) => { const cs = compounds(p); return hasFeatures(cs[cs.length - 1] || ""); });
      return ok ? ".x" : "";
    }
    return "";
  });
  return /[.#[]|^[a-zA-Z]/.test(rest.replace(/^\*/, ""));
}
function* selectors() {
  for (const f of files) {
    const src = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
    const re = /([^{}]+)\{/g;
    let m;
    while ((m = re.exec(src))) {
      const pre = m[1].trim();
      if (!pre || pre.startsWith("@") || /^(from|to|\d+(\.\d+)?%)\b/.test(pre)) continue;
      const line = src.slice(0, m.index + m[1].length - m[1].trimStart().length).split("\n").length;
      for (const sel of splitTop(pre, ",")) yield { file: relative(SRC, f), line, sel: sel.trim().replace(/\s+/g, " ") };
    }
  }
}

// Self-check of the helper.
assert.equal(hasFeatures("*"), false);
assert.equal(hasFeatures("*::before"), false);
assert.equal(hasFeatures(":is(*, *::before)"), false);
assert.equal(hasFeatures(":first-child"), false);
assert.equal(hasFeatures("span:last-child"), true);
assert.equal(hasFeatures(".a"), true);
assert.equal(hasFeatures('[data-x~="y"]::before'), true);
assert.equal(hasFeatures(":is(.a, .b)"), true);

// Toggled on <html> while the app runs (keyboard, idle, cosmetic budget).
const HOT_ROOT_CLASSES = ["app-idle", "kb-open", "kb-native", "kb-snap", "kb-bar-hidden", "kb-closing", "cx-covered"];
const hotRe = new RegExp(`^(html|:root)[^ >+~]*\\.(${HOT_ROOT_CLASSES.join("|")})\\b|^(html|:root):is\\([^)]*\\.(${HOT_ROOT_CLASSES.join("|")})\\b`);

const classAttr = [];
const hot = [];
let n = 0;
for (const { file, line, sel } of selectors()) {
  n += 1;
  const cs = compounds(sel);
  if (cs.length < 2) continue;
  const subject = cs[cs.length - 1];
  if (hasFeatures(subject)) continue;
  const ancestors = cs.slice(0, -1).join(" ");
  if (/\[class\s*([*^$|~]?=|\])/.test(ancestors)) classAttr.push(`${file}:${line}  ${sel}`);
  if (hotRe.test(cs[0])) hot.push(`${file}:${line}  ${sel}`);
}
assert.ok(n > 5000, `scanned the app's selectors (${n})`);
assert.deepEqual(classAttr, [], "a [class…] test in an ancestor needs a class / tag / attribute on the subject (else every class change restyles the subtree)");
assert.deepEqual(hot, [], `a rule keyed on a runtime <html> class (${HOT_ROOT_CLASSES.join(", ")}) needs a class / tag / attribute on the subject`);
console.log(`styleInvalidation.selftest ok (${n} selectors)`);
