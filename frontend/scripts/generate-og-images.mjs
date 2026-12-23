#!/usr/bin/env node
/**
 * Renders the social preview images (Open Graph / Twitter, 1200x630 PNG) in public/:
 *
 *   og-default.png, og-default-<lang>.png   one default per site language (src/site/ogImages.js)
 *   og-discord.png                          the comparison / niche pages; led by the Descall
 *                                           name, no competitor name in the image
 *   og-invite.png, og-invite-tr.png         invite link previews without a server icon
 *   og-features / download / about / contact / privacy / terms .png   the English page images
 *
 *   node scripts/generate-og-images.mjs --only=invite-tr   one invite image
 *   node scripts/generate-og-images.mjs            write every image
 *   node scripts/generate-og-images.mjs --only=tr  one language (or "discord")
 *
 * Each image is an HTML template (COPY below) rendered by Playwright Chromium. Not part of the build:
 * run it when the copy or the brand changes and commit the PNGs. Ground: the site's
 * own (src/site/glass-public.css .mkt-bg), Deddy (public/brand/deddy, one pose per image), the mark from public/brand/descall-symbol.svg and the
 * wordmark from public/brand/descall-wordmark-white.svg. Text uses Inter (falls back to
 * Noto Sans / system sans; Inter and Noto both cover Turkish and Cyrillic).
 *
 * Playwright is not a project dependency. The script loads it from PLAYWRIGHT_MODULE, the
 * project's node_modules, or /opt/node22/lib/node_modules/playwright, and uses Chromium
 * from OG_CHROMIUM or /opt/pw-browsers/chromium when that exists (else Playwright's own).
 * sharp (SHARP_PATH, or the backend's own copy) writes a 256-colour PNG: the soft ground would
 * double the size otherwise. Each PNG must stay under MAX_BYTES so link previews load fast.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { OG_DEFAULT_IMAGES, OG_DISCORD_IMAGE, OG_INVITE_IMAGES } from "../src/site/ogImages.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const pub = path.join(root, "public");
const MAX_BYTES = 200 * 1024;

const CHIPS = (free, web = "Web") => [free, "Windows", "iPhone", "Android", web];

/** Text per image; keys are site locale ids (file from OG_DEFAULT_IMAGES), plus "discord". */
const COPY = {
  en: {
    headline: "Voice chat, servers and screen share",
    tagline: "For friend groups, gaming squads and communities",
    chips: CHIPS("Free"),
  },
  tr: {
    headline: "Sesli sohbet, sunucular ve ekran paylaşımı",
    tagline: "Arkadaş grupları, oyun ekipleri ve topluluklar için",
    chips: CHIPS("Ücretsiz"),
  },
  de: {
    headline: "Sprachchat, Server und Bildschirmfreigabe",
    tagline: "Für Freundesgruppen, Gaming-Teams und Communitys",
    chips: CHIPS("Kostenlos"),
  },
  es: {
    headline: "Chat de voz, servidores y pantalla compartida",
    tagline: "Para grupos de amigos, equipos de juego y comunidades",
    chips: CHIPS("Gratis"),
  },
  fr: {
    headline: "Chat vocal, serveurs et partage d’écran",
    tagline: "Pour les groupes d’amis, les équipes de jeu et les communautés",
    chips: CHIPS("Gratuit"),
  },
  "pt-BR": {
    headline: "Chat de voz, servidores e compartilhamento de tela",
    tagline: "Para grupos de amigos, equipes de jogo e comunidades",
    chips: CHIPS("Grátis"),
  },
  ru: {
    headline: "Голосовой чат, серверы и демонстрация экрана",
    tagline: "Для друзей, игровых команд и сообществ",
    chips: CHIPS("Бесплатно", "Браузер"),
  },
  discord: {
    lang: "en",
    headline: "Free voice, video and servers",
    tagline: "Group calls, screen share and roles. No membership needed to talk.",
    chips: CHIPS("Free"),
  },
  // English page images (seoConfig.js); other languages use their default image.
  features: { lang: "en", headline: "Features", tagline: "Voice, servers, screen share", chips: [], pose: "headset" },
  download: { lang: "en", headline: "Download", tagline: "Windows, Android, and the web app", chips: [], pose: "wave" },
  about: { lang: "en", headline: "About", tagline: "Owned by Demir Sarp Kurtlar", chips: [], pose: "celebrate" },
  contact: { lang: "en", headline: "Contact", tagline: "contact@descall.com", chips: [], pose: "wave" },
  privacy: { lang: "en", headline: "Privacy", tagline: "What Descall collects and why", chips: [], pose: "wave" },
  terms: { lang: "en", headline: "Terms", tagline: "Age, acceptable use, accounts", chips: [], pose: "wave" },
  // Invite links whose server or group has no icon (public/invite-preview.js).
  "invite-en": {
    lang: "en",
    headline: "You're invited to join a community",
    tagline: "Voice chat, servers and screen share with your friends",
    chips: CHIPS("Free to join"),
    pose: "celebrate",
  },
  "invite-tr": {
    lang: "tr",
    headline: "Bir topluluğa katılmaya davet edildin",
    tagline: "Arkadaşlarınla sesli sohbet, sunucular ve ekran paylaşımı",
    chips: CHIPS("Katılmak ücretsiz"),
    pose: "celebrate",
  },
};

