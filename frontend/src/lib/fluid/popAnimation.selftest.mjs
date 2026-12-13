// Compositor-only pops and materialize (iPhone glass round 2, Dec 2026).
// Run: node frontend/src/lib/fluid/popAnimation.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cssSpring, SPRINGS } from "./springs.js";
import { popKeyframes, popRestStyle, readPopState, runPop, springTiming, tweenTiming, EASE } from "./popAnimation.js";

/* ── keyframes: transform + opacity only, missing keys = 1 ── */
assert.deepEqual(popKeyframes({ opacity: 0, scale: 0.6 }, {}), [{ opacity: 0, transform: "scale(0.6)" }, { opacity: 1, transform: "scale(1)" }]);
assert.deepEqual(popKeyframes({ opacity: 0 }, {}), [{ opacity: 0 }, { opacity: 1 }], "reduced motion: opacity only, no transform");
assert.deepEqual(popKeyframes({ scale: 1.03 }, { scale: 1, opacity: 0 }), [{ opacity: 1, transform: "scale(1.03)" }, { opacity: 0, transform: "scale(1)" }]);
for (const kf of [popKeyframes({ opacity: 0, scale: 0.9 }, { opacity: 0, scale: 0.94 })]) {
  for (const frame of kf) assert.deepEqual(Object.keys(frame).sort(), ["opacity", "transform"], "nothing but transform / opacity is animated");
}
assert.deepEqual(popRestStyle({}), {});
assert.deepEqual(popRestStyle({ scale: 1.03 }), { transform: "scale(1.03)" }, "a lifted resting state is the inline style");

/* ── timing: the same spring as framerSpring, sampled for CSS ── */
const t = springTiming(SPRINGS.materialize);
assert.equal(t.duration, cssSpring(SPRINGS.materialize).duration);
assert.ok(t.duration > 200 && t.duration < 900, `materialize settles in ${t.duration} ms`);
assert.equal(springTiming(SPRINGS.materialize), t, "cached per preset");
assert.deepEqual(tweenTiming(140), { duration: 140, easing: EASE.easeInOut });

/* ── live state for interrupted pops ── */
const prevGcs = globalThis.getComputedStyle;
globalThis.getComputedStyle = () => ({ opacity: "0.5", transform: "matrix(0.8, 0, 0, 0.8, 0, 0)" });
assert.deepEqual(readPopState({}), { opacity: 0.5, scale: 0.8 });
globalThis.getComputedStyle = () => ({ opacity: "1", transform: "none" });
assert.deepEqual(readPopState({}), { opacity: 1, scale: 1 });
globalThis.getComputedStyle = prevGcs;
let seen = null;
const fakeEl = { animate(kf, opts) { seen = { kf, opts }; return { cancel() {} }; } };
assert.ok(runPop(fakeEl, { opacity: 0 }, {}, t));
assert.equal(seen.opts.duration, t.duration);
assert.equal(seen.opts.fill, "none", "an enter leaves nothing filled: the element rests on its own style");
runPop(fakeEl, {}, { opacity: 0 }, t, "forwards");
assert.equal(seen.opts.fill, "forwards");
assert.equal(runPop({}, {}, {}, t), null, "no element.animate: rests without motion");

/* ── source guards: no main-thread scale / blur-radius loops left ── */
const here = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(join(here, rel), "utf8");
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const mat = strip(read("../../hooks/useMaterialize.js"));
assert.doesNotMatch(mat, /createValueAnimator|requestAnimationFrame|setProperty\(\s*["']--g-mat/, "useMaterialize writes nothing per frame");
assert.match(mat, /runPop\(/, "useMaterialize runs a Web Animation");

const material = strip(read("../../styles/glass/material.css"));
assert.doesNotMatch(material, /--g-mat\b(?!-origin)/, "no CSS reads a per-frame materialize progress");
for (const m of material.matchAll(/([^{}]*\.g-materialize[^{}]*)\{([^}]*)\}/g)) {
  assert.doesNotMatch(m[2], /backdrop-filter|filter\s*:/, `${m[1].trim()} never animates or overrides the blur`);
}
for (const m of material.matchAll(/([^{}]*\[data-pressed\][^{}]*)\{([^}]*)\}/g)) {
  if (/prefers-reduced-motion/.test(m[1])) continue;
  assert.doesNotMatch(m[2], /(^|[;\s])filter\s*:/, `${m[1].trim()}: press feedback is a wash, never a filter layer`);
}

const pop = strip(read("../../components/ui/PopMotion.jsx"));
assert.match(pop, /usePresence\(\)/, "PopMotion still waits inside AnimatePresence");
assert.doesNotMatch(pop, /<motion\./);

const hubMenus = strip(read("../../components/servers/hub/menus.jsx"));
assert.doesNotMatch(hubMenus, /from "framer-motion"|<motion\.|framerSpring/, "hub long-press / voice menus: no framer scale on the main thread");
assert.match(hubMenus, /function LiftMenu[\s\S]*<PopMotion className="svh-lift[\s\S]*<PopMotion onMouseDown/, "LiftMenu lift + menu pop on the compositor");

const kit = strip(read("../../components/servers/hub/kit.jsx"));
for (const cls of ["svh-form", "svh-alert"]) {
  assert.match(kit, new RegExp(`<PopMotion className="${cls} `), `${cls} pops on the compositor`);
}

const row = strip(read("../rowMenuMotion.js"));
assert.doesNotMatch(row, /framerSpring|transition:/, "row menus carry PopMotion timings, not framer transitions");
const sidebar = strip(read("../../components/layout/ServerSidebar.jsx"));
for (const name of ["DmContextMenu", "GroupContextMenu"]) {
  const start = sidebar.indexOf(`function ${name}`);
  const body = sidebar.slice(start, sidebar.indexOf("\nfunction ", start + 10));
  assert.match(body, /<PopMotion[\s\S]*\{\.\.\.rowMenuMotion\(reduceMotion\)\}/, `${name} pops through PopMotion`);
  assert.doesNotMatch(body, /<motion\.div[^>]*rowMenuMotion/, `${name}: no framer scale`);
}
const action = strip(read("../../components/ui/GlassActionMenu.jsx"));
assert.match(action, /<PopMotion[\s\S]*\{\.\.\.rowMenuMotion\(reduceMotion\)\}/, "GlassActionMenu pops through PopMotion");

console.log("popAnimation selftest ok");
