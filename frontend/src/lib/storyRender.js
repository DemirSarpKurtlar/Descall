/**
 * Canvas 2D drawing of the two stories of draft A "Gece camı" (docs/design/story-share/drafts.html,
 * aStreak / aBadge / aFooter): night navy + aurora, a frosted glass card, the brand on top, the
 * invite card with a real QR at the bottom. Every number here is the draft's (1080 x 1920 frame).
 * `createStoryRenderer(scene, canvas, assets).draw(t)` paints the frame at t seconds on a canvas
 * of any size (the preview is smaller, the export is 1080 x 1920); the motion itself comes from
 * the pure timelines in lib/storyShare.js, so the same t always gives the same picture.
 */
import { TIERS as STREAK_TIERS } from "./dmStreakModel.js";
import {
  LAYOUT, STARS, STORY, badgeFrame, badgeLook, badgeSparkles, chipAt, chipXs, clamp, fitText, sparksAt, streakFrame, tileXs,
} from "./storyShare.js";
import { ART_BY_ID, framePath, tierPalette } from "../components/badges/specialBadgeArt.jsx";
import { STORY_FONT_STACK } from "./storyFonts.js";
import { DESCALL_MARK_PATH } from "./badgeCelebration.js";

const W = STORY.W;
const H = STORY.H;
const MONO = '"JetBrains Mono", ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';

// The exact Descall mark (same path as public/brand/descall-mark.svg).
export const MARK_PATH = DESCALL_MARK_PATH;
const OUTER = "M32 5C36.5 15.5 48.5 21.5 48.5 37.5C48.5 49.8 40.8 58.5 32 58.5C23.2 58.5 15.5 49.8 15.5 37.5C15.5 29.5 19.5 24.5 23.8 19.6C24.8 25.4 27 28.6 30 29.8C28.8 21.6 29.6 12.8 32 5Z";
const CORE = "M32 27.5C35.2 33.6 41.2 37.6 41.2 45C41.2 51 37.2 54.6 32 54.6C26.8 54.6 22.8 51 22.8 45C22.8 40 26.6 37 28.9 33.2C30 36.2 31 37.2 32.2 37.4C31.4 34.2 31.4 30.8 32 27.5Z";
const TL = "M19.5 41.5C13 38 11.2 31.6 13.4 25.2C15.4 30.6 18.4 32.8 21 33.8Z";
const TR = "M44.5 41.5C51 38 52.8 31.6 50.6 25.2C48.6 30.6 45.6 32.8 43 33.8Z";

// Phosphor Handshake (fill, 256 box): the friend anniversary story (lib/friendAnniversary.js).
const HANDSHAKE = "M254.3,107.91,228.78,56.85a16,16,0,0,0-21.47-7.15L182.44,62.13,130.05,48.27a8.14,8.14,0,0,0-4.1,0L73.56,62.13,48.69,49.7a16,16,0,0,0-21.47,7.15L1.7,107.9a16,16,0,0,0,7.15,21.47l27,13.51,55.49,39.63a8.06,8.06,0,0,0,2.71,1.25l64,16a8,8,0,0,0,7.6-2.1l40-40,15.08-15.08,26.42-13.21a16,16,0,0,0,7.15-21.46Zm-54.89,33.37L165,113.72a8,8,0,0,0-10.68.61C136.51,132.27,116.66,130,104,122L147.24,80h31.81l27.21,54.41Zm-41.87,41.86L99.42,168.61l-49.2-35.14,28-56L128,64.28l9.8,2.59-45,43.68-.08.09a16,16,0,0,0,2.72,24.81c20.56,13.13,45.37,11,64.91-5L188,152.66Zm-25.72,34.8a8,8,0,0,1-7.75,6.06,8.13,8.13,0,0,1-1.95-.24L80.41,213.33a7.89,7.89,0,0,1-2.71-1.25L51.35,193.26a8,8,0,0,1,9.3-13l25.11,17.94L126,208.24A8,8,0,0,1,131.82,217.94Z";
const ANNIV_GOLD = ["#FFD57A", "#F29A2E"];

const pathCache = new Map();
const P2 = (d) => {
  let p = pathCache.get(d);
  if (!p) {
    p = new Path2D(d);
    pathCache.set(d, p);
  }
  return p;
};

