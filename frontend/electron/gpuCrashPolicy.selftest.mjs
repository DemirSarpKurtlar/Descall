import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  GPU_CRASH_LIMIT,
  GPU_CRASH_WINDOW_MS,
  FALLBACK_TTL_MS,
  isGpuCrash,
  decideGpuRecovery,
  serializeFallbackFlag,
  fallbackFlagActive,
} from "./gpuCrashPolicy.cjs";

const electronDir = path.dirname(fileURLToPath(import.meta.url));
const T0 = 1_800_000_000_000;

test("only real GPU process crashes count", () => {
  assert.equal(isGpuCrash({ type: "GPU", reason: "crashed", exitCode: 34 }), true);
  assert.equal(isGpuCrash({ type: "GPU", reason: "crashed", exitCode: -2147483645 }), true);
  assert.equal(isGpuCrash({ type: "GPU", reason: "launch-failed" }), true);
  assert.equal(isGpuCrash({ type: "GPU", reason: "clean-exit" }), false);
  assert.equal(isGpuCrash({ type: "GPU", reason: "killed" }), false);
  assert.equal(isGpuCrash({ type: "Utility", reason: "crashed" }), false);
  assert.equal(isGpuCrash(null), false);
});

test("a single crash only repaints", () => {
  const plan = decideGpuRecovery({ crashTimes: [], now: T0 });
  assert.deepEqual(plan, { crashTimes: [T0], repaint: true, persistFallback: false, relaunch: false });
});

test("the limit within the window turns hardware acceleration off and relaunches when idle", () => {
  let times = [];
  let plan;
  for (let i = 0; i < GPU_CRASH_LIMIT; i += 1) {
    plan = decideGpuRecovery({ crashTimes: times, now: T0 + i * 60_000 });
    times = plan.crashTimes;
    if (i < GPU_CRASH_LIMIT - 1) assert.equal(plan.persistFallback, false, `crash ${i + 1}`);
  }
  assert.equal(plan.persistFallback, true);
  assert.equal(plan.relaunch, true);
  assert.equal(plan.repaint, true);
});

test("crashes spread out beyond the window never escalate", () => {
  let times = [];
  for (let i = 0; i < 10; i += 1) {
    const plan = decideGpuRecovery({ crashTimes: times, now: T0 + i * GPU_CRASH_WINDOW_MS });
    assert.equal(plan.persistFallback, false);
    assert.equal(plan.relaunch, false);
    assert.equal(plan.crashTimes.length, 1, "old crashes are dropped");
    times = plan.crashTimes;
  }
});

test("a live call is never cut: flag saved, no relaunch", () => {
  const plan = decideGpuRecovery({ crashTimes: [T0, T0 + 1000], now: T0 + 2000, busy: true });
  assert.equal(plan.persistFallback, true);
  assert.equal(plan.relaunch, false);
});

test("no loop: with hardware acceleration already off, or a relaunch under way, nothing escalates", () => {
  const off = decideGpuRecovery({ crashTimes: [T0, T0 + 1, T0 + 2, T0 + 3], now: T0 + 4, hardwareAccelerationDisabled: true });
  assert.equal(off.persistFallback, false);
  assert.equal(off.relaunch, false);
  assert.equal(off.repaint, true);
  const again = decideGpuRecovery({ crashTimes: [T0, T0 + 1], now: T0 + 2, relaunching: true });
  assert.equal(again.relaunch, false);
});

test("fallback flag: same Electron, within the TTL; else hardware acceleration comes back", () => {
  const flag = serializeFallbackFlag({ now: T0, electronVersion: "45.2.3", crashes: 3 });
  assert.equal(fallbackFlagActive(flag, { now: T0 + 1000, electronVersion: "45.2.3" }), true);
  assert.equal(fallbackFlagActive(flag, { now: T0 + FALLBACK_TTL_MS, electronVersion: "45.2.3" }), false, "expired");
  assert.equal(fallbackFlagActive(flag, { now: T0 + 1000, electronVersion: "46.0.0" }), false, "new Electron");
  assert.equal(fallbackFlagActive(flag, { now: T0 - 1000, electronVersion: "45.2.3" }), false, "clock went back");
  assert.equal(fallbackFlagActive("", { now: T0, electronVersion: "45.2.3" }), false);
  assert.equal(fallbackFlagActive("{oops", { now: T0, electronVersion: "45.2.3" }), false);
  assert.equal(fallbackFlagActive('{"v":2,"since":1}', { now: T0, electronVersion: "45.2.3" }), false);
});

test("main.cjs: flag read before ready, crash handler wired, relaunch only through the plan", () => {
  const main = fs.readFileSync(path.join(electronDir, "main.cjs"), "utf8");
  const read = main.indexOf("gpuPolicy.fallbackFlagActive(");
  assert.ok(read > 0, "startup reads the flag");
  const firstReady = main.search(/app\.whenReady\(|app\.on\('ready'/);
  assert.ok(firstReady === -1 || read < firstReady, "before app ready");
  const startup = main.slice(read, read + 400);
  assert.match(startup, /app\.disableHardwareAcceleration\(\)/);
  const gone = main.slice(main.indexOf("app.on('child-process-gone'"));
  assert.match(gone.slice(0, gone.indexOf("\n});")), /gpuPolicy\.isGpuCrash\(details\)\) onGpuCrash\(\)/);
  const handler = main.slice(main.indexOf("function onGpuCrash()"));
  const body = handler.slice(0, handler.indexOf("\n}\n"));
  assert.match(body, /busy = isBusyWithLiveSession\(\)/);
  assert.match(body, /hardwareAccelerationDisabled: gpuFallbackActive/);
  assert.match(body, /webContents\.invalidate\(\)/);
  assert.ok(body.indexOf("if (plan.relaunch)") > body.indexOf("GPU_FALLBACK_FILE"), "flag written before the relaunch");
  assert.match(body, /return; \/\/ without the flag/);
});
