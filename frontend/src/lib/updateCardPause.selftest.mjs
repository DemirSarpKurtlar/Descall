// Run: node src/lib/updateCardPause.selftest.mjs
// The desktop update card (ElectronUpdateToast, styles/update-toast.css) enters with a one-shot
// fade / rise from opacity 0. html.app-idle (no input for 15 s, or the window lost focus),
// app-backgrounded (minimized / tray) and app-hidden pause every CSS animation
// (styles/app-backgrounded.css), so a card that mounted under one of them froze on its first
// frame and stayed invisible until the mouse moved. installEntranceRelease plays such one-shot
// entrances; it was installed for Tauri only, so Electron kept the frozen card.
// This runs main.jsx's own boot callback against a fake Electron / Tauri / web window and the
// card's real animations (names and iteration counts read from update-toast.css).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");

// --- the card's animations, from its stylesheet ---------------------------------------------
const css = read("../styles/update-toast.css");
const rule = (sel) => {
  const m = css.match(new RegExp(`(^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`));
  assert.ok(m, `rule ${sel} in update-toast.css`);
  return m[2];
};
const keyframes = (name) => {
  const m = css.match(new RegExp(`@keyframes ${name}\\s*\\{([\\s\\S]*?)\\n\\}`));
  assert.ok(m, `@keyframes ${name}`);
  return m[1];
};
const cardAnim = rule(".eut-card").match(/animation:\s*([^;]+);/)?.[1] || "";
assert.match(cardAnim, /^eut-in\b/, "card entrance is eut-in");
assert.doesNotMatch(cardAnim, /infinite/, "card entrance is one-shot");
assert.match(cardAnim, /\b(both|backwards)\b/, "card entrance holds its first frame before it plays");
for (const k of ["eut-in", "eut-in-chip"]) assert.match(keyframes(k), /from\s*\{[^}]*opacity:\s*0\b/, `${k} starts invisible`);
assert.match(css, /\.electron-update-toast\.is-chip \.eut-card \{ animation-name: eut-in-chip; \}/, "ready chip enters with eut-in-chip");
assert.match(rule(".eut-bar-fill.is-indeterminate"), /animation:\s*eut-slide[^;]*infinite/);
assert.match(rule(".electron-update-toast.is-installing .eut-ic svg"), /animation:\s*eut-spin[^;]*infinite/);

// The pause stylesheet does reach the card (it pauses `*` under each class), so the stylesheet
// alone freezes the entrance: the release is what shows it.
const pauseCss = read("../styles/app-backgrounded.css");
for (const c of ["app-backgrounded", "app-hidden"]) assert.match(pauseCss, new RegExp(`html\\.${c} \\*,`), `${c} pauses every element`);
// app-idle pauses only the marked loops (installIdleLoopPause), so a one-shot entrance is not
// even paused there; the release below still covers a build that would.
assert.match(pauseCss, /\[data-idle-pause~="self"\],/);

// --- the module, on a fake window ------------------------------------------------------------
const src = read("./appVisibility.js");
const body = src.replace(/^import .*$/gm, "").replace(/export /g, "");
const load = (win) => new Function("window", `const getVoiceBusy = () => false; const subscribeVoiceBusy = () => () => {};\n${body}; return { installAppVisibility, installIdlePause, installPageHiddenPause, installEntranceRelease, installIdleLoopPause };`)(win);

// main.jsx's boot callback, as written (the .then of the appVisibility import).
const main = read("../main.jsx");
const boot = main.match(/import\("\.\/lib\/appVisibility\.js"\)\.then\(\(m\) => \{([\s\S]*?)\n\s*\}\)\.catch/);
assert.ok(boot, "main.jsx installs lib/appVisibility.js");
const runBoot = (m, shell) => new Function("m", "isTauriShell", "isDesktopShell", "isElectronShell", "isCapacitorNativeShell", boot[1])(
  m, () => shell === "tauri", () => shell !== "web", () => shell !== "web", () => false,
);

