// node src/lib/stories/composerModel.selftest.mjs
import assert from "node:assert/strict";
import {
  classifyFile, checkVideoDuration, buildMeta, isDirty, nowFromActivity, moveCaption, pinchCaption,
  handleCaption, nudgeCaption, defaultCaption, recorderMime, PHOTO_MAX_BYTES, VIDEO_MAX_BYTES,
  cameraZoomReset, isMobileCamera, storyCameraConstraints,
} from "./composerModel.js";

const f = (name, type, size = 1000) => ({ name, type, size });
assert.deepEqual(classifyFile(f("a.jpg", "image/jpeg")), { ok: true, kind: "photo", mime: "image/jpeg" });
assert.equal(classifyFile(f("IMG_1.HEIC", "")).kind, "photo", "HEIC without type");
assert.equal(classifyFile(f("clip.mov", "application/octet-stream")).kind, "video");
assert.equal(classifyFile(f("clip.mov", "video/quicktime")).kind, "video");
assert.equal(classifyFile(f("rec.webm", "video/webm;codecs=vp9")).kind, "video");
assert.equal(classifyFile(f("doc.pdf", "application/pdf")).error, "type");
assert.equal(classifyFile(f("a.jpg", "image/jpeg", 0)).error, "empty");
assert.equal(classifyFile(f("a.jpg", "image/jpeg", PHOTO_MAX_BYTES + 1)).error, "photoSize");
assert.equal(classifyFile(f("a.mp4", "video/mp4", VIDEO_MAX_BYTES + 1)).error, "videoSize");
assert.equal(classifyFile(null).error, "type");

assert.equal(checkVideoDuration(59.9).ok, true);
assert.equal(checkVideoDuration(60.3).ok, true);
assert.equal(checkVideoDuration(61).error, "videoLong");
assert.equal(checkVideoDuration(Infinity).unknown, true);

