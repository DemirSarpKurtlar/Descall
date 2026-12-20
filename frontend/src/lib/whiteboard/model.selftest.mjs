// node src/lib/whiteboard/model.selftest.mjs
// Ortak beyaz tahta: stroke ops, ownership, merge, undo / redo, bounds, hit test, scope,
// and parity with the generated backend copy.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import * as M from "./model.js";
import { buildCjs } from "../../../scripts/gen-whiteboard-model.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const B = require("../../../backend/lib/whiteboard/model.js");

let n = 0;
const ok = (name) => {
  n += 1;
  console.log(`  ok ${name}`);
};

// generated copy is current and exports the same names
{
  const want = buildCjs(readFileSync(path.join(here, "model.js"), "utf8"));
  const have = readFileSync(path.join(here, "../../../backend/lib/whiteboard/model.js"), "utf8");
  assert.equal(have, want, "backend copy is stale: node scripts/gen-whiteboard-model.mjs");
  assert.deepEqual(Object.keys(B).sort(), Object.keys(M).sort());
  ok("backend copy generated from the ESM source");
}

// sanitize
{
  const S = M.sanitizeOp;
  assert.equal(S(null), null);
  assert.equal(S({ t: "begin", id: "x", tool: "pen", color: "#FFFFFF", pts: [1, 2, 0.5] }), null, "short id");
  assert.equal(S({ t: "begin", id: "abcd1", tool: "spray", color: "#FFFFFF", pts: [1, 2, 0.5] }), null, "tool");
  assert.equal(S({ t: "begin", id: "abcd1", tool: "pen", color: "#123456", pts: [1, 2, 0.5] }), null, "colour off the palette");
  assert.equal(S({ t: "begin", id: "abcd1", tool: "pen", color: "#ffffff", pts: [1, 2] }), null, "not triples");
  const pen = S({ t: "begin", id: "abcd1", tool: "pen", color: "#7c97ff", w: 99, pts: [99999, -99999, 7], by: "evil", z: 9 });
  assert.deepEqual(pen, { t: "begin", id: "abcd1", tool: "pen", color: "#7C97FF", w: 14, pts: [M.BOUNDS.maxX, M.BOUNDS.minY, 1] });
  assert.equal(S({ t: "begin", id: "abcd2", tool: "rect", color: "#FFFFFF", pts: [1, 2, 3] }), null);
  assert.ok(S({ t: "begin", id: "abcd2", tool: "rect", color: "#FFFFFF", pts: [1, 2, 3, 4] }));
  assert.equal(S({ t: "begin", id: "abcd3", tool: "text", color: "#FFFFFF", pts: [1, 2], text: "   " }), null, "blank text");
  const txt = S({ t: "begin", id: "abcd3", tool: "text", color: "#FFFFFF", pts: [1, 2], text: "Liste\u202E" + "a".repeat(400) });
  assert.equal(txt.text.length, M.LIMITS.textLength);
  assert.ok(!txt.text.includes("\u202E"), "bidi override stripped");
  const many = new Array((M.LIMITS.batchPoints + 1) * 3).fill(1);
  assert.equal(S({ t: "add", id: "abcd1", pts: many }), null, "batch cap");
  assert.equal(S({ t: "erase", ids: [] }), null);
  assert.deepEqual(S({ t: "erase", ids: ["abcd1", "abcd1", "../x", "abcd2"] }), { t: "erase", ids: ["abcd1", "abcd2"] });
  assert.deepEqual(S({ t: "undo", extra: 1 }), { t: "undo" });
  assert.equal(S({ t: "nope" }), null);
  ok("sanitizeOp keeps only palette colours, known tools, clamped points");
}

