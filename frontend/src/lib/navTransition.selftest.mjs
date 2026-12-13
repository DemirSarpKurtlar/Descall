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
  NAV_FADE_MS,
  NAV_SETTLE_SHARE,
  navCleanupDelay,
  navCleanupStep,
  navCurve,
  navFadeAt,
  navFrame,
  navKeyframeTimes,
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

/* ── navCurve: the finite curve the compositor plays (push / pop / release) ──
 * Owner report: "between the new animations the two screens overlap for a
 * while and then switch". The open-ended spring crept over its last 20-30 px
 * for ~250 ms (a strip of the old screen next to the new one), and frames
 * dropped while the chat mounted stretched it further. The curve ends exactly
 * on its target at ~0.35 s. */
{
  const push = navCurve({ from: W, to: 0, response: NAV_SPRING.response, min: 0, max: W });
  assert.ok(push.duration >= 300 && push.duration <= 380, `push lasts ~0.35 s (${push.duration} ms)`);
  assert.equal(push.at(push.duration).x, 0, "lands exactly on the target");
  assert.equal(push.at(push.duration + 500).x, 0);
  assert.equal(push.at(0).x, W, "starts where it is");
  let prev = W;
  for (let t = 0; t <= push.duration; t += 4) {
    const { x } = push.at(t);
    assert.ok(x <= prev + 1e-9 && x >= 0, "monotonic, never past the edge");
    prev = x;
  }
  // The visible tail: once within 10 px of the end, it is over within ~80 ms.
  let t10 = 0;
  while (push.at(t10).x > 10) t10 += 1;
  assert.ok(push.duration - t10 <= 90, `last 10 px take ${push.duration - t10} ms`);
  // Old open-ended spring for comparison: the same 10 px took far longer.
  const old = createSpring({ from: W, to: 0, velocity: 0, response: NAV_SPRING.response, dampingRatio: 1, min: 0, max: W, ...NAV_REST });
  let ot = 0;
  let o10 = null;
  while (!old.done && ot < 2000) {
    const x = old.step(1);
    ot += 1;
    if (o10 == null && x <= 10) o10 = ot;
  }
  assert.ok(ot - o10 > (push.duration - t10) * 2, "the old tail was at least twice as long");
  // Mid-curve reads (interruption by a finger / a second tap) are continuous.
  for (let t = 1; t < push.duration; t += 7) {
    const a = push.at(t).x;
    const b = push.at(t + 1).x;
    assert.ok(Math.abs(a - b) < 6, "no jump between neighbouring milliseconds");
  }
  // A shape close to the spring (rescaled by at most NAV_SETTLE_SHARE).
  const mid = createSpring({ from: W, to: 0, velocity: 0, response: NAV_SPRING.response, dampingRatio: 1, min: 0, max: W });
  for (let t = 0; t < 150; t += 1) mid.step(1);
  assert.ok(Math.abs(mid.value - push.at(150).x) < W * (NAV_SETTLE_SHARE + 0.01), "same shape as the spring");
}
{
  // Pop and a reversed push carry their momentum, never overshoot the edge.
  const pop = navCurve({ from: 0, to: W, response: NAV_SPRING.response, min: 0, max: W });
  assert.equal(pop.at(pop.duration).x, W);
  const reversed = navCurve({ from: 80, to: W, velocity: -0.8, response: NAV_SPRING.response, min: 0, max: W });
  for (let t = 0; t <= reversed.duration; t += 2) assert.ok(reversed.at(t).x >= 0 && reversed.at(t).x <= W);
  assert.equal(reversed.at(reversed.duration).x, W);
  // A fast release towards the target ends at the first crossing, no bounce.
  const flick = navCurve({ from: 200, to: W, velocity: 3, response: 300, min: 0, max: W });
  assert.ok(flick.duration > 0 && flick.duration < 300);
  for (let t = 0; t <= flick.duration; t += 2) assert.ok(flick.at(t).x <= W);
  // Already there: nothing to animate.
  assert.equal(navCurve({ from: 0, to: 0 }).duration, 0);
}
{
  const ks = navKeyframeTimes(344);
  assert.equal(ks[0].offset, 0);
  assert.equal(ks[ks.length - 1].offset, 1);
  assert.equal(ks[ks.length - 1].t, 344);
  assert.ok(ks.length >= 20 && ks.length <= 30, "about one keyframe per 60 Hz frame");
  assert.ok(navKeyframeTimes(0).length === 2 && navKeyframeTimes(1e6).length <= 90);
  assert.equal(navFadeAt(0), 0);
  assert.equal(navFadeAt(NAV_FADE_MS), 1);
  assert.ok(navFadeAt(NAV_FADE_MS / 2) > 0.5, "ease-out");
  assert.ok(navCleanupDelay(344) > 344 && navCleanupDelay(344) <= 344 + 34, "layers leave one frame after the end");
}

