// Run: node src/lib/toastModel.selftest.mjs
// Toasts, owner pick draft A "Cam kart" (docs/design/toasts/draft-a.*): rules
// in lib/toastModel.js, the shared card in context/ToastContext.jsx, material in
// styles/toast-glass.css. Also checks the separately built toasts now go through
// the shared stack.
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import {
  DURATIONS, MAX_VISIBLE, actionPlacement, actionVariant, createCountdown, dedupeKey, enqueue, hasAction,
  layoutStack, normalizeKind, patchToast, progressValue, shouldRun, swipeDismisses, toastDuration, toastRole,
  toastSubtitle, toastTone, stackTopFor, stackDodge,
} from "./toastModel.js";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

// Kinds and lifetimes (draft: success / info 3 s, warning 5 s, error and undo 7 s, progress until done).
assert.equal(normalizeKind("nope"), "info");
assert.equal(normalizeKind("presence"), "presence");
assert.equal(toastDuration("success"), 3000);
assert.equal(toastDuration("info"), 3000);
assert.equal(toastDuration("warning"), 5000);
assert.equal(toastDuration("error"), 7000);
assert.equal(toastDuration("success", { actionLabel: "Geri al", onOpen: () => {} }), DURATIONS.action);
assert.equal(toastDuration("progress", { progress: 0.4 }), 0, "progress stays until done");
assert.equal(toastDuration("progress", { progress: 1 }), 3000, "a finished progress toast leaves like a success");
assert.equal(toastDuration("info", { duration: 9000 }), 9000, "an explicit duration wins");
assert.equal(toastDuration("error", { duration: 0 }), 0, "0 = stays until closed");
assert.equal(toastDuration("presence"), 5000);

// Roles: errors and warnings interrupt, the rest is polite.
assert.equal(toastRole("error"), "alert");
assert.equal(toastRole("warning"), "alert");
assert.equal(toastRole("success"), "status");
assert.equal(toastRole("presence"), "status");

// Tone, action look and place.
assert.equal(toastTone("info", { tone: "neutral" }), "neutral");
assert.equal(toastTone("progress"), "info");
assert.equal(hasAction({ actionLabel: "x" }), false, "a label without a handler is no action");
assert.equal(actionVariant("success", {}), "solid", "Geri al is the solid brand button");
assert.equal(actionVariant("error", {}), "ghost", "Tekrar dene is the quiet one");
assert.equal(actionVariant("presence", {}), "ghost");
assert.equal(actionVariant("error", { actionVariant: "solid" }), "solid");
assert.equal(actionPlacement({ subtitle: "Bağlantı koptu." }), "below");
assert.equal(actionPlacement({}), "inline");
assert.equal(actionPlacement({ subtitle: "Şimdi çevrimiçi" }, "presence"), "inline");
assert.equal(toastSubtitle({ description: "  " }), null);
assert.equal(progressValue({ progress: 2 }), 1);
assert.equal(progressValue({ progress: "x" }), null);

// Queue: newest on top, at most 3 drawn, a repeat refreshes instead of stacking.
let q = [];
for (let i = 0; i < 5; i += 1) q = enqueue(q, { id: `a${i}`, type: "success", message: `m${i}`, meta: {} }).list;
let lay = layoutStack(q);
assert.equal(MAX_VISIBLE, 3);
assert.deepEqual(lay.visible.map((x) => x.id), ["a4", "a3", "a2"]);
assert.equal(lay.more, 2, "+2 bildirim daha");
assert.equal(layoutStack(q, { expanded: true }).visible.length, 5);
const dup = enqueue(q, { id: "new", type: "success", message: "m1", meta: {} });
assert.equal(dup.deduped, true);
assert.equal(dup.id, "a1");
assert.equal(dup.list.length, 5);
assert.equal(dup.list.at(-1).id, "a1", "the repeated toast moves to the top");
assert.equal(dup.list.at(-1).seq, 1, "and its lifetime restarts");
assert.equal(dedupeKey({ type: "success", message: "x", meta: { actionLabel: "Geri al", onOpen: () => {} } }), null, "undo toasts never merge");
assert.equal(dedupeKey({ type: "progress", message: "x", meta: {} }), null);
let big = [];
for (let i = 0; i < 40; i += 1) big = enqueue(big, { id: `b${i}`, type: "error", message: `e${i}`, meta: {} }).list;
assert.equal(big.length, 24, "a burst cannot grow the queue without bound");
assert.equal(big[0].id, "b16");

