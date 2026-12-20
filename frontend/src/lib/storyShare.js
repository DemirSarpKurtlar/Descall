/**
 * "Seri ve rozet hikâyesi" (owner pick draft A "Gece camı", docs/design/story-share/).
 * Pure rules, no DOM: the 1080 x 1920 story size and Instagram safe zone, the frame clock
 * (30 fps, 150 frames, 5 s), every easing and the per-frame animation state of both stories
 * (DM streak milestone, new badge), the milestone chips, the privacy rule for photos, the
 * layout rectangles of the key elements, file names and which encoder path a device gets.
 * Drawing lives in lib/storyRender.js, encoding in lib/storyEncode.js, the window in
 * components/story/. Same input = same frames (no clock, no Math.random).
 * Test: src/lib/storyShare.selftest.mjs
 */
import qrcode from "qrcode-generator";
import { profileShareUrl } from "./badgeCelebration.js";

export const STORY = Object.freeze({
  W: 1080,
  H: 1920,
  FPS: 30,
  SECONDS: 5,
  FRAMES: 150,
  /** Instagram / TikTok cover the top 250 px and the bottom 340 px with their own chrome. */
  SAFE_TOP: 250,
  SAFE_BOTTOM: 340,
  BITRATE: 8_000_000,
  KEYFRAME_S: 1,
});

/** Window event that opens the streak story (components/story/StoryShareHost.jsx). */
export const STORY_SHARE_EVENT = "descall:story-share";

/** Opens the streak story from anywhere (celebration sheet, toasts): { peerId, milestone, count }. */
export function openStreakStory(detail) {
  if (typeof window === "undefined" || !detail?.peerId) return;
  window.dispatchEvent(new CustomEvent(STORY_SHARE_EVENT, { detail: { kind: "streak", ...detail } }));
}

/**
 * Instagram Stories direct share (owner step, AGENTS.md): Meta only accepts a story handed
 * over with `source_application=<Facebook App ID>`. Descall has no Meta App ID yet, so this
 * stays empty and "Instagram Hikâyesi" opens the system share sheet with the file instead.
 * Once the owner has an App ID it goes here and the native side (iOS pasteboard
 * com.instagram.sharedSticker.backgroundVideo + instagram-stories://share, Android intent
 * com.instagram.share.ADD_TO_STORY) can be wired behind `instagramStoriesHook().enabled`.
 */
export const INSTAGRAM_STORIES_APP_ID = "";

export function instagramStoriesHook(appId = INSTAGRAM_STORIES_APP_ID) {
  const id = String(appId || "").trim();
  if (!/^\d{5,20}$/.test(id)) return Object.freeze({ enabled: false });
  return Object.freeze({
    enabled: true,
    appId: id,
    iosUrl: `instagram-stories://share?source_application=${id}`,
    androidAction: "com.instagram.share.ADD_TO_STORY",
  });
}

// ---- clock and easing ------------------------------------------------------------------------------

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
/** 0..1 progress of t through [a, b]. */
export const prog = (t, a, b) => clamp((t - a) / (b - a));
export const lerp = (a, b, x) => a + (b - a) * x;
/** Cubic ease-out (the count, the ring, text). */
export const eOut = (x) => 1 - Math.pow(1 - clamp(x), 3);
/** Quint ease-out for slower settles. */
export const eOut5 = (x) => 1 - Math.pow(1 - clamp(x), 5);
/** Cubic ease-in-out (the badge turn). */
export const eInOut = (x) => {
  const v = clamp(x);
  return v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2;
};
/** Sine ease-out (rays come to rest). */
export const eSineOut = (x) => Math.sin((clamp(x) * Math.PI) / 2);
/**
 * Damped spring from 0 to 1 over x in [0, 1]: a slight overshoot (`bounce` sets how much,
 * ~0.12 by default) that settles; exactly 1 from x = 1 on, so the held frames do not move.
 */
