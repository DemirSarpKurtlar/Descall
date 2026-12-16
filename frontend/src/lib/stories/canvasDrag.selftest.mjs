// node src/lib/stories/canvasDrag.selftest.mjs
// Story composer drag / pinch bookkeeping (caption + text story box), driven with fake pointer
// events: move, pinch, tap, and the ghost-pointer cases (a lost pointerup must never turn the
// next one-finger drag into a pinch).
import assert from "node:assert/strict";
import { createCanvasDrag, TAP_SLOP } from "./canvasDrag.js";

function harness(start = { x: 0.5, y: 0.5, scale: 1, rotation: 0 }) {
  let cur = { ...start };
  const taps = [];
  const d = createCanvasDrag({
    get: () => ({ ...cur }),
    onChange: (next) => {
      cur = typeof next === "function" ? next(cur) : next;
    },
    rect: () => ({ left: 0, top: 0, width: 400, height: 800 }),
    onTap: (e) => taps.push(e.pointerId),
  });
  const captured = [];
  const ev = (pointerId, clientX, clientY, pointerType = "touch") => ({
    pointerId, clientX, clientY, pointerType,
    currentTarget: { setPointerCapture: (id) => captured.push(id) },
  });
  return { d, ev, taps, captured, cur: () => cur };
}

// One finger: drag moves by the canvas fraction, clamped inside 0.05..0.95.
{
  const h = harness();
  h.d.down(h.ev(1, 100, 100));
  assert.deepEqual(h.captured, [1], "the box captures the pointer");
  h.d.move(h.ev(1, 140, 180));
  assert.deepEqual(h.cur(), { x: 0.6, y: 0.6, scale: 1, rotation: 0 });
  h.d.move(h.ev(1, 2000, 180));
  assert.equal(h.cur().x, 0.95, "clamped to the right edge");
  h.d.up(h.ev(1, 2000, 180));
  assert.deepEqual(h.d.state(), { pointers: 0, mode: null });
  assert.deepEqual(h.taps, [], "a drag is not a tap");
}

// Tap: a press that stays within TAP_SLOP calls onTap once (starts typing), and moves nothing.
{
  const h = harness();
  h.d.down(h.ev(7, 50, 50, "mouse"));
  h.d.move(h.ev(7, 50 + TAP_SLOP - 1, 50, "mouse"));
  h.d.up(h.ev(7, 50 + TAP_SLOP - 1, 50, "mouse"));
  assert.deepEqual(h.taps, [7]);
  assert.ok(Math.abs(h.cur().x - 0.5) < 0.02);
}

// Two fingers: pinch scales and turns from the start pair.
{
  const h = harness();
  h.d.down(h.ev(1, 0, 0));
  h.d.down(h.ev(2, 10, 0));
  assert.equal(h.d.state().mode, "pinch");
  h.d.move(h.ev(2, 0, 20));
  assert.equal(h.cur().scale, 2);
  assert.equal(h.cur().rotation, 90);
  // One finger lifts: the other keeps moving, no tap.
  h.d.up(h.ev(2, 0, 20));
  assert.equal(h.d.state().mode, "move");
  h.d.move(h.ev(1, 40, 0));
  assert.equal(h.cur().x, 0.6);
  h.d.up(h.ev(1, 40, 0));
  assert.deepEqual(h.taps, []);
}

// Ghost pointer, touch: a pointercancel / lostpointercapture without pointerup clears it, so the
// next single finger is a move, not a pinch (the old bug: pointer stayed in the map).
{
  const h = harness();
  h.d.down(h.ev(1, 100, 100));
  h.d.cancel(h.ev(1, 100, 100)); // lostpointercapture (or pointercancel) instead of pointerup
  assert.deepEqual(h.d.state(), { pointers: 0, mode: null });
  h.d.down(h.ev(2, 100, 100));
  assert.equal(h.d.state().mode, "move");
  h.d.move(h.ev(2, 140, 100));
  assert.equal(h.cur().x, 0.6);
  assert.equal(h.cur().scale, 1, "no accidental pinch");
  h.d.up(h.ev(2, 140, 100));
  // lostpointercapture after a normal pointerup is a no-op.
  h.d.cancel(h.ev(2, 140, 100));
  assert.deepEqual(h.d.state(), { pointers: 0, mode: null });
}

// Ghost pointer, mouse: a pointerup that never arrived (released outside the window) and no
// lostpointercapture either: the next mouse press starts clean (a mouse is one pointer).
{
  const h = harness();
  h.d.down(h.ev(1, 100, 100, "mouse"));
  h.d.down(h.ev(1, 100, 100, "mouse"));
  assert.deepEqual(h.d.state(), { pointers: 1, mode: "move" });
  h.d.down(h.ev(5, 100, 100, "mouse"));
  assert.deepEqual(h.d.state(), { pointers: 1, mode: "move" });
  h.d.move(h.ev(5, 60, 100, "mouse"));
  assert.equal(h.cur().x, 0.4);
}

// Moves of a pointer that is not pressed are ignored; a cancel is never a tap.
{
  const h = harness();
  h.d.move(h.ev(3, 500, 500));
  assert.deepEqual(h.cur(), { x: 0.5, y: 0.5, scale: 1, rotation: 0 });
  h.d.down(h.ev(3, 10, 10));
  h.d.cancel(h.ev(3, 10, 10));
  assert.deepEqual(h.taps, []);
}

console.log("canvasDrag selftest ok");

// Touch: the finger starts implicitly captured to a child (the text); the box's setPointerCapture
// moves it, so lostpointercapture fires on the child and bubbles to the box. That must not end the
// drag (4.5.10 bug: nothing could be dragged with a finger). The box's own loss still ends it.
{
  const h = harness();
  const box = {};
  const child = {};
  h.d.down(h.ev(3, 100, 100));
  h.d.lost({ pointerId: 3, target: child, currentTarget: box });
  assert.deepEqual(h.d.state(), { pointers: 1, mode: "move" }, "a child's lost capture keeps the drag");
  h.d.move(h.ev(3, 140, 180));
  assert.deepEqual(h.cur(), { x: 0.6, y: 0.6, scale: 1, rotation: 0 }, "the finger drag moves the text");
  h.d.lost({ pointerId: 3, target: box, currentTarget: box });
  assert.deepEqual(h.d.state(), { pointers: 0, mode: null }, "the box's own lost capture ends it");
}