// Progress updates in place; finishing restarts the lifetime.
let p = enqueue([], { id: "p", type: "progress", message: "Güncelleme indiriliyor", meta: { progress: 0.2 }, seq: 0 }).list;
p = patchToast(p, "p", { meta: { progress: 0.6 } });
assert.equal(p[0].meta.progress, 0.6);
assert.equal(p[0].seq, 0);
p = patchToast(p, "p", { meta: { progress: 1 } });
assert.equal(p[0].seq, 1);
assert.equal(patchToast(p, "missing", { meta: {} }), p);

// Countdown pauses and resumes (hover, focus, background).
let now = 0;
const timers = new Map();
let tid = 0;
const clock = {
  now: () => now,
  setTimeout: (fn, ms) => { tid += 1; timers.set(tid, { fn, at: now + ms }); return tid; },
  clearTimeout: (h) => timers.delete(h),
};
const advance = (ms) => {
  now += ms;
  for (const [h, t] of [...timers]) if (t.at <= now) { timers.delete(h); t.fn(); }
};
let fired = 0;
const cd = createCountdown(3000, () => { fired += 1; }, clock).start();
advance(1000);
cd.pause();
assert.equal(cd.remaining, 2000);
advance(10000);
assert.equal(fired, 0, "paused cards never time out");
cd.start();
advance(1999);
assert.equal(fired, 0);
advance(1);
assert.equal(fired, 1);
assert.equal(cd.done, true);
const sticky = createCountdown(0, () => { fired += 1; }, clock).start();
advance(99999);
assert.equal(sticky.running, false);
assert.equal(fired, 1);

assert.equal(shouldRun({ visible: true, hovered: false, focused: false, backgrounded: false, duration: 3000 }), true);
assert.equal(shouldRun({ visible: true, hovered: true, focused: false, backgrounded: false, duration: 3000 }), false);
assert.equal(shouldRun({ visible: true, hovered: false, focused: true, backgrounded: false, duration: 3000 }), false);
assert.equal(shouldRun({ visible: true, hovered: false, focused: false, backgrounded: true, duration: 3000 }), false);
assert.equal(shouldRun({ visible: true, hovered: false, focused: false, backgrounded: false, duration: 0 }), false);

// Swipe: right on desktop, up on phones.
assert.equal(swipeDismisses({ offset: 90, axis: "x" }), true);
assert.equal(swipeDismisses({ offset: -90, axis: "x" }), false);
assert.equal(swipeDismisses({ offset: 30, velocity: 900, axis: "x" }), true);
assert.equal(swipeDismisses({ offset: -90, axis: "y" }), true, "up dismisses on phones");
assert.equal(swipeDismisses({ offset: 90, axis: "y" }), false);