export function spring(x, { damping = 6.2, freq = 9.2 } = {}) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const v = 1 - Math.exp(-damping * x) * Math.cos(freq * x);
  // Blend the last 15 % onto 1 so there is no step at the end.
  const tail = clamp((x - 0.85) / 0.15);
  return lerp(v, 1, tail * tail);
}
/** 0 -> 1 -> 0 bump over [a, b] (sine), for pulses. */
export const bump = (t, a, b) => {
  const x = prog(t, a, b);
  return x <= 0 || x >= 1 ? 0 : Math.sin(Math.PI * x);
};

/** Time (s) of frame i. Frame 0 = 0 s, frame 149 = 4.967 s; the PNG is the frame at 5 s. */
export const frameTime = (i) => i / STORY.FPS;
export const FINAL_T = STORY.SECONDS;

/** Small deterministic PRNG (LCG), so particles and stars are identical on every run. */
export function seeded(seed) {
  let s = Math.abs(Math.floor(seed)) % 233280 || 7;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

/** The draft's 70 stars (same LCG, seed 7): [x, y, r, alpha]. */
export const STARS = Object.freeze((() => {
  const rnd = seeded(7);
  return Array.from({ length: 70 }, () => [rnd() * 1080, rnd() * 1920, rnd() * 2.2 + 0.6, rnd() * 0.5 + 0.15]);
})());

// ---- DM streak -------------------------------------------------------------------------------------

/** Milestones of the DM streak (same list as lib/dmStreakModel.js / backend model). */
export const STREAK_MILESTONES = Object.freeze([3, 7, 14, 30, 50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]);
export const CHIP_COUNT = 6;

export function streakTierFor(count) {
  const n = Number(count) || 0;
  let t = 0;
  for (const m of STREAK_MILESTONES) if (n >= m) t += 1;
  return t;
}

/**
 * The six milestone chips under the names: a window of the ladder that keeps the reached
 * milestone fourth from the left when it can (so the next two goals show dim, as in the
 * draft: 3 7 14 [30] 50 100). `lit` = reached, `current` = the milestone this story is for.
 */
export function streakChips(count, milestone = null) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const reached = STREAK_MILESTONES.filter((m) => m <= n);
  const cur = milestone && STREAK_MILESTONES.includes(Number(milestone)) && Number(milestone) <= n ? Number(milestone) : reached[reached.length - 1] || null;
  const idx = cur ? STREAK_MILESTONES.indexOf(cur) : -1;
  const start = clamp(idx - 3, 0, STREAK_MILESTONES.length - CHIP_COUNT);
  return STREAK_MILESTONES.slice(start, start + CHIP_COUNT).map((m) => ({ m, lit: m <= n, current: m === cur, tier: streakTierFor(m) }));
}

/** Count shown at time t (1 -> N with ease-out between 0.5 s and 3.0 s). */
export const STREAK_COUNT_FROM = 0.5;
export const STREAK_COUNT_TO = 3.0;
export function streakCountAt(t, days) {
  const n = Math.max(1, Math.floor(Number(days) || 1));
  const k = eOut(prog(t, STREAK_COUNT_FROM, STREAK_COUNT_TO));
  return Math.max(1, Math.round(n * k));
}

/** When the shown count first reaches m (inverse of the ease-out above), or null. */
export function streakReachTime(m, days) {
  const n = Math.max(1, Math.floor(Number(days) || 1));
  if (m > n) return null;
  if (m <= 1) return STREAK_COUNT_FROM;
  const k = clamp((m - 0.5) / n);
  const x = 1 - Math.cbrt(1 - k);
  return STREAK_COUNT_FROM + x * (STREAK_COUNT_TO - STREAK_COUNT_FROM);
}

/** Times (s) at which the flame steps up a tier on the way to `days`. */
export function streakTierSteps(days) {
  return STREAK_MILESTONES.map((m) => ({ m, t: streakReachTime(m, days), tier: streakTierFor(m) })).filter((x) => x.t != null);
}

