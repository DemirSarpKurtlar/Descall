// node src/lib/stories/layers.selftest.mjs
// Story editor layer rules (draft A): limits, normalising, editing, geometry, media edits,
// fallbacks for older apps, undo / redo, and parity with the server copy
// (backend/lib/stories/layers.js) so the editor never builds a story the server rewrites.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as L from "./layers.js";

const require = createRequire(import.meta.url);
const S = require("../../../backend/lib/stories/layers.js");

const UID = "11111111-2222-4333-8444-555555555555";

// ---- limits match the server ----
for (const k of ["MAX_LAYERS", "TEXT_MAX", "MAX_STROKES", "MAX_POINTS", "BODY_MAX_BYTES"]) assert.equal(L[k], S[k], `${k} matches the server`);
for (const k of ["FONTS", "TEXT_BACKS", "ALIGNS", "STICKER_KINDS", "RESPONSE_KINDS", "STYLED_KINDS", "DECO_KEYS", "SLIDER_ICONS", "BRUSHES", "FILTER_KEYS"]) {
  assert.deepEqual([...L[k]], [...S[k]], `${k} matches the server`);
}
assert.equal(L.MAX_LAYERS, 20);
assert.equal(L.PALETTE.length, 9, "nine colours");
assert.equal(L.FONTS.length, 6, "six fonts");
assert.equal(L.FILTER_KEYS.length, 7, "seven filters");
assert.equal(L.ADJUST_KEYS.length, 5, "five adjustments");
assert.equal(L.DECOS.length, 12);

// ---- text layers ----
const t = L.normalizeLayer({ id: "abc", type: "text", text: "  Merhaba\n\n\n\ndünya  ", x: 2, y: -1, scale: 9, rotation: 370, font: "nope", color: "red", bg: "x", align: "x", size: 99 });
assert.equal(t.text.includes("Merhaba"), true);
assert.equal(t.x, 1);
assert.equal(t.y, 0);
assert.equal(t.scale, L.SCALE_MAX);
assert.equal(t.rotation, 10, "370° wraps to 10°");
assert.equal(t.font, "bold");
assert.equal(t.color, "#FFFFFF");
assert.equal(t.bg, "none");
assert.equal(t.align, "center");
assert.equal(t.size, L.SIZE_MAX);
assert.equal(L.normalizeLayer({ type: "text", text: "   " }), null, "empty text is dropped");
assert.equal(L.normalizeLayer({ type: "text", text: "x".repeat(500) }).text.length, L.TEXT_MAX);
assert.equal(L.normalizeLayer({ type: "nope" }), null);
assert.equal(L.normalizeLayer(null), null);
assert.equal(L.normalizeLayer([]), null);
assert.match(L.normalizeLayer({ id: "BAD ID!", type: "text", text: "a" }).id, /^[a-z0-9]{1,16}$/);

// ---- stickers ----
assert.equal(L.normalizeLayer({ type: "sticker", kind: "mention", userId: "nope" }), null, "mention needs a user id");
const men = L.normalizeLayer({ type: "sticker", kind: "mention", userId: UID.toUpperCase(), name: "Ece", style: "zzz" });
assert.equal(men.userId, UID);
assert.equal(men.style, "color");
const poll = L.normalizeLayer({ type: "sticker", kind: "poll", question: "Oyun?", options: ["Evet", "Hayır", "Belki"] });
assert.deepEqual(poll.options, ["Evet", "Hayır"], "two options");
assert.equal(L.normalizeLayer({ type: "sticker", kind: "countdown", endsAt: "nope" }), null);
assert.equal(L.normalizeLayer({ type: "sticker", kind: "voice", title: "x", at: "25:00" }).at, "", "bad time dropped");
assert.equal(L.normalizeLayer({ type: "sticker", kind: "voice", title: "x", at: "21:30" }).at, "21:30");
assert.equal(L.normalizeLayer({ type: "sticker", kind: "word", text: "" }), null);
assert.equal(L.normalizeLayer({ type: "sticker", kind: "deco", icon: "nope" }).icon, "heart");
assert.equal(L.normalizeLayer({ type: "sticker", kind: "badge", badgeId: "../x" }), null);
assert.equal(L.normalizeLayer({ type: "sticker", kind: "streak", peerId: UID }).peerId, UID);
assert.equal(L.normalizeLayer({ type: "sticker", kind: "now", title: "" }), null);
assert.equal(L.normalizeLayer({ type: "sticker", kind: "clock" }).style, "color");
assert.equal(L.normalizeLayer({ type: "sticker", kind: "deco", icon: "star" }).style, undefined, "decorations have no style");