/** A canvas for cached layers (OffscreenCanvas where it exists). */
export function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

function hexA(hex, a) {
  const h = String(hex).replace("#", "");
  const v = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(v.slice(0, 6), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${clamp(a)})`;
}

function rrect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

const hasLs = (ctx) => typeof ctx.letterSpacing === "string";

/** Text with the draft's letter spacing; centred / end text is placed on its spaced width. */
function text(ctx, str, x, y, { size, weight = 800, color = "#fff", align = "left", ls = 0, alpha = 1, family = STORY_FONT_STACK } = {}) {
  const s = String(str ?? "");
  if (!s || alpha <= 0) return 0;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.font = `${weight} ${size}px ${family}`;
  ctx.fillStyle = color;
  ctx.textBaseline = "alphabetic";
  let width;
  if (ls && hasLs(ctx)) {
    ctx.letterSpacing = `${ls}px`;
    width = ctx.measureText(s).width - ls;
    const x0 = align === "center" ? x - width / 2 : align === "right" ? x - width : x;
    ctx.textAlign = "left";
    ctx.fillText(s, x0, y);
  } else if (ls) {
    const chars = Array.from(s);
    const ws = chars.map((c) => ctx.measureText(c).width);
    width = ws.reduce((a, b) => a + b, 0) + ls * (chars.length - 1);
    let cx = align === "center" ? x - width / 2 : align === "right" ? x - width : x;
    ctx.textAlign = "left";
    chars.forEach((c, i) => {
      ctx.fillText(c, cx, y);
      cx += ws[i] + ls;
    });
  } else {
    ctx.textAlign = align;
    ctx.fillText(s, x, y);
    width = ctx.measureText(s).width;
  }
  ctx.restore();
  return width;
}

function measure(ctx, weight, family = STORY_FONT_STACK, ls = 0) {
  return (str, size) => {
    ctx.save();
    ctx.font = `${weight} ${size}px ${family}`;
    if (hasLs(ctx)) ctx.letterSpacing = "0px";
    const w = ctx.measureText(String(str)).width + ls * Math.max(0, Array.from(String(str)).length - 1);
    ctx.restore();
    return w;
  };
}

/** Descall mark tile (draft markTile): #393C4D square, the mark in #587AF5. */
function markTile(ctx, x, y, size) {
  const s = size / 1024;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  rrect(ctx, 0, 0, 1024, 1024, 230);
  ctx.fillStyle = "#393C4D";
  ctx.fill();
  ctx.translate(87.07, 87.07);
  ctx.scale(8.5, 8.5);
  ctx.fillStyle = "#587AF5";
  ctx.fill(P2(MARK_PATH));
  ctx.restore();
}

/** The mark alone, centred at cx, cy (draft markGlyph). */
function markGlyph(ctx, cx, cy, size, fill) {
  const s = size / 60;
  ctx.save();
  ctx.translate(cx - 50 * s, cy - 50 * s);
  ctx.scale(s, s);
  ctx.fillStyle = fill;
  ctx.fill(P2(MARK_PATH));
  ctx.restore();
}

function glass(ctx, x, y, w, h, r) {
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, "rgba(255,255,255,.11)");
  g.addColorStop(1, "rgba(255,255,255,.045)");
  rrect(ctx, x, y, w, h, r);
  ctx.fillStyle = g;
  ctx.fill();
  const e = ctx.createLinearGradient(0, y, 0, y + h);
  e.addColorStop(0, "rgba(255,255,255,.34)");
  e.addColorStop(0.35, "rgba(255,255,255,.1)");
  e.addColorStop(1, "rgba(255,255,255,.06)");
  rrect(ctx, x + 1, y + 1, w - 2, h - 2, r - 1);
  ctx.strokeStyle = e;
  ctx.lineWidth = 2;
  ctx.stroke();
}

function radial(ctx, cx, cy, r, color, alpha) {
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  g.addColorStop(0, hexA(color, alpha));
  g.addColorStop(1, hexA(color, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
}

/** Soft blurred disc (the draft's feGaussianBlur circles), as a smooth radial falloff. */
function softDisc(ctx, cx, cy, r, blur, color, alpha) {
  const R = r + blur * 2.2;
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
  const inner = clamp((r - blur * 1.2) / R);
  g.addColorStop(0, hexA(color, alpha));
  g.addColorStop(inner, hexA(color, alpha * 0.92));
  g.addColorStop(clamp(r / R), hexA(color, alpha * 0.5));
  g.addColorStop(1, hexA(color, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fill();
}

function background(ctx) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "#0d1124");
  g.addColorStop(0.55, "#111733");
  g.addColorStop(1, "#080a18");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  for (const [x, y, r, o] of STARS) {
    ctx.fillStyle = `rgba(255,255,255,${o.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(Math.round(x), Math.round(y), r, 0, Math.PI * 2);
    ctx.fill();
  }
  radial(ctx, 170, 250, 560, "#587AF6", 0.55);
  radial(ctx, 960, 1560, 600, "#7a5cff", 0.42);
}

function brand(ctx) {
  markTile(ctx, 428, 260, 54);
  text(ctx, "Descall", 496, 298, { size: 40, weight: 800 });
}

const tierOf = (i) => STREAK_TIERS[Math.max(0, Math.min(STREAK_TIERS.length - 1, i))];
const tierStops = (T) => (T.multi ? T.c : [T.c[0], T.c[1]]);

/** The DM streak flame in a 64 box, centred at cx, cy (components/streaks/StreakIcons.jsx shapes). */
export function drawFlame(ctx, cx, cy, size, tierIdx, alpha = 1) {
  const T = tierOf(tierIdx);
  const stops = tierStops(T);
  const sc = (tierIdx === 0 ? 0.82 : 1) * (size / 64);
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(cx, cy);
  ctx.scale(sc, sc);
  ctx.translate(-32, -32);
  const g = ctx.createLinearGradient(12.8, 0, 38.4, 64);
  // Top stop = the deep colour, bottom = the light one (draft: stop0 c[1], stop1 c[0]).
  const rev = [...stops].reverse();
  rev.forEach((c, i) => g.addColorStop(i / (rev.length - 1), c));
  const paths = T.tongues ? [TL, TR, OUTER] : T.lick ? [TR, OUTER] : [OUTER];
  for (const d of paths) {
    ctx.globalAlpha = alpha * (d === OUTER ? 1 : 0.9);
    ctx.fillStyle = g;
    ctx.fill(P2(d));
  }
  ctx.globalAlpha = alpha * 0.92;
  ctx.fillStyle = T.core;
  ctx.fill(P2(CORE));
  ctx.restore();
}

/** The gold handshake of the anniversary story in a 64 box, centred at cx, cy. */
export function drawHandshake(ctx, cx, cy, size, alpha = 1) {
  const sc = size / 256;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(cx, cy);
  ctx.scale(sc, sc);
  ctx.translate(-128, -128);
  const g = ctx.createLinearGradient(40, 40, 216, 216);
  g.addColorStop(0, "#FFE7A8");
  g.addColorStop(1, "#F2A93B");
  ctx.fillStyle = g;
  ctx.fill(P2(HANDSHAKE));
  ctx.restore();
}

/** Four-point sparkle. */
function sparkle(ctx, x, y, size, color, alpha, rot = 0) {
  if (alpha <= 0 || size <= 0) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.fillStyle = color;
  ctx.beginPath();
  const s = size, k = size * 0.22;
  ctx.moveTo(0, -s);
  ctx.quadraticCurveTo(k, -k, s, 0);
  ctx.quadraticCurveTo(k, k, 0, s);
  ctx.quadraticCurveTo(-k, k, -s, 0);
  ctx.quadraticCurveTo(-k, -k, 0, -s);
  ctx.fill();
  ctx.restore();
}

function avatar(ctx, cx, cy, r, person) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  if (person?.image) {
    ctx.clip();
    const img = person.image;
    const iw = img.naturalWidth || img.videoWidth || img.width || 1;
    const ih = img.naturalHeight || img.videoHeight || img.height || 1;
    const s = Math.max((2 * r) / iw, (2 * r) / ih);
    ctx.drawImage(img, cx - (iw * s) / 2, cy - (ih * s) / 2, iw * s, ih * s);
    ctx.restore();
    return;
  }
  const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  g.addColorStop(0, "#7b8cff");
  g.addColorStop(1, "#4b55c9");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.restore();
  text(ctx, person?.initial || "?", cx, cy + r * 0.36, { size: r, weight: 800, align: "center" });
}

