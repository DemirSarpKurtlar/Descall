import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isTextEntry, keyboardModeFor, layoutLeftShort, mobileViewportBox, nativeHeightForWidth, nativeSettleMs, revealScrollDelta, snapGapChange } from "./mobileViewport.js";
const kbLogic0 = () => readFileSync(new URL("../../ios/App/App/DescallKeyboardLogic.swift", import.meta.url), "utf8");

const phone = { innerHeight: 844, vvHeight: 844, offsetTop: 0, editing: false };
const closed = mobileViewportBox(phone);
assert.equal(closed.open, false);
assert.equal(closed.top, 0);
assert.equal(closed.height, 844);

const typing = mobileViewportBox({
  innerHeight: 844,
  vvHeight: 430,
  offsetTop: 0,
  editing: true,
});
assert.equal(typing.open, true);
assert.equal(typing.height, 430);
assert.equal(typing.top, 0);
assert.equal(typing.gap, 414);

// Keyboard covers the web view and the visual viewport does not shrink.
const overlay = mobileViewportBox({
  innerHeight: 844,
  vvHeight: 844,
  offsetTop: 0,
  editing: true,
  nativeInset: 336,
});
assert.equal(overlay.open, true);
assert.equal(overlay.gap, 336);
assert.equal(overlay.height, 508);
assert.equal(overlay.top, 0);

// Viewport already shrank by the same amount, do not lift twice.
const both = mobileViewportBox({
  innerHeight: 844,
  vvHeight: 508,
  offsetTop: 0,
  editing: true,
  nativeInset: 336,
});
assert.equal(both.gap, 336);
assert.equal(both.height, 508);

const panned = mobileViewportBox({
  innerHeight: 844,
  vvHeight: 844,
  offsetTop: 320,
  editing: true,
});
assert.equal(panned.open, true);
assert.equal(panned.top, 320);
assert.equal(panned.height, 524);
assert.equal(panned.gap, 0);
assert.equal(closed.gap, 0);

const stuck = mobileViewportBox({
  innerHeight: 844,
  vvHeight: 430,
  offsetTop: 280,
  editing: false,
});
assert.equal(stuck.open, false);
assert.equal(stuck.top, 0);
assert.equal(stuck.height, 844);

const tinyPan = mobileViewportBox({
  innerHeight: 844,
  vvHeight: 830,
  offsetTop: 8,
  editing: false,
});
assert.equal(tinyPan.open, false);
assert.equal(tinyPan.top, 0);
assert.equal(tinyPan.height, 844);

// iOS reported an innerHeight that shrank with the keyboard (== visual
// viewport). Without the measured fixed box this read as "no keyboard" and
// left the composer at the layout bottom, behind the keys.
const shrunkInner = mobileViewportBox({
  innerHeight: 508,
  vvHeight: 508,
  offsetTop: 0,
  editing: true,
  fixedBottom: 844,
});
assert.equal(shrunkInner.open, true);
assert.equal(shrunkInner.gap, 336);
assert.equal(shrunkInner.height, 508);

// Same, with iOS panning the visual viewport down while focusing.
const shrunkPanned = mobileViewportBox({
  innerHeight: 508,
  vvHeight: 508,
  offsetTop: 60,
  editing: true,
  fixedBottom: 844,
});
assert.equal(shrunkPanned.open, true);
assert.equal(shrunkPanned.top, 60);
assert.equal(shrunkPanned.gap, 276); // 844 - 508 - 60: composer bottom = vv bottom
assert.equal(shrunkPanned.height, 508);

// innerHeight off by the Safari toolbar: lift from the real fixed bottom.
const toolbar = mobileViewportBox({
  innerHeight: 794,
  vvHeight: 508,
  offsetTop: 0,
  editing: true,
  fixedBottom: 844,
});
assert.equal(toolbar.gap, 336);

