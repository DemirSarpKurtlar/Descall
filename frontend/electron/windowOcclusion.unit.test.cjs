const test = require("node:test");
const assert = require("node:assert/strict");
const { occlusionInsets, fillsWorkArea, clientBounds, fitBoundsToWorkArea, measureWindowOcclusion, minimumSizeForWorkArea, overflowBy, moveFitPlan, MOVE_FIT_SLACK } = require("./windowOcclusion.cjs");

const work = { x: 0, y: 0, width: 1920, height: 1040 };

test("a client that stops at the work area has no inset", () => {
  const insets = occlusionInsets({
    bounds: { x: 0, y: 0, width: 1920, height: 1040 },
    workArea: work,
  });
  assert.equal(insets.bottomInset, 0);
  assert.equal(insets.topInset, 0);
});

test("a maximized window whose client already fills the work area is not padded", () => {
  const insets = occlusionInsets({
    bounds: work,
    workArea: work,
  });
  assert.equal(insets.bottomInset, 0);
});

test("a client that reaches the monitor bottom reports the taskbar height", () => {
  const insets = occlusionInsets({
    bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    workArea: work,
  });
  assert.equal(insets.bottomInset, 40);
});

test("a top taskbar is a top inset only when the client crosses it", () => {
  const topWork = { x: 0, y: 48, width: 1920, height: 1032 };
  const inside = occlusionInsets({ bounds: topWork, workArea: topWork });
  assert.equal(inside.bottomInset, 0);
  assert.equal(inside.topInset, 0);

  const covering = occlusionInsets({
    bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    workArea: topWork,
  });
  assert.equal(covering.topInset, 48);
  assert.equal(covering.bottomInset, 0);
});

test("the client rect is measured, not the HWND frame hanging past it", () => {
  const frame = { x: -8, y: -8, width: 1936, height: 1056 };
  const client = { x: 0, y: 0, width: 1920, height: 1040 };
  assert.deepEqual(clientBounds(frame, client), client);
  const insets = occlusionInsets({ bounds: clientBounds(frame, client), workArea: work });
  assert.equal(insets.bottomInset, 0);
  assert.equal(insets.topInset, 0);
});

test("dpi slop of 2px is not an inset", () => {
  const insets = occlusionInsets({
    bounds: { x: -1, y: -1, width: 1922, height: 1042 },
    workArea: work,
  });
  assert.equal(insets.bottomInset, 0);
  assert.equal(insets.topInset, 0);
  assert.equal(insets.leftInset, 0);
  assert.equal(insets.rightInset, 0);
});

test("a 1400×900 window is centered inside a roomy work area", () => {
  const fitted = fitBoundsToWorkArea({ width: 1400, height: 900 }, work, { minWidth: 1200, minHeight: 700 });
  assert.equal(fitted.width, 1400);
  assert.equal(fitted.height, 900);
  assert.equal(fitted.x, 260);
  assert.equal(fitted.y, 70);
  assert.equal(fitted.minWidth, 1200);
  assert.equal(fitted.minHeight, 700);
});

test("a window taller than a scaled laptop work area shrinks to fit", () => {
  const laptop = { x: 0, y: 0, width: 1536, height: 824 };
  const fitted = fitBoundsToWorkArea({ width: 1400, height: 900 }, laptop, { minWidth: 1200, minHeight: 700 });
  assert.equal(fitted.width, 1400);
  assert.equal(fitted.height, 824);
  assert.equal(fitted.y, 0);
  assert.equal(fitted.minHeight, 700);
  assert.ok(fitted.y + fitted.height <= laptop.height);
});

test("a window hanging past the taskbar is pulled back up", () => {
  const fitted = fitBoundsToWorkArea(
    { x: 100, y: 400, width: 1400, height: 800 },
    work,
    { minWidth: 1200, minHeight: 700 },
  );
  assert.equal(fitted.height, 800);
  assert.equal(fitted.y, 240);
  assert.equal(fitted.y + fitted.height, work.y + work.height);
});

test("minimum size cannot exceed a short work area", () => {
  const short = { x: 10, y: 20, width: 1100, height: 640 };
  const fitted = fitBoundsToWorkArea({ width: 1400, height: 900 }, short, { minWidth: 1200, minHeight: 700 });
  assert.equal(fitted.width, 1100);
  assert.equal(fitted.height, 640);
  assert.equal(fitted.x, 10);
  assert.equal(fitted.y, 20);
  assert.equal(fitted.minWidth, 1100);
  assert.equal(fitted.minHeight, 640);
});