/**
 * Everything that moves in the streak story at time t (draft A motion notes, refined):
 * 0-0.1 s ember in an empty ring; 0.1-1.1 s avatars slide in from the sides on a spring;
 * 0.5-3 s the count runs 1 -> N, the ring draws on, the flame grows tier by tier (a pop and
 * a few sparks at each step) and the chips light one by one; 3-3.6 s one pulse on the last
 * tier while the names rise in; 3.5-4.1 s the invite card slides up; 4.1-5 s held.
 */
export function streakFrame(t, days) {
  const n = Math.max(1, Math.floor(Number(days) || 1));
  const k = eOut(prog(t, STREAK_COUNT_FROM, STREAK_COUNT_TO));
  const count = streakCountAt(t, n);
  const tier = streakTierFor(count);
  const steps = streakTierSteps(n);
  // A short pop each time the flame steps up a tier.
  let stepPop = 0;
  for (const s of steps) stepPop = Math.max(stepPop, bump(t, s.t, s.t + 0.34) * 0.12);
  const pulse = bump(t, 3.0, 3.6) * 0.08;
  const flameScale = lerp(0.6, 1, k) * (1 + pulse + stepPop);
  const avX = spring(prog(t, 0.1, 1.15));
  const avA = eOut(prog(t, 0.1, 0.6));
  const textK = eOut(prog(t, 2.7, 3.5));
  const footer = spring(prog(t, 3.5, 4.1), { damping: 7, freq: 8.4 });
  const footerA = eOut(prog(t, 3.5, 3.9));
  return {
    count,
    tier,
    ring: k,
    glow: lerp(0.25, 0.5, k),
    halo: 0.1 + 0.35 * k + 0.25 * pulse / 0.08 * 0.4,
    flameScale,
    avatarX: avX,
    avatarA: avA,
    textK,
    footerY: (1 - footer) * 90,
    footerA,
    steps,
  };
}

/** Chip state at time t: lit once the count reached it, with a small pop when it lights. */
export function chipAt(chip, t, days) {
  const at = streakReachTime(chip.m, days);
  const lit = at != null && t >= at;
  const pop = lit ? 1 + 0.16 * bump(t, at, at + 0.32) : 1;
  return { ...chip, lit, pop };
}

/** Sparks of one tier step: 9 particles, deterministic per milestone. Finite (0.8 s). */
export function sparksAt(t, step) {
  const life = 0.8;
  const p = prog(t, step.t, step.t + life);
  if (p <= 0 || p >= 1) return [];
  const rnd = seeded(step.m * 131 + 17);
  return Array.from({ length: 9 }, () => {
    const a = -Math.PI / 2 + (rnd() - 0.5) * Math.PI * 1.5;
    const dist = 120 + rnd() * 150;
    const size = 8 + rnd() * 10;
    const d = eOut(p) * dist;
    return { x: Math.cos(a) * d, y: Math.sin(a) * d - 40 * p, size: size * (1 - p * 0.6), alpha: (1 - p) * (0.7 + rnd() * 0.3) };
  });
}

// ---- badge -----------------------------------------------------------------------------------------

/**
 * Badge story at time t: starts on its back (Descall mark), turns three half turns to its
 * front between 0.3 s and 1.9 s (scaleX + shading), sparkles burst on landing, the gold rays
 * turn slowly and come to rest; name 1.8-2.6 s, tiles 2.3-3.1 s, invite card 3.4-4.0 s.
 */
export function badgeFrame(t) {
  const flip = eInOut(prog(t, 0.3, 1.9));
  const angle = Math.PI * (1 - flip) * 3;
  const c = Math.cos(angle);
  const land = bump(t, 1.82, 2.3) * 0.06;
  const footer = spring(prog(t, 3.4, 4.0), { damping: 7, freq: 8.4 });
  return {
    angle,
    scaleX: Math.max(0.02, Math.abs(c)),
    front: c >= 0,
    shade: (1 - Math.abs(c)) * 0.55,
    sheen: Math.sin(angle),
    scale: lerp(0.86, 1, eOut(prog(t, 0, 1.9))) * (1 + land),
    rays: 32 * eOut(prog(t, 0, 4.2)),
    raysA: eOut(prog(t, 0.2, 1.4)),
    glowA: eOut(prog(t, 0.6, 2.0)),
    textK: eOut(prog(t, 1.8, 2.6)),
    statK: eOut(prog(t, 2.3, 3.1)),
    whoK: eOut(prog(t, 2.6, 3.3)),
    ribbonK: eOut(prog(t, 1.6, 2.2)),
    footerY: (1 - footer) * 90,
    footerA: eOut(prog(t, 3.4, 3.8)),
  };
}