/** QR in a white rounded box (draft qr(): 2 quiet modules, crisp module squares). */
function qrBox(ctx, matrix, x, y, size, k) {
  ctx.save();
  rrect(ctx, x, y, size, size, 16);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  if (Array.isArray(matrix) && matrix.length) {
    // Draft qr(): two quiet modules inside the white box. Module edges are snapped to device
    // pixels (crisp, no grey seams) so the code stays sharp and scannable at every size.
    const n = matrix.length + 4;
    const m = size / n;
    const edge = (v) => Math.round(v * k) / k;
    ctx.fillStyle = "#0d1124";
    for (let r = 0; r < matrix.length; r += 1) {
      const row = matrix[r];
      const y0 = edge(y + (r + 2) * m);
      const y1 = edge(y + (r + 3) * m);
      for (let c = 0; c < row.length; c += 1) {
        if (!row[c]) continue;
        const x0 = edge(x + (c + 2) * m);
        const x1 = edge(x + (c + 3) * m);
        ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      }
    }
  }
  ctx.restore();
}

function footer(ctx, scene, qr, y, alpha, urlColor, k) {
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(0, y);
  glass(ctx, 90, 1440, 900, 140, 40);
  qrBox(ctx, qr, 112, 1455, 110, k);
  const cta = fitText(scene.invite.cta, { size: 34, min: 24, maxWidth: 616, measure: measure(ctx, 800) });
  text(ctx, cta.text, 250, 1500, { size: cta.size, weight: 800 });
  const url = fitText(scene.invite.display, { size: 30, min: 22, maxWidth: 616, measure: measure(ctx, 600) });
  text(ctx, url.text, 250, 1546, { size: url.size, weight: 600, color: urlColor });
  markTile(ctx, 886, 1475, 70);
  ctx.restore();
}