// ---- drawing ----
const pts = [];
for (let i = 0; i < 9000; i += 1) pts.push(i % 1000, (i * 7) % 1000);
const d = L.normalizeLayer({ type: "draw", strokes: [{ brush: "neon", color: "#ff4fa3", size: 99, pts }, { brush: "x", pts: [1, 2, 3, 4] }] });
assert.equal(d.strokes[0].brush, "neon");
assert.equal(d.strokes[0].color, "#FF4FA3");
assert.equal(d.strokes[0].size, 40);
assert.equal(d.strokes[0].pts.length / 2, L.MAX_POINTS, "points capped");
assert.equal(d.strokes.length, 1, "no budget left for the second stroke");
assert.equal(L.normalizeLayer({ type: "draw", strokes: [] }), null);
assert.deepEqual(L.normPoints([1.4, 2.6, "x", 4, 2000, -5, 7]), [1, 3, 1000, 0]);

// ---- list rules ----
const many = Array.from({ length: 30 }, (_, i) => ({ id: "a", type: "text", text: `t${i}` }));
const list = L.normalizeLayers(many);
assert.equal(list.length, 20, "at most 20 layers");
assert.equal(new Set(list.map((l) => l.id)).size, 20, "unique ids");
const twoDraw = L.normalizeLayers([{ type: "draw", strokes: [{ pts: [1, 1, 2, 2] }] }, { type: "draw", strokes: [{ pts: [3, 3, 4, 4] }] }]);
assert.equal(twoDraw.length, 1, "one drawing");

// ---- parity: the client keeps what the server keeps ----
const sample = [
  { id: "t1", type: "text", text: "Selam", x: 0.3, y: 0.4, scale: 1.5, rotation: -20, font: "neon", color: "#2FC1FF", bg: "solid", align: "left", size: 9 },
  { id: "s1", type: "sticker", kind: "poll", x: 0.5, y: 0.6, scale: 1, rotation: 0, style: "white", question: "Bu akşam?", options: ["Evet", "Hayır"] },
  { id: "s2", type: "sticker", kind: "slider", x: 0.5, y: 0.7, question: "Ne kadar?", icon: "heart", style: "dark" },
  { id: "s3", type: "sticker", kind: "question", prompt: "Sor bana", style: "color" },
  { id: "s4", type: "sticker", kind: "voice", title: "Oyun gecesi", at: "21:00" },
  { id: "s5", type: "sticker", kind: "word", text: "VAY", color: "#FFD75A" },
  { id: "s6", type: "sticker", kind: "deco", icon: "crown", color: "#FFB443" },
  { id: "s7", type: "sticker", kind: "clock", style: "dark" },
  { id: "s8", type: "sticker", kind: "date" },
  { id: "d1", type: "draw", strokes: [{ brush: "marker", color: "#FFFFFF", size: 14, pts: [10, 10, 50, 60, 90, 120] }] },
];
assert.deepEqual(S.normalizeLayers(sample), L.normalizeLayers(sample), "same layers on both sides");
const media = { filter: "sunset", intensity: 70, adjust: { brightness: 10, contrast: -5, saturation: 20, warmth: 30, vignette: 40 }, crop: { zoom: 1.5, x: 0.2, y: -0.1, rot: 90, angle: 3.3, mirror: true }, fit: "fit", bg: "#141826" };
assert.deepEqual(S.normalizeMedia(media), L.normalizeMedia(media), "same media edits on both sides");
assert.equal(S.normalizeMedia(L.MEDIA_DEFAULT), null);
assert.equal(L.normalizeMedia(L.MEDIA_DEFAULT), null, "default edits are not stored");
for (const c of L.PALETTE) assert.equal(L.solidBox(c), S.solidBox(c), `solid box of ${c}`);
assert.equal(L.legacyText(sample), S.legacyText(sample));
assert.equal(L.legacyFont("type"), "mono");
assert.equal(L.legacyFont("clean"), "plain");
assert.equal(L.legacyFont("neon"), "bold");
assert.equal(L.legacyText([{ type: "sticker", kind: "mention", name: "Ece" }]), "@Ece");