// Camera: phones ask in sensor orientation, portrait numbers cut a piece out of it (3x zoom on iOS).
for (const facing of ["user", "environment"]) {
  const c = storyCameraConstraints(facing, { mobile: true });
  assert.equal(c.facingMode.ideal, facing);
  assert.ok(c.width.ideal > c.height.ideal, "landscape numbers on phones");
  assert.equal(c.aspectRatio, undefined, "no aspect ratio that asks for a crop");
}
assert.ok(storyCameraConstraints("user", { mobile: false }).height.ideal > 1080, "webcams keep the 9:16 cut");
assert.equal(isMobileCamera({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)" }), true);
assert.equal(isMobileCamera({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 5 }), true);
assert.equal(isMobileCamera({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 0 }), false);
assert.equal(isMobileCamera({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", maxTouchPoints: 10 }), false);
assert.equal(cameraZoomReset({ zoom: { min: 0.5, max: 10 } }, { zoom: 2 }), 1);
assert.equal(cameraZoomReset({ zoom: { min: 0.5, max: 10 } }, { zoom: 1 }), null);
assert.equal(cameraZoomReset({}, { zoom: 2 }), null);
assert.equal(cameraZoomReset(null, null), null);

// meta per mode
assert.equal(buildMeta({ mode: "media" }).error, "noMedia");
assert.deepEqual(buildMeta({ mode: "media", media: { kind: "photo" }, caption: defaultCaption() }).meta, { kind: "photo", body: {} });
const m = buildMeta({ mode: "media", media: { kind: "video" }, caption: { ...defaultCaption(), text: " Hi " } }).meta;
assert.equal(m.kind, "video");
assert.equal(m.body.caption.text, "Hi");
assert.equal(m.body.caption.rotation, -2.5);
assert.equal(m.body.caption.color, "white");
assert.equal(buildMeta({ mode: "text", text: "  " }).error, "noText");
assert.equal(buildMeta({ mode: "text", text: "x".repeat(251) }).error, "textLong");
assert.deepEqual(buildMeta({ mode: "text", text: "a\r\n\n\n\nb", bg: "mint", font: "mono" }).meta, { kind: "text", body: { text: "a\n\nb", bg: "mint", font: "mono", align: "center" } });
assert.equal(buildMeta({ mode: "text", text: "a", bg: "??" }).meta.body.bg, "aurora");
assert.equal(buildMeta({ mode: "text", text: "a" }).meta.body.font, "bold");
// Text that was moved carries its place; unmoved text sends the old body (older servers / clients).
assert.equal("pos" in buildMeta({ mode: "text", text: "a", textPos: { x: 0.5, y: 0.5, scale: 1, rotation: 0 } }).meta.body, false);
assert.equal("pos" in buildMeta({ mode: "text", text: "a" }).meta.body, false);
assert.deepEqual(buildMeta({ mode: "text", text: "a", textPos: { x: 0.25, y: 0.8, scale: 1.4, rotation: -10 } }).meta.body.pos, { x: 0.25, y: 0.8, scale: 1.4, rotation: -10 });
assert.deepEqual(buildMeta({ mode: "text", text: "a", textPos: { x: 7, y: -1, scale: 9, rotation: 190 } }).meta.body.pos, { x: 1, y: 0, scale: 3, rotation: -170 });
// The same drag / pinch geometry moves the text box.
const tp = moveCaption({ x: 0.5, y: 0.5, scale: 1, rotation: 0 }, -100, 200, 400, 800);
assert.deepEqual(tp, { x: 0.25, y: 0.75, scale: 1, rotation: 0 });
assert.deepEqual(buildMeta({ mode: "text", text: "a", textPos: tp }).meta.body.pos, { x: 0.25, y: 0.75, scale: 1, rotation: 0 });
assert.equal(buildMeta({ mode: "streak" }).error, "noStreak");
assert.deepEqual(buildMeta({ mode: "streak", streakPeer: 42 }).meta, { kind: "streak", body: { peerId: "42" } });
assert.equal(buildMeta({ mode: "badge" }).error, "noBadge");
assert.deepEqual(buildMeta({ mode: "badge", badgeId: "yil1" }).meta.body, { badgeId: "yil1" });
assert.equal(buildMeta({ mode: "now" }).error, "nothingLive");
const nm = buildMeta({ mode: "now", now: { type: "game", title: "t".repeat(100), subtitle: "s", startedAt: "2026-12-15T10:00:00Z" } }).meta;
assert.equal(nm.body.type, "game");
assert.equal(nm.body.title.length, 80);
assert.equal(nm.body.startedAt, "2026-12-15T10:00:00.000Z");
assert.equal(buildMeta({ mode: "bogus" }).ok, false);

assert.equal(isDirty({}), false);
assert.equal(isDirty({ text: "x" }), true);
assert.equal(isDirty({ media: { kind: "photo" } }), true);
assert.equal(isDirty({ caption: { text: " " } }), false);

assert.equal(nowFromActivity({ appType: "manual", displayName: "x" }), null);
assert.equal(nowFromActivity({ appType: "music" }), null);
assert.deepEqual(nowFromActivity({ appType: "music", displayName: "Song", details: "Artist", startedAt: "s" }), { type: "music", title: "Song", subtitle: "Artist", startedAt: "s" });
assert.equal(nowFromActivity({ appType: "game", displayName: "Chess", appName: "Chess" }).subtitle, "");

// geometry
const c0 = defaultCaption();
const moved = moveCaption(c0, 100, -1000, 400, 800);
assert.equal(moved.x, 0.75);
assert.equal(moved.y, 0.05);
const p = pinchCaption({ ...c0, rotation: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 20 });
assert.equal(p.scale, 2);
assert.equal(p.rotation, 90);
assert.equal(pinchCaption({ ...c0, scale: 2 }, { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 0 }, { x: 100, y: 0 }).scale, 3);
const h = handleCaption({ ...c0, rotation: 0 }, 0, 0, { x: 10, y: 10 }, { x: 5, y: 5 });
assert.equal(h.scale, 0.5);
assert.equal(nudgeCaption(c0, { rotate: 360 }).rotation, -2.5);
assert.equal(nudgeCaption({ ...c0, scale: 2.95 }, { scale: 0.1 }).scale, 3);

assert.equal(recorderMime((m) => m === "video/webm"), "video/webm");
assert.equal(recorderMime((m) => m.startsWith("video/mp4")), "video/mp4;codecs=avc1.42E01E,mp4a.40.2");
assert.equal(recorderMime(() => { throw new Error("x"); }), "");
assert.equal(recorderMime(null), "");

console.log("composerModel selftest ok");
