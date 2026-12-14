// node src/lib/storyShare.selftest.mjs
// Pure rules of "Seri ve rozet hikâyesi" (lib/storyShare.js): frame clock, chips, timelines,
// privacy of photos, layout safe zone, QR round trip through jsQR, encoder path choice.
import assert from "node:assert/strict";
import jsQR from "jsqr";
import * as streakModel from "./dmStreakModel.js";
import {
  STORY, FINAL_T, STREAK_MILESTONES, badgeFrame, badgeScene, badgeSparkles, chipAt, chipXs, fitText, frameTime, initialOf, inSafeZone, instagramStoriesHook,
  INSTAGRAM_STORIES_APP_ID, keyRects, markPrompted, photoHiddenForStory, pickVideoPath, promptKey, qrMatrix, readPrompted, sceneTexts, spring, sparksAt,
  storyFileName, storyInviteUrl, storyPhoto, storySerial, streakChips, streakCountAt, streakFrame, streakReachTime, streakScene, streakStartDay,
  streakTierFor, streakTierSteps, tileXs,
} from "./storyShare.js";

let n = 0;
const ok = (name, fn) => {
  fn();
  n += 1;
  console.log(`ok ${n} - ${name}`);
};

ok("story is 1080 x 1920, 30 fps, 150 frames, 5 s", () => {
  assert.equal(STORY.W, 1080);
  assert.equal(STORY.H, 1920);
  assert.equal(STORY.FRAMES, STORY.FPS * STORY.SECONDS);
  assert.equal(STORY.FRAMES, 150);
  assert.equal(frameTime(0), 0);
  assert.equal(frameTime(30), 1);
  assert.ok(frameTime(149) < FINAL_T);
  assert.equal(STORY.BITRATE, 8_000_000);
  assert.equal(STORY.KEYFRAME_S, 1);
});

ok("milestone ladder matches the app model", () => {
  const m = streakModel;
  assert.deepEqual([...STREAK_MILESTONES], [...m.MILESTONES]);
  for (const d of [0, 2, 3, 6, 7, 30, 99, 100, 450, 1000, 1200]) assert.equal(streakTierFor(d), m.tierFor(d), `tier ${d}`);
});

ok("chips: 30 days = 3 7 14 [30] lit, 50 100 dim (draft)", () => {
  const c = streakChips(30, 30);
  assert.deepEqual(c.map((x) => x.m), [3, 7, 14, 30, 50, 100]);
  assert.deepEqual(c.map((x) => x.lit), [true, true, true, true, false, false]);
  assert.deepEqual(c.map((x) => x.current), [false, false, false, true, false, false]);
  assert.equal(c[3].tier, 4); // Kızıl
});

ok("chips: a window keeps the milestone fourth when it can, always 6 chips", () => {
  assert.deepEqual(streakChips(3, 3).map((x) => x.m), [3, 7, 14, 30, 50, 100]);
  assert.deepEqual(streakChips(3, 3).map((x) => x.lit), [true, false, false, false, false, false]);
  assert.deepEqual(streakChips(500, 500).map((x) => x.m), [200, 300, 400, 500, 600, 700]);
  assert.deepEqual(streakChips(1000, 1000).map((x) => x.m), [500, 600, 700, 800, 900, 1000]);
  assert.equal(streakChips(1000, 1000).at(-1).current, true);
  for (const d of [1, 3, 14, 77, 300, 999, 1500]) assert.equal(streakChips(d).length, 6);
  // A milestone above the count is never "current": the largest reached one is.
  assert.deepEqual(streakChips(10, 30).filter((x) => x.current).map((x) => x.m), [7]);
});

ok("count runs 1 -> N with ease-out, held from 3 s", () => {
  assert.equal(streakCountAt(0, 30), 1);
  assert.equal(streakCountAt(0.5, 30), 1);
  assert.equal(streakCountAt(3, 30), 30);
  assert.equal(streakCountAt(5, 30), 30);
  let prev = 0;
  for (let i = 0; i < STORY.FRAMES; i += 1) {
    const c = streakCountAt(frameTime(i), 100);
    assert.ok(c >= prev, "monotonic");
    prev = c;
  }
  // Ease-out: more than half the count is reached in the first third of the run.
  assert.ok(streakCountAt(0.5 + 2.5 / 3, 30) > 15);
  // Draft key frame: 1.5 s shows the low twenties for 30.
  const k15 = streakCountAt(1.5, 30);
  assert.ok(k15 >= 20 && k15 <= 26, `1.5 s = ${k15}`);
});

