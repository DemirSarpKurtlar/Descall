// node src/styles/glass/lightFills.selftest.mjs
// iPhone glass, light theme: surfaces whose dark rule is a white 6-14% fill
// vanish on the light frost. Each one below needs a light override that draws
// a visible fill (no white-alpha background, no transparent).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
const light = read("./light.css");

function rulesFor(css, needle) {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    const sels = m[1].split(",").map((s) => s.replace(/\/\*[\s\S]*?\*\//g, "").trim());
    if (sels.some((s) => s.endsWith(needle))) out.push(m[2]);
  }
  return out;
}

const WHITE_ALPHA = /background:\s*rgba\(\s*255\s*,\s*255\s*,\s*255\s*,\s*0?\.\d+\s*\)/;
const CASES = [
  // [dark source file, selector tail as written in light.css]
  ["./activity-view.css", '[data-view="activity"] .g-activity-status'],
  ["./activity-view.css", '[data-view="activity"] .activity-current-card'],
  ["./activity-view.css", '[data-view="activity"] .g-activity-vis'],
  ["./activity-view.css", '[data-view="activity"] .g-activity-seg'],
  ["./activity-view.css", '[data-view="activity"] .g-activity-seg button.on'],
  ["./call.css", ".g-call-chips .calls-filter-chip:not(.active)"],
  ["./call.css", ".g-calls .calls-icon-btn"],
];

for (const [file, tail] of CASES) {
  const darkSel = tail.replace(":not(.active)", "");
  const dark = read(file);
  assert.ok(rulesFor(dark, darkSel).some((b) => WHITE_ALPHA.test(b)), `${file} still paints ${darkSel} with a white-alpha fill (else drop this case)`);
  const rules = rulesFor(light, tail).filter((b) => /background/.test(b));
  assert.ok(rules.length > 0, `light.css overrides ${tail}`);
  for (const body of rules) {
    assert.doesNotMatch(body, WHITE_ALPHA, `${tail}: light fill is not white-alpha`);
    assert.doesNotMatch(body, /background:\s*transparent/, `${tail}: light fill is visible`);
  }
}
for (const sel of light.match(/^[^{}/]+(?=\{)/gm) || []) {
  for (const s of sel.split(",")) assert.match(s.trim(), /^html\.glass-ui\[data-theme="light"\]/, `light.css rule stays scoped: ${s.trim()}`);
}
console.log("glass lightFills selftest ok");