// Closed keyboard: the measured box never makes the shell taller or opens it.
const closedMeasured = mobileViewportBox({
  innerHeight: 844,
  vvHeight: 844,
  offsetTop: 0,
  editing: true,
  fixedBottom: 844,
});
assert.equal(closedMeasured.open, false);
assert.equal(closedMeasured.height, 844);

// Safari 26 on iPhone, nothing focused: the fixed box runs on under the
// floating toolbar (fixed bottom 874) while innerHeight and the visual
// viewport stop above it (726). That strip is the toolbar, not a keyboard:
// the keyboard must not count as open (it hid the tab bar and cut the shell).
for (const [inner, vvh] of [[726, 726], [794, 726], [726, 700]]) {
  const safariToolbar = mobileViewportBox({ innerHeight: inner, vvHeight: vvh, offsetTop: 0, editing: false, fixedBottom: 874 });
  assert.equal(safariToolbar.open, false, `toolbar strip is not a keyboard (${inner}/${vvh})`);
  assert.equal(safariToolbar.height, inner);
  assert.equal(safariToolbar.gap, 0);
}
// Nothing focused never opens on web, whatever the geometry (iOS 26 leaves a
// short visual viewport after dismiss, Safari's expanded toolbar is ~145pt).
// That path hid the tab bar on a real iPhone after #268.
assert.equal(mobileViewportBox({ innerHeight: 844, vvHeight: 500, editing: false, fixedBottom: 874 }).open, false);
assert.equal(mobileViewportBox({ innerHeight: 956, vvHeight: 811, editing: false, fixedBottom: 956 }).hideBar, false);
// Native app: the UIKit inset still opens it without focus.
assert.equal(mobileViewportBox({ innerHeight: 844, vvHeight: 844, editing: false, nativeInset: 336, fixedBottom: 844 }).open, true);

// iOS 26 app (owner's screenshot, iPhone Pro Max 932pt, keyboard 347pt):
// interactive-widget=resizes-content shrinks the layout viewport itself, so
// innerHeight, the visual viewport and the fixed box all end at the keyboard
// top (585), while UIKit still reports the full 347pt overlap against the
// unchanged WKWebView frame. Taking it off again left a 238pt shell: the
// composer floated mid screen over an empty keyboard-sized band and the list
// slid behind the header.
const resized = { innerHeight: 585, vvHeight: 585, offsetTop: 0, editing: true, nativeInset: 347, fixedBottom: 585 };
for (const fullHeight of [932, 0]) {
  const box = mobileViewportBox({ ...resized, fullHeight: fullHeight || 932 });
  assert.equal(box.open, true);
  assert.equal(box.hideBar, true, "native keyboard still hides the tab bar");
  assert.equal(box.height, 585, "shell ends at the keyboard top, not one keyboard higher");
  assert.equal(box.gap, 0, "fixed box already ends at the keyboard: no extra lift");
  assert.equal(box.kb, 0);
}
// The keyboard animation starts (native note first) before WebKit resized:
// same end position, the full overlap is still inside the layout.
const preResize = mobileViewportBox({ innerHeight: 932, vvHeight: 932, editing: true, nativeInset: 347, fixedBottom: 932, fullHeight: 932 });
assert.equal(preResize.height, 585);
assert.equal(preResize.gap, 347);
// Half way: the layout shrank 200 of the 347.
const halfway = mobileViewportBox({ innerHeight: 732, vvHeight: 732, editing: true, nativeInset: 347, fixedBottom: 732, fullHeight: 932 });
assert.equal(halfway.height, 585);
assert.equal(halfway.gap, 147);
// iPad split view: web view 700pt tall in a 1024pt screen, layout shrank.
const ipadSplit = mobileViewportBox({ innerHeight: 400, vvHeight: 400, editing: true, nativeInset: 300, fixedBottom: 400, fullHeight: 700 });
assert.equal(ipadSplit.height, 400);
assert.equal(ipadSplit.gap, 0);
// Without fullHeight nothing changes (old app builds, web).
assert.equal(mobileViewportBox({ ...resized }).height, 238, "documents the old double count when the full height is unknown");
// Keyboard reported while nothing is focused (field inside a shadow root):
// still measured from the fixed box, not a shrunk innerHeight.
const unfocused = mobileViewportBox({ innerHeight: 508, vvHeight: 508, editing: false, nativeInset: 336, fixedBottom: 844, fullHeight: 844 });
assert.equal(unfocused.gap, 336);
assert.equal(unfocused.height, 508);

