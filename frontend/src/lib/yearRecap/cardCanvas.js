/**
 * Canvas 2D drawing of the Descall Yılın share card, draft A "Gece Işıkları" cardA
 * (docs/design/descall-year/draft-a.html, 1080 x 1920): night navy + three drifting aurora blobs,
 * the brand line, the persona emblem with its turning ring, up to six glass tiles, the three
 * closest friends and the invite with a real QR. Same layout and the same 6 s timeline as the DOM
 * card in components/yearRecap/yearEngine.js (createCardDom), so the video, the PNG and the
 * in-app preview are one picture. Used by lib/storyEncode.js for scenes with kind "year".
 *
 * `createYearCardRenderer(scene, canvas, assets).draw(tSeconds)`. assets: { qr: boolean[][],
 * people: { f0, f1, f2 } with { initial, image } }.
 *
 * Only difference from the DOM card: the glass tiles are not blurred (a canvas has no
 * backdrop-filter); their fill, edge and shadow are the draft's.
 */

import { YEAR_ICONS } from "./icons.generated.js";
import { YEAR_FONT_STACK } from "./yearFonts.js";
import { drawBadge, makeCanvas } from "../storyRender.js";
import { formatNumber } from "../../i18n/format.js";

export const CARD = Object.freeze({ W: 1080, H: 1920, SECONDS: 6 });

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const P = (t, s, d) => clamp((t - s) / d);
const ox = (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * x));
function sp(x, z = 0.42, w = 13) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const wd = w * Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * w * x) * (Math.cos(wd * x) + ((z * w) / wd) * Math.sin(wd * x));
}

const paths = new Map();
const P2 = (d) => {
  let p = paths.get(d);
  if (!p) {
    p = new Path2D(d);
    paths.set(d, p);
  }
  return p;
};

const MARK_D = "M67.58 62.5A27.25 27.25 0 1 1 37.5 32.42A5.75 5.75 0 0 1 38.76 43.85A15.75 15.75 0 1 0 56.15 61.24A5.75 5.75 0 0 1 67.58 62.5ZM32.42 37.5A27.25 27.25 0 1 1 62.5 67.58A5.75 5.75 0 0 1 61.24 56.15A15.75 15.75 0 1 0 43.85 38.76A5.75 5.75 0 0 1 32.42 37.5ZM44.25 50a5.75 5.75 0 1 0 11.5 0a5.75 5.75 0 1 0 -11.5 0Z";
const FL_OUTER = "M32 5C36.5 15.5 48.5 21.5 48.5 37.5C48.5 49.8 40.8 58.5 32 58.5C23.2 58.5 15.5 49.8 15.5 37.5C15.5 29.5 19.5 24.5 23.8 19.6C24.8 25.4 27 28.6 30 29.8C28.8 21.6 29.6 12.8 32 5Z";
const FL_CORE = "M32 27.5C35.2 33.6 41.2 37.6 41.2 45C41.2 51 37.2 54.6 32 54.6C26.8 54.6 22.8 51 22.8 45C22.8 40 26.6 37 28.9 33.2C30 36.2 31 37.2 32.2 37.4C31.4 34.2 31.4 30.8 32 27.5Z";
const FL_L = "M19.5 41.5C13 38 11.2 31.6 13.4 25.2C15.4 30.6 18.4 32.8 21 33.8Z";
const FL_R = "M44.5 41.5C51 38 52.8 31.6 50.6 25.2C48.6 30.6 45.6 32.8 43 33.8Z";

const font = (w, px) => `${w} ${px}px ${YEAR_FONT_STACK}`;
const EMOJI = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
const hasLs = (ctx) => "letterSpacing" in ctx;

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

