// Phone in landscape = the phone layout (one column, glass tab bar), not the
// hybrid rail + list column + desktop header + floating tab bar it used to get
// once an iPhone / Android phone was wider than 768 px. Every phone-layout
// @media block in the app styles uses PHONE_LAYOUT_QUERY, and every
// desktop-width (min-width: 769px) block leaves phone screens out.
// Run: node src/lib/phoneLayoutQuery.selftest.mjs
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { PHONE_LAYOUT_QUERY } from "./bottomTabBar.js";
import { TABLET_MIN_SHORT_SIDE, PHONE_LAYOUT_MAX_WIDTH, deviceFormFactor, isPhoneLayout } from "./deviceLayout.js";

const src = fileURLToPath(new URL("..", import.meta.url));

// The query and the JS layout gate agree.
assert.equal(PHONE_LAYOUT_QUERY, `(max-width: ${PHONE_LAYOUT_MAX_WIDTH}px), (max-device-width: ${TABLET_MIN_SHORT_SIDE - 1}px), (max-device-height: ${TABLET_MIN_SHORT_SIDE - 1}px)`);
const iphoneLandscape = deviceFormFactor({ userAgent: "iPhone", screenShort: 393, nativePlatform: "ios" });
assert.equal(iphoneLandscape, "phone");
assert.equal(isPhoneLayout({ formFactor: iphoneLandscape, width: 852 }), true, "JS: a phone at 852 px is the phone layout");
assert.equal(isPhoneLayout({ formFactor: "tablet", width: 1024 }), false, "JS: iPad landscape stays desktop");

// A tiny media-query evaluator for the features used here.
function matches(query, env) {
  return query.split(",").some((part) => {
    const feats = [...part.matchAll(/\(([a-z-]+):\s*(\w+)\)/g)];
    return feats.every(([, name, raw]) => {
      if (name === "orientation") return (env.width > env.height ? "landscape" : "portrait") === raw;
      const v = Number.parseFloat(raw);
      const map = { "max-width": env.width <= v, "min-width": env.width >= v, "max-device-width": env.sw <= v, "min-device-width": env.sw >= v, "max-device-height": env.sh <= v, "min-device-height": env.sh >= v };
      assert.ok(name in map, `unknown feature ${name}`);
      return map[name];
    });
  });
}
const ENVS = {
  // iOS keeps screen.width/height portrait; Android swaps them on rotation.
  "iPhone 15 Pro portrait": { width: 393, height: 852, sw: 393, sh: 852, phone: true },
  "iPhone 15 Pro landscape": { width: 852, height: 393, sw: 393, sh: 852, phone: true },
  "iPhone Pro Max landscape": { width: 956, height: 440, sw: 440, sh: 956, phone: true },
  "Pixel 8 landscape": { width: 915, height: 412, sw: 915, sh: 412, phone: true },
  "iPhone landscape, keyboard up": { width: 852, height: 184, sw: 393, sh: 852, phone: true },
  "iPad mini portrait": { width: 744, height: 1133, sw: 744, sh: 1133, phone: true },
  "iPad 11 landscape": { width: 1194, height: 834, sw: 834, sh: 1194, phone: false },
  "iPad landscape, keyboard up": { width: 1194, height: 430, sw: 834, sh: 1194, phone: false },
  "Android tablet landscape": { width: 1280, height: 800, sw: 1280, sh: 800, phone: false },
  "Desktop 1440": { width: 1440, height: 900, sw: 1920, sh: 1080, phone: false },
  "Desktop narrow window": { width: 700, height: 900, sw: 1920, sh: 1080, phone: true },
};
const DESKTOP_769 = "(min-width: 769px) and (min-device-width: 600px) and (min-device-height: 600px)";
for (const [name, env] of Object.entries(ENVS)) {
  assert.equal(matches(PHONE_LAYOUT_QUERY, env), env.phone, `${name}: phone layout`);
  assert.equal(matches(DESKTOP_769, env), !env.phone, `${name}: desktop-width rules are the exact complement`);
}

// Every app stylesheet (the marketing site and the download page have their own layout).
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "site" || name === "node_modules") continue;
      walk(p, out);
    } else if (name.endsWith(".css")) out.push(p);
  }
  return out;
}
const phoneBlock = `@media ${PHONE_LAYOUT_QUERY} {`;
let phoneBlocks = 0;
for (const file of walk(src)) {
  const rel = relative(src, file);
  if (rel.startsWith("components/download/")) continue;
  const css = readFileSync(file, "utf8");
  for (const m of css.matchAll(/@media ([^{]*)\{/g)) {
    const q = m[1].trim();
    if (/^\(max-width: 768px\)$/.test(q)) assert.fail(`${rel}: phone block "@media ${q}" misses phones in landscape, use "${phoneBlock}"`);
    if (/^\(min-width: 769px\)/.test(q)) assert.ok(q.includes("(min-device-width: 600px) and (min-device-height: 600px)"), `${rel}: "@media ${q}" must leave phone screens out`);
  }
  phoneBlocks += css.split(phoneBlock).length - 1;
}
assert.ok(phoneBlocks >= 12, `phone-layout blocks found: ${phoneBlocks}`);
console.log("phoneLayoutQuery selftest ok");
