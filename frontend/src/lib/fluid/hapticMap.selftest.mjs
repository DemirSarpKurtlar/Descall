// Haptic map, gate, slider steps, toast kinds, the per-device switch, and the
// wiring that makes every meaningful touch tick on iPhone (Dec 2026, "Bump gibi").
// Run: node frontend/src/lib/fluid/hapticMap.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  COLLAPSE_MS,
  createHapticGate,
  HAPTIC_KINDS,
  HAPTICS_PREF_KEY,
  MIN_GAP_MS,
  pressKindFor,
  readHapticsPref,
  SAME_TARGET_MS,
  sliderStep,
  toastHaptic,
} from "./hapticMap.js";

const here = dirname(fileURLToPath(import.meta.url));
const SRC = join(here, "../..");
const read = (rel) => readFileSync(join(SRC, rel), "utf8");
let failed = 0;
const test = (name, fn) => {
  try {
    fn();
    console.log(`ok   ${name}`);
  } catch (e) {
    failed += 1;
    console.log(`FAIL ${name}\n     ${e.message}`);
  }
};

/* ---- a tiny DOM: tag, .class, [attr], [attr='v'], compound, descendant, lists ---- */
function parseCompound(s) {
  const out = { tag: null, classes: [], attrs: [] };
  const re = /([a-zA-Z][\w-]*)|\.([\w-]+)|\[([\w-]+)(?:=(?:'([^']*)'|"([^"]*)"|([^\]]+)))?\]/g;
  let m;
  while ((m = re.exec(s))) {
    if (m[1]) out.tag = m[1].toUpperCase();
    else if (m[2]) out.classes.push(m[2]);
    else out.attrs.push({ name: m[3], value: m[4] ?? m[5] ?? m[6] });
  }
  return out;
}
function matchCompound(el, c) {
  if (c.tag && el.tagName !== c.tag) return false;
  for (const k of c.classes) if (!el.classList.includes(k)) return false;
  for (const a of c.attrs) {
    const v = el.getAttribute(a.name);
    if (v === null) return false;
    if (a.value !== undefined && v !== a.value) return false;
  }
  return true;
}
function matchSelector(el, sel) {
  const parts = sel.trim().split(/\s+/).map(parseCompound);
  if (!matchCompound(el, parts[parts.length - 1])) return false;
  let i = parts.length - 2;
  let cur = el.parentElement;
  while (i >= 0 && cur) {
    if (matchCompound(cur, parts[i])) i -= 1;
    cur = cur.parentElement;
  }
  return i < 0;
}
function splitList(sel) {
  return sel.split(",").map((s) => s.trim()).filter(Boolean);
}
function el(tag, attrs = {}, children = []) {
  const node = {
    tagName: tag.toUpperCase(),
    parentElement: null,
    children: [],
    attrs: { ...attrs },
    get classList() {
      return String(this.attrs.class || "").split(/\s+/).filter(Boolean);
    },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name) ? String(this.attrs[name]) : null;
    },
    matches(sel) {
      return splitList(sel).some((s) => matchSelector(this, s));
    },
    closest(sel) {
      for (let cur = this; cur; cur = cur.parentElement) if (cur.matches(sel)) return cur;
      return null;
    },
    contains(other) {
      for (let cur = other; cur; cur = cur.parentElement) if (cur === this) return true;
      return false;
    },
  };
  if (attrs.disabled === true) node.disabled = true;
  if (attrs.checked === true) node.checked = true;
  for (const ch of children) {
    ch.parentElement = node;
    node.children.push(ch);
  }
  return node;
}

/* ---- tap classification ---- */
test("buttons, links and rows tick light", () => {
  const icon = el("span");
  const btn = el("button", { class: "g-hdr-btn" }, [icon]);
  el("div", {}, [btn]);
  assert.equal(pressKindFor(icon), "light");
  assert.equal(pressKindFor(el("a", { href: "/x" })), "light");
  assert.equal(pressKindFor(el("div", { role: "button" })), "light");
  assert.equal(pressKindFor(el("div", { role: "menuitem" })), "light");
});

test("a clickable div with no role ticks through cursor: pointer", () => {
  const label = el("span");
  const row = el("div", { class: "dm-row" }, [label]);
  el("body", {}, [row]);
  assert.equal(pressKindFor(label), null, "without cursorOf no guess");
  const cursorOf = (n) => (n === row ? "pointer" : "auto");
  assert.equal(pressKindFor(label, { cursorOf }), "light");
  assert.equal(pressKindFor(el("div"), { cursorOf: () => "auto" }), null, "plain text stays quiet");
});