/** Sparkle burst when the badge lands on its front (12 four-point stars, finite). */
export function badgeSparkles(t) {
  const start = 1.85;
  const rnd = seeded(4242);
  const out = [];
  for (let i = 0; i < 12; i += 1) {
    const delay = rnd() * 0.35;
    const p = prog(t, start + delay, start + delay + 0.75);
    const a = (i / 12) * Math.PI * 2 + rnd() * 0.4;
    const r = 230 + rnd() * 110;
    const size = 14 + rnd() * 18;
    if (p <= 0 || p >= 1) continue;
    out.push({ x: Math.cos(a) * r * (0.85 + 0.15 * eOut(p)), y: Math.sin(a) * r * 0.92 * (0.85 + 0.15 * eOut(p)), size: size * Math.sin(Math.PI * p), alpha: Math.sin(Math.PI * p), rot: p * 0.9 });
  }
  return out;
}

/** Colours per badge tier (efsanevi = the draft's gold). */
export const BADGE_LOOK = Object.freeze({
  efsanevi: { glow: "#ffc440", core: "#ffb420", ray: "#ffd36b", ribbon: ["#ffe7a6", "#e0a526"], ribbonInk: "#2a1a05", desc: "#d8cfb4", url: "#ffd98a", back: "#ffd36b" },
  tekil: { glow: "#ff9ae8", core: "#ff7ad9", ray: "#ffc4ef", ribbon: ["#ffd1f0", "#ff9ae0"], ribbonInk: "#2a0a24", desc: "#e3cfe0", url: "#ffc4ef", back: "#ffe6fb" },
  epik: { glow: "#a878ff", core: "#9a5cff", ray: "#c9a4ff", ribbon: ["#e6cfff", "#b98cff"], ribbonInk: "#1c0b33", desc: "#d6cde6", url: "#d5b4ff", back: "#d5b4ff" },
  nadir: { glow: "#5a96ff", core: "#4f86ff", ray: "#9fc2ff", ribbon: ["#cfe4ff", "#7fb0ff"], ribbonInk: "#0b1428", desc: "#c9d4e8", url: "#a9cdff", back: "#a9cdff" },
});
export const badgeLook = (tier) => BADGE_LOOK[tier] || BADGE_LOOK.nadir;

/** "#0042" (four digits, the story's serial look). */
export function storySerial(n) {
  return `#${String(Math.max(0, Math.floor(Number(n) || 0))).padStart(4, "0")}`;
}

// ---- people and privacy ----------------------------------------------------------------------------

const SAFE_IMG = /^(https:\/\/|data:image\/(png|jpe?g|webp|gif|svg\+xml)[;,])/i;

/**
 * The photo a story may show for a person, or null (then the initial is drawn). Only what a
 * stranger can see: nothing for a frozen / unavailable account, nothing when the profile
 * hides its photo from strangers (`profileHidden` "avatar"), https (or an inline image) only.
 */
export function storyPhoto(user) {
  if (!user || typeof user !== "object") return null;
  if (user.unavailable || user.frozen) return null;
  const hidden = Array.isArray(user.profileHidden) ? user.profileHidden : [];
  if (hidden.includes("avatar") || hidden.includes("photo")) return null;
  const url = String(user.avatarUrl || user.avatar_url || "").trim();
  return SAFE_IMG.test(url) ? url : null;
}