// reducer: strokes, ownership, end, erase, clear, undo / redo
function scenario(Mod) {
  const log = [];
  const board = Mod.createBoard();
  const A = "u-a";
  const Bu = "u-b";
  const run = (user, raw) => {
    const op = Mod.sanitizeOp(raw);
    const res = op ? Mod.applyOp(board, user, op) : { ok: false, code: "BAD" };
    log.push(JSON.stringify(res));
    return res;
  };
  const r1 = run(A, { t: "begin", id: "a-0001", tool: "pen", color: "#FFFFFF", pts: [10, 10, 0.5] });
  assert.equal(r1.ok, true);
  assert.equal(r1.z, 1);
  assert.equal(r1.out[0].item.by, A);
  assert.equal(r1.out[0].item.open, true);
  assert.equal(run(Bu, { t: "add", id: "a-0001", pts: [11, 11, 0.5] }).code, "NOT_OPEN", "only the author extends a stroke");
  assert.equal(run(A, { t: "add", id: "a-0001", pts: [20, 20, 0.6, 30, 30, 0.7] }).ok, true);
  assert.equal(run(A, { t: "begin", id: "a-0001", tool: "pen", color: "#FFFFFF", pts: [1, 1, 1] }).code, "DUPLICATE");
  assert.equal(run(A, { t: "end", id: "a-0001" }).ok, true);
  assert.equal(run(A, { t: "add", id: "a-0001", pts: [40, 40, 0.5] }).code, "NOT_OPEN", "a closed stroke takes no more points");
  assert.equal(board.points, 3);
  run(Bu, { t: "begin", id: "b-0001", tool: "rect", color: "#5BE08F", pts: [100, 100, 200, 160] });
  assert.equal(run(A, { t: "set", id: "b-0001", pts: [0, 0, 1, 1] }).code, "NOT_OPEN", "only the author reshapes");
  assert.equal(run(Bu, { t: "set", id: "b-0001", pts: [100, 100, 300, 260] }).ok, true);
  run(Bu, { t: "end", id: "b-0001" });
  // B erases A's stroke; A undoes its own add (already gone) -> nothing; B undoes the erase -> back
  const er = run(Bu, { t: "erase", ids: ["a-0001", "zzzz9"] });
  assert.deepEqual(er.out, [{ t: "remove", ids: ["a-0001"] }]);
  assert.equal(board.points, 2);
  const ua = run(A, { t: "undo" });
  assert.deepEqual(ua.out, [], "A's stroke is already erased");
  assert.equal(ua.echo, true);
  const ub = run(Bu, { t: "undo" });
  assert.equal(ub.out[0].t, "restore");
  assert.equal(ub.out[0].items[0].id, "a-0001");
  assert.equal(ub.out[0].items[0].z, 1, "restored item keeps its paint order");
  assert.equal(board.points, 5);
  const rb = run(Bu, { t: "redo" });
  assert.deepEqual(rb.out, [{ t: "remove", ids: ["a-0001"] }]);
  // clear + undo restores everything
  run(Bu, { t: "undo" });
  const cl = run(A, { t: "clear" });
  assert.deepEqual(cl.out[0].ids.sort(), ["a-0001", "b-0001"]);
  assert.equal(board.items.size, 0);
  assert.deepEqual(Mod.historyCounts(board, A), { u: 1, r: 0 }, "A: add was undone, clear is the only step");
  const uc = run(A, { t: "undo" });
  assert.equal(uc.out[0].items.length, 2);
  assert.deepEqual(Mod.orderedItems(board.items).map((i) => i.id), ["a-0001", "b-0001"]);
  // undo of an add removes it, redo brings it back
  run(A, { t: "begin", id: "a-0002", tool: "marker", color: "#FFD166", pts: [5, 5, 0.5] });
  run(A, { t: "end", id: "a-0002" });
  assert.deepEqual(run(A, { t: "undo" }).out, [{ t: "remove", ids: ["a-0002"] }]);
  const re = run(A, { t: "redo" });
  assert.equal(re.out[0].items[0].id, "a-0002");
  // a new step clears the redo stack
  run(A, { t: "undo" });
  run(A, { t: "begin", id: "a-0003", tool: "text", color: "#FFFFFF", pts: [50, 50], text: "Liste" });
  assert.deepEqual(Mod.historyCounts(board, A).r, 0);
  // leaving closes open items
  run(Bu, { t: "begin", id: "b-0002", tool: "pen", color: "#FFFFFF", pts: [1, 1, 1] });
  assert.deepEqual(Mod.closeOpenItems(board, Bu), [{ t: "end", id: "b-0002" }]);
  const snap = Mod.snapshot(board);
  assert.deepEqual(snap.items.map((i) => i.id), ["a-0001", "b-0001", "a-0003", "b-0002"]);
  return log;
}
{
  const a = scenario(M);
  const b = scenario(B);
  assert.deepEqual(a, b, "client and server reducers give the same results");
  ok("reducer: ownership, erase, clear, per-person undo / redo, paint order");
}