// No measurement (0) falls back to innerHeight, as before.
assert.deepEqual(
  mobileViewportBox({ innerHeight: 844, vvHeight: 430, editing: true, fixedBottom: 0 }),
  mobileViewportBox({ innerHeight: 844, vvHeight: 430, editing: true }),
);

// iOS 26 app after the keyboard went away (owner report, Dec 2026, Ajan
// screen): WebKit left innerHeight and the visual viewport at the keyboard-open
// height (585 of 932). The web view itself is still 932 tall, so the shell
// goes back to full height instead of leaving an empty dark block under it.
const leftShort = mobileViewportBox({ innerHeight: 585, vvHeight: 585, editing: false, nativeInset: 0, fixedBottom: 585, fullHeight: 932, nativeFullHeight: 932 });
assert.equal(leftShort.open, false);
assert.equal(leftShort.height, 932, "closed keyboard: the web view height is the floor");
// Web and Android send no native height: unchanged.
assert.equal(mobileViewportBox({ innerHeight: 585, vvHeight: 585, editing: false, fixedBottom: 585 }).height, 585);
// Keyboard open with WebKit's observers off (the web view keeps 932): the
// shell ends at the keyboard top, the composer lifts by the whole overlap.
const detached = mobileViewportBox({ innerHeight: 932, vvHeight: 932, editing: true, nativeInset: 347, fixedBottom: 932, fullHeight: 932, nativeFullHeight: 932 });
assert.equal(detached.open, true);
assert.equal(detached.height, 585);
assert.equal(detached.gap, 347);

// Safari / iOS browsers (no Swift): the keyboard closed but WebKit kept the
// keyboard-open viewport (FB19889436): innerHeight, the visual viewport and the
// fixed layer all stuck at 527 (owner screenshots, Dec 2026, DM chat). The
// page measured 800 visible / 932 fixed with a 124pt toolbar lift before.
const sfRest = { height: 800, fixedBottom: 932, lift: 124 };
const sfStuck = mobileViewportBox({ innerHeight: 527, vvHeight: 527, editing: false, fixedBottom: 527, staleFloor: sfRest });
assert.equal(sfStuck.open, false);
assert.equal(sfStuck.stale, true);
assert.equal(sfStuck.height, 800, "the shell keeps its resting height");
assert.equal(sfStuck.drop, -405, "bottom chrome moves back down by what the fixed layer lost");
assert.equal(sfStuck.lift, 124, "and keeps the toolbar lift it had");
// Screen position of the bar bottom is where it was before the keyboard.
assert.equal(527 - (sfStuck.lift + 8 + sfStuck.drop), 932 - (sfRest.lift + 8));
// Only the fixed layer is stale (innerHeight / visual viewport came back).
const sfFixedOnly = mobileViewportBox({ innerHeight: 800, vvHeight: 800, editing: false, fixedBottom: 527, staleFloor: sfRest });
assert.equal(sfFixedOnly.height, 800);
assert.equal(sfFixedOnly.drop, -405);
// A Safari toolbar change (< KB_REAL) is not a leftover keyboard.
const sfToolbar = mobileViewportBox({ innerHeight: 690, vvHeight: 690, editing: false, fixedBottom: 832, staleFloor: sfRest });
assert.equal(sfToolbar.stale, false);
assert.equal(sfToolbar.drop, 0);
assert.equal(sfToolbar.height, 690);
// Back to normal: nothing to correct.
const sfHealed = mobileViewportBox({ innerHeight: 800, vvHeight: 800, editing: false, fixedBottom: 932, staleFloor: sfRest });
assert.equal(sfHealed.stale, false);
assert.equal(sfHealed.drop, 0);
// Typing again: the floor never applies while open.
const sfTyping = mobileViewportBox({ innerHeight: 932, vvHeight: 470, editing: true, fixedBottom: 932, staleFloor: sfRest });
assert.equal(sfTyping.open, true);
assert.equal(sfTyping.drop, 0);
// The iOS app never uses the browser floor (Swift lays the page out again,
// nativeFullHeight); until that landed bottom chrome drops to the web view
// bottom (932), not to the browser's resting fixed box.
const sfApp = mobileViewportBox({ innerHeight: 527, vvHeight: 527, editing: false, fixedBottom: 527, nativeFullHeight: 932, staleFloor: sfRest, nativeDetached: true });
assert.equal(sfApp.drop, 527 - 932);
assert.equal(sfApp.lift, 0, "no browser toolbar lift in the app");
assert.equal(sfApp.height, 932);