const require = createRequire(import.meta.url);
function loadPlaywright() {
  const tries = [process.env.PLAYWRIGHT_MODULE, "playwright", "/opt/node22/lib/node_modules/playwright"].filter(Boolean);
  for (const id of tries) {
    try {
      return require(id);
    } catch {
      /* next */
    }
  }
  throw new Error("Playwright not found. Set PLAYWRIGHT_MODULE to the playwright package directory.");
}

function chromiumPath() {
  const fromEnv = process.env.OG_CHROMIUM;
  if (fromEnv) return fromEnv;
  return fs.existsSync("/opt/pw-browsers/chromium") ? "/opt/pw-browsers/chromium" : undefined;
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Inner <path> markup of an SVG file, recoloured. */
function svgInner(file, fill) {
  const raw = fs.readFileSync(path.join(pub, "brand", file), "utf8");
  const viewBox = /viewBox="([^"]+)"/.exec(raw)[1];
  const inner = raw.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "").replace(/fill="#[0-9A-Fa-f]{3,6}"/g, `fill="${fill}"`);
  return { viewBox, inner };
}

const WORDMARK = svgInner("descall-wordmark-white.svg", "#FFFFFF");

const deddy = (pose) => `data:image/webp;base64,${fs.readFileSync(path.join(pub, "brand/deddy", `${pose}.webp`)).toString("base64")}`;

