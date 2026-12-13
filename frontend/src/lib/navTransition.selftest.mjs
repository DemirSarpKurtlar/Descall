/**
 * Run: node frontend/src/lib/navTransition.selftest.mjs
 * iOS push / pop transitions: decisions (when a conversation push plays, server
 * list ↔ server, tab fade), frame geometry, the spring, the run-state machine,
 * plus the wiring (‹ buttons reuse the swipe engine, opening pushes).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  NAV_PHASE,
  NAV_REST,
  NAV_SPRING,
  TAB_OPACITY_FROM,
  TAB_FADE_MS,
  tabFadeAnimation,
  conversationNavStep,
  createNavRun,
  navFrame,
  navMotionMode,
  navTravel,
  serverNavKind,
  shellSnapshot,
  shouldFadeTab,
  shownConversation,
  tabFrame,
} from "./navTransition.js";
import { layerFrame, SWIPE_BACK_DEFAULTS } from "./edgeSwipeBack.js";
import { createSpring } from "./fluid/physics.js";

const W = 390;

/* ── motion mode ── */
assert.equal(navMotionMode({}), "slide");
assert.equal(navMotionMode({ reduceMotion: true }), "fade", "Reduce Motion = cross-fade");
assert.equal(navMotionMode({ enabled: false }), "none");

/* ── spring: iOS-like ~0.35 s, critically damped, settles softly ── */
assert.equal(NAV_SPRING.dampingRatio, 1, "critically damped");
assert.ok(NAV_SPRING.response >= 300 && NAV_SPRING.response <= 400, "response ~0.35 s");
{
  const s = createSpring({ from: W, to: 0, velocity: 0, response: NAV_SPRING.response, dampingRatio: NAV_SPRING.dampingRatio, min: 0, max: W, ...NAV_REST });
  let t = 0;
  let prev = W;
  let at350 = null;
  while (!s.done && t < 2000) {
    const x = s.step(16.67);
    t += 16.67;
    assert.ok(x <= prev + 1e-9, "push never overshoots back to the right");
    assert.ok(x >= 0, "never past the left edge");
    prev = x;
    if (at350 == null && t >= 350) at350 = x;
  }
  assert.ok(s.done, "settles");
  assert.ok(t < 700, `push settles in well under 0.7 s (took ${Math.round(t)} ms)`);
  assert.ok(at350 < W * 0.08, "visually there by ~0.35 s");
}

/* ── frames: same geometry as the edge swipe ── */
for (const x of [0, 50, W / 2, W - 10, W]) {
  const a = navFrame(x, W);
  const b = layerFrame(x, W, SWIPE_BACK_DEFAULTS, false);
  assert.equal(a.topX, b.surfaceX);
  assert.equal(a.underX, b.underlayX);
  assert.ok(Math.abs(a.dim - b.dimOpacity) < 1e-9);
}
{
  const covered = navFrame(0, W);
  assert.equal(covered.topX, 0);
  assert.ok(Math.abs(covered.underX + 0.3 * W) < 1e-9, "previous screen sits 30% left");
  assert.ok(covered.dim > 0.3, "and dimmed");
  const revealed = navFrame(W, W);
  assert.equal(revealed.topX, W);
  assert.equal(revealed.underX === 0 ? 0 : revealed.underX, 0);
  assert.equal(revealed.dim, 0);
  const fade = navFrame(W / 2, W, undefined, true);
  assert.equal(fade.topX, 0, "reduce motion: nothing slides");
  assert.equal(fade.underX, 0);
  assert.equal(fade.topOpacity, 0.5, "reduce motion: cross-fade");
}
assert.deepEqual(navTravel("push", W), { from: W, to: 0 }, "push: in from the right");
assert.deepEqual(navTravel("pop", W), { from: 0, to: W }, "pop: out to the right");

