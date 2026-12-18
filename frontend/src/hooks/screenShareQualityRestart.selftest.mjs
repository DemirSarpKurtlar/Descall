// Changing the screen share quality while sharing must keep the share going
// (feedback 14 Dec 2026 "ekran paylastigim zaman ... ekranim dondu").
//
// The quality panel (ScreenShareQualityPanel -> onRestartWithQuality) calls
// restartScreenShareWithQuality, which stops the share and starts it again with
// the new size / frame rate. In a group call both callbacks came from the same
// render, in which `isScreenSharing` was still true, and startScreenShare
// guarded on that render value: the restart logged "abort: already sharing"
// and returned, so a quality change ended the share for every viewer (seen in
// e2e/screenShareAudio/shareFreeze.e2e.cjs, group mode). The "already sharing"
// guard of a start that a restart calls must read something the stop has
// already cleared (a ref), never the render's state. This test fails on the
// old code.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const read = (name) => readFileSync(join(here, name), "utf8");

function body(src, marker, file) {
  const start = src.indexOf(marker);
  assert.ok(start >= 0, `${file}: ${marker} not found`);
  const next = src.indexOf("\n  const ", start + marker.length);
  return src.slice(start, next > 0 ? next : start + 12000);
}

// DM and group calls: the panel restarts a live share.
for (const file of ["useGroupCall.js", "useCall.js"]) {
  const src = read(file);
  const restart = body(src, "const restartScreenShareWithQuality = useCallback(", file);
  assert.ok(/stopScreenShare\(/.test(restart) && /startScreenShare\(/.test(restart),
    `${file}: restartScreenShareWithQuality should stop and start the share`);

  const start = body(src, "const startScreenShare = useCallback(", file);
  // The first guard of startScreenShare that returns early.
  const guard = start.match(/if \(([^)]*(?:\([^)]*\)[^)]*)*)\)\s*\{?\s*(?:console\.log\([^)]*\);\s*)?return;/);
  assert.ok(guard, `${file}: startScreenShare has no "already sharing" guard`);
  const cond = guard[1];
  assert.ok(!/(^|[^.\w])isScreenSharing\b(?!Ref)/.test(cond) && !/(^|[^.\w])screenSharing\b(?!Ref)/.test(cond),
    `${file}: startScreenShare's "already sharing" guard reads the render's state (${cond.trim()}); `
    + "restartScreenShareWithQuality calls it from the same render as the stop, so the restart aborts and the share ends");

  // The stop must clear what the guard reads before the restart's start runs.
  const stop = body(src, "const stopScreenShare = useCallback(", file);
  const refs = [...cond.matchAll(/(\w+Ref)\.current/g)].map((m) => m[1]);
  assert.ok(refs.length > 0, `${file}: the guard should read a ref (${cond.trim()})`);
  // screenStartingRef (Dec 2026, a second press during a slow start) is true only while a
  // start runs and is cleared in that start's finally, so it is false while a share is live.
  if (refs.includes("screenStartingRef")) {
    assert.match(start, /finally \{[\s\S]*?screenStartingRef\.current = false;/, `${file}: the start clears screenStartingRef in finally`);
  }
  for (const ref of refs.filter((r) => r !== "screenStartingRef")) {
    assert.ok(new RegExp(`${ref}\\.current\\s*=\\s*(false|null)`).test(stop),
      `${file}: stopScreenShare must clear ${ref} synchronously, the restart reads it right after`);
  }
}

console.log("screenShareQualityRestart.selftest: ok");