// ---- media ----
const m = L.normalizeMedia({ filter: "nope", intensity: 500, crop: { rot: 100, angle: 90, zoom: 9 }, fit: "fit", bg: "blue" });
assert.equal(m.filter, "normal");
assert.equal(m.intensity, 100);
assert.equal(m.crop.rot, 90, "rounded to 90° steps");
assert.equal(m.crop.angle, 45);
assert.equal(m.crop.zoom, 4);
assert.equal(m.bg, "blur");
assert.equal(L.filterCss(L.MEDIA_DEFAULT), "none");
assert.match(L.filterCss({ ...L.MEDIA_DEFAULT, filter: "bw" }), /grayscale\(1\)/);
assert.match(L.filterCss({ ...L.MEDIA_DEFAULT, filter: "bw", intensity: 50 }), /grayscale\(0\.5\)/);
assert.match(L.filterCss({ ...L.MEDIA_DEFAULT, adjust: { ...L.MEDIA_DEFAULT.adjust, brightness: 100 } }), /brightness\(1\.5\)/);
assert.equal(L.mediaTransform(L.MEDIA_DEFAULT), "none");
assert.match(L.mediaTransform({ crop: { zoom: 1, rot: 90, angle: 0, mirror: true } }), /rotate\(90deg\).*scale\(-1, 1\)/);
assert.equal(L.vignetteOf({ adjust: { vignette: 50 } }), 0.5);

// ---- editing ----
const a = L.newText({ text: "A" });
const b = L.newSticker("poll");
const c = L.newSticker("deco", { icon: "star" });
assert.equal(c.icon, "star");
assert.equal(c.color, L.DECOS.find((x) => x[0] === "star")[2]);
for (const [k] of L.DECOS) assert.deepEqual(L.normalizeLayer({ id: "q", type: "sticker", kind: "deco", icon: k }), S.normalizeLayer({ id: "q", type: "sticker", kind: "deco", icon: k }), `deco ${k} colour matches`);
assert.equal(b.style, "color");
let layers = [a, b, c];
assert.deepEqual(L.bringForward(layers, a.id).map((l) => l.id), [b.id, a.id, c.id]);
assert.deepEqual(L.toTop(layers, a.id).map((l) => l.id), [b.id, c.id, a.id]);
assert.equal(L.bringForward(layers, c.id), layers, "already on top");
const dup = L.duplicate(layers, a.id);
assert.equal(dup.layers.length, 4);
assert.notEqual(dup.id, a.id);
assert.ok(dup.layers[3].x > a.x, "the copy sits a bit to the right");
assert.equal(L.duplicate(Array.from({ length: 20 }, () => L.newText({ text: "x" })), "nope"), null);
const full = Array.from({ length: 20 }, () => L.newText({ text: "x" }));
assert.equal(L.duplicate(full, full[0].id), null, "no copy when full");
assert.equal(L.canAdd(full), false);
assert.equal(L.canAdd(layers), true);
assert.equal(L.removeLayer(layers, b.id).length, 2);
assert.equal(L.updateLayer(layers, a.id, { text: "B" })[0].text, "B");
assert.equal(L.duplicate([L.newDraw()], "x"), null);