/* ── tab switch: instant page, short compositor opacity ease, no scale, never from 0 ── */
assert.deepEqual(tabFrame(1), { opacity: 1, scale: 1 });
assert.equal(tabFrame(0).scale, 1, "no scale (a scaled list re-rasters)");
assert.ok(TAB_OPACITY_FROM >= 0.3, "the new page is visible in the tap's frame (no blank frame)");
assert.ok(tabFrame(0).opacity === TAB_OPACITY_FROM);
assert.ok(TAB_FADE_MS > 0 && TAB_FADE_MS <= 180, "tab fade <= 180 ms");
assert.deepEqual(tabFrame(0.5, true), { opacity: 1, scale: 1 }, "reduce motion: final frame at once");
{
  const spec = tabFadeAnimation(false);
  assert.deepEqual(spec.keyframes, [{ opacity: TAB_OPACITY_FROM }, { opacity: 1 }], "opacity only");
  assert.equal(spec.options.duration, TAB_FADE_MS);
  assert.equal(spec.options.fill, "none", "nothing left inline afterwards");
  assert.ok(!("delay" in spec.options) && !("iterations" in spec.options), "not framer's WAAPI shape (waapiCommitOnCancel must not commit it)");
  assert.equal(tabFadeAnimation(true), null, "reduce motion: no tab animation");
}
assert.equal(shouldFadeTab({ prevView: "chat", nextView: "friends", isMobile: true, phoneLayout: true }), true);
assert.equal(shouldFadeTab({ prevView: "chat", nextView: "chat", isMobile: true, phoneLayout: true }), false);
assert.equal(shouldFadeTab({ prevView: "chat", nextView: "friends", isMobile: false, phoneLayout: true }), false, "desktop: no tab fade");
assert.equal(shouldFadeTab({ prevView: "chat", nextView: "friends", isMobile: true, phoneLayout: false }), false, "tablet layout: no tab fade");
assert.equal(shouldFadeTab({ prevView: "friends", nextView: "chat", isMobile: true, phoneLayout: true, inConversation: true }), false, "opening a chat is a push, not a tab fade");
assert.equal(shouldFadeTab({ prevView: "chat", nextView: "friends", isMobile: true, phoneLayout: true, settingsOpen: true }), false);

/* ── server list ↔ server ── */
assert.equal(serverNavKind("", "42"), "push");
assert.equal(serverNavKind(null, 42), "push");
assert.equal(serverNavKind("42", ""), "pop");
assert.equal(serverNavKind("42", "43"), null, "rail switch between servers: no push");
assert.equal(serverNavKind("42", "42"), null);
assert.equal(serverNavKind("", ""), null);

/* ── conversation push reducer ── */
const phone = { isMobile: true, phoneLayout: true, view: "chat" };
function run(steps) {
  let state = null;
  const actions = [];
  for (const step of steps) {
    const out = conversationNavStep(state, { ...phone, ...step });
    state = out.state;
    actions.push(out.action);
  }
  return actions;
}
assert.equal(shownConversation(shellSnapshot({ inConversation: true, key: "dm:1" })), "dm:1");
assert.equal(shownConversation(shellSnapshot({ inConversation: true, drawerOpen: true, key: "dm:1" })), "");
// Tap a row in the list: drawer closes and the chat opens in one commit.
assert.deepEqual(
  run([
    { drawerOpen: true },
    { drawerOpen: false, inConversation: true, key: "dm:1" },
  ]),
  [null, "push"],
  "list → chat pushes",
);
// First render already inside a chat (reload on /direct/x): nothing to animate.
assert.deepEqual(run([{ drawerOpen: false, inConversation: true, key: "dm:1" }]), [null]);
// Notification tap while the list is up: the key changes first, the drawer closes a render later.
assert.deepEqual(
  run([
    { drawerOpen: true },
    { drawerOpen: true, inConversation: true, key: "dm:2" },
    { drawerOpen: false, inConversation: true, key: "dm:2" },
  ]),
  [null, null, "push"],
  "chat opened from outside the list still pushes",
);
// Back (pop) then nothing: no push on the way back.
assert.deepEqual(
  run([
    { drawerOpen: false, inConversation: true, key: "dm:1" },
    { drawerOpen: true, inConversation: false, key: "" },
  ]),
  [null, null],
);
// Classic side drawer opened over a chat and closed again: not a push of the same chat.
assert.deepEqual(
  run([
    { drawerOpen: false, inConversation: true, key: "dm:1" },
    { drawerOpen: true, inConversation: true, key: "dm:1" },
    { drawerOpen: false, inConversation: true, key: "dm:1" },
  ]),
  [null, null, null],
);
// ...but picking another chat from that drawer is.
assert.deepEqual(
  run([
    { drawerOpen: false, inConversation: true, key: "dm:1" },
    { drawerOpen: true, inConversation: true, key: "dm:1" },
    { drawerOpen: false, inConversation: true, key: "dm:2" },
  ]),
  [null, null, "push"],
);
// One chat replaced by another while on screen (notification tap): drop any running transition.
assert.deepEqual(
  run([
    { drawerOpen: false, inConversation: true, key: "dm:1" },
    { drawerOpen: false, inConversation: true, key: "group:9" },
  ]),
  [null, "cancel"],
);
// Desktop / tablet / settings / Activity: never.
for (const extra of [{ isMobile: false }, { phoneLayout: false }, { settingsOpen: true }, { view: "activity" }]) {
  assert.deepEqual(
    run([
      { drawerOpen: true, ...extra },
      { drawerOpen: false, inConversation: true, key: "dm:1", ...extra },
    ]),
    [null, null],
    `no push with ${JSON.stringify(extra)}`,
  );
}
// Server channel: channel list (drawer) → channel.
assert.deepEqual(
  run([
    { drawerOpen: true, view: "servers" },
    { drawerOpen: false, inConversation: true, key: "channel:7", view: "servers" },
  ]),
  [null, "push"],
);

