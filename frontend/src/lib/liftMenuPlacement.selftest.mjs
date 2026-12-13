// node src/lib/liftMenuPlacement.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { liftMenuPlacement } from "./liftMenuPlacement.js";

// iPhone 15 Pro: 393 x 852, status bar 59, home indicator 34.
const P = { W: 393, H: 852, insetTop: 59, insetBottom: 34 };
const row = (y) => ({ x: 16, y, width: 360, height: 64 });

// Fits below the row.
let p = liftMenuPlacement({ ...P, rect: row(120), h: 400 });
assert.equal(p.top, 120 + 64 + 10);
assert.equal(p.maxH, null);

// Fits above (row low on the screen).
p = liftMenuPlacement({ ...P, rect: row(700), h: 400 });
assert.equal(p.top, 700 - 10 - 400);
assert.ok(p.top >= 59 + 8, "never under the status bar");

// Owner report (Dec 2026): the full server menu (~780 pt) on a row in the middle of the list:
// it used to be pushed up to y = 12, under the clock, and over the pressed server.
p = liftMenuPlacement({ ...P, rect: row(380), h: 780 });
assert.ok(p.top >= 59 + 8, `top ${p.top} clears the status bar`);
assert.ok(p.maxH && p.top + p.maxH <= 852 - 34 - 8 + 0.5, "ends above the home indicator");
const end = p.top + p.maxH;
assert.ok(end <= 380 - 10 || p.top >= 380 + 64 + 10, "never covers the lifted row");

// Row near the top: the menu goes below with a scroll.
p = liftMenuPlacement({ ...P, rect: row(140), h: 780 });
assert.equal(p.top, 140 + 64 + 10);
assert.equal(p.maxH, 852 - 42 - (140 + 64 + 10));

// No notch (browser): 12 px edges as before.
p = liftMenuPlacement({ W: 390, H: 700, rect: row(300), h: 900 });
assert.ok(p.top >= 12 && p.top + p.maxH <= 688);

const menus = readFileSync(new URL("../components/servers/hub/menus.jsx", import.meta.url), "utf8");
assert.match(menus, /liftMenuPlacement\(/, "LiftMenu uses liftMenuPlacement");
console.log("liftMenuPlacement.selftest ok");
// Keyboard up (Dec 2026): the bottom edge is the visible area (keyboard taken off once,
// hooks/useMobileKeyboard readVisibleArea), re-read when the keyboard moves; a field that
// has the keyboard keeps focus (no inert, no focus move), taps do not blur it.
assert.match(menus, /H: area\.bottom/);
assert.match(menus, /watchVisibleArea\(/);
assert.match(menus, /keepTyping\] = useState\(\(\) => typeof document !== "undefined" && isTextEntry\(document\.activeElement\)\)/);
assert.match(menus, /<Layer onClose=\{onClose\} z=\{10060\} label=\{label\} keepTyping=\{keepTyping\}>/);
const kit = readFileSync(new URL("../components/servers/hub/kit.jsx", import.meta.url), "utf8");
assert.match(kit, /useModalFocus\(!keepTyping, ref\)/);
console.log("liftMenuPlacement.selftest keyboard ok");