ok("tier steps fire exactly when the shown count reaches each milestone", () => {
  const steps = streakTierSteps(30);
  assert.deepEqual(steps.map((s) => s.m), [3, 7, 14, 30]);
  for (const s of steps) {
    assert.ok(streakCountAt(s.t + 1e-6, 30) >= s.m, `reached ${s.m}`);
    assert.ok(streakCountAt(s.t - 0.04, 30) < s.m, `not before ${s.m}`);
  }
  assert.equal(streakReachTime(50, 30), null);
});

ok("chips light as the count reaches them, with a short pop", () => {
  const chip = streakChips(30, 30)[3];
  const at = streakReachTime(30, 30);
  assert.equal(chipAt(chip, at - 0.05, 30).lit, false);
  assert.equal(chipAt(chip, at + 0.01, 30).lit, true);
  assert.ok(chipAt(chip, at + 0.16, 30).pop > 1.1);
  assert.equal(chipAt(chip, FINAL_T, 30).pop, 1);
});

ok("streak timeline: start, settle, final frame held still from 4.1 s", () => {
  const a = streakFrame(0, 30);
  assert.equal(a.count, 1);
  assert.equal(a.ring, 0);
  assert.equal(a.avatarA, 0);
  assert.equal(a.footerA, 0);
  const last = streakFrame(FINAL_T, 30);
  assert.equal(last.count, 30);
  assert.equal(last.ring, 1);
  assert.equal(last.avatarX, 1);
  assert.equal(last.textK, 1);
  assert.equal(last.footerA, 1);
  assert.equal(last.footerY, 0);
  assert.equal(last.flameScale, 1);
  // Held: every frame from 4.1 s on is the final frame (about 1 s).
  for (let i = Math.ceil(4.1 * STORY.FPS); i < STORY.FRAMES; i += 1) {
    const f = streakFrame(frameTime(i), 30);
    for (const key of ["count", "ring", "avatarX", "textK", "footerY", "footerA", "flameScale"]) assert.equal(f[key], last[key], `${key} @${i}`);
  }
  // Avatars overshoot a little on the way in (spring), the invite card comes in last.
  const peak = Math.max(...Array.from({ length: 40 }, (_, i) => streakFrame(0.1 + i * 0.03, 30).avatarX));
  assert.ok(peak > 1.02 && peak < 1.2, `overshoot ${peak}`);
  assert.equal(streakFrame(3.4, 30).footerA, 0);
  assert.ok(streakFrame(3.7, 30).footerA > 0);
});

ok("sparks are finite and deterministic", () => {
  const step = streakTierSteps(30)[1];
  const a = sparksAt(step.t + 0.2, step);
  const b = sparksAt(step.t + 0.2, step);
  assert.ok(a.length > 0);
  assert.deepEqual(a, b);
  assert.equal(sparksAt(step.t + 1, step).length, 0);
  assert.equal(sparksAt(step.t - 0.01, step).length, 0);
});

ok("badge timeline: back first, three half turns, front at rest", () => {
  const a = badgeFrame(0);
  assert.equal(a.front, false);
  assert.ok(Math.abs(a.angle - Math.PI * 3) < 1e-9);
  const end = badgeFrame(FINAL_T);
  assert.equal(end.front, true);
  assert.equal(end.scaleX, 1);
  assert.equal(end.angle, 0);
  assert.equal(end.textK, 1);
  assert.equal(end.statK, 1);
  assert.equal(end.footerA, 1);
  // Faces change during the turn; never edge-on to zero width.
  let flips = 0;
  let prev = badgeFrame(0).front;
  for (let i = 1; i < STORY.FRAMES; i += 1) {
    const f = badgeFrame(frameTime(i));
    assert.ok(f.scaleX >= 0.02);
    if (f.front !== prev) flips += 1;
    prev = f.front;
  }
  assert.ok(flips >= 3, `flips ${flips}`);
  // Rays slow down and stop: no rotation over the last half second.
  assert.equal(badgeFrame(4.5).rays.toFixed(1), badgeFrame(FINAL_T).rays.toFixed(1));
  // Sparkles are a finite burst after the landing.
  assert.equal(badgeSparkles(1.0).length, 0);
  assert.ok(badgeSparkles(2.1).length > 0);
  assert.equal(badgeSparkles(FINAL_T).length, 0);
});