/** True when the person has a photo in the app but the story must draw the initial (privacy). */
export function photoHiddenForStory(user) {
  const url = String(user?.avatarUrl || user?.avatar_url || "").trim();
  return Boolean(url) && !storyPhoto(user);
}

/** First letter of a display name, upper-cased in the UI language ("i" -> "İ" in Turkish). */
export function initialOf(name, locale = "en") {
  const ch = Array.from(String(name || "").trim())[0] || "?";
  try {
    return ch.toLocaleUpperCase(locale);
  } catch {
    return ch.toUpperCase();
  }
}

/** Display name used on a card (never the id or e-mail). */
export function storyName(user) {
  const n = String(user?.displayName || user?.display_name || user?.username || "").trim();
  return n.replace(/\s+/g, " ").slice(0, 40);
}

/** descall.com/r/<username> (the sharer's invite link) and how it is printed. */
export function storyInviteUrl(username) {
  const url = profileShareUrl(username);
  if (!url) return { url: "https://descall.com", display: "descall.com" };
  return { url, display: url.replace(/^https:\/\//, "") };
}

/** Istanbul day ("YYYY-MM-DD") the chain started: the view's startedOn, else today - (count - 1). */
export function streakStartDay({ startedOn = null, count = 1, now = Date.now() } = {}) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(startedOn || ""));
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const ist = now + 3 * 3600000;
  const day = Math.floor(ist / 86400000) - Math.max(0, Math.floor(Number(count) || 1) - 1);
  return new Date(day * 86400000).toISOString().slice(0, 10);
}

// ---- layout ----------------------------------------------------------------------------------------

/**
 * Rectangles (x, y, w, h in the 1080 x 1920 frame) of the elements that carry meaning. Every
 * one stays out of the top 250 px and the bottom 340 px (checked by the selftest).
 */
export const LAYOUT = Object.freeze({
  brand: { x: 428, y: 260, w: 224, h: 54 },
  card: { x: 90, y: 380, w: 900, h: 1030 },
  footer: { x: 90, y: 1440, w: 900, h: 140 },
  qr: { x: 112, y: 1455, w: 110, h: 110 },
  streak: {
    ring: { cx: 540, cy: 670, r: 225 },
    flame: { cx: 540, cy: 660, size: 300 },
    avatarA: { cx: 305, cy: 670, r: 100 },
    avatarB: { cx: 775, cy: 670, r: 100 },
    count: { x: 540, y: 1092, size: 230 },
    label: { x: 540, y: 1146, size: 30 },
    names: { x: 540, y: 1226, size: 58 },
    since: { x: 540, y: 1274, size: 32 },
    chips: { y: 1322, h: 58, w: 112, gap: 16 },
  },
  badge: {
    ribbon: { x: 130, y: 420, h: 56 },
    serial: { x: 950, y: 460 },
    art: { cx: 540, cy: 700, size: 430 },
    name: { x: 540, y: 1036, size: 96 },
    desc: { x: 540, y: 1094, size: 34 },
    tiles: { y: 1150, h: 124, w: 260, gap: 20 },
    who: { y: 1340, r: 32 },
  },
});

/** Key rectangles as a flat list (selftest: safe zone). */
export function keyRects(kind) {
  const L = LAYOUT;
  const base = [["brand", L.brand], ["card", L.card], ["footer", L.footer], ["qr", L.qr]];
  if (kind === "badge") {
    const b = L.badge;
    return [...base,
      ["art", { x: b.art.cx - b.art.size / 2, y: b.art.cy - b.art.size / 2, w: b.art.size, h: b.art.size }],
      ["tiles", { x: 130, y: b.tiles.y, w: 820, h: b.tiles.h }],
      ["who", { x: 300, y: b.who.y - b.who.r, w: 480, h: b.who.r * 2 }]];
  }
  const s = L.streak;
  return [...base,
    ["ring", { x: s.ring.cx - s.ring.r - 7, y: s.ring.cy - s.ring.r - 7, w: s.ring.r * 2 + 14, h: s.ring.r * 2 + 14 }],
    ["avatarA", { x: s.avatarA.cx - s.avatarA.r, y: s.avatarA.cy - s.avatarA.r, w: s.avatarA.r * 2, h: s.avatarA.r * 2 }],
    ["avatarB", { x: s.avatarB.cx - s.avatarB.r, y: s.avatarB.cy - s.avatarB.r, w: s.avatarB.r * 2, h: s.avatarB.r * 2 }],
    ["count", { x: 300, y: s.count.y - 170, w: 480, h: 190 }],
    ["chips", { x: 140, y: s.chips.y, w: 800, h: s.chips.h }]];
}