// ── iPhone app, one keyboard source (Dec 2026) ──
// Owner screenshots, iPhone 1290x2796 (430 x 932 pt), keys 347 pt (top 585):
// the capsule's bottom sat at ~238 pt = 585 - 347, i.e. the keyboard taken off
// twice: the bridge's overlap was applied on a layout WebKit had already
// shrunk to 585. With either mode of the bridge, for every amount the layout
// may have shrunk so far (0 = overlay / frame not landed yet, 347 = resize
// landed), the capsule's bottom edge (fixed box bottom - lift) is the
// keyboard top: never lifted twice, never left behind the keys.
{
  const H = 932;
  const KB = 347;
  for (let shrink = 0; shrink <= KB; shrink += 1) {
    const fixed = H - shrink;
    const box = mobileViewportBox({ innerHeight: fixed, vvHeight: fixed, editing: true, nativeInset: KB, fixedBottom: fixed, fullHeight: H, nativeFullHeight: H });
    assert.equal(box.open, true, `shrink ${shrink}: open`);
    assert.equal(box.hideBar, true, `shrink ${shrink}: tab bar hidden`);
    assert.equal(fixed - box.gap, H - KB, `shrink ${shrink}: capsule bottom on the keyboard top`);
    assert.equal(box.top, 0, `shrink ${shrink}: no pan`);
    assert.equal(box.height, H - KB, `shrink ${shrink}: shell ends on the keys`);
  }
  // The report can come before the field has focus (touch, then focus).
  const early = mobileViewportBox({ innerHeight: H, vvHeight: H, editing: false, nativeInset: KB, fixedBottom: H, fullHeight: H, nativeFullHeight: H });
  assert.equal(early.open, true);
  assert.equal(H - early.gap, H - KB);
  // Closed (keys gone): full height, nothing lifted, whatever WebKit still says.
  for (const inner of [H, H - KB, 600]) {
    const c = mobileViewportBox({ innerHeight: inner, vvHeight: inner, editing: true, nativeInset: 0, fixedBottom: inner, fullHeight: H, nativeFullHeight: H });
    assert.equal(c.open, false, `closed at innerHeight ${inner}: a focused field alone opens nothing`);
    assert.equal(c.gap, 0);
    assert.equal(c.height, H, `closed at innerHeight ${inner}: shell full height`);
    assert.equal(c.top, 0);
  }
  // ...and a layout WebKit left short is laid out again by the bridge.
  assert.equal(layoutLeftShort({ native: true, open: false, fixedBottom: 585, viewHeight: H }), true);
  assert.equal(layoutLeftShort({ native: true, open: false, fixedBottom: H, viewHeight: H }), false);
  assert.equal(layoutLeftShort({ native: true, open: false, fixedBottom: H - 1, viewHeight: H }), false, "sub-point rounding is not short");
  assert.equal(layoutLeftShort({ native: true, open: true, fixedBottom: 585, viewHeight: H }), false, "open: short is expected (resize mode)");
  assert.equal(layoutLeftShort({ native: false, open: false, fixedBottom: 585, viewHeight: H }), false, "browsers have no bridge");
  assert.equal(layoutLeftShort({ native: true, open: false, fixedBottom: 0, viewHeight: H }), false, "not measured yet");
  // Pan while typing: the shell is never shifted (header stays at the top).
  const panned = mobileViewportBox({ innerHeight: H, vvHeight: H, offsetTop: 0, editing: true, nativeInset: KB, fixedBottom: H, fullHeight: H, nativeFullHeight: H });
  assert.equal(panned.top, 0);
}