ok("spring settles exactly on 1", () => {
  assert.equal(spring(0), 0);
  assert.equal(spring(1), 1);
  assert.equal(spring(2), 1);
});

ok("photo privacy: hidden, frozen or non-https photos are never drawn", () => {
  assert.equal(storyPhoto({ avatarUrl: "https://cdn.example/a.png" }), "https://cdn.example/a.png");
  assert.equal(storyPhoto({ avatarUrl: "http://cdn.example/a.png" }), null);
  assert.equal(storyPhoto({ avatarUrl: "javascript:alert(1)" }), null);
  assert.equal(storyPhoto({ avatarUrl: "https://x/a.png", profileHidden: ["avatar"] }), null);
  assert.equal(storyPhoto({ avatarUrl: "https://x/a.png", unavailable: true }), null);
  assert.equal(storyPhoto({ avatarUrl: "https://x/a.png", frozen: true }), null);
  assert.equal(storyPhoto(null), null);
  assert.equal(photoHiddenForStory({ avatarUrl: "https://x/a.png", profileHidden: ["avatar"] }), true);
  assert.equal(photoHiddenForStory({ avatarUrl: "" }), false);
  assert.equal(photoHiddenForStory({ avatarUrl: "https://x/a.png" }), false);
});

ok("initials follow the UI language", () => {
  assert.equal(initialOf("mert", "en"), "M");
  assert.equal(initialOf("ilke", "tr"), "İ");
  assert.equal(initialOf("ilke", "en"), "I");
  assert.equal(initialOf("  ", "en"), "?");
  assert.equal(initialOf("юля", "ru"), "Ю");
});

ok("streak scene carries only names, allowed photos, count and the invite", () => {
  const scene = streakScene({
    days: 30,
    milestone: 30,
    me: { id: "u-1", username: "ayse", displayName: "Ayşe", avatarUrl: "https://cdn/a.png", email: "a@x" },
    peer: { id: "u-2", username: "mert", displayName: "Mert", avatarUrl: "https://cdn/m.png", profileHidden: ["avatar"] },
    text: { label: "GÜNLÜK SERİ", names: "Ayşe ve Mert", since: "15 Kasım'dan beri her gün yazıştılar", cta: "Benimle Descall'da konuş" },
    username: "Ayse",
    locale: "tr",
  });
  assert.equal(scene.a.photo, "https://cdn/a.png");
  assert.equal(scene.b.photo, null);
  assert.equal(scene.b.initial, "M");
  assert.equal(scene.peerPhotoHidden, true);
  assert.equal(scene.invite.url, "https://descall.com/r/ayse");
  assert.equal(scene.invite.display, "descall.com/r/ayse");
  const json = JSON.stringify(scene);
  assert.ok(!json.includes("u-1") && !json.includes("u-2") && !json.includes("a@x"), "no ids or e-mail");
  const texts = sceneTexts(scene);
  for (const want of ["GÜNLÜK SERİ", "Ayşe ve Mert", "15 Kasım'dan beri her gün yazıştılar", "Benimle Descall'da konuş", "descall.com/r/ayse", "30"]) assert.ok(texts.includes(want), want);
});

ok("badge scene: tiles drop empty values, serial reads #0042", () => {
  assert.equal(storySerial(42), "#0042");
  assert.equal(storySerial(12345), "#12345");
  const s = badgeScene({
    badgeId: "ilk100", tier: "efsanevi", ribbon: "EFSANEVİ", serial: storySerial(42), name: "İlk 100", desc: "Descall'a katılan ilk 100 kişiden biri",
    tiles: [{ label: "SIRA NO", value: "#0042", mono: true }, { label: "SAHİBİ", value: null }, { label: "TARİH", value: "14.12.26" }],
    whoText: "Ayşe bu rozeti kazandı", me: { displayName: "Ayşe", avatarUrl: "https://cdn/a.png" }, text: { cta: "Benimle Descall'da konuş" }, username: "ayse",
  });
  assert.equal(s.tiles.length, 2);
  assert.equal(s.tier, "efsanevi");
  assert.equal(badgeScene({ tier: "nope" }).tier, "nadir");
  assert.deepEqual(tileXs(3), [130, 410, 690]);
  assert.equal(tileXs(2)[0], 540 - 270);
});

ok("invite link: descall.com/r/<username>, nothing else", () => {
  assert.equal(storyInviteUrl("Mert_1").url, "https://descall.com/r/mert_1");
  assert.equal(storyInviteUrl("bad name/x").url, "https://descall.com");
  assert.equal(storyInviteUrl("").display, "descall.com");
});

