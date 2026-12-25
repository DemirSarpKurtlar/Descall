"use strict";

// node backend/lib/videoTranscode.selftest.cjs
// iPhone QuickTime (.mov) uploads become MP4: H.264 is remuxed, HEVC is re-encoded to H.264,
// a broken file keeps the original. Uses the bundled ffmpeg to make real test clips.

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const vt = require("./videoTranscode");
const { ffmpegPath } = require("./voiceTranscode");

let passed = 0;
function ok(name) { passed += 1; console.log(`  ok ${name}`); }

// Pure helpers.
assert.strictEqual(vt.videoMimeOf("video/quicktime", "IMG_1.MOV"), "video/quicktime");
assert.strictEqual(vt.videoMimeOf("application/octet-stream", "IMG_1.MOV"), "video/quicktime");
assert.strictEqual(vt.videoMimeOf("", "clip.m4v"), "video/x-m4v");
assert.strictEqual(vt.videoMimeOf("application/octet-stream", "clip.mp4"), "video/mp4");
assert.strictEqual(vt.videoMimeOf("application/octet-stream", "notes.txt"), "application/octet-stream");
assert.strictEqual(vt.videoMimeOf("video/mp4; codecs=avc1", "x"), "video/mp4");
ok("videoMimeOf maps pickers' generic types by extension");

assert.strictEqual(vt.needsNormalize("video/quicktime"), true);
assert.strictEqual(vt.needsNormalize("video/x-m4v"), true);
assert.strictEqual(vt.needsNormalize("video/mp4"), false);
assert.strictEqual(vt.needsNormalize("video/webm"), false);
ok("only QuickTime / m4v are normalized");

assert.strictEqual(vt.videoCodecOf("  Stream #0:0[0x1](und): Video: hevc (Main) (hvc1 / 0x31637668), yuv420p"), "hevc");
assert.strictEqual(vt.videoCodecOf("  Stream #0:1: Video: h264 (High) (avc1 / 0x31637661)"), "h264");
assert.strictEqual(vt.videoCodecOf("no streams"), null);
ok("videoCodecOf reads the probe output");

assert.ok(vt.remuxArgs("a", "b", "hevc").includes("hvc1"));
assert.ok(!vt.remuxArgs("a", "b", "h264").includes("hvc1"));
assert.ok(vt.encodeArgs("a", "b").includes("libx264"));
assert.ok(vt.encodeArgs("a", "b").includes("+faststart"));
ok("ffmpeg arguments");

{
  // One decoder thread per host core took ~750 MB for a 4K clip and killed the 512 MB server.
  const limits = require("./ffmpegLimits");
  for (const args of [vt.encodeArgs("in", "out"), vt.storyEncodeArgs("in", "out", { longSide: 1280, maxSeconds: 60 })]) {
    const i = args.indexOf("-i");
    assert.deepStrictEqual(args.slice(i - limits.INPUT.length, i), [...limits.INPUT], "one decoder thread, before -i");
    assert.deepStrictEqual(args.slice(-3 - limits.OUTPUT.length, -3), [...limits.OUTPUT], "one encoder thread");
  }
  const fs = require("fs");
  const path = require("path");
  for (const f of ["videoTranscode.js", "gifCrop.js", "mediaSafety/frames.js"]) {
    assert.match(fs.readFileSync(path.join(__dirname, f), "utf8"), /\.\.\.ffmpegLimits\.INPUT/, `${f} uses the memory limits`);
  }
  ok("every video and GIF run is limited to one thread");
}

const bin = ffmpegPath();
const probe = bin && spawnSync(bin, ["-hide_banner", "-encoders"], { encoding: "utf8" });
if (!probe || probe.status !== 0) {
  console.log(`videoTranscode.selftest: ok (${passed}, ffmpeg missing: clip tests skipped)`);
  process.exit(0);
}

function makeMov(dir, name, vcodec) {
  const out = path.join(dir, name);
  const r = spawnSync(bin, [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "lavfi", "-i", "testsrc=size=1920x1080:rate=30:duration=1",
    "-f", "lavfi", "-i", "sine=frequency=440:duration=1",
    "-c:v", vcodec, ...(vcodec === "libx265" ? ["-x265-params", "log-level=error", "-tag:v", "hvc1"] : []),
    "-preset", "ultrafast", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-shortest", "-f", "mov", out,
  ], { encoding: "utf8" });
  if (r.status !== 0) return null;
  return fs.readFileSync(out);
}

function streamsOf(dir, buf) {
  const f = path.join(dir, `probe-${Math.random().toString(36).slice(2)}.mp4`);
  fs.writeFileSync(f, buf);
  return spawnSync(bin, ["-hide_banner", "-nostdin", "-i", f], { encoding: "utf8" }).stderr;
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vt-selftest-"));
  try {
    const h264 = makeMov(dir, "h264.mov", "libx264");
    assert.ok(h264, "could not make an H.264 .mov");
    const r1 = await vt.toMp4(h264);
    assert.strictEqual(r1.how, "remux");
    assert.strictEqual(r1.mimeType, "video/mp4");
    const s1 = streamsOf(dir, r1.buffer);
    assert.match(s1, /Video: h264/);
    assert.match(s1, /Audio: aac/);
    // faststart: moov before mdat.
    const b1 = r1.buffer.toString("latin1");
    assert.ok(b1.indexOf("moov") < b1.indexOf("mdat"), "moov must come first");
    ok("H.264 .mov is remuxed to MP4 with faststart");

    const hevc = makeMov(dir, "hevc.mov", "libx265");
    if (hevc) {
      const r2 = await vt.toMp4(hevc);
      assert.strictEqual(r2.how, "encode");
      const s2 = streamsOf(dir, r2.buffer);
      assert.match(s2, /Video: h264/);
      assert.match(s2, /1280x720/);
      ok("HEVC .mov is re-encoded to H.264 720p");

      // Encode that cannot finish falls back to an HEVC remux tagged hvc1.
      const r3 = await vt.toMp4(hevc, { encodeTimeoutMs: 1 });
      assert.strictEqual(r3.how, "remux-hevc");
      assert.match(streamsOf(dir, r3.buffer), /Video: hevc/);
      ok("a failed re-encode falls back to an HEVC remux");
    }

    const file = { buffer: h264, size: h264.length, mimetype: "video/quicktime", originalname: "IMG_0042.MOV" };
    const n = await vt.normalizeVideoUpload(file);
    assert.deepStrictEqual([n.transcoded, file.mimetype, file.originalname], [true, "video/mp4", "IMG_0042.mp4"]);
    assert.strictEqual(file.size, file.buffer.length);
    ok("normalizeVideoUpload rewrites the multer file");

    const junk = Buffer.from("not a video at all");
    const bad = { buffer: junk, size: junk.length, mimetype: "video/quicktime", originalname: "x.mov" };
    const warn = console.warn; console.warn = () => {};
    const nb = await vt.normalizeVideoUpload(bad);
    console.warn = warn;
    assert.deepStrictEqual([nb.transcoded, bad.mimetype, bad.originalname, bad.buffer], [false, "video/quicktime", "x.mov", junk]);
    ok("a broken file keeps the original and never throws");

    const mp4 = { buffer: r1.buffer, mimetype: "video/mp4", originalname: "a.mp4" };
    assert.deepStrictEqual(await vt.normalizeVideoUpload(mp4), { transcoded: false });
    ok("MP4 uploads are left alone");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log(`videoTranscode.selftest: ok (${passed})`);
})().catch((err) => { console.error(err); process.exit(1); });