// Which keyboard mode the bridge uses next.
assert.equal(keyboardModeFor({ isTextField: true, inFixedComposer: true }), "overlay", "the chat capsule slides with the keys");
assert.equal(keyboardModeFor({ isTextField: false, inFixedComposer: true }), "overlay", "its + / emoji / send buttons too");
assert.equal(keyboardModeFor({ isTextField: true, inFixedComposer: false }), "resize", "any other field: the frame ends on the keys");
assert.equal(keyboardModeFor({ isTextField: false, inFixedComposer: false }), null, "a tap on a message (long press) keeps the mode");
assert.equal(keyboardModeFor(), null);

// Re-measure window after a native report: covers the slide, bounded.
assert.equal(nativeSettleMs(250), 550);
assert.equal(nativeSettleMs(0), 550);
assert.equal(nativeSettleMs(5000), 900);

// Harness "ios26" mode (coordinator measurement, Dec 2026): the native report
// (336) arrives while the page is still full height, so --kb-gap = 336 and
// the capsule starts sliding up; then WebKit shrinks the layout to the
// keyboard top and the gap drops to 0. Sliding that second change ran the
// capsule from 336 px above the keyboard back down (overshoot 223-332 px).
// A gap change with the same native inset is the layout, not the keys: snap.
{
  const H = 932, kb = 336;
  const report = mobileViewportBox({ innerHeight: H, vvHeight: H, editing: true, nativeInset: kb, fixedBottom: H, fullHeight: H, nativeFullHeight: H });
  assert.equal(report.gap, kb, "report before WebKit moved: lift by the overlap");
  const shrunk = mobileViewportBox({ innerHeight: H - kb, vvHeight: H - kb, editing: true, nativeInset: kb, fixedBottom: H - kb, fullHeight: H, nativeFullHeight: H });
  assert.equal(shrunk.gap, 0, "layout shrank: the overlap is already outside it");
  assert.equal(snapGapChange({ native: true, prevInset: 0, inset: kb, prevGap: 0, gap: report.gap }), false, "the keys moved: slide with them");
  assert.equal(snapGapChange({ native: true, prevInset: kb, inset: kb, prevGap: report.gap, gap: shrunk.gap }), true, "the layout moved: land at once");
  assert.equal(snapGapChange({ native: true, prevInset: kb, inset: 0, prevGap: kb, gap: 0 }), false, "keys going away: slide down with them");
  assert.equal(snapGapChange({ native: true, prevInset: kb, inset: kb, prevGap: 12, gap: 12 }), false, "nothing changed");
  assert.equal(snapGapChange({ native: false, prevInset: 0, inset: 0, prevGap: 0, gap: 300 }), false, "browsers have no slide to stop");
}