function fakeWindow(shell) {
  const cls = new Set();
  const root = { classList: { contains: (c) => cls.has(c), toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)), remove: (c) => cls.delete(c) } };
  const winL = {};
  const docL = {};
  const timers = new Map();
  let tid = 0;
  const observers = [];
  class FakeMO {
    constructor(cb) { this.cb = cb; }
    observe(target) { this.target = target; observers.push(this); }
    disconnect() { const i = observers.indexOf(this); if (i >= 0) observers.splice(i, 1); }
  }
  let docAnims = [];
  const doc = {
    documentElement: root,
    body: { nodeType: 1 },
    visibilityState: "visible",
    addEventListener: (ev, fn) => { (docL[ev] ||= []).push(fn); },
    removeEventListener: (ev, fn) => { docL[ev] = (docL[ev] || []).filter((f) => f !== fn); },
    getAnimations: () => docAnims,
  };
  let visibilityCb = null;
  const win = {
    document: doc,
    MutationObserver: FakeMO,
    matchMedia: () => ({ matches: false }),
    addEventListener: (ev, fn) => { (winL[ev] ||= []).push(fn); },
    removeEventListener: (ev, fn) => { winL[ev] = (winL[ev] || []).filter((f) => f !== fn); },
    setTimeout: (fn, ms) => { tid += 1; timers.set(tid, { fn, ms }); return tid; },
    clearTimeout: (id) => { timers.delete(id); },
  };
  if (shell !== "web") {
    // Electron preload / Tauri shim: the shell reports minimize / tray through app:visibility.
    win.electronAPI = { isElectron: true, onAppVisibility: (cb) => { visibilityCb = cb; return () => { visibilityCb = null; }; } };
    if (shell === "tauri") { win.electronAPI.isTauri = true; win.__TAURI_INTERNALS__ = {}; }
  }
  const runTimers = () => { for (const [id, t] of [...timers]) { timers.delete(id); t.fn(); } };
  const classChanged = () => observers.filter((o) => o.target === root).forEach((o) => o.cb());
  const domChanged = () => observers.filter((o) => o.target === doc.body).forEach((o) => o.cb());
  return {
    win, cls, runTimers,
    setDocAnims: (a) => { docAnims = a; },
    // Idle: the idle timer fires with no input in between.
    goIdle: () => { runTimers(); classChanged(); },
    background: (on) => { visibilityCb?.({ backgrounded: on }); classChanged(); },
    hide: (on) => { doc.visibilityState = on ? "hidden" : "visible"; (docL.visibilitychange || []).forEach((f) => f()); classChanged(); },
    animationstart: (anims) => (docL.animationstart || []).forEach((f) => f({ target: { getAnimations: () => anims } })),
    domChanged,
  };
}

/** A CSS animation as Chromium creates it under animation-play-state: paused. */
const cssAnim = (name, iterations) => ({
  animationName: name,
  playState: "paused",
  played: 0,
  effect: { getComputedTiming: () => ({ iterations }) },
  play() { this.played += 1; this.playState = "running"; },
});
const iterationsOf = (name) => (/infinite/.test((css.match(new RegExp(`animation:\\s*${name}\\b[^;]*;`)) || [""])[0]) ? Infinity : 1);
/** What mounts with the card: its entrance plus the progress line's loop (downloading). */
const mountCard = (entrance = "eut-in") => [cssAnim(entrance, iterationsOf("eut-in")), cssAnim("eut-slide", iterationsOf("eut-slide"))];
assert.equal(iterationsOf("eut-in"), 1);
assert.equal(iterationsOf("eut-slide"), Infinity);

for (const shell of ["electron", "tauri", "web"]) {
  const f = fakeWindow(shell);
  runBoot(load(f.win), shell);

  // Idle, then the card mounts (animationstart fires for the paused entrance).
  f.goIdle();
  assert.ok(f.cls.has("app-idle"), `${shell}: html.app-idle after the idle delay`);
  let [entrance, loop] = mountCard();
  f.animationstart([entrance, loop]);
  assert.equal(entrance.played, 1, `${shell}: update card mounted under app-idle plays its entrance (eut-in)`);
  assert.equal(loop.played, 0, `${shell}: the progress line's loop stays paused`);

  // downloading -> ready: the same card switches to the chip entrance.
  const chip = cssAnim("eut-in-chip", 1);
  f.animationstart([chip]);
  assert.equal(chip.played, 1, `${shell}: ready chip under app-idle plays eut-in-chip`);

  // No animationstart (WebView paused before the start): the card's DOM insertion releases it.
  [entrance, loop] = mountCard();
  f.setDocAnims([entrance, loop]);
  f.domChanged();
  f.runTimers();
  assert.equal(entrance.played, 1, `${shell}: entrance released on the DOM insertion`);
  assert.equal(loop.played, 0, `${shell}: loop untouched on the DOM insertion`);

  // Minimized / tray (desktop) and page hidden (every shell).
  if (shell !== "web") {
    f.cls.delete("app-idle");
    f.background(true);
    assert.ok(f.cls.has("app-backgrounded"), `${shell}: shell app:visibility sets app-backgrounded`);
    [entrance, loop] = mountCard();
    f.animationstart([entrance, loop]);
    assert.equal(entrance.played, 1, `${shell}: card mounted while minimized plays its entrance`);
    assert.equal(loop.played, 0);
    f.background(false);
  }
  f.cls.delete("app-idle");
  f.hide(true);
  assert.ok(f.cls.has("app-hidden"), `${shell}: page hidden sets app-hidden`);
  [entrance, loop] = mountCard();
  f.animationstart([entrance, loop]);
  assert.equal(entrance.played, 1, `${shell}: card mounted while the page is hidden plays its entrance`);
  assert.equal(loop.played, 0);
  f.hide(false);

  // Not paused: nothing is touched (the stylesheet already lets it run).
  f.cls.clear();
  [entrance] = mountCard();
  f.animationstart([entrance]);
  assert.equal(entrance.played, 0, `${shell}: no pause class, no release`);
}

console.log("updateCardPause.selftest ok");