function text(ctx, s, x, y, { w = 700, px = 30, color = "#fff", alpha = 1, ls = 0, align = "left", base = "alphabetic", max = 0 } = {}) {
  ctx.save();
  ctx.font = font(w, px);
  ctx.fillStyle = color;
  ctx.globalAlpha *= alpha;
  ctx.textAlign = align;
  ctx.textBaseline = base;
  if (hasLs(ctx)) ctx.letterSpacing = `${ls * px}px`;
  let str = String(s ?? "");
  if (max > 0 && ctx.measureText(str).width > max) {
    while (str.length > 1 && ctx.measureText(`${str}…`).width > max) str = str.slice(0, -1);
    str = `${str.trimEnd()}…`;
  }
  ctx.fillText(str, x, y);
  const width = ctx.measureText(str).width;
  ctx.restore();
  return width;
}
function measure(ctx, s, w, px, ls = 0) {
  ctx.save();
  ctx.font = font(w, px);
  if (hasLs(ctx)) ctx.letterSpacing = `${ls * px}px`;
  const m = ctx.measureText(String(s ?? "")).width;
  ctx.restore();
  return m;
}
/** Largest size <= px at which s fits in max. */
function fit(ctx, s, w, px, max, ls = 0, min = 40) {
  let size = px;
  while (size > min && measure(ctx, s, w, size, ls) > max) size -= 2;
  return size;
}
function wrap(ctx, s, w, px, max) {
  ctx.save();
  ctx.font = font(w, px);
  const words = String(s || "").split(/\s+/);
  const lines = [];
  let line = "";
  for (const wd of words) {
    const tryL = line ? `${line} ${wd}` : wd;
    if (ctx.measureText(tryL).width > max && line) {
      lines.push(line);
      line = wd;
    } else line = tryL;
  }
  if (line) lines.push(line);
  ctx.restore();
  return lines.slice(0, 3);
}

function icon(ctx, name, x, y, size, color = "#fff") {
  const ds = YEAR_ICONS[name];
  if (!ds) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 256, size / 256);
  ctx.fillStyle = color;
  ds.forEach((d) => ctx.fill(P2(d)));
  ctx.restore();
}

function markTile(ctx, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  const k = size / 1024;
  ctx.scale(k, k);
  rrect(ctx, 0, 0, 1024, 1024, 230);
  ctx.fillStyle = "#393C4D";
  ctx.fill();
  ctx.translate(87.07, 87.07);
  ctx.scale(8.5, 8.5);
  ctx.fillStyle = "#587AF5";
  ctx.fill(P2(MARK_D));
  ctx.restore();
}

function flame(ctx, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 64, size / 64);
  const g = ctx.createLinearGradient(12.8, 0, 38.4, 64);
  g.addColorStop(0, "#ff7cb5");
  g.addColorStop(1, "#c4258c");
  ctx.fillStyle = g;
  ctx.globalAlpha *= 0.9;
  ctx.fill(P2(FL_L));
  ctx.fill(P2(FL_R));
  ctx.globalAlpha /= 0.9;
  ctx.fill(P2(FL_OUTER));
  ctx.fillStyle = "#ffd6ea";
  ctx.globalAlpha *= 0.92;
  ctx.fill(P2(FL_CORE));
  ctx.restore();
}

function glass(ctx, x, y, w, h, r) {
  ctx.save();
  // drop shadow 0 20px 40px -24px rgba(0,0,0,.5)
  ctx.save();
  rrect(ctx, x + 12, y + 32, w - 24, h - 24, r);
  ctx.shadowColor = "rgba(0,0,0,.5)";
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 0;
  ctx.fillStyle = "rgba(0,0,0,.001)";
  ctx.fill();
  ctx.restore();
  rrect(ctx, x, y, w, h, r);
  ctx.fillStyle = "rgba(255,255,255,.085)";
  ctx.fill();
  ctx.clip();
  // inset 0 1px 0 rgba(255,255,255,.14): a top highlight line
  ctx.fillStyle = "rgba(255,255,255,.14)";
  ctx.fillRect(x, y, w, 2.6);
  ctx.restore();
  ctx.save();
  rrect(ctx, x + 0.7, y + 0.7, w - 1.4, h - 1.4, r);
  ctx.strokeStyle = "rgba(255,255,255,.22)";
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();
}