// Harness "stuck" mode: keys gone, web view 932, but the fixed box still ends
// at the keyboard top (596). Until the bridge relayout lands, bottom chrome
// drops by the short strip instead of hanging 336 px up over a dark band.
{
  const stuck = mobileViewportBox({ innerHeight: 596, vvHeight: 596, editing: false, nativeInset: 0, fixedBottom: 596, fullHeight: 932, nativeFullHeight: 932, nativeDetached: true });
  assert.equal(stuck.open, false);
  assert.equal(stuck.height, 932, "shell keeps the web view height");
  assert.equal(stuck.drop, -336, "capsule / tab bar back at the web view bottom");
  // iPad (the bridge did not take the keyboard from WebKit): right after willHide (inset 0)
  // WebKit has not given the layout back yet; that is WebKit's own close, not a leftover.
  const ipad = mobileViewportBox({ innerHeight: 596, vvHeight: 596, editing: false, nativeInset: 0, fixedBottom: 596, fullHeight: 1180, nativeFullHeight: 1180 });
  assert.equal(ipad.drop, 0, "iPad: no drop");
  assert.equal(ipad.stale, false, "iPad: not stale");
  const healthy = mobileViewportBox({ innerHeight: 932, vvHeight: 932, editing: false, nativeInset: 0, fixedBottom: 932, fullHeight: 932, nativeFullHeight: 932 });
  assert.equal(healthy.drop, 0, "a full layout is never moved");
  const smallInset = mobileViewportBox({ innerHeight: 900, vvHeight: 900, editing: false, nativeInset: 30, fixedBottom: 900, fullHeight: 932, nativeFullHeight: 932 });
  assert.equal(smallInset.drop, 0, "a small native bar on screen is not a stuck layout");
}

// Rotation with the keys down (review, Dec 2026): portrait report 932 at width 430, the page
// turns to 932 x 430. The old height made the closed box {height: 932, drop: -502}.
{
  assert.equal(nativeHeightForWidth({ viewHeight: 932, reportedWidth: 430, width: 430 }), 932);
  assert.equal(nativeHeightForWidth({ viewHeight: 932, reportedWidth: 430, width: 932 }), 0, "another width: the height is stale");
  assert.equal(nativeHeightForWidth({ viewHeight: 932, reportedWidth: 0, width: 932 }), 932, "width unknown: trusted");
  const turned = mobileViewportBox({ innerHeight: 430, vvHeight: 430, editing: false, nativeInset: 0, fixedBottom: 430, fullHeight: nativeHeightForWidth({ viewHeight: 932, reportedWidth: 430, width: 932 }) || 430, nativeFullHeight: nativeHeightForWidth({ viewHeight: 932, reportedWidth: 430, width: 932 }), nativeDetached: true });
  assert.equal(turned.height, 430);
  assert.equal(turned.drop, 0, "no drop off screen after a rotation");
}
// Only text-entry fields switch the bridge to resize mode (review, Dec 2026).
{
  const input = (type, extra = {}) => ({ nodeType: 1, tagName: "INPUT", type, getAttribute: (k) => (k === "type" ? type : null), ...extra });
  for (const t of ["text", "search", "email", "url", "tel", "password", "number", ""]) assert.equal(isTextEntry(input(t)), true, `input ${t || "(no type)"}`);
  for (const t of ["checkbox", "radio", "range", "file", "button", "submit", "color", "date"]) assert.equal(isTextEntry(input(t)), false, `input ${t}`);
  assert.equal(isTextEntry({ nodeType: 1, tagName: "SELECT" }), false, "select");
  assert.equal(isTextEntry({ nodeType: 1, tagName: "TEXTAREA" }), true);
  assert.equal(isTextEntry(input("text", { readOnly: true })), false, "read-only");
  assert.equal(isTextEntry({ nodeType: 1, tagName: "DIV", isContentEditable: true }), true);
}
// Resize mode reveals the focused field above the keys (WebKit no longer does).
{
  assert.equal(revealScrollDelta({ fieldTop: 700, fieldBottom: 740, areaTop: 0, areaBottom: 585 }), 167, "under the keys: scroll down by the overlap + margin");
  assert.equal(revealScrollDelta({ fieldTop: 200, fieldBottom: 240, areaTop: 0, areaBottom: 585 }), 0, "visible: no scroll");
  assert.equal(revealScrollDelta({ fieldTop: -30, fieldBottom: 10, areaTop: 0, areaBottom: 585 }), -42, "above: scroll up");
  assert.equal(revealScrollDelta({ fieldTop: 300, fieldBottom: 1300, areaTop: 0, areaBottom: 585 }), 288, "taller than the area: top stays in view");
}

