#!/usr/bin/env node
/**
 * Scene dim for the s2 shop themes (Dec 2026, owner: "every text must be visible on every
 * theme"). The desktop glass panels blur the window picture behind them; a bright spot of a
 * scene (Kutup Gecesi's moon, Ege Mavisi's sea) showed through the frost at up to L 0.37 and
 * no ink stays at 4.5:1 there. Each scene is rasterised (sharp, 160x100 cover, blurred like
 * the panels) and its 98th-percentile luminance P gives the dark wash laid over the picture
 * (glass-desktop/shell.css .app-root::before, --gd-scene-dim):
 *   dim = 1 - (TARGET / P) ^ (1 / 2.2), clamped to [0, MAX], rounded to 0.02
 * so the brightest part of the dimmed picture is about TARGET. Dark scenes get 0 (unchanged).
 * The result is committed (scene-dim.json) so build-css.mjs stays deterministic without sharp.
 *
 *   node backend/catalog/shop2/c3/scene-dim.mjs           write scene-dim.json
 *   node backend/catalog/shop2/c3/scene-dim.mjs --check   fail when a scene has no entry
 */
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { SCENES } = require("./theme-art.js");
const out = join(here, "scene-dim.json");

export const TARGET = 0.045;
export const MAX = 0.7;
const lin = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };

export function dimFor(peak) {
  if (!(peak > TARGET)) return 0;
  const raw = 1 - (TARGET / peak) ** (1 / 2.2);
  return Math.min(MAX, Math.round(raw / 0.02) * 0.02);
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  if (process.argv.includes("--check")) {
    const cur = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : {};
    const missing = Object.keys(SCENES).filter((k) => typeof cur[k]?.dim !== "number");
    if (missing.length) { console.error(`scene-dim.json has no entry for: ${missing.join(", ")}`); process.exit(1); }
    console.log("scene-dim.json covers every scene");
  } else {
    const sharp = require("sharp");
    const res = {};
    for (const slug of Object.keys(SCENES).sort()) {
      const { data, info } = await sharp(Buffer.from(SCENES[slug]()), { density: 24 })
        .resize(160, 100, { fit: "cover" }).blur(6).raw().toBuffer({ resolveWithObject: true });
      const ls = [];
      for (let i = 0; i < data.length; i += info.channels) ls.push(0.2126 * lin(data[i]) + 0.7152 * lin(data[i + 1]) + 0.0722 * lin(data[i + 2]));
      ls.sort((a, b) => a - b);
      const peak = ls[Math.floor(ls.length * 0.98)];
      res[slug] = { peak: Math.round(peak * 1000) / 1000, dim: Number(dimFor(peak).toFixed(2)) };
    }
    writeFileSync(out, `${JSON.stringify(res, null, 1)}\n`);
    console.log("wrote", out);
  }
}
