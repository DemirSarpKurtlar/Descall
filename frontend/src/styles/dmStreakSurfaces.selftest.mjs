// DM serisi chat surfaces CSS (styles/dm-streak-surfaces.css): theme rules must not out-rank the
// state classes they sit next to, and the today card's ruler is laid out in px by the component.
//  - The header chip's day segments: a light-theme `.dms-seg i` rule (0,3,1) beat `.is-lit` /
//    `.is-today` (0,2,1), so in light themes the lit days were the same grey as the empty ones.
//  - .dms-today-lbl spans get their left edge from todayLabelLayout (streakUi.js): no centring
//    transform (it pushed labels over "00:00" / each other).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, "dm-streak-surfaces.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));

const segLight = rules.filter((r) => r.sel.split(",").some((s) => /data-theme="light"\]/.test(s) && /\.dms-seg i\b/.test(s)));
assert.ok(segLight.length, "light theme still styles the empty segments");
for (const r of segLight) {
  for (const s of r.sel.split(",")) {
    if (!/\.dms-seg i\b/.test(s)) continue;
    assert.ok(/:not\(\.is-lit\)/.test(s) && /:not\(\.is-today\)/.test(s), `light segment rule must skip lit / today days: ${s.trim()}`);
  }
}
assert.ok(rules.some((r) => /^\.dms-seg i\.is-lit$/.test(r.sel) && /background/.test(r.body)), "lit segments keep their flame gradient");

const lbl = rules.filter((r) => /\.dms-today-lbl span/.test(r.sel));
assert.ok(lbl.length, "ruler label rules exist");
for (const r of lbl) assert.ok(!/transform/.test(r.body), `ruler labels are placed in px, no transform: ${r.sel}`);

console.log("dmStreakSurfaces.selftest ok");
