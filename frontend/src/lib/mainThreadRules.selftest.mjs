/**
 * Main-thread rules for the phone app (iPhone smoothness, Dec 2026). Measured
 * with e2e/perf/mainThreadIdle.perf.cjs (iPhone emulation, 4x CPU, open DM):
 *
 * 1. Touch / wheel listeners are passive. A non-passive touchstart / touchmove /
 *    wheel listener makes the engine wait for the main thread before it scrolls.
 *    Every call must say `passive` explicitly; `passive: false` only in the files
 *    listed below (each one blocks only while its own gesture runs).
 * 2. No requestAnimationFrame loop without a way out: a function that schedules
 *    itself must return early somewhere, re-schedule only under a condition, or be
 *    cancelled with cancelAnimationFrame by its owner.
 * 3. Socket storms are batched: presence:delta (App.jsx) and
 *    activity:friend:update|clear (useActivity) go through createEventBatch.
 * 4. Closed sheets that take the friend list / roster do not re-render while closed.
 * 5. <html> class changes that cannot change the status-bar ink do not read
 *    computed style (glassDisplay).
 * 6. The composer skips its three-pass height measurement while one line fits.
 * 7. A chat media skeleton shimmers only on screen (a lazy image off screen
 *    never loads, its infinite shimmer kept the page busy at rest).
 *
 *   node src/lib/mainThreadRules.selftest.mjs
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createEventBatch, applyActivityEvents, PRESENCE_BATCH_MS } from "./socketBatch.js";
import { skipWhileClosed } from "./skipWhileClosed.js";
import { themeMutationMatters } from "./glassDisplay.js";
import { shimmerPlayState, watchShimmer } from "./shimmerInView.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(here, "..");
let failed = 0;
const test = (name, fn) => {
  try { fn(); console.log(`ok   ${name}`); } catch (e) { failed += 1; console.log(`FAIL ${name}\n     ${e.message}`); }
};

function sources() {
  const out = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      const st = fs.statSync(p);
      if (st.isDirectory()) { if (!/node_modules|world3d/.test(f)) walk(p); continue; }
      if (/\.(js|jsx|mjs)$/.test(f) && !/selftest|\.test\./.test(f)) out.push(p);
    }
  };
  walk(SRC);
  return out;
}
const FILES = sources().map((p) => ({ rel: path.relative(SRC, p).split(path.sep).join("/"), text: fs.readFileSync(p, "utf8") }));
const read = (rel) => fs.readFileSync(path.join(SRC, rel), "utf8");

// --- 1. passive touch / wheel listeners ---------------------------------
// Files allowed to register a blocking (passive: false) touch / wheel listener,
// each for its own gesture only.
const BLOCKING_OK = new Set([
  "hooks/useEdgeSwipeBack.js", // touchmove, added only while a recognised edge swipe drags
  "lib/pullToRefresh.js", // touchmove, added only near the top / while pulling
  "lib/smoothZoom.js", // Ctrl + wheel zoom, desktop shells only
  "components/chat/MessageMediaLightbox.jsx", // wheel zoom inside the open lightbox
  "components/shop2/Shop2Bits.jsx", // horizontal wheel on a strip (desktop)
  "components/servers/DirectoryDiscoverModal.jsx", // horizontal wheel on a strip (desktop)
  "hooks/useShopChipScroll.js", // horizontal wheel on the chip row (desktop)
]);

/** The options argument of each addEventListener("touchstart|touchmove|wheel", fn, opts) call. */
function blockingCalls(text) {
  const out = [];
  const re = /addEventListener\(\s*["'](touchstart|touchmove|wheel|mousewheel)["']\s*,/g;
  let m;
  while ((m = re.exec(text))) {
    // Walk to the matching ")" of the call.
    let depth = 1;
    let i = m.index + m[0].length;
    for (; i < text.length && depth; i++) {
      const c = text[i];
      if (c === "(" || c === "{" || c === "[") depth += 1;
      else if (c === ")" || c === "}" || c === "]") depth -= 1;
    }
    const args = text.slice(m.index + m[0].length, i - 1);
    // Third argument = after the first top-level comma.
    let d = 0; let cut = -1;
    for (let k = 0; k < args.length; k++) {
      const c = args[k];
      if ("({[".includes(c)) d += 1; else if (")}]".includes(c)) d -= 1;
      else if (c === "," && d === 0) { cut = k; break; }
    }
    const opts = cut < 0 ? "" : args.slice(cut + 1).trim();
    const line = text.slice(0, m.index).split("\n").length;
    out.push({ type: m[1], opts, line });
  }
  return out;
}

test("touch / wheel listeners state passive explicitly; passive:false only in the allow list", () => {
  const bad = [];
  for (const { rel, text } of FILES) {
    for (const call of blockingCalls(text)) {
      let opts = call.opts;
      if (/^[A-Za-z_$][\w$]*$/.test(opts)) {
        const def = text.match(new RegExp(`(?:const|let|var)\\s+${opts}\\s*=\\s*(\\{[^}]*\\})`));
        opts = def ? def[1] : "";
      }
      if (!/passive/.test(opts)) bad.push(`${rel}:${call.line} ${call.type} without an explicit passive option`);
      else if (/passive\s*:\s*false/.test(opts) && !BLOCKING_OK.has(rel)) bad.push(`${rel}:${call.line} ${call.type} passive:false (not in BLOCKING_OK)`);
    }
  }
  assert.deepEqual(bad, []);
});

// --- 2. rAF loops have a way out ------------------------------------------
function bodyOf(text, start) {
  const open = text.indexOf("{", start);
  if (open < 0) return "";
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth += 1;
    else if (text[i] === "}") { depth -= 1; if (!depth) return text.slice(open, i + 1); }
  }
  return "";
}

test("a requestAnimationFrame callback that re-schedules itself has a stop condition", () => {
  const bad = [];
  let loops = 0;
  for (const { rel, text } of FILES) {
    const re = /(?:function\s+([A-Za-z_$][\w$]*)\s*\(|(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\s*\(|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>))/g;
    let m;
    while ((m = re.exec(text))) {
      const name = m[1] || m[2];
      const body = bodyOf(text, m.index + m[0].length - 1);
      if (!body || body.length > 6000) continue;
      const self = new RegExp(`requestAnimationFrame\\(\\s*${name.replace(/\$/g, "\\$")}\\s*\\)`);
      if (!self.test(body)) continue;
      loops += 1;
      if (/\breturn\b/.test(body)) continue;
      // Otherwise every self-call must be conditional (if / else / ternary / && / ||, on its
      // line or the line above).
      const lines = body.split("\n");
      const unconditional = lines.some((ln, i) => self.test(ln)
        && !/\b(if|else|while)\b|\?|&&|\|\|/.test(ln)
        && !/\b(if|else)\b/.test(lines[i - 1] || ""));
      // A continuous loop (meter, spring) is fine when the file cancels it (unmount / close).
      if (unconditional && !/cancelAnimationFrame\(/.test(text)) bad.push(`${rel}: rAF loop ${name}() re-schedules itself with no stop condition`);
    }
  }
  assert.ok(loops > 0, "found no rAF loops at all: the scanner is broken");
  assert.deepEqual(bad, []);
});

// --- 3. socket batching -----------------------------------------------------
test("createEventBatch: throttles to one flush per window, in order, never starves", () => {
  const timers = [];
  const flushed = [];
  const b = createEventBatch((items) => flushed.push(items), {
    ms: 100,
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimer: () => {},
  });
  b.push(1); b.push(2); b.push(3);
  assert.equal(timers.length, 1, "one timer for a burst");
  assert.equal(timers[0].ms, 100);
  timers[0].fn();
  assert.deepEqual(flushed, [[1, 2, 3]]);
  b.push(4);
  assert.equal(timers.length, 2, "next event arms a new window");
  timers[1].fn();
  assert.deepEqual(flushed, [[1, 2, 3], [4]]);
  timers[1].fn();
  assert.equal(flushed.length, 2, "an empty window flushes nothing");
  b.push(5); b.clear();
  timers[2].fn();
  assert.equal(flushed.length, 2, "clear() drops what a snapshot superseded");
  b.push(6); b.flushNow();
  assert.deepEqual(flushed[2], [6]);
  assert.ok(PRESENCE_BATCH_MS > 0 && PRESENCE_BATCH_MS <= 500, "presence latency stays at most half a second");
});

test("applyActivityEvents: same object when nothing changed, last write wins, clear removes", () => {
  const prev = { a: { userId: "a", displayName: "x" } };
  assert.equal(applyActivityEvents(prev, []), prev);
  assert.equal(applyActivityEvents(prev, [{ type: "clear", userId: "zz" }]), prev);
  const next = applyActivityEvents(prev, [
    { type: "update", data: { userId: "b", displayName: "1" } },
    { type: "update", data: { userId: "b", displayName: "2" } },
    { type: "clear", userId: "a" },
  ], 42);
  assert.notEqual(next, prev);
  assert.deepEqual(next, { b: { userId: "b", displayName: "2", receivedAt: 42 } });
  assert.deepEqual(prev, { a: { userId: "a", displayName: "x" } }, "input not mutated");
});

test("App.jsx batches presence:delta, useActivity batches friend activity", () => {
  const app = read("App.jsx");
  assert.match(app, /socket\.on\("presence:delta",\s*\(delta\)\s*=>\s*\{\s*presenceBatch\.push\(delta\);/);
  assert.match(app, /presenceBatch\.clear\(\);\s*applyOnlineRoster/, "a users:update snapshot supersedes queued deltas");
  const act = read("hooks/useActivity.js");
  assert.match(act, /createEventBatch\(/);
  assert.doesNotMatch(act, /onFriendUpdate = \(data\) => \{[^}]*setFriendPresence/);
});

// --- 4. closed sheets ----------------------------------------------------------
test("skipWhileClosed: skips closed -> closed only", () => {
  const eq = skipWhileClosed();
  assert.equal(eq({ open: false, friends: [1] }, { open: false, friends: [2] }), true);
  assert.equal(eq({ open: false }, { open: true }), false);
  assert.equal(eq({ open: true }, { open: false }), false, "the closing render still runs (exit animation)");
  assert.equal(eq({ open: true }, { open: true }), false);
  const host = skipWhileClosed((p) => Boolean(p.open && p.userId));
  assert.equal(host({ open: true, userId: null }, { open: true, userId: null }), true);
  assert.equal(host({ open: true, userId: null }, { open: true, userId: "u" }), false);
});

test("the friend-list sheets export memo(..., skipWhileClosed)", () => {
  for (const rel of ["components/friends/NewCreateModal.jsx", "components/groups/GroupAddMemberSheet.jsx", "components/social/UserProfileModal.jsx"]) {
    assert.match(read(rel), /export default memo\(\w+,\s*skipWhileClosed\(/, rel);
  }
});

// --- 5. status-bar ink -----------------------------------------------------------
test("themeMutationMatters: only data-theme or a glass scheme class", () => {
  const el = (cls) => ({ classList: { contains: (c) => cls.split(" ").includes(c) } });
  const rec = (name, oldValue, now) => ({ attributeName: name, oldValue, target: el(now) });
  assert.equal(themeMutationMatters([rec("class", "glass-ui kb-open", "glass-ui kb-open app-idle")]), false, "app-idle");
  assert.equal(themeMutationMatters([rec("class", "glass-ui app-idle", "glass-ui")]), false, "first touch after idle");
  assert.equal(themeMutationMatters([rec("class", "native-app", "native-app glass-ui")]), true, "glass-ui on");
  assert.equal(themeMutationMatters([rec("class", "glass-desktop", "")]), true, "glass-desktop off");
  assert.equal(themeMutationMatters([rec("data-theme", "midnight", "")]), true, "theme change");
  assert.equal(themeMutationMatters([]), false);
  const gd = read("lib/glassDisplay.js");
  assert.match(gd, /if \(themeMutationMatters\(records\)\) syncStatusBar\(\)/);
  assert.match(gd, /attributeOldValue: true/);
});

// --- 6. composer -------------------------------------------------------------------
test("the composer skips the full measurement while one line fits", () => {
  const mc = read("components/chat/MessageComposer.jsx");
  const fast = mc.indexOf("fit.oneLine && fit.device === composerDevice");
  const full = mc.indexOf("const cs = window.getComputedStyle(el);", fast);
  assert.ok(fast > 0 && full > fast, "fast path comes before getComputedStyle");
  assert.match(mc.slice(fast, full), /el\.scrollHeight <= el\.clientHeight/);
  assert.match(mc, /fitRef\.current = \{ oneLine: grow === 0 && !scroll, device: composerDevice \}/);
});

test("edge swipe safe-area cache survives height-only resizes (keyboard)", () => {
  const es = read("hooks/useEdgeSwipeBack.js");
  assert.match(es, /e\?\.type === "resize" && window\.innerWidth === safeAreaLeftWidth/);
});

// --- 7. media skeleton shimmer ------------------------------------------------------
test("media skeleton shimmer pauses off screen, only while loading", () => {
  assert.equal(shimmerPlayState(false), "paused");
  assert.equal(shimmerPlayState(true), "", "on screen the stylesheet decides (reduced motion / idle rules keep working)");
  assert.equal(typeof watchShimmer(null), "function", "no element / no IntersectionObserver: a no-op cleanup");
  const mm = read("components/chat/MessageMedia.jsx");
  assert.equal((mm.match(/<span ref=\{shimmerRef\} className="skeleton-line chat-media-skeleton"/g) || []).length, 2, "image and video skeletons");
  assert.equal((mm.match(/const shimmerRef = useShimmerInView\(status\)/g) || []).length, 2);
  assert.match(mm, /const loading = status !== "ready" && status !== "error";/);
});

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log("\nmainThreadRules: all ok");