const hook = readFileSync(new URL("../hooks/useMobileKeyboard.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../styles/glass/chat.css", import.meta.url), "utf8");
const composer = readFileSync(new URL("../components/chat/MessageComposer.jsx", import.meta.url), "utf8");
const swift = readFileSync(new URL("../../ios/App/App/DescallBridgeViewController.swift", import.meta.url), "utf8");
assert.match(hook, /--kb-gap/);
assert.match(hook, /staleFloor: !editing && afterKeyboard && nativeViewHeight <= 0 \? settled : null/, "browsers check a closed page against the resting one");
assert.match(hook, /--g-vv-drop/);
assert.match(hook, /__descallNativeKeyboard/);
assert.match(hook, /const fixedBottom = readFixedBottom\(probe\)/);
assert.match(hook, /fullHeight: viewH \|\| rest\.layout/);
assert.match(kbLogic0(), /__descallNativeKeyboard\(\\\(px\), \\\(viewHeight\), \\\(max\(0, ms\)\), \\\(detached \? "true" : "false"\)\)/, "the report says whether WebKit's keyboard handling was taken over");
assert.match(swift, /DescallKeyboardLogic\.reportScript\(px: px, viewHeight: viewHeight, ms: ms, detached: webKitKeyboardDetached\)/);
assert.match(hook, /nativeDetached = detached === true/);
assert.match(hook, /if \(!nativeDetached\) return;/, "iPad: no per-frame settle loop");
assert.match(kbLogic0(), /__descallNativeKeyboard/);
assert.match(swift, /restoreLayoutIfKeyboardLeftItShort/, "a page left short after the keyboard is laid out again");
// iPhone app (Dec 2026, owner screenshots: capsule mid screen with the keys
// up, dark block after they closed): WebKit no longer handles the keyboard on
// iPhone, the bridge is the one source. Fixed layers still end on the keys:
// every field but the chat composer gets the "resize" mode (the web view's
// frame ends at the keyboard top), so they need no WebKit help.
const kbLogic = readFileSync(new URL("../../ios/App/App/DescallKeyboardLogic.swift", import.meta.url), "utf8");
assert.match(swift, /NotificationCenter\.default\.removeObserver\(webView, name: name, object: nil\)/, "WebKit's keyboard observers are removed on iPhone");
assert.match(swift, /userInterfaceIdiom == \.phone/, "only on iPhone (iPad keeps WebKit's handling)");
assert.match(swift, /static let keyboardHandler = "descallKeyboard"/);
assert.match(swift, /scrollView\.observe\(\\\.contentOffset/, "the scroll view offset is held at 0 while the keys are up");
assert.match(hook, /messageHandlers\?\.descallKeyboard/, "the page tells the bridge which mode the next keyboard uses");
assert.match(hook, /snapGapChange\(/, "a gap change the keys did not cause lands at once");
assert.match(hook, /classList\.add\("kb-snap"\)/);
assert.match(css, /html\.glass-ui\.kb-snap \.app-root\.g-shell \.composer-container,\s*html\.glass-ui\.kb-snap \.app-root\.g-shell \.attachment-menu \{\s*transition: none !important;/, "kb-snap stops the composer / attach sheet slide");
assert.match(hook, /settleUntil = Date\.now\(\) \+ nativeSettleMs/, "after a native report the page re-measures every frame until the layout settled");
assert.match(hook, /requestNativeRelayout\(activeIsTextEntry\(\)\)/, "a keyboard-short layout left behind is laid out again");
assert.match(hook, /postMessage\(\{ relayout: true, editing: Boolean\(editing\) \}\)/, "the relayout request says whether a field still has focus");
assert.match(hook, /if \(!nativeDetached \|\| nativeKeyboardInset < 50 \|\| activeIsTextEntry\(\)\) return;\s*requestNativeRelayout\(false\);/, "missed hide: focus gone with the keys still reported asks the bridge to drop them");
assert.match(swift, /DescallKeyboardLogic\.keyboardUpIsStale\(/, "the bridge drops a stale keyboard only after a quiet second");
assert.match(swift, /DescallKeyboardLogic\.honours\(phase, isLocal: isLocal, presenting: presentedViewController != nil\)/, "foreign / presented keyboards plan no frame");
assert.match(swift, /keyboardIsLocalUserInfoKey/);
assert.match(swift, /guard !resettingScrollOffset, webKitKeyboardDetached else \{ return \}/, "the scroll offset is held in both modes");
assert.match(swift, /reportHeightIfHostChanged\(\)/, "rotation with the keys down re-sends the full height");
assert.match(swift, /window\.backgroundColor = color/, "the window under the keys follows the page");
assert.match(swift, /glassTabBarPlugin\.setKeyboardCovering\(covered, duration: duration\)/, "the native tab bar steps aside for a short frame");
assert.match(kbLogic, /if g\.keyboardMaxY < g\.containerHeight - 1 \{ return 0 \}/, "an undocked iPad keyboard lifts nothing");
assert.match(swift, /keyboardAnimationDurationUserInfoKey/, "UIKit's slide length goes to the web app");
assert.match(hook, /nativeFullHeight: viewH/);
assert.match(hook, /const viewH = nativeHeightForWidth\(/, "a height reported at another width (rotation) is not used");
assert.match(hook, /!open && lastOpen && !native/, "no shell height animation in the iOS app");
assert.match(css, /transition: bottom var\(--kb-anim-ms, 250ms\)/, "the composer rides with the keyboard");
// A2 §4.4: the field auto-grows (5 lines iPhone / 8 iPad) and scrolls inside;
// the old one-line scrollTop=0 lock is gone, Enter key shows "Gönder".
assert.doesNotMatch(composer, /e\.target\.scrollTop = 0/);
assert.match(composer, /enterKeyHint="send"/);
assert.match(composer, /--composer-grow/);
assert.match(css, /html\.glass-ui\.kb-open \.app-root\.g-shell\.in-conversation \.composer-container \{\s*bottom: calc\(var\(--kb-gap, 0px\) \+ 8px\);/);
assert.match(css, /html\.glass-ui\.kb-open \.giphy-overlay\.g-giphy-scrim \{\s*padding-bottom: calc\(var\(--kb-gap, 0px\) \+ 8px\);/, "GIF sheet ends on the keyboard");
assert.match(css, /overscroll-behavior: contain;/, "the grown field scrolls inside without chaining to the list");
assert.match(swift, /FormAccessory/);
assert.match(swift, /viewDidAppear/);

// Bottom sheets with text fields end on the keyboard (--kb-gap: the strip it
// covers when the web view keeps its full height; --vv-height: what is left).
for (const [file, scrim, sheet] of [
  ["../components/groups/GroupSheet.css", /html\.kb-open \.gs-scrim \{ padding-bottom: var\(--kb-gap, 0px\); \}/, /html\.kb-open \.gs-sheet \{[^}]*var\(--vv-height, 100dvh\)/],
  ["../styles/new-create.css", /html\.glass-ui\.kb-open \.add-modal-backdrop\.nc-scrim\.g-add-scrim \{\s*padding-bottom: var\(--kb-gap, 0px\);/, /html\.kb-open \.nc-sheet\.is-phone \{[^}]*var\(--vv-height, 100dvh\)/],
  ["../components/settings/UsernameChangeModal.css", /html\.kb-open \.un-overlay \{\s*padding-bottom: var\(--kb-gap, 0px\);/, /html\.kb-open \.un-modal \{[^}]*var\(--vv-height, 100dvh\)/],
]) {
  const text = readFileSync(new URL(file, import.meta.url), "utf8");
  assert.match(text, scrim, `${file}: scrim lifts by --kb-gap`);
  assert.match(text, sheet, `${file}: sheet caps at the visible height`);
}

console.log("mobileViewport.selftest ok");