test("fillsWorkArea allows a 2px DPI slop", () => {
  assert.equal(fillsWorkArea({ x: 0, y: 1, width: 1921, height: 1039 }, work), true);
  assert.equal(fillsWorkArea({ x: 100, y: 100, width: 1400, height: 900 }, work), false);
});

// Fake electron.screen so measureWindowOcclusion sees a 1920x1040 work area
// above a 40px taskbar (the real module is not loadable under node --test).
function withFakeScreen(fn) {
  const Module = require("node:module");
  const original = Module._load;
  Module._load = function (request, ...rest) {
    if (request === "electron") {
      return { screen: { getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }) } };
    }
    return original.call(this, request, ...rest);
  };
  try { return fn(); } finally { Module._load = original; }
}
function fakeWin({ maximized = false, bounds }) {
  return {
    isDestroyed: () => false,
    isMaximized: () => maximized,
    isFullScreen: () => false,
    getBounds: () => bounds,
    getContentBounds: () => bounds,
  };
}

test("a restored window dragged over the taskbar is not squeezed (it overflows the screen)", () => {
  // Bottom edge 250px below the work area, i.e. under the taskbar and off screen.
  const win = fakeWin({ bounds: { x: 20, y: 390, width: 1400, height: 900 } });
  const insets = withFakeScreen(() => measureWindowOcclusion(win));
  assert.deepEqual(insets, { bottomInset: 0, topInset: 0, leftInset: 0, rightInset: 0 });
});

test("a maximized window whose client crosses the taskbar still gets the inset", () => {
  const win = fakeWin({ maximized: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 } });
  const insets = withFakeScreen(() => measureWindowOcclusion(win));
  assert.equal(insets.bottomInset, 40);
});

test("minimum size follows the display: a portrait monitor never keeps the 1200 px floor", () => {
  const limits = { minWidth: 1200, minHeight: 700 };
  assert.deepEqual(minimumSizeForWorkArea({ x: 0, y: 0, width: 1920, height: 1040 }, limits), { minWidth: 1200, minHeight: 700 });
  // 1080 x 1920 portrait at 100 %, 125 % and 150 % (work area without the taskbar).
  assert.deepEqual(minimumSizeForWorkArea({ x: 1920, y: 0, width: 1080, height: 1872 }, limits), { minWidth: 1080, minHeight: 700 });
  assert.deepEqual(minimumSizeForWorkArea({ x: 1920, y: 0, width: 864, height: 1497 }, limits), { minWidth: 864, minHeight: 700 });
  assert.deepEqual(minimumSizeForWorkArea({ x: 1920, y: 0, width: 720, height: 1248 }, limits), { minWidth: 720, minHeight: 700 });
  // Short landscape laptop at 150 %.
  assert.deepEqual(minimumSizeForWorkArea({ x: 0, y: 0, width: 1280, height: 672 }, limits), { minWidth: 1200, minHeight: 672 });
  assert.deepEqual(minimumSizeForWorkArea(null, limits), { minWidth: 1200, minHeight: 700 });
});

test("4.4.3: a moved window is never pulled back by its own invisible borders (it slid left and right)", () => {
  const work = { x: 0, y: 0, width: 1920, height: 1032 };
  // Snapped / dragged flush to the edge: Windows reports the frame 7-8 px past the work area.
  const flush = { x: -7, y: 0, width: 1934, height: 1039 };
  assert.equal(overflowBy(flush, work), 7);
  assert.ok(overflowBy(flush, work) <= MOVE_FIT_SLACK);
  assert.equal(moveFitPlan({ trigger: "moved", displayChanged: false, overflow: overflowBy(flush, work) }), "minimum");
  assert.equal(moveFitPlan({ trigger: "moved", displayChanged: true, overflow: 7 }), "minimum");
  // Far past the edge on the same display: still only the minimum size (the user put it there).
  assert.equal(moveFitPlan({ trigger: "moved", displayChanged: false, overflow: 400 }), "minimum");
  // Dragged onto a narrower display and hanging off it: pulled back once.
  assert.equal(moveFitPlan({ trigger: "moved", displayChanged: true, overflow: 400 }), "contain");
  // The 'moved' echo of our own move is ignored, so the pull never loops.
  assert.equal(moveFitPlan({ trigger: "moved", displayChanged: true, overflow: 400, sinceSelfMoveMs: 200 }), "skip");
  // A display change or the reveal contains a real overflow, not the borders.
  assert.equal(moveFitPlan({ trigger: "display", overflow: 400 }), "contain");
  assert.equal(moveFitPlan({ trigger: "display", overflow: 8 }), "minimum");
  assert.equal(overflowBy({ x: 10, y: 10, width: 800, height: 600 }, work), 0);
});