/* ── run-state machine ── */
{
  const r = createNavRun();
  assert.equal(r.phase, NAV_PHASE.IDLE);
  const a = r.begin("push");
  assert.equal(a.interrupted, false);
  assert.equal(r.phase, NAV_PHASE.RUNNING);
  assert.equal(r.kind, "push");
  const b = r.begin("pop");
  assert.equal(b.interrupted, true, "a new transition interrupts the running one");
  assert.equal(r.end(a.id), false, "a stale run cannot end the newer one");
  assert.equal(r.isLive(b.id), true);
  assert.equal(r.end(b.id), true);
  assert.equal(r.phase, NAV_PHASE.IDLE);
  assert.equal(r.end(b.id), false, "ends once");
  const c = r.begin("push");
  assert.equal(r.cancel(), true);
  assert.equal(r.isLive(c.id), false);
  assert.equal(r.cancel(), false);
}

/* ── wiring ── */
const root = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(join(root, rel), "utf8");
const layout = read("../components/layout/AppLayout.jsx");
const panel = read("../components/layout/UserPanel.jsx");
const hook = read("../hooks/useEdgeSwipeBack.js");
const ghost = read("./navGhost.js");
const css = read("../styles/edge-swipe-back.css");

// ‹ = the swipe engine (same motion as a completed swipe), raw handler stays the swipe's onBack.
assert.match(layout, /onBack: handleMobileBack/);
assert.match(layout, /onMobileBack=\{animatedMobileBack\}/, "chat ‹ animates");
assert.match(layout, /if \(conversationNav\.back\(\)\) return;\s*handleMobileBack\(\);/);
assert.match(layout, /conversationNavStep\(/);
assert.match(layout, /action === "push"\) conversationNav\.push\(\)/);
assert.match(layout, /onSelectServer=\{handleSelectServer\}/);
assert.match(layout, /onBackToList=\{handleServerListBack\}/);
assert.match(layout, /playTabFade\(page\)/);
// The tab switch never forces a style flush in the commit (it restyled the new page twice).
{
  const eff = layout.slice(layout.indexOf("const tabNavViewRef"), layout.indexOf("const activePane = tabPaneOf"));
  assert.ok(eff.length > 100, "tab switch effect found");
  assert.doesNotMatch(eff, /getComputedStyle|getBoundingClientRect|offsetHeight/, "no forced style / layout in the tab switch commit");
}
// The tab fade runs on the compositor (Element.animate), not a JS spring per frame.
{
  const fade = ghost.slice(ghost.indexOf("export function playTabFade"));
  assert.match(fade, /page\.animate\(/);
  assert.doesNotMatch(fade.slice(0, fade.indexOf("\n}\n")), /requestAnimationFrame|setProperty/, "no main-thread frames");
}
assert.match(panel, /onBack: backToMenu/);
assert.match(panel, /onClick=\{animatedBackToMenu\}/);
assert.doesNotMatch(panel, /onClick=\{backToMenu\}/, "every settings ‹ animates");
assert.match(panel, /detailNav\.push\(\)/);

// Engine: programmatic runs reuse settle(), no haptic, watchdog, the outgoing screen
// stays mounted until it is off screen (onBack in finish()).
assert.match(hook, /function playBack\(entry\)/);
assert.match(hook, /function playPush\(entry\)/);
assert.match(hook, /if \(s\.programmatic\) return;\s*hapticLight\(\);/, "no haptics for ‹ / push");
assert.match(hook, /settle\(s, "complete", 0\);/);
assert.match(hook, /source: s\.programmatic \? "nav-button" : "edge-swipe"/);
assert.match(hook, /function restoreWithoutTransition/);
assert.match(hook, /NAV_WATCHDOG_MS/);
assert.match(hook, /classList\.contains\("reduce-motion"\)/, "in-app Reduce motion counts");

// Transform / opacity only in the drivers (never width / height / custom properties).
for (const [name, src] of [["navGhost", ghost], ["useEdgeSwipeBack", hook]]) {
  const animated = [...src.matchAll(/style\.setProperty\("([a-z-]+)", `translate3d|style\.setProperty\("(opacity|transform)"/g)];
  assert.ok(animated.length > 0 || name === "useEdgeSwipeBack", `${name} animates through setProperty`);
  assert.doesNotMatch(src, /style\.(width|height)\s*=\s*`\$\{/, `${name} never animates width / height`);
}
assert.doesNotMatch(ghost, /setProperty\("--/, "no custom property animation");
assert.match(css, /html\.glass-ui\.edge-swipe-active :is\(\.edge-swipe-surface, \.edge-swipe-underlay\)/, "lighter blur on moving pages");
assert.match(css, /\.user-settings\.is-mobile \.us-pane-in \{\s*animation: none;/);

console.log("navTransition.selftest ok");