test("switches, tabs, checkboxes, chips and segments tick selection", () => {
  assert.equal(pressKindFor(el("button", { role: "switch", "aria-checked": "true" })), "selection", "a switch that is on still toggles");
  assert.equal(pressKindFor(el("button", { role: "tab", "aria-selected": "false" })), "selection");
  assert.equal(pressKindFor(el("input", { type: "checkbox" })), "selection");
  assert.equal(pressKindFor(el("input", { type: "radio" })), "selection");
  assert.equal(pressKindFor(el("button", { class: "reaction-chip" })), "selection");
  assert.equal(pressKindFor(el("button", { "aria-pressed": "false" })), "selection");
  const seg = el("button");
  el("div", { class: "g-activity-seg" }, [seg]);
  assert.equal(pressKindFor(seg), "selection");
});

test("exclusive controls already current stay quiet", () => {
  assert.equal(pressKindFor(el("button", { role: "tab", "aria-selected": "true" })), null);
  assert.equal(pressKindFor(el("a", { href: "/direct", "aria-current": "page" })), null);
  assert.equal(pressKindFor(el("button", { class: "g-tab", "aria-current": "page" })), null);
  assert.equal(pressKindFor(el("input", { type: "radio", checked: true })), null);
  assert.equal(pressKindFor(el("button", { class: "us-segment selected" })), null);
});

test("text fields, range inputs, disabled and opted-out controls stay quiet", () => {
  assert.equal(pressKindFor(el("input", { type: "text" })), null);
  assert.equal(pressKindFor(el("textarea")), null);
  assert.equal(pressKindFor(el("div", { contenteditable: "true" })), null);
  assert.equal(pressKindFor(el("input", { type: "range" })), null, "sliders tick per step, not per tap");
  assert.equal(pressKindFor(el("button", { disabled: true })), null);
  assert.equal(pressKindFor(el("button", { "aria-disabled": "true" })), null);
  const inner = el("button");
  el("div", { "data-haptic": "off" }, [inner]);
  assert.equal(pressKindFor(inner), null, "data-haptic=off covers the subtree");
  const inFieldset = el("button");
  el("fieldset", { disabled: "" }, [inFieldset]);
  assert.equal(pressKindFor(inFieldset), null);
});

test("labels follow the control they forward to", () => {
  const textLabel = el("label");
  textLabel.control = el("input", { type: "text" });
  assert.equal(pressKindFor(textLabel), null, "focus only");
  const boxLabel = el("label");
  boxLabel.control = el("input", { type: "checkbox" });
  assert.equal(pressKindFor(boxLabel), "selection");
  assert.equal(pressKindFor(el("label")), "light", "a label with no control is a plain press");
});

test("data-haptic forces a kind", () => {
  assert.equal(pressKindFor(el("div", { "data-haptic": "medium" })), "medium");
  assert.equal(pressKindFor(el("button", { "data-haptic": "rigid" })), "rigid");
  assert.equal(pressKindFor(el("button", { "data-haptic": "nonsense" })), "light", "unknown value falls back to the map");
});

/* ---- gate ---- */
test("throttle: one tick per 40 ms unless stronger", () => {
  const g = createHapticGate();
  assert.equal(g.allow("light", 1000), true);
  assert.equal(g.allow("light", 1010), false, "same kind inside the gap");
  assert.equal(g.allow("selection", 1020), false, "weaker inside the gap");
  assert.equal(g.allow("success", 1025), true, "stronger outcome still plays");
  assert.equal(g.allow("light", 1025 + MIN_GAP_MS), true);
  assert.equal(g.allow("bogus", 5000), false, "unknown kinds never play");
});

test("same kind collapses; outcome kinds collapse longer", () => {
  const g = createHapticGate();
  assert.equal(g.allow("success", 0), true);
  assert.equal(g.allow("success", COLLAPSE_MS.success - 1), false, "toast after an explicit success");
  assert.equal(g.allow("success", COLLAPSE_MS.success + 1), true);
  assert.equal(g.allow("soft", 2000), true);
  assert.equal(g.allow("soft", 2000 + COLLAPSE_MS.soft - 1), false, "incoming messages throttled");
});

test("same element does not tick twice", () => {
  const g = createHapticGate();
  const target = {};
  assert.equal(g.allow("light", 0, { target }), true);
  assert.equal(g.allow("medium", 60, { target }), false, "same element inside the window");
  assert.equal(g.allow("medium", SAME_TARGET_MS + 1, { target }), true);
});

test("delegated tick stays quiet when the screen played its own haptic for this gesture", () => {
  const g = createHapticGate();
  g.startGesture(100);
  assert.equal(g.allow("success", 120), true, "explicit send");
  assert.equal(g.allow("light", 500, { source: "auto" }), false, "no second tick for the same tap");
  g.startGesture(1000);
  assert.equal(g.allow("light", 1100, { source: "auto" }), true, "next tap ticks");
  g.startGesture(2000);
  assert.equal(g.allow("medium", 2400), true, "long press");
  assert.equal(g.allow("light", 2600, { source: "auto" }), false, "release after a long press");
});