// The shared card: roles, Esc, focusable action, close label, no emoji.
const ctx = read("../context/ToastContext.jsx");
assert.match(ctx, /role=\{role\}/);
assert.match(ctx, /aria-live=\{role === "alert" \? "assertive" : "polite"\}/);
assert.match(ctx, /e\.key === "Escape"/);
assert.match(ctx, /useLayoutEffect\(\(\) => \{[\s\S]*?\}, \[running, reduce, item\.seq, duration, slot\]\);/, "the time line is re-laid when React moves a card (a moved node drops its transition)");
assert.match(ctx, /className=\{`t2-act/);
assert.match(ctx, /tRuntime\("toast2\.close"\)/);
assert.match(ctx, /tRuntime\("toast2\.more", \{ n: more \}\)/);
assert.match(ctx, /registerToastHandlers/);
assert.match(ctx, /showPresenceCapsule/, "iPhone keeps the native presence capsule");
assert.match(ctx, /onMouseEnter=\{\(\) => setHovered\(true\)\}/);
assert.doesNotMatch(ctx, /\p{Extended_Pictographic}/u);

// Material: one file, glass + light + opaque fallbacks, transform / opacity only.
const css = read("../styles/toast-glass.css");
assert.match(css, /\.t2-stack \{[\s\S]*?top: 84px;[\s\S]*?right: 24px;[\s\S]*?z-index: 100500;/);
assert.match(css, /body\.electron-app \.t2-stack \{\s*top: calc\(var\(--electron-titlebar-h, 40px\) \+ 84px\);/);
assert.match(css, /html\.native-app \.t2-stack \{[^}]*safe-area-inset-top/);
assert.match(css, /backdrop-filter: blur\(40px\) saturate\(170%\)/);
assert.match(css, /\[data-theme="light"\] \.t2 \{/);
assert.match(css, /html\.a11y-solid \.t2,\s*html\.gd-lite \.t2/);
assert.match(css, /prefers-reduced-transparency: reduce/);
assert.match(css, /prefers-reduced-motion: reduce/);
assert.match(css, /html\.reduce-motion \.t2-act/, "in-app Reduce motion switch must stop toast motion too");
assert.match(ctx, /classList\.contains\("reduce-motion"\)/, "ToastContext must follow html.reduce-motion");
assert.match(css, /@media \(max-width: 600px\)[\s\S]*?border-radius: 22px/);
assert.doesNotMatch(css, /transition:[^;]*\b(width|height|top|left|right|bottom|margin)\b/, "motion is transform / opacity only");
// Old toast styles are gone (one toast language).
for (const f of ["../styles/ui-polish.css", "../styles/glass-desktop/surfaces.css", "../styles/glass-desktop/light.css", "../styles/frost.css", "../styles/titlebar.css", "../styles/native-app.css"]) {
  assert.doesNotMatch(read(f), /\.toast-item|\.toast-stack/, `${f} still styles the old toast`);
}
assert.equal(existsSync(new URL("../styles/presence-toast.css", import.meta.url)), false);

// Strings in every live locale.
for (const loc of ["en", "tr", "de", "es", "fr", "pt-BR", "ru"]) {
  const s = read(`../i18n/locales/toast2.${loc}.js`);
  for (const k of ["close", "message", "more", "less", "region", "undo", "retry"]) assert.match(s, new RegExp(`"${k}":`), `${loc} ${k}`);
  assert.match(read(`../i18n/locales/${loc}.js`), /toast2: TOAST2_/);
}

// Separately built toasts now render through the shared stack.
const moved = {
  "../components/badges/BadgeToast.jsx": /showToast\(/,
  "../components/chat/MessageMediaLightbox.jsx": /useToast\(\)/,
  "../components/share/SharePage.jsx": /useToast\(\)/,
  "../components/descoin/CallCoinSummaryHost.jsx": /useToast\(\)/,
  "../components/shop2/Shop2Market.jsx": /showToast\(|useToast\(\)/,
  "../components/onboarding/parts.jsx": /showToast\(|useToast\(\)/,
};
for (const [f, re] of Object.entries(moved)) assert.match(read(f), re, `${f} must use the shared toast`);

// Stack top follows the chat header pills (a top banner pushed them under the fixed 84 px).
assert.equal(stackTopFor({ headerBottom: 118, bannerBottom: 56, cssTop: 84, viewport: 800 }), 130);
assert.equal(stackTopFor({ headerBottom: null, bannerBottom: 56, cssTop: 84, viewport: 800 }), null, "a short banner leaves the CSS top");
assert.equal(stackTopFor({ headerBottom: null, bannerBottom: 90, cssTop: 84, viewport: 800 }), 102);
assert.equal(stackTopFor({ headerBottom: 700, cssTop: 84, viewport: 800 }), null, "a header low in the window is not the top bar");
assert.equal(stackTopFor({}), null);
assert.match(read("../context/ToastContext.jsx"), /stackTopFor\(/, "ToastContext places the stack with stackTopFor");

// The stack steps aside from an open modal dialog (iPad landscape report dialog:
// the "Engellendi." toast covered its "Bitti" button).
const ipadLand = { w: 1180, h: 820 };
const reportDone = { left: 320, right: 860, top: 200, bottom: 620 };
assert.deepEqual(stackDodge({ dialog: reportDone, stack: { top: 140, height: 124, width: 348, right: 24 }, viewport: ipadLand }), { width: 284 }, "narrower, beside the dialog");
assert.equal(stackDodge({ dialog: { left: 0, right: 700, top: 200, bottom: 620 }, stack: { top: 140, height: 58, width: 348, right: 24 }, viewport: ipadLand }), null, "no overlap, stays");
assert.equal(stackDodge({ dialog: reportDone, stack: { top: 700, height: 58, width: 348, right: 24 }, viewport: ipadLand }), null, "below the dialog, stays");
assert.deepEqual(stackDodge({ dialog: { left: 40, right: 1140, top: 300, bottom: 780 }, stack: { top: 140, height: 200, width: 348, right: 24 }, viewport: ipadLand }), { top: 88 }, "a wide dialog: above it");
assert.equal(stackDodge({ dialog: { left: 0, right: 1180, top: 0, bottom: 820 }, stack: { top: 84, height: 58, width: 348, right: 24 }, viewport: ipadLand }), null, "a full-window dialog: nowhere better");
assert.equal(stackDodge({}), null);
assert.match(read("../context/ToastContext.jsx"), /stackDodge\(/, "ToastContext keeps the stack off an open dialog");

console.log("toastModel.selftest ok");