// ---- geometry ----
assert.deepEqual(L.snapMove(0.51, 0.3), { x: 0.5, y: 0.3, v: true, h: false }, "snaps to the vertical centre");
assert.deepEqual(L.snapMove(0.3, 0.495), { x: 0.3, y: 0.5, v: false, h: true });
assert.equal(L.snapMove(0.51, 0.5, { off: true }).v, false, "guides off (Alt)");
assert.deepEqual(L.snapRotation(2), { rotation: 0, snapped: true }, "0° guide");
assert.deepEqual(L.snapRotation(88), { rotation: 90, snapped: false });
assert.equal(L.snapRotation(22, { shift: true }).rotation, 15, "Shift = 15° steps");
assert.equal(L.snapRotation(20).rotation, 20);
const p = L.pinch({ scale: 1, rotation: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 20 });
assert.equal(p.scale, 2);
assert.equal(p.rotation, 90);
assert.equal(L.cornerScale({ scale: 1 }, { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 1000, y: 0 }), L.SCALE_MAX);
assert.equal(L.handleAngle({ x: 0, y: 0 }, { x: 0, y: -10 }), 0, "straight up = 0°");
assert.equal(L.handleAngle({ x: 0, y: 0 }, { x: 10, y: 0 }), 90);
assert.equal(L.pointInBox(5, 0, { cx: 0, cy: 0, w: 4, h: 20, rotation: 90 }), true, "turned box");
assert.equal(L.pointInBox(5, 0, { cx: 0, cy: 0, w: 4, h: 20 }), false);
const rect = { left: 0, top: 0, width: 400, height: 700 };
assert.equal(L.overTrash(200, 630, rect), true);
assert.equal(L.overTrash(200, 300, rect), false);
assert.equal(L.overTrash(1, 1, null), false);
const n = L.nudge({ x: 0.5, y: 0.5, rotation: 10, scale: 1 }, { dx: 0.01, rotate: 15, scale: 0.1 });
assert.equal(n.x, 0.51);
assert.equal(n.rotation, 30, "15° steps from 10° land on 30°");
assert.equal(n.scale, 1.1);

// ---- drawing helpers ----
assert.deepEqual(L.toUnits(180, 320, 360, 640), [500, 500]);
assert.deepEqual(L.addPoint([10, 10], 11, 11), [10, 10], "too close");
assert.deepEqual(L.addPoint([10, 10], 30, 10), [10, 10, 30, 10]);
assert.equal(L.pointCount([d]), L.MAX_POINTS);
assert.equal(L.strokeCount([d]), 1);
assert.match(L.strokePath([0, 0, 500, 500, 1000, 1000]), /^M0 0\.0Q500 889\.0 .*L1000 1778\.0$/);
assert.equal(L.strokePath([]), "");
assert.ok(L.strokeWidth(12, "marker") > L.strokeWidth(12, "pen"));

// ---- stickers' helpers ----
assert.deepEqual(L.pollPercents([1, 2]), [33, 67]);
assert.deepEqual(L.pollPercents([0, 0]), [0, 0]);
assert.deepEqual(L.countdownParts("2026-01-02T01:02:03Z", Date.parse("2026-01-01T00:00:00Z")), { d: 1, h: 1, m: 2, s: 3, done: false });
assert.equal(L.countdownParts("2020-01-01T00:00:00Z").done, true);
assert.deepEqual(L.answerable(sample).map((l) => l.id), ["s1", "s2", "s3", "s4"]);
assert.ok(L.payloadBytes({ a: "ç" }) > 8);

// ---- history ----
let h = L.createHistory({ v: 0 });
h = L.record(h, { v: 1 });
h = L.record(h, { v: 1 });
assert.equal(h.past.length, 1, "same state is not recorded twice");
h = L.record(h, { v: 2 });
h = L.undo(h);
assert.equal(h.present.v, 1);
h = L.redo(h);
assert.equal(h.present.v, 2);
h = L.undo(L.undo(h));
assert.equal(h.present.v, 0);
assert.equal(L.undo(h), h, "nothing more to undo");
h = L.record(h, { v: 9 });
assert.equal(h.future.length, 0, "a new step clears redo");
for (let i = 0; i < 100; i += 1) h = L.record(h, { v: i + 100 });
assert.equal(h.past.length, L.HISTORY_MAX);

// ---- text cleaning ----
assert.equal(L.cleanText("a‮b", 10), "ab", "bidi controls removed");
assert.equal(L.normHex("#abc"), "#AABBCC");
assert.equal(L.normHex("red"), null);
for (const v of ["abc", "#12345", "#ff4fa3", "zz", ""]) assert.equal(L.normHex(v), S.normHex(v), `normHex ${v}`);
assert.equal(L.wrapAngle(-190), 170);

console.log("layers.selftest ok");