export function inSafeZone(r) {
  return r.y >= STORY.SAFE_TOP && r.y + r.h <= STORY.H - STORY.SAFE_BOTTOM && r.x >= 0 && r.x + r.w <= STORY.W;
}

/** Chip x positions (six chips centred under the card). */
export function chipXs(n = CHIP_COUNT) {
  const { w, gap } = LAYOUT.streak.chips;
  const x0 = 540 - (n * w + (n - 1) * gap) / 2;
  return Array.from({ length: n }, (_, i) => x0 + i * (w + gap));
}

/** Tile x positions: three tiles (serial, holders, date) or two when the holder count is unknown. */
export function tileXs(n) {
  const { w, gap } = LAYOUT.badge.tiles;
  const total = n * w + (n - 1) * gap;
  const x0 = 540 - total / 2;
  return Array.from({ length: n }, (_, i) => x0 + i * (w + gap));
}

/**
 * Largest font size (<= size, >= min) at which `text` fits `maxWidth`; `measure(text, size)`
 * returns the width. Returns { size, text } (text ellipsised when even `min` is too wide).
 */
export function fitText(text, { size, min, maxWidth, measure }) {
  let s = size;
  const str = String(text || "");
  while (s > min && measure(str, s) > maxWidth) s -= 2;
  if (measure(str, s) <= maxWidth) return { size: s, text: str };
  const chars = Array.from(str);
  while (chars.length > 1 && measure(`${chars.join("")}…`, s) > maxWidth) chars.pop();
  return { size: s, text: `${chars.join("").trimEnd()}…` };
}

// ---- files and encoder path ------------------------------------------------------------------------

/** "descall-streak-30.mp4", "descall-badge-ilk100.png". */
export function storyFileName(scene, ext) {
  const safe = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "story";
  const tag = scene?.kind === "badge" ? `badge-${safe(scene.badgeId)}` : `streak-${Math.max(0, Math.floor(Number(scene?.days) || 0))}`;
  return `descall-${tag}.${ext}`;
}

/**
 * Which way the video gets made on this device:
 *  "webcodecs"      VideoEncoder H.264 at 8 Mbps, 1 keyframe a second, muxed to MP4 (mediabunny);
 *  "recorder-mp4"   MediaRecorder on canvas.captureStream() writing MP4 (real time, 5 s);
 *  "recorder-webm"  the same writing WebM;
 *  "image"          no video at all on this device: only the PNG (the window says so).
 */
export function pickVideoPath({ webcodecsAvc = false, mediaRecorder = false, captureStream = false, recorderMp4 = false, recorderWebm = false } = {}) {
  if (webcodecsAvc) return "webcodecs";
  if (mediaRecorder && captureStream && recorderMp4) return "recorder-mp4";
  if (mediaRecorder && captureStream && recorderWebm) return "recorder-webm";
  return "image";
}

export const RECORDER_MP4_TYPES = Object.freeze(["video/mp4;codecs=avc1.640028", "video/mp4;codecs=avc1", "video/mp4"]);
export const RECORDER_WEBM_TYPES = Object.freeze(["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"]);

/** Seen milestone prompts (one toast per pair + milestone per device). */
export const PROMPTED_KEY = "descall:story-prompted";
const PROMPTED_MAX = 80;
export const promptKey = (peerId, milestone) => `${String(peerId || "")}:${Math.floor(Number(milestone) || 0)}`;