test("quietAfterMs: a soft tick never lands right after another haptic", () => {
  const g = createHapticGate();
  assert.equal(g.allow("light", 0), true);
  assert.equal(g.allow("soft", 200, { quietAfterMs: 400 }), false);
  assert.equal(g.allow("soft", 500, { quietAfterMs: 400 }), true);
});

/* ---- slider, toast, switch ---- */
test("slider steps", () => {
  assert.equal(sliderStep(0), 0);
  assert.equal(sliderStep(100), 10);
  assert.equal(sliderStep(54), 5);
  assert.equal(sliderStep(56), 6);
  assert.equal(sliderStep(0.5, 0, 1), 5);
  assert.equal(sliderStep(5, 5, 5), 0, "empty range");
  assert.equal(sliderStep(200), 10, "clamped");
});

test("toast kinds", () => {
  assert.equal(toastHaptic("error"), "error");
  assert.equal(toastHaptic("warning"), "warning");
  assert.equal(toastHaptic("success"), "success");
  assert.equal(toastHaptic("info"), null);
  assert.equal(toastHaptic("presence"), null);
  assert.equal(toastHaptic("progress"), null);
});

test("per-device switch, on by default", () => {
  const mem = (v) => ({ getItem: (k) => (k === HAPTICS_PREF_KEY ? v : null) });
  assert.equal(readHapticsPref(null), true);
  assert.equal(readHapticsPref(mem(null)), true);
  assert.equal(readHapticsPref(mem("off")), false);
  assert.equal(readHapticsPref({ getItem: () => { throw new Error("blocked"); } }), true);
  assert.deepEqual([...HAPTIC_KINDS].sort(), ["error", "light", "medium", "rigid", "selection", "soft", "success", "warning"]);
});

/* ---- wiring: the places that make the app tick ---- */
test("one gate, gated off web / desktop, delegated tap listener", () => {
  const src = read("lib/fluid/haptics.js");
  assert.match(src, /createHapticGate\(\)/);
  assert.match(src, /if \(!hapticsEnabled\(\)\) return false;/, "the switch gates every tick");
  assert.match(src, /if \(!isNativeIOS\(\) && !hasAndroidSystemHaptics\(\)\) return;/, "never installs on web / desktop");
  assert.match(src, /addEventListener\("click"/, "taps tick on click (never after a scroll or pan)");
  assert.match(src, /source: "auto"/);
  assert.match(src, /setTimeout\(\(\) => play\(kind, \{ source: "auto", target \}\), 0\)/, "after the screen's own handlers");
  assert.doesNotMatch(src, /addEventListener\("(touchmove|scroll|wheel)"/, "never ticks from scroll");
  assert.match(src, /armSelection/, "one prepared selection generator");
  assert.doesNotMatch(src, /Haptics\.vibrate/);
});

test("native tab bar, toasts, incoming messages, reactions, stories, voice, streaks tick", () => {
  assert.match(read("lib/nativeGlassTabBar.js"), /hapticSelection\(\)/, "iOS 26 UITabBar taps never reach the web listener");
  assert.match(read("context/ToastContext.jsx"), /hapticForToast\(/);
  const app = read("App.jsx");
  assert.ok((app.match(/hapticReceive\(\)/g) || []).length >= 2, "DM + group message in the open chat");
  assert.match(read("socket/bindServerSocketHandlers.js"), /hapticReceive\(\)/, "server channel message in the open channel");
  assert.match(read("components/chat/MessageReactions.jsx"), /hapticImpactLight\(\)/);
  const story = read("components/stories/StoryViewer.jsx");
  assert.match(story, /hapticSelection\(\)/, "story tap next / prev");
  assert.match(story, /hapticImpactLight\(\)/, "story hold");
  assert.match(read("lib/dmStreakStore.js"), /hapticSuccess/, "streak milestone");
  const voice = read("hooks/useServerVoice.js");
  assert.match(voice, /hapticSuccess\(\)/, "voice joined");
  assert.match(voice, /hapticSelection\(\)/, "mute / deafen");
  const settings = read("components/layout/UserPanel.jsx");
  assert.match(settings, /setHapticsEnabled/, "Ayarlar > Bildirimler > Titreşim");
  assert.match(settings, /uset\.haptics\.title/);
});

test("iOS keeps haptics during recording (calls, voice channels, voice notes)", () => {
  const appDelegate = readFileSync(join(SRC, "../ios/App/App/AppDelegate.swift"), "utf8");
  assert.match(appDelegate, /setAllowHapticsAndSystemSoundsDuringRecording\(true\)/);
});

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log("hapticMap.selftest ok");