// ---- streak --------------------------------------------------------------------------------------

function drawStreak(ctx, scene, t, assets, k) {
  const f = streakFrame(t, scene.days);
  const T = tierOf(f.tier);
  const anniv = scene.variant === "anniversary";
  const [c0, c1] = anniv ? ANNIV_GOLD : [T.c[0], T.c[T.c.length - 1]];
  const L = LAYOUT.streak;
  radial(ctx, 540, 700, 520, c1, f.glow);
  ctx.drawImage(assets.card, 0, 0, W, H);
  // Ring, glow and flame.
  softDisc(ctx, L.ring.cx, L.ring.cy, 180, 38, c1, 0.35 * f.ring + 0.1);
  ctx.save();
  ctx.lineWidth = 14;
  ctx.strokeStyle = "rgba(255,255,255,.08)";
  ctx.beginPath();
  ctx.arc(L.ring.cx, L.ring.cy, L.ring.r, 0, Math.PI * 2);
  ctx.stroke();
  if (f.ring > 0.001) {
    // Draft: the gradient box turns with the ring (rotate -90), light stop bottom left, deep top right.
    const rg = ctx.createLinearGradient(L.ring.cx - L.ring.r, L.ring.cy + L.ring.r, L.ring.cx + L.ring.r, L.ring.cy - L.ring.r);
    rg.addColorStop(0, c0);
    rg.addColorStop(1, c1);
    ctx.strokeStyle = rg;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(L.ring.cx, L.ring.cy, L.ring.r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f.ring);
    ctx.stroke();
  } else {
    // The ember's spot on an empty ring (draft key frame 0 s).
    ctx.fillStyle = hexA(c1, 0.8);
    ctx.beginPath();
    ctx.arc(L.ring.cx, L.ring.cy - L.ring.r, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  if (anniv) drawHandshake(ctx, L.flame.cx, L.flame.cy, L.flame.size * 1.15 * f.flameScale);
  else drawFlame(ctx, L.flame.cx, L.flame.cy, L.flame.size * f.flameScale, f.tier);
  for (const step of anniv ? [] : f.steps) {
    const ST = tierOf(step.tier);
    for (const p of sparksAt(t, step)) sparkle(ctx, L.flame.cx + p.x, L.flame.cy - 40 + p.y, p.size, ST.core, p.alpha);
  }
  // Avatars slide in from the sides and settle on a spring.
  const off = (1 - f.avatarX) * 160;
  const av = (spot, person, dir) => {
    ctx.save();
    ctx.globalAlpha *= f.avatarA;
    ctx.translate(off * dir, 0);
    ctx.fillStyle = "#0f1330";
    ctx.beginPath();
    ctx.arc(spot.cx, spot.cy, spot.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,.28)";
    ctx.lineWidth = 3;
    ctx.stroke();
    avatar(ctx, spot.cx, spot.cy, 90, person);
    ctx.restore();
  };
  av(L.avatarA, assets.people.a, -1);
  av(L.avatarB, assets.people.b, 1);
  // Count, label, names.
  text(ctx, String(f.count), L.count.x, L.count.y, { size: L.count.size, weight: 800, align: "center", ls: -6 });
  text(ctx, scene.label, L.label.x, L.label.y, { size: L.label.size, weight: 700, align: "center", ls: 8, alpha: 0.62 });
  const dy = (1 - f.textK) * 24;
  const names = fitText(scene.names, { size: L.names.size, min: 36, maxWidth: 820, measure: measure(ctx, 800) });
  text(ctx, names.text, L.names.x, L.names.y + dy, { size: names.size, weight: 800, align: "center", alpha: f.textK });
  const since = fitText(scene.since, { size: L.since.size, min: 22, maxWidth: 820, measure: measure(ctx, 600) });
  text(ctx, since.text, L.since.x, L.since.y + dy, { size: since.size, weight: 600, align: "center", color: "#b3bbdc", alpha: f.textK });
  // Milestone chips: lit as the count reaches them, with a small pop.
  const xs = chipXs(scene.chips.length);
  scene.chips.forEach((chip0, i) => {
    const chip = chipAt(chip0, t, scene.days);
    const x = xs[i];
    const { y, h, w } = L.chips;
    const Tm = tierOf(chip.tier);
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    ctx.scale(chip.pop, chip.pop);
    ctx.translate(-(x + w / 2), -(y + h / 2));
    rrect(ctx, x, y, w, h, 29);
    ctx.fillStyle = chip.lit ? hexA(Tm.c[Tm.c.length - 1], chip.current ? 0.95 : 0.45) : "rgba(255,255,255,.05)";
    ctx.fill();
    ctx.strokeStyle = chip.lit ? hexA(Tm.c[0], 0.9) : "rgba(255,255,255,.18)";
    ctx.lineWidth = 2;
    ctx.stroke();
    drawFlame(ctx, x + 30, y + 29, 30, chip.lit ? chip.tier : 0, chip.lit ? 1 : 0.35);
    text(ctx, String(chip.m), x + 72, y + 40, { size: 26, weight: 800, align: "center", alpha: chip.lit ? 1 : 0.45 });
    ctx.restore();
  });
  footer(ctx, scene, assets.qr, f.footerY, f.footerA, "#9fb4ff", k);
}

// ---- badge ---------------------------------------------------------------------------------------

// A straight horizontal / vertical stroke has a zero-height (or zero-width) box, and SVG then
// draws no gradient paint on it (objectBoundingBox): in the app the underline of "100" shows
// only its dark shadow copy. The story draws the badge exactly as the app does.
const DEGENERATE = /^M\s*-?[\d.]+[\s,]+-?[\d.]+\s*[hHvV]\s*-?[\d.]+$/;

function glyphPaint(ctx, g, paint) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const p of g) {
    if (p.d && typeof paint !== "string" && DEGENERATE.test(p.d.trim())) continue;
    if (p.d) {
      ctx.strokeStyle = paint;
      ctx.lineWidth = p.w || 1.75;
      ctx.stroke(P2(p.d));
    } else if (p.circle) {
      ctx.strokeStyle = paint;
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.arc(p.circle[0], p.circle[1], p.circle[2], 0, Math.PI * 2);
      ctx.stroke();
    } else if (p.dot) {
      ctx.fillStyle = paint;
      ctx.beginPath();
      ctx.arc(p.dot[0], p.dot[1], p.dot[2], 0, Math.PI * 2);
      ctx.fill();
    } else if (p.text) {
      ctx.save();
      ctx.fillStyle = paint;
      ctx.font = `800 ${p.size}px ${STORY_FONT_STACK}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      if (hasLs(ctx)) ctx.letterSpacing = `${Number(p.ls ?? -0.4)}px`;
      ctx.fillText(p.text, 12, p.y ?? 13 + p.size * 0.36);
      ctx.restore();
    }
  }
}

/** The special badge (components/badges/specialBadgeArt.jsx SpecialBadgeIcon) in a 64 box, or its back. */
export function drawBadge(ctx, id, { back = false } = {}) {
  const b = ART_BY_ID[id] || { tier: "nadir", g: [] };
  const t = tierPalette(id);
  const frame = P2(framePath(b.tier));
  const core = ctx.createRadialGradient(32, 17.9, 0, 32, 17.9, 49.9);
  core.addColorStop(0, t.core[0]);
  core.addColorStop(1, t.core[1]);
  const rim = ctx.createLinearGradient(0, 0, 22.4, 64);
  t.rim.forEach((c, i) => rim.addColorStop(i / (t.rim.length - 1), c));
  ctx.fillStyle = core;
  ctx.fill(frame);
  if (back) {
    ctx.lineWidth = 2.4;
    ctx.lineJoin = "round";
    ctx.strokeStyle = rim;
    ctx.stroke(frame);
    ctx.save();
    ctx.globalAlpha *= 0.85;
    markGlyph(ctx, 32, 30, 26, t.glyph[1]);
    ctx.restore();
    return;
  }
  ctx.save();
  ctx.clip(frame);
  ctx.save();
  ctx.translate(32, 64);
  ctx.scale(1, 14 / 30);
  ctx.globalAlpha *= 0.55;
  ctx.fillStyle = t.glow;
  ctx.beginPath();
  ctx.arc(0, 0, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  const sheen = ctx.createLinearGradient(0, 0, 0, 64);
  sheen.addColorStop(0, "rgba(255,255,255,.26)");
  sheen.addColorStop(0.46, "rgba(255,255,255,.05)");
  sheen.addColorStop(0.47, "rgba(255,255,255,0)");
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, 64, 64);
  ctx.restore();
  ctx.lineWidth = 2.4;
  ctx.lineJoin = "round";
  ctx.strokeStyle = rim;
  ctx.stroke(frame);
  ctx.save();
  ctx.translate(32, 32);
  ctx.scale(0.9, 0.9);
  ctx.translate(-32, -32);
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(0,0,0,.35)";
  ctx.stroke(frame);
  ctx.restore();
  const gs = b.tier === "efsanevi" ? 1.38 : b.tier === "tekil" ? 1.32 : 1.45;
  const gx = 32 - 12 * gs;
  const gy = (b.tier === "efsanevi" ? 30.5 : 32) - 12 * gs;
  ctx.save();
  ctx.translate(gx, gy);
  ctx.scale(gs, gs);
  ctx.save();
  ctx.translate(0, 0.55);
  ctx.globalAlpha *= 0.45;
  glyphPaint(ctx, b.g, "#000");
  ctx.restore();
  const gp = ctx.createLinearGradient(0, 0, 0, 24);
  gp.addColorStop(0, t.glyph[0]);
  gp.addColorStop(1, t.glyph[1]);
  glyphPaint(ctx, b.g, gp);
  ctx.restore();
}

function rays(ctx, cx, cy, n, r, rotDeg, color, alpha) {
  if (alpha <= 0) return;
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 620);
  g.addColorStop(0, hexA(color, alpha));
  g.addColorStop(0.2, hexA(color, alpha));
  g.addColorStop(1, hexA(color, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  const step = 360 / n;
  for (let i = 0; i < n; i += 1) {
    const a0 = ((i * step + rotDeg) * Math.PI) / 180;
    const a1 = ((i * step + step * 0.5 + rotDeg) * Math.PI) / 180;
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + r * Math.sin(a0), cy - r * Math.cos(a0));
    ctx.lineTo(cx + r * Math.sin(a1), cy - r * Math.cos(a1));
    ctx.closePath();
  }
  ctx.fill();
}

function drawBadgeScene(ctx, scene, t, assets, k) {
  const f = badgeFrame(t);
  const look = badgeLook(scene.tier);
  const L = LAYOUT.badge;
  radial(ctx, 540, 700, 520, look.glow, 0.42 * (0.45 + 0.55 * f.glowA));
  ctx.drawImage(assets.card, 0, 0, W, H);
  rays(ctx, 540, 690, 24, 760, f.rays, look.ray, 0.13 * f.raysA);
  softDisc(ctx, L.art.cx, L.art.cy, 200, 44, look.core, 0.35 * (0.4 + 0.6 * f.glowA));
  // Tier ribbon and serial.
  ctx.save();
  ctx.globalAlpha *= f.ribbonK;
  ctx.font = `800 24px ${STORY_FONT_STACK}`;
  const ribbonW = Math.max(200, measure(ctx, 800, STORY_FONT_STACK, 4)(scene.ribbon, 24) + 44);
  const rg = ctx.createLinearGradient(0, L.ribbon.y, 0, L.ribbon.y + L.ribbon.h);
  rg.addColorStop(0, look.ribbon[0]);
  rg.addColorStop(1, look.ribbon[1]);
  rrect(ctx, L.ribbon.x, L.ribbon.y, ribbonW, L.ribbon.h, 18);
  ctx.fillStyle = rg;
  ctx.fill();
  text(ctx, scene.ribbon, L.ribbon.x + ribbonW / 2, 457, { size: 24, weight: 800, align: "center", ls: 4, color: look.ribbonInk });
  text(ctx, scene.serial, L.serial.x, L.serial.y, { size: 36, weight: 700, align: "right", alpha: 0.88, family: MONO });
  ctx.restore();
  // The badge turns from its back to its front.
  const size = L.art.size * f.scale;
  ctx.save();
  ctx.translate(L.art.cx, L.art.cy);
  ctx.scale(f.scaleX, 1);
  ctx.translate(-size / 2, -size / 2);
  ctx.scale(size / 64, size / 64);
  drawBadge(ctx, scene.badgeId, { back: !f.front });
  // Turn shading: darker edge-on, a light band sweeping across while it turns.
  const b = ART_BY_ID[scene.badgeId] || { tier: "nadir" };
  if (f.shade > 0.002 || Math.abs(f.sheen) > 0.02) {
    ctx.save();
    ctx.clip(P2(framePath(b.tier)));
    if (f.shade > 0.002) {
      ctx.fillStyle = `rgba(0,0,0,${f.shade.toFixed(3)})`;
      ctx.fillRect(0, 0, 64, 64);
    }
    const band = 32 + f.sheen * 40;
    const sg = ctx.createLinearGradient(band - 14, 0, band + 14, 0);
    const a = 0.32 * Math.abs(f.sheen);
    sg.addColorStop(0, "rgba(255,255,255,0)");
    sg.addColorStop(0.5, `rgba(255,255,255,${a.toFixed(3)})`);
    sg.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = sg;
    ctx.fillRect(0, 0, 64, 64);
    ctx.restore();
  }
  ctx.restore();
  for (const p of badgeSparkles(t)) sparkle(ctx, L.art.cx + p.x, L.art.cy + p.y, p.size, "#ffffff", p.alpha * 0.95, p.rot);
  // Name and description.
  const dy = (1 - f.textK) * 24;
  const nm = fitText(scene.name, { size: L.name.size, min: 56, maxWidth: 820, measure: measure(ctx, 800, STORY_FONT_STACK, -1) });
  text(ctx, nm.text, L.name.x, L.name.y + dy, { size: nm.size, weight: 800, align: "center", ls: -1, alpha: f.textK });
  const dm = measure(ctx, 600);
  const lines = descLines(scene.desc, dm);
  lines.forEach((ln, i) => text(ctx, ln.text, L.desc.x, (lines.length === 1 ? L.desc.y : 1082 + i * 36) + dy, { size: ln.size, weight: 600, align: "center", color: look.desc, alpha: f.textK }));
  // Tiles (serial, holders, date).
  const sy = (1 - f.statK) * 24;
  const xs = tileXs(scene.tiles.length);
  scene.tiles.forEach((tile, i) => {
    const x = xs[i];
    ctx.save();
    ctx.globalAlpha *= f.statK;
    ctx.translate(0, sy);
    rrect(ctx, x, L.tiles.y, L.tiles.w, L.tiles.h, 28);
    ctx.fillStyle = "rgba(255,255,255,.06)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,.12)";
    ctx.lineWidth = 2;
    ctx.stroke();
    const lab = fitText(tile.label, { size: 21, min: 15, maxWidth: L.tiles.w - 28, measure: measure(ctx, 700, STORY_FONT_STACK, 3) });
    text(ctx, lab.text, x + L.tiles.w / 2, 1196, { size: lab.size, weight: 700, align: "center", ls: 3, alpha: 0.55 });
    const fam = tile.mono ? MONO : STORY_FONT_STACK;
    const val = fitText(tile.value, { size: 40, min: 24, maxWidth: L.tiles.w - 28, measure: measure(ctx, 800, fam) });
    text(ctx, val.text, x + L.tiles.w / 2, 1246, { size: val.size, weight: 800, align: "center", family: fam });
    ctx.restore();
  });
  // Who earned it.
  if (scene.who?.text) {
    const wy = (1 - f.whoK) * 24;
    const tm = fitText(scene.who.text, { size: 32, min: 22, maxWidth: 700, measure: measure(ctx, 700) });
    const tw = measure(ctx, 700)(tm.text, tm.size);
    const x0 = 540 - (64 + 16 + tw) / 2;
    ctx.save();
    ctx.globalAlpha *= f.whoK;
    ctx.translate(0, wy);
    avatar(ctx, x0 + 32, L.who.y, L.who.r, assets.people.who);
    text(ctx, tm.text, x0 + 80, L.who.y + 12, { size: tm.size, weight: 700 });
    ctx.restore();
  }
  footer(ctx, scene, assets.qr, f.footerY, f.footerA, look.url, k);
}

/** Description: one line at 34 (down to 28), else two lines at 28 (the second ellipsised). */
export function descLines(desc, m) {
  const s = String(desc || "").trim();
  if (!s) return [];
  for (let size = 34; size >= 28; size -= 2) if (m(s, size) <= 820) return [{ text: s, size }];
  const words = s.split(/\s+/);
  let first = "";
  let i = 0;
  while (i < words.length && m(`${first} ${words[i]}`.trim(), 28) <= 820) {
    first = `${first} ${words[i]}`.trim();
    i += 1;
  }
  if (!first) return [fitText(s, { size: 28, min: 28, maxWidth: 820, measure: m })];
  const rest = words.slice(i).join(" ");
  return [{ text: first, size: 28 }, fitText(rest, { size: 28, min: 28, maxWidth: 820, measure: m })];
}

/**
 * Renderer for one scene on one canvas. `assets`: { qr: boolean[][], people: { a, b, who } with
 * { initial, image } }. The static layers (sky, card, brand) are drawn once per canvas size.
 */
export function createStoryRenderer(scene, canvas, assets = {}) {
  const ctx = canvas.getContext("2d", { alpha: false });
  const k = canvas.width / W;
  const bg = makeCanvas(canvas.width, canvas.height);
  const bctx = bg.getContext("2d");
  bctx.setTransform(k, 0, 0, k, 0, 0);
  background(bctx);
  const card = makeCanvas(canvas.width, canvas.height);
  const cctx = card.getContext("2d");
  cctx.setTransform(k, 0, 0, k, 0, 0);
  brand(cctx);
  glass(cctx, 90, 380, 900, 1030, 64);
  const full = { qr: assets.qr || null, people: assets.people || {}, card };
  return {
    canvas,
    draw(t) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.drawImage(bg, 0, 0);
      ctx.setTransform(k, 0, 0, k, 0, 0);
      // The card layer is canvas-sized, so drawImage(card, 0, 0, W, H) under the k transform is 1:1.
      ctx.save();
      if (scene.kind === "badge") drawBadgeScene(ctx, scene, t, full, k);
      else drawStreak(ctx, scene, t, full, k);
      ctx.restore();
    },
  };
}
