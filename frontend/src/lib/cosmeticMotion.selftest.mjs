// lib/cosmeticMotion.js + styles/glass/cosmetic-budget.css: on the iPhone glass
// UI only the newest on-screen skinned bubbles loop, and every cosmetic loop
// holds still while scrolling, under a full-screen scrim, while a page slides
// and under glass-lite. Also guards the skin sheets: a chat bubble skin may
// only loop on the bubble box or its ::before / ::after (what the budget
// pauses), never on the message content, and no glass rule gives a message
// bubble a backdrop-filter.
// Run: node src/lib/cosmeticMotion.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const styles = join(here, "../styles");

// The module imports its stylesheet; stub CSS imports for node.
const { registerHooks } = await import("node:module");
registerHooks?.({
  resolve(spec, ctx, next) {
    if (spec.endsWith(".css")) return { url: "data:text/javascript,export default {}", shortCircuit: true };
    return next(spec, ctx);
  },
});
const {
  pickLiveBubbles,
  installCosmeticMotion,
  BUBBLE_LIVE_MAX,
  LIVE_ATTR,
  OFF_ATTR,
  SCROLL_ATTR,
  SCROLL_SETTLE_MS,
  COVER_CLASS,
  COVER_SELECTOR,
} = await import("./cosmeticMotion.js");

// ── pickLiveBubbles ──
{
  const order = ["a", "b", "c", "d", "e"];
  const before = (x, y) => order.indexOf(x) < order.indexOf(y);
  assert.deepEqual(pickLiveBubbles(["d", "a", "e", "b"], 3, before), ["b", "d", "e"], "newest three in document order");
  assert.deepEqual(pickLiveBubbles(["c", "a"], 3, before), ["a", "c"], "fewer than the budget: all live");
  assert.deepEqual(pickLiveBubbles([], 3, before), []);
  assert.deepEqual(pickLiveBubbles(["a", "b"], 0, before), [], "budget 0: none");
  assert.ok(BUBBLE_LIVE_MAX >= 1 && BUBBLE_LIVE_MAX <= 4, "a small, bounded budget");
}

// ── installCosmeticMotion with a fake DOM ──
function fakeEnv({ glass = true } = {}) {
  let seq = 0;
  const all = [];
  const timers = new Map();
  let tid = 1;
  const frames = [];
  const classes = new Set(glass ? ["glass-ui"] : []);
  const listeners = {};
  let covered = false;
  const mk = (cls) => {
    const attrs = new Map();
    const el = {
      nodeType: 1,
      idx: seq++,
      cls,
      isConnected: true,
      firstElementChild: null,
      matches: (sel) => sel.split(",").some((s) => s.trim() === `.${cls}`),
      hasAttribute: (k) => attrs.has(k),
      setAttribute: (k, v) => attrs.set(k, v),
      removeAttribute: (k) => attrs.delete(k),
      compareDocumentPosition: (other) => (other.idx > el.idx ? 4 : 2),
      querySelectorAll: () => [],
    };
    all.push(el);
    return el;
  };
  const bodyAttrs = new Map();
  const body = {
    nodeType: 1,
    hasAttribute: (k) => bodyAttrs.has(k),
    setAttribute: (k, v) => bodyAttrs.set(k, v),
    removeAttribute: (k) => bodyAttrs.delete(k),
    firstElementChild: {},
    matches: () => false,
    querySelectorAll: (sel) => all.filter((e) => e.matches(sel)),
  };
  const root = {
    classList: {
      contains: (c) => classes.has(c),
      add: (c) => classes.add(c),
      remove: (...cs) => cs.forEach((c) => classes.delete(c)),
      toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
    },
  };
  let ioCb = null;
  let moCb = null;
  const win = {
    document: {
      body,
      documentElement: root,
      querySelector: (sel) => (sel === COVER_SELECTOR && covered ? {} : null),
      querySelectorAll: () => [],
      addEventListener: (ev, fn) => { (listeners[ev] ||= new Set()).add(fn); },
      removeEventListener: (ev, fn) => listeners[ev]?.delete(fn),
    },
    IntersectionObserver: class { constructor(cb) { ioCb = cb; } observe() {} unobserve() {} disconnect() {} },
    MutationObserver: class { constructor(cb) { moCb = cb; } observe() {} disconnect() {} },
    requestAnimationFrame: (fn) => frames.push(fn),
    setTimeout: (fn, ms) => { const id = tid++; timers.set(id, { fn, ms }); return id; },
    clearTimeout: (id) => timers.delete(id),
  };
  return {
    win,
    mk,
    classes,
    bodyAttrs,
    see: (els, on = true) => ioCb(els.map((target) => ({ target, isIntersecting: on }))),
    frame: () => frames.splice(0).forEach((fn) => fn()),
    scroll: (target) => listeners.scroll?.forEach((fn) => fn({ target })),
    flushTimers: () => { const t = [...timers.values()]; timers.clear(); t.forEach((x) => x.fn()); },
    lastTimer: () => [...timers.values()].at(-1)?.ms,
    setCovered: (v) => { covered = v; moCb([{ type: "childList", target: body, addedNodes: [] }]); },
    // A scrim that opens / closes in place, deep in the tree (not on <body>).
    setCoveredInPlace: (v) => {
      covered = v;
      const scrim = { nodeType: 1, matches: (sel) => sel === COVER_SELECTOR, querySelector: () => null };
      const deep = {};
      moCb([{ type: "childList", target: deep, addedNodes: v ? [scrim] : [], removedNodes: v ? [] : [scrim] }]);
    },
  };
}