function avatar(ctx, cx, cy, size, person, hue) {
  const r = size / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  if (person?.image) {
    const img = person.image;
    const s = Math.min(img.width, img.height);
    ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, cx - r, cy - r, size, size);
  } else {
    // linear-gradient(145deg, hsl(h 72% 64%), hsl(h+30 62% 42%))
    const a = ((145 - 90) * Math.PI) / 180;
    const dx = Math.cos(a) * r;
    const dy = Math.sin(a) * r;
    const g = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
    g.addColorStop(0, `hsl(${hue} 72% 64%)`);
    g.addColorStop(1, `hsl(${hue + 30} 62% 42%)`);
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, size, size);
    ctx.fillStyle = "rgba(255,255,255,.28)";
    ctx.fillRect(cx - r, cy - r, size, 1.6);
    text(ctx, person?.initial || "?", cx, cy + 1, { w: 700, px: Math.round(size * 0.4), align: "center", base: "middle" });
  }
  ctx.restore();
}

const BLOBS = [
  { c: "#587AF6", x: -560, y: -420, o: 0.78 },
  { c: "#9a7bff", x: 300, y: 640, o: 0.62 },
  { c: "#ff7cb5", x: -400, y: 1300, o: 0.58 },
];
const STARS = [[40, 150, 1.2, 0.6], [300, 90, 1, 0.5], [220, 420, 1.4, 0.45], [90, 640, 1, 0.5], [350, 700, 1.2, 0.5], [180, 260, 1, 0.4], [330, 330, 1, 0.4]];

function blobSprite(color) {
  const s = 1500;
  const c = makeCanvas(s, s);
  const x = c.getContext("2d");
  const g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, color);
  g.addColorStop(1, "rgba(0,0,0,0)");
  x.fillStyle = g;
  x.fillRect(0, 0, s, s);
  return c;
}

/** Text block heights of the persona column (k, n, l) so it centres on the emblem. */
function personaLayout(ctx, scene) {
  const maxW = 990 - 380;
  const nPx = fit(ctx, scene.persona.name, 900, 118, maxW, -0.05, 60);
  const lines = wrap(ctx, scene.persona.line, 500, 30, maxW);
  const kH = 26 * 1.21;
  const nH = nPx * 0.95 + 18;
  const lH = lines.length * 30 * 1.35;
  return { nPx, lines, total: kH + nH + lH };
}

