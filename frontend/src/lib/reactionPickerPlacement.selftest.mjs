// The "Add reaction" picker never opens under the conversation header (it used to on the top
// message of a chat, image messages most of all) and stays inside the visible list column.
// Run: node src/lib/reactionPickerPlacement.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ceilingOver, placeReactionPicker } from "./reactionPickerPlacement.js";

const R = (left, top, right, bottom) => ({ left, top, right, bottom });
const clip = R(300, 40, 1200, 900);
const size = { width: 240, height: 180 };
const header = [R(316, 52, 700, 96), R(1000, 52, 1184, 96)];

// Room above: opens above the smiley, as before.
let p = placeReactionPicker({ anchor: R(400, 600, 428, 628), size, clip, obstacles: header });
assert.deepEqual(p, { left: 400, top: 600 - 8 - 180, side: "above" });

// Top message with a picture: the smiley sits right under the header, so above would land
// under the header pills. It opens below instead.
p = placeReactionPicker({ anchor: R(400, 200, 428, 228), size, clip, obstacles: header });
assert.equal(p.side, "below");
assert.equal(p.top, 236);
assert.ok(p.top >= 96, "never under the header");

// A header pill only matters over the picker's columns: a smiley under the gap between the
// pills can still open above when there is room under the title bar.
p = placeReactionPicker({ anchor: R(760, 250, 788, 278), size, clip, obstacles: header });
assert.equal(p.side, "above");
assert.equal(p.top, 62);

// Obstacles below the smiley are ignored (the composer is not a ceiling).
p = placeReactionPicker({ anchor: R(400, 600, 428, 628), size, clip, obstacles: [R(300, 860, 1200, 900)] });
assert.equal(p.side, "above");

// Neither side fits: the side with more room, clamped into the visible area under the header.
const short = R(300, 40, 1200, 400);
p = placeReactionPicker({ anchor: R(400, 230, 428, 258), size, clip: short, obstacles: header });
assert.equal(p.side, "below");
assert.ok(p.top >= 104 && p.top + size.height <= 392, `clamped: ${p.top}`);
p = placeReactionPicker({ anchor: R(400, 280, 428, 308), size, clip: short, obstacles: header });
assert.equal(p.side, "above");
assert.equal(p.top, 104, "pinned under the header");

// Horizontal clamp to the column (right edge and left edge).
p = placeReactionPicker({ anchor: R(1150, 600, 1178, 628), size, clip });
assert.equal(p.left, 1200 - 8 - 240);
p = placeReactionPicker({ anchor: R(200, 600, 228, 628), size, clip });
assert.equal(p.left, 308);

// Hover toolbar reaction pill / full picker: the ceiling is the header over those columns.
assert.equal(ceilingOver(header, 400, 640, 40), 96);
assert.equal(ceilingOver(header, 720, 980, 40), 40, "between the pills the list top counts");
assert.equal(ceilingOver([], 0, 100, 12), 12);
const list = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../components/chat/MessageList.jsx"), "utf8");
const flip = list.slice(list.indexOf("const [pickerFlip, setPickerFlip]"), list.indexOf("const [pickerFlip, setPickerFlip]") + 1800);
assert.match(flip, /ceilingOver\(covers, b\.right - 340, b\.right/, "the quick pill flips below when the header covers it");
assert.match(flip, /ceilingOver\(covers, b\.right - 240, b\.right/, "the full picker only flips up when it clears the header");

// Wiring: the picker is a portal on <body>, placed by this module, and the smiley stays
// visible while it is open (the :has() check no longer sees a portaled picker).
const here = dirname(fileURLToPath(import.meta.url));
const comp = readFileSync(join(here, "../components/chat/MessageReactions.jsx"), "utf8");
assert.match(comp, /<OverlayPortal>\s*<AnimatePresence>/, "picker renders through OverlayPortal");
assert.match(comp, /placeReactionPicker\(/);
assert.match(comp, /className="reaction-picker is-portaled"/);
assert.match(comp, /reaction-add-wrapper\$\{showPicker \? " is-picker-open" : ""\}/);
const pill = readFileSync(join(here, "../styles/reaction-pill.css"), "utf8");
assert.match(pill, /:not\(\.is-picker-open\)/);
const polish = readFileSync(join(here, "../styles/ui-polish.css"), "utf8");
assert.match(polish, /\.reaction-picker\.is-portaled \{\s*position: fixed;/);

console.log("reactionPickerPlacement selftest: ok");