function template({ lang, headline, tagline, chips, pose = "wave" }) {
  return `<!doctype html>
<html lang="${esc(lang)}"><head><meta charset="utf-8" />
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: 1200px; height: 630px; }
  body {
    position: relative; overflow: hidden;
    background:
      radial-gradient(860px 560px at 8% -6%, #4a69ea 0, rgba(68, 98, 226, 0.62) 40%, transparent 78%),
      radial-gradient(700px 620px at 100% 62%, rgba(122, 88, 232, 0.7), transparent 74%),
      #262b49;
    font-family: Inter, "Noto Sans", "Segoe UI", Arial, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .text { position: absolute; left: 76px; top: 0; bottom: 0; width: 640px;
    display: flex; flex-direction: column; justify-content: center; gap: 22px; }
  .wordmark { height: 66px; width: 285px; display: block; align-self: flex-start; margin-bottom: 8px; }
  .headline { color: #FFFFFF; font-size: ${headline.length < 12 ? 92 : 54}px; line-height: 1.08; font-weight: 750; letter-spacing: -0.03em; text-wrap: balance; }
  .tagline { color: #E3E8FF; font-size: 29px; line-height: 1.32; font-weight: 500; text-wrap: balance; }
  .chips { display: flex; gap: 11px; flex-wrap: wrap; margin-top: 8px; }
  .chip { color: #F1F4FF; background: rgba(255, 255, 255, 0.16); border-radius: 999px; padding: 8px 16px;
    font-size: 20px; font-weight: 600; white-space: nowrap; }
  .chip.accent { background: #FFFFFF; color: #2f4fd0; }
  .deddy { position: absolute; right: 18px; bottom: 22px; width: 480px; height: 560px; object-fit: contain; object-position: 50% 100%; }
  .floor { position: absolute; right: 90px; bottom: 6px; width: 340px; height: 44px; border-radius: 50%;
    background: radial-gradient(closest-side, rgba(12, 14, 46, 0.55), transparent); }
</style></head>
<body>
  <div class="floor"></div><img class="deddy" alt="" src="${deddy(pose)}" />
  <div class="text">
    <svg class="wordmark" xmlns="http://www.w3.org/2000/svg" viewBox="${WORDMARK.viewBox}" role="img" aria-label="Descall">${WORDMARK.inner}</svg>
    <div class="headline">${esc(headline)}</div>
    ${tagline ? `<div class="tagline">${esc(tagline)}</div>` : ""}
    ${chips.length ? `<div class="chips">${chips.map((c, i) => `<span class="chip${i === 0 ? " accent" : ""}">${esc(c)}</span>`).join("")}</div>` : ""}
  </div>
</body></html>`;
}

/** English page images: file names from seoConfig.js. */
const PAGE_IMAGES = ["features", "download", "about", "contact", "privacy", "terms"];

function loadSharp() {
  for (const id of [process.env.SHARP_PATH, "sharp", path.join(root, "backend/node_modules/sharp")].filter(Boolean)) {
    try {
      return require(id);
    } catch {
      /* next */
    }
  }
  throw new Error("sharp not found. Set SHARP_PATH.");
}

function jobs(only) {
  const list = Object.entries(COPY).map(([key, copy]) => ({
    key,
    lang: copy.lang || key,
    file: PAGE_IMAGES.includes(key) ? `/og-${key}.png` : key === "discord" ? OG_DISCORD_IMAGE : key.startsWith("invite-") ? OG_INVITE_IMAGES[key.slice(7)] : OG_DEFAULT_IMAGES[key],
    ...copy,
  }));
  for (const key of Object.keys(OG_DEFAULT_IMAGES)) if (!COPY[key]) throw new Error(`no image copy for ${key}`);
  for (const key of Object.keys(OG_INVITE_IMAGES)) if (!COPY[`invite-${key}`]) throw new Error(`no image copy for invite-${key}`);
  return only ? list.filter((j) => j.key === only) : list;
}

async function main() {
  const only = (process.argv.find((a) => a.startsWith("--only=")) || "").slice(7) || null;
  const todo = jobs(only);
  if (!todo.length) throw new Error(`nothing to render for --only=${only}`);
  const { chromium } = loadPlaywright();
  const sharp = loadSharp();
  const browser = await chromium.launch({ executablePath: chromiumPath() });
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  let failed = 0;
  try {
    for (const job of todo) {
      await page.setContent(template(job), { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      const out = path.join(pub, job.file.replace(/^\//, ""));
      const shot = await page.screenshot({ type: "png", clip: { x: 0, y: 0, width: 1200, height: 630 } });
      await sharp(shot).png({ palette: true, colours: 256, dither: 0.6, effort: 10, compressionLevel: 9 }).toFile(out);
      const bytes = fs.statSync(out).size;
      const over = bytes > MAX_BYTES;
      if (over) failed += 1;
      console.log(`${over ? "TOO BIG" : "ok"}  ${job.file}  ${(bytes / 1024).toFixed(1)} KB`);
    }
  } finally {
    await browser.close();
  }
  if (failed) {
    console.error(`generate-og-images: ${failed} image(s) over ${MAX_BYTES / 1024} KB`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