ok("every key element stays out of the top 250 px and the bottom 340 px", () => {
  for (const kind of ["streak", "badge"]) {
    for (const [name, r] of keyRects(kind)) assert.ok(inSafeZone(r), `${kind} ${name} ${JSON.stringify(r)}`);
  }
  // The six chips sit inside the card.
  const xs = chipXs();
  assert.ok(xs[0] >= 90 && xs[5] + 112 <= 990);
});

ok("QR encodes the invite and jsQR reads it back", () => {
  for (const url of ["https://descall.com/r/ayse", "https://descall.com/r/a_very_long_user.name-32", "https://descall.com"]) {
    const m = qrMatrix(url);
    const quiet = 4;
    const px = 6;
    const size = (m.length + quiet * 2) * px;
    const data = new Uint8ClampedArray(size * size * 4).fill(255);
    m.forEach((row, r) => row.forEach((dark, c) => {
      if (!dark) return;
      for (let y = 0; y < px; y += 1) {
        for (let x = 0; x < px; x += 1) {
          const i = (((quiet + r) * px + y) * size + (quiet + c) * px + x) * 4;
          data[i] = data[i + 1] = data[i + 2] = 13;
        }
      }
    }));
    const got = jsQR(data, size, size);
    assert.ok(got, `decoded ${url}`);
    assert.equal(got.data, url);
  }
  assert.equal(qrMatrix("https://descall.com/r/ayse").length, 25);
});

ok("fitText shrinks, then ellipsises", () => {
  const m = (s, size) => s.length * size * 0.5;
  assert.deepEqual(fitText("abcd", { size: 40, min: 20, maxWidth: 100, measure: m }), { size: 40, text: "abcd" });
  assert.equal(fitText("abcdefgh", { size: 40, min: 20, maxWidth: 100, measure: m }).size, 24);
  assert.ok(fitText("a".repeat(40), { size: 40, min: 20, maxWidth: 100, measure: m }).text.endsWith("…"));
});

ok("encoder path: WebCodecs first, then MediaRecorder MP4, WebM, else image only", () => {
  assert.equal(pickVideoPath({ webcodecsAvc: true }), "webcodecs");
  assert.equal(pickVideoPath({ mediaRecorder: true, captureStream: true, recorderMp4: true, recorderWebm: true }), "recorder-mp4");
  assert.equal(pickVideoPath({ mediaRecorder: true, captureStream: true, recorderWebm: true }), "recorder-webm");
  assert.equal(pickVideoPath({ mediaRecorder: true, captureStream: false, recorderWebm: true }), "image");
  assert.equal(pickVideoPath({}), "image");
});

ok("file names carry the kind, never a user id", () => {
  assert.equal(storyFileName({ kind: "streak", days: 30 }, "mp4"), "descall-streak-30.mp4");
  assert.equal(storyFileName({ kind: "badge", badgeId: "ilk100" }, "png"), "descall-badge-ilk100.png");
});

ok("Instagram Stories hook stays off without a Meta App ID", () => {
  assert.equal(INSTAGRAM_STORIES_APP_ID, "");
  assert.equal(instagramStoriesHook().enabled, false);
  assert.equal(instagramStoriesHook("abc").enabled, false);
  const on = instagramStoriesHook("1234567890");
  assert.equal(on.enabled, true);
  assert.ok(on.iosUrl.includes("source_application=1234567890"));
});

ok("one prompt per pair + milestone per device", () => {
  const mem = new Map();
  const st = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const key = promptKey("peer-1", 30);
  assert.equal(key, "peer-1:30");
  assert.equal(markPrompted(st, key), true);
  assert.equal(markPrompted(st, key), false);
  assert.equal(markPrompted(st, promptKey("peer-1", 50)), true);
  assert.deepEqual(readPrompted(st), ["peer-1:30", "peer-1:50"]);
  assert.deepEqual(readPrompted({ getItem: () => "{bad" }), []);
});

ok("chain start day: server value, else today minus the count", () => {
  assert.equal(streakStartDay({ startedOn: "2026-11-15T00:00:00Z" }), "2026-11-15");
  const now = Date.parse("2026-12-14T10:00:00Z");
  assert.equal(streakStartDay({ count: 30, now }), "2026-11-15");
  assert.equal(streakStartDay({ count: 1, now }), "2026-12-14");
});

console.log(`\n${n} checks passed`);
