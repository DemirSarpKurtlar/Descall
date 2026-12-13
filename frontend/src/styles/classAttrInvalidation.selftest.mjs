// node src/styles/classAttrInvalidation.selftest.mjs
// iPhone chat push / pop (Dec 2026): a `[class*="…"]` (any attribute selector on
// `class`) in an ANCESTOR compound files its descendants under the invalidation set
// of the class attribute itself, so every class change on any element (.app-root,
// .app-main-slot, <body>: several per push / pop) restyles those descendants below it.
// With a universal (`.pcolor-name-bare > *`) or a bare tag (`> span:last-child`) on
// the right that is every element / every <span> of the open chat: 1,700 elements
// restyled three times per chat open (~125 ms each at 4x CPU, devtools trace with
// invalidation tracking). The right-hand compound after such an ancestor must name a
// class or id. Selectors with the attribute only on the right (self invalidation) are fine.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import assert from "node:assert/strict";

const root = new URL("..", import.meta.url).pathname;
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === "node_modules") continue;
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith(".css")) files.push(p);
  }
})(root);

/** Splits at depth 0 (outside () and []) on the given character test. */
function splitTop(text, isSep) {
  const out = [];
  let depth = 0;
  let cur = "";
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === "(" || c === "[") depth += 1;
    else if (c === ")" || c === "]") depth -= 1;
    if (depth === 0 && isSep(c, i)) {
      out.push(cur);
      cur = "";
      continue;
    }
    cur += c;
  }
  out.push(cur);
  return out;
}

/** Compounds of a complex selector, left to right. */
function compounds(selector) {
  const norm = selector.replace(/\s*([>+~])\s*/g, " $1 ").trim();
  return splitTop(norm, (c) => c === " ").filter((p) => p && !/^[>+~]$/.test(p));
}

const CLASS_ATTR = /\[\s*class\s*(?:[*^$~|]?=|\])/;
// A class or id anywhere in the subject compound (also inside :is() / :where()).
const NAMES_ELEMENT = /[.#][A-Za-z_-]/;

export function offendingSelectors(css) {
  const bad = [];
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const re = /([^{}@;]+)\{/g;
  let m;
  while ((m = re.exec(clean))) {
    const prelude = m[1].trim();
    if (!prelude || !CLASS_ATTR.test(prelude)) continue;
    for (const sel of splitTop(prelude, (c) => c === ",")) {
      const parts = compounds(sel.trim());
      if (parts.length < 2) continue;
      const ancestors = parts.slice(0, -1);
      if (!ancestors.some((p) => CLASS_ATTR.test(p))) continue;
      const subject = parts[parts.length - 1].replace(/::?(before|after|placeholder|selection|marker|first-line|first-letter|backdrop)\b.*$/, "");
      if (!NAMES_ELEMENT.test(subject.replace(/\[[^\]]*\]/g, ""))) bad.push(sel.trim());
    }
  }
  return bad;
}

// The rule itself.
assert.deepEqual(offendingSelectors(`:root .a[class*="x-"] .b > * { color: red }`), [':root .a[class*="x-"] .b > *']);
assert.deepEqual(offendingSelectors(`.t[class*="s-"] > span:last-child { color: red }`), ['.t[class*="s-"] > span:last-child']);
assert.deepEqual(offendingSelectors(`.t[class*="s-"] > :is(.a, .b):last-child { color: red }`), []);
assert.deepEqual(offendingSelectors(`.t[class*="s-"] .msg-link::before { color: red }`), []);
assert.deepEqual(offendingSelectors(`.t[class*="s-"]::before, .u > * { color: red }`), []);

const hits = [];
for (const f of files) {
  for (const sel of offendingSelectors(readFileSync(f, "utf8"))) hits.push(`${relative(root, f)}: ${sel}`);
}
assert.deepEqual(hits, [], `a [class…=] ancestor before a universal / bare-tag subject restyles the whole page on every class change:\n${hits.join("\n")}`);
console.log(`classAttrInvalidation selftest: ok (${files.length} css files)`);