/* ── cleanup on the animation's own clock ──
 * A timer counted from the call ended a push that started late (heavy commit
 * before the first frame) mid-way, and the page jumped the rest. */
{
  const D = 344;
  assert.deepEqual(navCleanupStep({ duration: D, elapsed: 380, played: null }).end, false, "not started yet: wait");
  assert.equal(navCleanupStep({ duration: D, elapsed: 380, played: 120 }).end, false, "started late, 120 ms in: keep going");
  assert.ok(navCleanupStep({ duration: D, elapsed: 380, played: 120 }).wait >= D - 120, "waits for what is left");
  assert.equal(navCleanupStep({ duration: D, elapsed: 380, played: D }).end, true, "done on its clock");
  assert.equal(navCleanupStep({ duration: D, elapsed: D + 2000, played: 10 }).end, true, "frames stopped: land it anyway");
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
// Chat open / close on the main thread (iPhone, Dec 2026, devtools traces at 4x CPU):
// nothing forces a style / layout pass of the chat or the list between the commit and
// the next frame, and the older history waits until the push has landed.
{
  const at = hook.indexOf("function restoreWithoutTransition");
  const restore = hook.slice(at, hook.indexOf("\n}\n", at));
  assert.doesNotMatch(restore, /getComputedStyle/, "restoring the underlay never forces a style pass (it held 75-110 ms at the end of every pop)");
  assert.match(restore, /heldTransitions\.set\(el, transition\)/, "transition held off until the next frame was styled");
  assert.match(hook, /function saveStyles\(el, props\) \{[\s\S]{0,200}releaseHeldTransition\(el\)/, "a new session reads the real transition, not the held 'none'");
  const push = hook.slice(hook.indexOf("function playPush(entry)"), hook.indexOf("function playPush(entry)") + 1400);
  assert.match(push, /isShownByStyle\(surface\)/, "push visibility check reads style only (no getClientRects layout)");
  assert.match(push, /measure: false/, "push takes the window width instead of measuring the new screen");
  assert.match(hook, /el\.checkVisibility\(\{ opacityProperty: true, visibilityProperty: true \}\)/);
  assert.match(hook, /export function whenNavMotionIdle\(fn/);
  assert.match(hook, /if \(idleWaiters\.size\) requestAnimationFrame\(flushIdleWaiters\)/, "teardown releases the waiters");
  const list = read("../components/chat/MessageList.jsx");
  assert.match(list, /whenNavMotionIdle\(\(\) => startTransition\(\(\) => setFullFor\(conversationId\)\)\)/, "older rows mount after the push, not in the middle of it");
  const chatPanel = read("../components/layout/ChatPanel.jsx");
  assert.doesNotMatch(chatPanel, /scrollTop = messagesRef\.current\.scrollHeight/, "the list pins itself; no forced layout read in ChatPanel on every open / back");
}
// Compositor-driven (WAAPI, transform / opacity keyframes), not a main-thread rAF spring.
assert.match(hook, /s\.surface\.animate\(surface, timing\)/);
assert.match(hook, /easing: "linear", fill: "forwards"/);
assert.match(ghost, /el\.animate\(frames\[i\], \{ duration: curve\.duration, easing: "linear", fill: "forwards" \}\)/);
assert.doesNotMatch(hook, /createSpring\(/, "no main-thread spring loop for push / pop / release");
// Interrupting freezes the frame the compositor shows (no jump) before cancelling.
assert.match(hook, /if \(s && !s\.tornDown && now\) renderFrame\(s, now\.x\);\s*for \(const a of run\.animations\)/);
// One clock: the compositor animation plus a cleanup timer that lands the run when frames stop.
assert.match(hook, /navCleanupStep\(\{ duration: curve\.duration, elapsed: performance\.now\(\) - run\.start, played \}\)/);
assert.match(ghost, /navCleanupStep\(\{ duration: curve\.duration, elapsed: performance\.now\(\) - started, played \}\)/);
assert.match(hook, /classList\.contains\("reduce-motion"\)/, "in-app Reduce motion counts");

// Transform / opacity only in the drivers (never width / height / custom properties).
for (const [name, src] of [["navGhost", ghost], ["useEdgeSwipeBack", hook]]) {
  const animated = [...src.matchAll(/style\.setProperty\("([a-z-]+)", `translate3d|style\.setProperty\("(opacity|transform)"/g)];
  assert.ok(animated.length > 0 || name === "useEdgeSwipeBack", `${name} animates through setProperty`);
  assert.doesNotMatch(src, /style\.(width|height)\s*=\s*`\$\{/, `${name} never animates width / height`);
}
assert.doesNotMatch(ghost, /setProperty\("--/, "no custom property animation");
// No material swap at the start / end of a move: changing --g-blur on the
// moving pages restyled every element under them (the whole open chat) and
// re-rasterised all their glass twice per transition, right in the frames
// the motion needs. The compositor moves the layers as they are.
assert.doesNotMatch(css, /edge-swipe-active[^{]*\{[^}]*--g-blur/, "no blur swap on moving pages");
assert.doesNotMatch(css, /nav-ghost-active[^{]*\{[^}]*--g-blur/, "no blur swap on the snapshot");
assert.doesNotMatch(css, /edge-swipe-(active|surface)[^{]*\{[^}]*background-(attachment|image|color)/, "no background swap (whole-chat repaint) while a page moves");
// The snapshot driver moves .sidebar-secondary, which mobile.css pins with
// `transform: none !important` (an animation never beats !important): it
// animates the individual translate property.
assert.match(ghost, /translate: `\$\{f\.topX\}px 0px`/);
assert.doesNotMatch(ghost.slice(ghost.indexOf("function motionTargets"), ghost.indexOf("function startCompositorMotion")), /transform: `/);
assert.match(css, /\.user-settings\.is-mobile \.us-pane-in \{\s*animation: none;/);

// Nothing in the commit that opens a chat may restyle or re-lay out the whole
// chat a second time (4x CPU profile: 175 ms restyle + 175 ms relayout before).
const begin = hook.slice(hook.indexOf("function beginSession("), hook.indexOf("function renderFrame("));
assert.doesNotMatch(begin, /insertBefore\(\s*(scrim|shadow)\s*,\s*surface/, "layers never go in front of the page (sibling restyle of the whole chat)");
assert.match(begin, /parent\.appendChild\(scrim\);\s*parent\.appendChild\(shadow\);/);
assert.match(begin, /if \(!programmatic\) markGesture\(true\);/, "html-wide text-selection class for fingers only");
assert.equal((hook.match(/beginSession\(entry, surface, null, \{ programmatic: true(, measure: false)? \}\)/g) || []).length, 2, "push and ‹ start without the gesture class");
assert.doesNotMatch(hook, /documentElement\.classList\.(add|remove)\("edge-swipe-active"\)/, "only markGesture touches the class (no no-op mutations)");
assert.match(hook, /session\.programmatic = false;\s*session\.kind = null;\s*markGesture\(true\);/, "a finger that catches a push gets it");
const display = read("./glassDisplay.js");
assert.match(display, /themeMutationMatters\(records\)\) scheduleStatusBarSync\(\)/, "status bar never reads styles inside a class change");
const shell = read("../styles/glass/shell.css");
assert.match(shell, /html\.glass-ui\.native-app \.app-root\.is-mobile\.g-shell:not\(\.in-conversation\):not\(\[data-view="play"\]\) > \.app-main-slot:not\(\.edge-swipe-surface\) \{\s*content-visibility: hidden;\s*\}/, "a closed chat is not painted under the list");
// Never `visibility` there: a Reduce Motion transition on it kept the slot hidden in the push commit.
assert.doesNotMatch(shell.slice(shell.indexOf("html.glass-ui.native-app .app-root.is-mobile.g-shell:not(.in-conversation)")).split("}")[0], /(^|[^-])visibility:/);

console.log("navTransition.selftest ok");