export function createYearCardRenderer(scene, canvas, assets = {}) {
  const ctx = canvas.getContext("2d", { alpha: false });
  const k = canvas.width / CARD.W;
  const sprites = BLOBS.map((b) => blobSprite(b.c));
  const people = assets.people || {};
  const qr = assets.qr || null;
  const fmt = (n) => formatNumber(Math.round(Number(n) || 0), scene.locale);
  const per = personaLayout(ctx, scene);
  const rows = Math.ceil(scene.tiles.length / 2);
  const lift = (3 - rows) * 202;
  const frTop = 1350 - Math.max(0, lift);
  const invTop = (scene.friends.length ? 1490 : 1350) - Math.max(0, lift);

  function part(i, t, draw) {
    const q = sp(P(t, 150 + i * 180, 1000), 0.6, 11);
    const o = P(t, 150 + i * 180, 250);
    if (o <= 0) return;
    ctx.save();
    ctx.globalAlpha = o;
    ctx.translate(0, (1 - q) * 80);
    draw();
    ctx.restore();
  }

  function drawTile(x, y, tile, t, ni) {
    glass(ctx, x, y, 438, 178, 40);
    const vy = y + 30.5;
    const cy = vy + 39;
    let cx = x + 34;
    const count = () => fmt(Number(tile.n) * ox(P(t, 700 + ni * 200, 1500)));
    if (tile.kind === "num") {
      text(ctx, count(), cx, cy, { w: 900, px: fit(ctx, fmt(tile.n), 900, 78, 370, -0.045), ls: -0.045, base: "middle" });
    } else if (tile.kind === "streak") {
      flame(ctx, cx, cy - 35, 70);
      cx += 84;
      const w = text(ctx, count(), cx, cy, { w: 900, px: 78, ls: -0.045, base: "middle" });
      text(ctx, tile.unit, cx + w + 14, cy + 4, { w: 900, px: 36, ls: -0.02, alpha: 0.8, base: "middle" });
    } else if (tile.kind === "rx") {
      ctx.save();
      ctx.font = `70px ${EMOJI}`;
      ctx.textBaseline = "middle";
      ctx.fillText(tile.e, cx, cy + 3);
      const ew = ctx.measureText(tile.e).width || 70;
      ctx.restore();
      cx += ew + 14;
      text(ctx, count(), cx, cy, { w: 900, px: 78, ls: -0.045, base: "middle" });
    } else if (tile.kind === "badges") {
      if (tile.ids.length) {
        tile.ids.slice(0, 5).forEach((id, i) => {
          ctx.save();
          ctx.translate(cx + i * 70, cy - 32);
          try {
            drawBadge(ctx, id);
          } catch {
            /* unknown id */
          }
          ctx.restore();
        });
      } else {
        const g = ctx.createRadialGradient(cx + 22, cy - 13, 2, cx + 32, cy, 32);
        g.addColorStop(0, "#fff2b8");
        g.addColorStop(0.55, "#ffc23d");
        g.addColorStop(1, "#c98a1b");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx + 32, cy, 32, 0, Math.PI * 2);
        ctx.fill();
        icon(ctx, "Coins", cx + 15, cy - 17, 34, "#6b4708");
      }
    } else {
      text(ctx, tile.text, cx, cy, { w: 900, px: fit(ctx, tile.text, 900, 78, 370, -0.045), ls: -0.045, base: "middle" });
    }
    text(ctx, tile.label, x + 34, vy + 78 + 8 + 26 * 0.95, { w: 600, px: 26, alpha: 0.75, max: 370 });
  }

  return {
    canvas,
    draw(tSec) {
      const t = Math.max(0, tSec) * 1000;
      ctx.setTransform(k, 0, 0, k, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "#0a0b22";
      ctx.fillRect(0, 0, CARD.W, CARD.H);
      // aurora (mix-blend-mode: screen)
      ctx.globalCompositeOperation = "screen";
      BLOBS.forEach((b, i) => {
        ctx.globalAlpha = b.o;
        ctx.drawImage(sprites[i], b.x + Math.sin(t / 1800 + i * 2) * 120, b.y + Math.cos(t / 2300 + i) * 90);
      });
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      // stars (the slide's star field, scaled 2.75 from the top-left corner)
      STARS.forEach(([x, y, r, a]) => {
        const g = ctx.createRadialGradient(x * 2.75, y * 2.75, 0, x * 2.75, y * 2.75, r * 2.75);
        g.addColorStop(0, `rgba(255,255,255,${a})`);
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = g;
        ctx.fillRect(x * 2.75 - r * 3, y * 2.75 - r * 3, r * 6, r * 6);
      });

      let pi = 0;
      // header
      part(pi++, t, () => {
        markTile(ctx, 90, 262, 64);
        let x = 90 + 64 + 20;
        x += text(ctx, scene.texts.brand, x, 294, { w: 800, px: 34, base: "middle" }) + 20;
        text(ctx, String(scene.year), x, 294, { w: 700, px: 34, alpha: 0.6, base: "middle" });
        if (scene.handle) text(ctx, scene.handle, 990, 294, { w: 600, px: 28, alpha: 0.7, align: "right", base: "middle", max: 300 });
      });
      // persona
      part(pi++, t, () => {
        const cx = 90 + 125;
        const cy = 400 + 125;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(((t / 25) * Math.PI) / 180);
        const cols = ["#9a7bff", "#4fd6ff", "#ff7cb5", "#ffd36b", "#9a7bff"];
        const cg = typeof ctx.createConicGradient === "function" ? ctx.createConicGradient(-Math.PI / 2, 0, 0) : null;
        if (cg) cols.forEach((c, i) => cg.addColorStop(i / 4, c));
        ctx.beginPath();
        ctx.arc(0, 0, 125, 0, Math.PI * 2);
        ctx.arc(0, 0, 109, 0, Math.PI * 2, true);
        ctx.fillStyle = cg || "#9a7bff";
        ctx.fill("evenodd");
        ctx.restore();
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, 103, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255,255,255,.085)";
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,.22)";
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
        icon(ctx, scene.persona.icon, cx - 59, cy - 59, 118, "#fff");
        let y = cy - per.total / 2;
        text(ctx, scene.texts.kicker, 380, y + 26 * 0.95, { w: 800, px: 26, ls: 0.18, alpha: 0.72 });
        y += 26 * 1.21 + 8;
        text(ctx, scene.persona.name, 380, y + per.nPx * 0.82, { w: 900, px: per.nPx, ls: -0.05 });
        y += per.nPx * 0.95 + 10;
        per.lines.forEach((ln, i) => text(ctx, ln, 380, y + 30 + i * 40.5, { w: 500, px: 30, alpha: 0.8 }));
      });
      // tiles
      let ni = 0;
      scene.tiles.forEach((tile, i) => {
        const x = 90 + (i % 2) * (438 + 24);
        const y = 720 + Math.floor(i / 2) * 202;
        const myNi = tile.kind === "num" || tile.kind === "streak" || tile.kind === "rx" ? ni++ : 0;
        part(pi++, t, () => drawTile(x, y, tile, t, myNi));
      });
      // friends
      if (scene.friends.length) {
        part(pi++, t, () => {
          glass(ctx, 90, frTop, 900, 116, 40);
          const words = String(scene.texts.friends).split(" ");
          const l1 = words.shift() || "";
          const l2 = words.join(" ");
          // Both label lines at one size that fits the 184 px before the first face (draft: the
          // whole word on the second line, never cut).
          const lpx = Math.min(fit(ctx, l1, 800, 24, 184, 0.14, 16), l2 ? fit(ctx, l2, 800, 24, 184, 0.14, 16) : 24);
          text(ctx, l1, 124, frTop + 58 - 4, { w: 800, px: lpx, ls: 0.14, alpha: 0.7, max: 184 });
          if (l2) text(ctx, l2, 124, frTop + 58 + 27, { w: 800, px: lpx, ls: 0.14, alpha: 0.7, max: 184 });
          const x0 = 124 + 170 + 22;
          const each = (990 - 34 - x0 - 22 * (scene.friends.length - 1)) / Math.max(1, scene.friends.length);
          scene.friends.forEach((f, i) => {
            const x = x0 + i * (each + 22);
            avatar(ctx, x + 32, frTop + 58, 64, people[`f${i}`] || { initial: f.initial }, f.hue);
            text(ctx, f.name, x + 78, frTop + 58 - 4, { w: 750, px: 30, max: each - 78 });
            text(ctx, f.minText, x + 78, frTop + 58 + 26, { w: 600, px: 22, alpha: 0.7, max: each - 78 });
          });
        });
      }
      // invite
      part(pi++, t, () => {
        rrect(ctx, 90, invTop, 100, 100, 16);
        ctx.fillStyle = "#fff";
        ctx.fill();
        if (qr && qr.length) {
          const n = qr.length;
          const cell = 84 / n;
          ctx.fillStyle = "#0b0d1c";
          for (let r = 0; r < n; r += 1) for (let c = 0; c < n; c += 1) if (qr[r][c]) ctx.fillRect(98 + c * cell, invTop + 8 + r * cell, cell + 0.3, cell + 0.3);
        }
        text(ctx, scene.texts.invite, 212, invTop + 46, { w: 700, px: 30, max: 760 });
        text(ctx, scene.invite.label, 212, invTop + 84, { w: 600, px: 28, color: "#9fb4ff", max: 760 });
      });
    },
  };
}

/** The number of video frames and the final time of a scene (year cards are 6 s). */
export const yearFrames = (fps) => Math.round(CARD.SECONDS * fps);