export function readPrompted(storage) {
  try {
    const raw = JSON.parse(storage?.getItem(PROMPTED_KEY) || "[]");
    return Array.isArray(raw) ? raw.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Marks a pair + milestone as prompted; returns false when it already was. */
export function markPrompted(storage, key) {
  const list = readPrompted(storage);
  if (list.includes(key)) return false;
  try {
    storage?.setItem(PROMPTED_KEY, JSON.stringify([...list, key].slice(-PROMPTED_MAX)));
  } catch {
    /* quota / private mode */
  }
  return true;
}

// ---- QR and scenes ---------------------------------------------------------------------------------

/**
 * QR modules of `url` (byte mode, error correction M, smallest version that fits): rows of
 * booleans, dark = true. qrcode-generator (MIT); decoded back with jsQR in the selftest.
 */
export function qrMatrix(url) {
  const qr = qrcode(0, "M");
  qr.addData(String(url || ""), "Byte");
  qr.make();
  const n = qr.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)));
}

function person(user, locale) {
  const name = storyName(user);
  return { name, initial: initialOf(name, locale), photo: storyPhoto(user) };
}

/**
 * Everything the streak story shows, with the copy already in the reader's language
 * (`text`: label "GÜNLÜK SERİ", names "Ayşe ve Mert", since "15 Kasım'dan beri ...", cta).
 * Only names, photos the strangers' rule allows, the day count and the invite link: never
 * ids, e-mails or message text.
 */
export function streakScene({ days, milestone = null, me, peer, text, username, locale = "en" }) {
  const n = Math.max(1, Math.floor(Number(days) || 1));
  return {
    kind: "streak",
    days: n,
    milestone: milestone ? Math.floor(Number(milestone)) : null,
    chips: streakChips(n, milestone),
    a: person(me, locale),
    b: person(peer, locale),
    peerPhotoHidden: photoHiddenForStory(peer),
    label: String(text?.label || ""),
    names: String(text?.names || ""),
    since: String(text?.since || ""),
    invite: { ...storyInviteUrl(username), cta: String(text?.cta || "") },
  };
}

/**
 * The friend anniversary story (draft A "Hikâyende paylaş"): the streak card with the gold
 * handshake in the ring, the count = days of friendship, no milestone chips.
 */
export function anniversaryScene({ days, me, peer, text, username, locale = "en" }) {
  return { ...streakScene({ days, milestone: null, me, peer, text, username, locale }), variant: "anniversary", chips: [] };
}

/** The badge story: tier ribbon, serial, name, description, tiles, who earned it, the invite. */
export function badgeScene({ badgeId, tier, ribbon, serial, name, desc, tiles = [], whoText = "", me, text, username, locale = "en" }) {
  return {
    kind: "badge",
    badgeId: String(badgeId || ""),
    tier: BADGE_LOOK[tier] ? tier : "nadir",
    ribbon: String(ribbon || ""),
    serial: String(serial || ""),
    name: String(name || ""),
    desc: String(desc || ""),
    tiles: tiles.filter((x) => x && x.value != null && String(x.value) !== "").slice(0, 3).map((x) => ({ label: String(x.label || ""), value: String(x.value), mono: Boolean(x.mono) })),
    who: { text: String(whoText || ""), ...person(me, locale) },
    invite: { ...storyInviteUrl(username), cta: String(text?.cta || "") },
  };
}

/** Every text a scene draws (selftest: nothing private, nothing missing). */
export function sceneTexts(scene) {
  if (!scene) return [];
  const base = [scene.invite?.cta, scene.invite?.display];
  if (scene.kind === "badge") return [scene.ribbon, scene.serial, scene.name, scene.desc, ...scene.tiles.flatMap((x) => [x.label, x.value]), scene.who?.text, ...base].filter(Boolean);
  return [scene.label, scene.names, scene.since, scene.a?.initial, scene.b?.initial, ...scene.chips.map((c) => String(c.m)), ...base].filter(Boolean);
}