{
  const env = fakeEnv();
  const off = installCosmeticMotion(env.win);
  const bubbles = Array.from({ length: 6 }, () => env.mk("cosmetic-chat-bubble"));
  env.see(bubbles);
  env.frame();
  const liveNow = () => bubbles.filter((b) => b.hasAttribute(LIVE_ATTR)).map((b) => b.idx);
  assert.deepEqual(liveNow(), [3, 4, 5], "the three newest on-screen bubbles loop");
  // Scrolled up: the newest leave the screen, older ones become the newest visible.
  env.see(bubbles.slice(3), false);
  env.frame();
  assert.deepEqual(liveNow(), [0, 1, 2], "budget follows what is on screen");
  assert.ok(bubbles[4].hasAttribute(OFF_ATTR), "off-screen still marked off");
  // A bubble removed from the page never keeps a slot.
  bubbles[2].isConnected = false;
  env.see([bubbles[2]], false);
  env.frame();
  assert.deepEqual(liveNow(), [0, 1]);

  // Scroll: attribute on the scroller for the gesture, dropped after the
  // settle time; the live set is not re-picked mid-gesture.
  const scroller = env.mk("messages-container");
  env.scroll(scroller);
  env.scroll(scroller);
  assert.ok(scroller.hasAttribute(SCROLL_ATTR), "scrolling holds loops still");
  assert.ok(![...env.classes].some((c) => /scroll/.test(c)), "never a class on <html> (whole-document restyle)");
  assert.equal(env.lastTimer(), SCROLL_SETTLE_MS);
  env.see([bubbles[0]], false);
  env.frame();
  assert.deepEqual(liveNow(), [0, 1], "budget not re-picked while scrolling");
  env.flushTimers();
  assert.ok(!scroller.hasAttribute(SCROLL_ATTR), "released after the scroll settles");
  env.frame();
  assert.deepEqual(liveNow(), [1], "re-picked once it settles");
  // The page itself scrolling (target = document) marks the body.
  env.scroll(env.win.document);
  assert.ok(env.bodyAttrs.has(SCROLL_ATTR));
  env.flushTimers();
  assert.ok(!env.bodyAttrs.has(SCROLL_ATTR));

  // Full-screen scrim portaled into <body>.
  env.setCovered(true);
  env.frame();
  assert.ok(env.classes.has(COVER_CLASS), "covered while a scrim is open");
  env.setCovered(false);
  env.frame();
  assert.ok(!env.classes.has(COVER_CLASS), "uncovered once it closes");

  // In-place scrim (a sheet's .modal-backdrop): removal off <body> re-checks too.
  env.setCoveredInPlace(true);
  env.frame();
  assert.ok(env.classes.has(COVER_CLASS), "covered by an in-place scrim");
  env.setCoveredInPlace(false);
  env.frame();
  assert.ok(!env.classes.has(COVER_CLASS), "in-place scrim closing does not leave cx-covered stuck");

  off();
  assert.ok(!env.classes.has(COVER_CLASS));
}

{
  // Not on the iPhone glass UI: scrolling marks nothing.
  const env = fakeEnv({ glass: false });
  installCosmeticMotion(env.win);
  const scroller = env.mk("messages-container");
  env.scroll(scroller);
  assert.ok(!scroller.hasAttribute(SCROLL_ATTR), "desktop / web untouched");
}

assert.match(readFileSync(join(here, "../main.jsx"), "utf8"), /import\("\.\/lib\/cosmeticMotion\.js"\)\.then\(\(m\) => m\.installCosmeticMotion\(\)\)/, "installed at boot");

