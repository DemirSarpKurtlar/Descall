#!/usr/bin/env node
/**
 * Site copies of the Deddy renders: trims the transparent border, 560 px high, AVIF + WebP in
 * public/brand/deddy, then prints the size table for src/site/seo/deddy.js.
 * Usage: node scripts/make-deddy.mjs <dir with <pose>.png>
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sharp = require(process.env.SHARP_PATH || path.join(root, "backend/node_modules/sharp"));
const out = path.join(root, "public/brand/deddy");
/** Only the poses a page uses. */
const POSES = ["wave", "point-right", "headset", "celebrate", "sleep"];

const src = process.argv[2];
if (!src) throw new Error("usage: make-deddy.mjs <dir>");
fs.mkdirSync(out, { recursive: true });
for (const pose of POSES) {
  const file = path.join(src, `${pose}.png`);
  if (!fs.existsSync(file)) {
    console.log(`missing ${pose}`);
    continue;
  }
  const img = await sharp(file).trim({ threshold: 4 }).resize({ height: 560, width: 640, fit: "inside" }).png().toBuffer();
  const { width, height } = await sharp(img).metadata();
  const a = await sharp(img).avif({ quality: 58, effort: 4 }).toFile(path.join(out, `${pose}.avif`));
  const w = await sharp(img).webp({ quality: 82, alphaQuality: 90, effort: 5 }).toFile(path.join(out, `${pose}.webp`));
  console.log(`  "${pose}": [${width}, ${height}], // avif ${a.size}, webp ${w.size}`);
}