// limits
{
  const board = M.createBoard();
  for (let i = 0; i < M.LIMITS.items; i += 1) {
    const r = M.applyOp(board, "u", M.sanitizeOp({ t: "begin", id: `i-${String(i).padStart(5, "0")}`, tool: "text", color: "#FFFFFF", pts: [0, 0], text: "x" }));
    assert.equal(r.ok, true);
  }
  assert.equal(M.applyOp(board, "u", M.sanitizeOp({ t: "begin", id: "over-1", tool: "text", color: "#FFFFFF", pts: [0, 0], text: "x" })).code, "BOARD_FULL");
  const h = M.historyCounts(board, "u");
  assert.equal(h.u, M.LIMITS.history, "history is capped");
  const s = M.createBoard();
  M.applyOp(s, "u", M.sanitizeOp({ t: "begin", id: "long-1", tool: "pen", color: "#FFFFFF", pts: [0, 0, 0.5] }));
  const batch = new Array(M.LIMITS.batchPoints * 3).fill(1);
  let code = null;
  for (let i = 0; i < 20 && !code; i += 1) {
    const r = M.applyOp(s, "u", M.sanitizeOp({ t: "add", id: "long-1", pts: batch }));
    if (!r.ok) code = r.code;
  }
  assert.equal(code, "STROKE_FULL");
  ok("item, stroke and history caps");
}

// client apply + merge
{
  const st = M.createClientBoard({ seq: 2, items: [{ id: "x-0001", by: "a", z: 2, tool: "pen", color: "#FFFFFF", w: 4, pts: [0, 0, 0.5] }] });
  assert.equal(M.applyRemote(st, { t: "add", id: "x-0001", pts: [1, 1, 0.5] }), true);
  assert.equal(st.items.get("x-0001").pts.length, 6);
  assert.equal(M.applyRemote(st, { t: "begin", item: { id: "x-0001", by: "a", z: 2, tool: "pen", color: "#FFFFFF", w: 4, pts: [] } }), false, "repeated begin ignored");
  assert.equal(M.applyRemote(st, { t: "remove", ids: ["x-0001"] }), true);
  assert.equal(M.applyRemote(st, { t: "remove", ids: ["x-0001"] }), false, "idempotent remove");
  assert.equal(M.applyRemote(st, { t: "restore", items: [{ id: "x-0001", by: "a", z: 2, tool: "pen", color: "#FFFFFF", w: 4, pts: [0, 0, 0.5] }] }), true);
  const merged = M.mergeOps([
    { t: "begin", id: "m-0001", tool: "pen", color: "#FFFFFF", w: 4, pts: [0, 0, 0.5] },
    { t: "add", id: "m-0001", pts: [1, 1, 0.5] },
    { t: "add", id: "m-0001", pts: [2, 2, 0.5] },
    { t: "begin", id: "m-0002", tool: "rect", color: "#FFFFFF", w: 4, pts: [0, 0, 1, 1] },
    { t: "set", id: "m-0002", pts: [0, 0, 5, 5] },
    { t: "set", id: "m-0002", pts: [0, 0, 9, 9] },
    { t: "end", id: "m-0002" },
    { t: "begin", id: "m-0003", tool: "pen", color: "#FFFFFF", w: 4, pts: [0, 0, 0.5] },
    { t: "end", id: "m-0003" },
    { t: "erase", ids: ["m-0003", "old-0001"] },
  ]);
  assert.deepEqual(merged, [
    { t: "begin", id: "m-0001", tool: "pen", color: "#FFFFFF", w: 4, pts: [0, 0, 0.5, 1, 1, 0.5, 2, 2, 0.5] },
    { t: "begin", id: "m-0002", tool: "rect", color: "#FFFFFF", w: 4, pts: [0, 0, 9, 9] },
    { t: "end", id: "m-0002" },
    { t: "erase", ids: ["old-0001"] },
  ]);
  ok("client apply is idempotent; merge coalesces points, keeps the last shape, drops erased local items");
}