// ── The budget stylesheet ──
const budget = readFileSync(join(styles, "glass/cosmetic-budget.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
assert.match(readFileSync(join(styles, "glass/index.css"), "utf8"), /@import '\.\/cosmetic-budget\.css';/, "budget sheet loaded with the glass layer");
for (const part of ["", "::before", "::after"]) {
  assert.ok(budget.includes(`html.glass-ui .cosmetic-chat-bubble:not([${LIVE_ATTR}])${part}`), `non-live bubbles pause${part || " (box)"}`);
  assert.ok(budget.includes(`html.glass-ui [${SCROLL_ATTR}] .cosmetic-chat-bubble${part}`), `scroll pause${part || " (box)"}`);
  assert.ok(budget.includes(`html.glass-ui:is(.edge-swipe-active, .nav-ghost-active, .glass-lite) .cosmetic-chat-bubble${part}`), `slide / lite pause${part || " (box)"}`);
  assert.ok(budget.includes(`html.glass-ui.${COVER_CLASS} .app-root .cosmetic-chat-bubble${part}`), `covered pause${part || " (box)"}`);
}
assert.match(budget, /animation-play-state:\s*paused !important;/);
assert.doesNotMatch(budget, /animation:\s*none/, "paused, not removed");
// Message content inside a bubble is never paused by the budget (uploads, spinners, players).
assert.doesNotMatch(budget, /\.cosmetic-chat-bubble[^,{]*\s\*/, "no descendant pause inside bubbles");
// A universal descendant (`x *`) behind a class on <html> restyles the whole
// document whenever cx-scrolling flips (measured: more style work than it saved).
assert.doesNotMatch(budget, /\s\*(::before|::after)?\s*[,{]/, "no universal descendant selectors in the budget");

// ── Skin sheets: every infinite loop sits on the bubble box or its art layers ──
function rules(css) {
  const out = [];
  const src = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(src))) out.push({ sel: m[1].trim(), body: m[2] });
  return out;
}
const skinFiles = ["shop2-c2.css", "chat-bubbles-atelier.css", "cosmetics-mega.css", "cosmetics.css"];
let loops = 0;
for (const f of skinFiles) {
  for (const { sel, body } of rules(readFileSync(join(styles, f), "utf8"))) {
    if (!/animation(-name)?\s*:/.test(body) || !/infinite/.test(body)) continue;
    for (const s of sel.split(/,(?![^(]*\))/).map((x) => x.trim())) {
      if (!s.includes("cosmetic-chat-bubble")) continue;
      loops++;
      const tail = s.slice(s.lastIndexOf("cosmetic-chat-bubble"));
      assert.match(tail, /^cosmetic-chat-bubble(\.[\w-]+|\[[^\]]+\])*(::before|::after)?$/, `${f}: "${s}" loops on bubble content; only the box, ::before and ::after are paused by the glass budget`);
    }
  }
}
assert.ok(loops > 50, `found ${loops} bubble skin loops`);

// ── No backdrop-filter on message bubbles under glass-ui ──
const glassFiles = readdirSync(join(styles, "glass")).filter((f) => f.endsWith(".css")).map((f) => join(styles, "glass", f));
for (const file of [...glassFiles, join(styles, "default-bubble-glass.css")]) {
  for (const { sel, body } of rules(readFileSync(file, "utf8"))) {
    const m = /(?:^|;)\s*(?:-webkit-)?backdrop-filter\s*:\s*([^;]+)/.exec(body);
    if (!m || /^\s*none/.test(m[1])) continue;
    for (const s of sel.split(/,(?![^(]*\))/).map((x) => x.trim())) {
      assert.ok(!/\.message-bubble(?![\w-])/.test(s), `${file.split("/styles/")[1]}: "${s}" gives a message bubble a backdrop-filter (one blur pass per bubble while scrolling)`);
    }
  }
}

console.log("cosmeticMotion selftest ok");

// ── Composer / header :has() anchors (iPhone glass chat) ──
// A :has() on .main-panel / .message-composer with an unanchored argument is
// re-matched over the whole panel subtree on every DOM change in the chat
// (each new message, each composer re-render while typing). Anchor them to the
// direct child path they really mean.
for (const file of ["glass/chat.css", "dm-streak-surfaces.css"]) {
  const css = readFileSync(join(styles, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of css.matchAll(/\.(main-panel|message-composer)[\w.-]*:has\(([^)]*)\)/g)) {
    assert.ok(m[2].trim().startsWith(">"), `${file}: ".${m[1]}:has(${m[2]})" must start with a child combinator`);
  }
}
