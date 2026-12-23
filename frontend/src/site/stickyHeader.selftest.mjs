// node src/site/stickyHeader.selftest.mjs
// The header is position: sticky and stays on screen while the page scrolls. It scrolled away
// (Dec 2026) because html AND body both had overflow set: the body then is a scroll box of its
// own that never scrolls, and sticky sticks to that box. Only the document may scroll.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("./site.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const body = 'html.has-mkt:not([data-app-shell="1"]) body';
const overflowOf = (selector) => {
  let value = null;
  for (const [, selectors, block] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectors.split(",").some((s) => s.trim() === selector)) continue;
    for (const [, prop, v] of block.matchAll(/(overflow(?:-[xy])?)\s*:\s*([^;]+);/g)) value = { prop, v: v.trim() };
  }
  return value;
};
assert.deepEqual(overflowOf(body), { prop: "overflow", v: "visible !important" }, "the last overflow rule of the marketing body is visible");
assert.match(readFileSync(new URL("./glass-public.css", import.meta.url), "utf8"), /\.mkt \.mkt-header \{\s*position: sticky;/);
console.log("stickyHeader selftest ok");