// bounds, export rect, hit test
{
  const items = [
    { id: "p-0001", z: 1, tool: "pen", color: "#FFFFFF", w: 4, pts: [100, 100, 0.5, 300, 200, 0.5] },
    { id: "r-0001", z: 2, tool: "rect", color: "#FFFFFF", w: 4, pts: [400, 400, 600, 500] },
    { id: "e-0001", z: 3, tool: "ellipse", color: "#FFFFFF", w: 4, pts: [700, 100, 900, 300] },
    { id: "t-0001", z: 4, tool: "text", color: "#FFFFFF", w: 20, pts: [50, 600], text: "Liste" },
  ];
  const b = M.boardBounds(items);
  assert.deepEqual([Math.round(b.x), Math.round(b.y)], [50, 98]);
  assert.ok(b.x + b.w >= 902 && b.y + b.h >= 600);
  assert.equal(M.boardBounds([]), null);
  const ex = M.exportRect(items);
  assert.ok(Math.abs(ex.w / ex.h - 1.6) < 0.01, "export keeps 16:10");
  assert.ok(ex.x <= b.x && ex.y <= b.y && ex.x + ex.w >= b.x + b.w && ex.y + ex.h >= b.y + b.h);
  assert.deepEqual(M.exportRect([]), { x: 0, y: 0, w: 1600, h: 1000 });
  assert.deepEqual(M.hitTest(items, 200, 150, 6), ["p-0001"], "on the pen segment");
  assert.deepEqual(M.hitTest(items, 500, 450, 6), [], "inside the rect, not on its edge");
  assert.deepEqual(M.hitTest(items, 400, 450, 6), ["r-0001"]);
  assert.deepEqual(M.hitTest(items, 800, 100, 6), ["e-0001"], "top of the ellipse");
  assert.deepEqual(M.hitTest(items, 800, 200, 6), [], "ellipse centre");
  assert.deepEqual(M.hitTest(items, 70, 595, 6), ["t-0001"]);
  ok("bounds, 16:10 export rect, eraser hit test per shape");
}

// scope
{
  assert.equal(M.parseScope({ kind: "dm" }), null);
  assert.deepEqual(M.parseScope({ kind: "dm", peerId: "u-b" }), { kind: "dm", peerId: "u-b" });
  assert.equal(M.parseScope({ kind: "server", serverId: "s1", channelId: "../x" }), null);
  assert.deepEqual(M.parseScope({ kind: "server", serverId: "s1", channelId: "CH-1" }), { kind: "server", serverId: "s1", channelId: "ch-1" });
  assert.equal(M.scopeKey({ kind: "dm", peerId: "u-b" }, "u-a"), M.scopeKey({ kind: "dm", peerId: "u-a" }, "u-b"), "same key on both ends");
  assert.equal(M.scopeKey({ kind: "group", groupId: "g1" }, "x"), "group:g1");
  assert.equal(M.scopeKey({ kind: "server", serverId: "s", channelId: "c" }, "x"), "server:c");
  assert.equal(M.cursorColor("u-a"), M.cursorColor("u-a"));
  assert.ok(M.CURSOR_COLORS.includes(M.cursorColor("whoever")));
  ok("scope keys and cursor colours");
}

console.log(`whiteboard model selftest: ${n} groups passed`);
