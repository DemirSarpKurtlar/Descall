// Chat theme polish (Dec 2026, owner report on a pink / red theme in the desktop app):
//  - frameless media: photos, GIFs, videos, voice notes, poke cards and stickers have no bubble
//    frame on any layout or catalog bubble; a captioned photo / video = frameless media + a normal
//    text bubble under it; seen ticks sit on the media, in the caption, or under the content;
//  - the poke card and the voice note follow the theme tokens (no fixed navy);
//  - the desk nav streak flame is a legible chip on every theme;
//  - the window background is blurred once under the panels (no raw scene in the gaps).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, p), "utf8");
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");
const rulesOf = (css) => [...strip(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));
const partsOf = (sel) => sel.split(/,(?![^(]*\))/).map((p) => p.trim());

const frameless = read("frameless-media.css");
const entry = read("../styles.css");
const list = read("../components/chat/MessageList.jsx");
const media = read("../components/chat/MessageMedia.jsx");
const dbub = read("default-bubble-glass.css");
const deskChat = read("glass-desktop/chat.css");
const poke = read("dm-streak-surfaces.css");
const shell = read("glass-desktop/shell.css");
const deskHome = read("desk-nav-home.css");

// 1. Load order: after the default bubble paint and the sticker rule, so it wins everywhere.
{
  const i = entry.indexOf("./styles/frameless-media.css");
  assert.ok(i > 0, "frameless-media.css is imported");
  assert.ok(i > entry.indexOf("./styles/default-bubble-glass.css"), "after default-bubble-glass.css");
  assert.ok(i > entry.indexOf("./styles/messaging-phase4.css"), "after messaging-phase4.css");
  assert.ok(i > entry.indexOf("./styles/glass-desktop/index.css") && i > entry.indexOf("./styles/glass/index.css"), "after both glass layers");
}

// 2. The frameless reset: no fill, edge, shadow, blur or padding, on every layout, beating the
//    catalog bubbles (!important) and their decorations.
{
  const reset = rulesOf(frameless).find((r) => /\.message-bubble(\.is-frameless){3,}\s*$/.test(partsOf(r.sel).at(-1)) && /background/.test(r.body));
  assert.ok(reset, "a frameless reset rule exists");
  for (const scope of ["html.glass-ui .app-root.g-shell", "html.glass-desktop .app-root"]) assert.ok(reset.sel.includes(scope), `reset covers ${scope}`);
  for (const decl of [/background:\s*transparent !important/, /border:\s*0 !important/, /box-shadow:\s*none !important/, /backdrop-filter:\s*none !important/, /padding:\s*0 !important/]) {
    assert.match(reset.body, decl, `reset has ${decl}`);
  }
  assert.match(strip(frameless), /\.message-bubble\.is-frameless[^{]*::before,\s*\.message-bubble\.is-frameless[^{]*::after\s*\{\s*display:\s*none !important/, "catalog bubble decorations are hidden on frameless rows");
  // Photo / video frame fits the picture (no letterbox bars) and is rounded.
  assert.match(strip(frameless), /\.is-frameless \.message-media \.chat-media\.is-boxed\s*\{[^}]*width:\s*min\(100%, calc\(var\(--media-max-h\) \* var\(--media-ar/, "media frame shrinks to the picture's ratio");
  // Ticks: pill on the media, never the absolute corner footer under a frameless row.
  assert.match(strip(frameless), /\.message-media-meta\s*\{[^}]*position:\s*absolute/, "tick pill sits on the media");
  assert.match(strip(frameless), /\.is-frameless\.is-frameless > \.message-footer\s*\{[^}]*position:\s*static !important/, "frameless rows keep the tick row under the content");
  assert.match(strip(frameless), /\.has-poke \.dms-pokecard\s*\{\s*max-width:\s*min\(300px, 78vw\)/, "poke card cap is a length, so the row is as wide as the card");
  // Caption = a normal text bubble.
  assert.match(strip(frameless), /\.message-caption\s*\{[^}]*padding:[^}]*border-radius:/, "caption is a padded, rounded bubble");
}

// 3. MessageList: which rows are frameless, caption after the media, ticks placement.
{
  assert.match(list, /const frameless = storyReactOnly \|\| storyCaption \|\| isGameCard \|\| isPoke \|\| isBirthdayCard \|\| Boolean\(sticker\) \|\| Boolean\(serverSticker\) \|\| isVisualMedia \|\| isVideoMedia \|\| isVoiceMedia;/, "every non-text kind is frameless");
  // A story reply under a catalog skin: the card frameless, the text in its own skinned caption.
  assert.match(list, /const storyCaption = Boolean\(storyMarkOf\) && Boolean\(chatBubbleKey\) && !storyCardText/, "story card never inside a cosmetic skin");
  assert.match(list, /\{mediaCaption \|\| storyCaption \? \(/, "story reply text goes to the caption bubble");
  assert.match(list, /message\.text && !mediaCaption && !storyCardText && !storyCaption \? textBody/, "no second copy of the text");
  assert.match(list, /statusTicks && !metaOnMedia && !storyCaption \?/, "ticks ride in the caption");
  assert.match(list, /const isVoiceMedia = Boolean\(rawMediaUrl\) && \(mediaTypeNorm === "audio" \|\| mediaTypeNorm === "voice"\);/);
  assert.match(list, /\$\{frameless \? "is-frameless" : ""\}/, "the row carries .is-frameless");
  assert.match(list, /message\.text && !mediaCaption(?: && !storyCardText)?(?: && !storyCaption)? \? textBody : null/, "a caption is not drawn above the media");
  const iMedia = list.indexOf("{mediaUrl && (\n          <div className={`message-media");
  const iCaption = list.indexOf("className={`message-caption");
  assert.ok(iMedia > 0 && iCaption > iMedia, "the caption bubble comes after the media");
  assert.match(list, /statusTicks && !metaOnMedia(?: && !storyCaption)? \?/, "photo / video ticks leave the bottom row");
  assert.match(list, /\{mediaMetaPill\}\s*<\/MessageMediaImage>/, "photo ticks ride on the picture");
  assert.match(list, /\{mediaMetaPill\}\s*<\/MessageMediaVideo>/, "video ticks ride on the video");
  assert.equal((media.match(/\{children\}/g) || []).length, 2, "image and video frames both render children");
}

// 4. Default bubble paint skips frameless rows; own white ink only inside a painted bubble.
{
  for (const { sel, body } of rulesOf(dbub)) {
    if (!/(^|[;\s])background\s*:/.test(body)) continue;
    for (const part of partsOf(sel)) {
      if (!/\.message-bubble[^\s]*$/.test(part) || /is-editing/.test(part)) continue;
      assert.match(part, /:not\(\.is-frameless\)/, `"${part}" leaves frameless rows unpainted`);
    }
  }
  assert.doesNotMatch(strip(dbub), /\.message-bubble\.own:not\(\.cosmetic-chat-bubble\) :is\(\.message-text/, "own white ink is scoped to painted bubbles");
  assert.match(strip(dbub), /\.message-bubble\.own:not\(\.is-frameless\):not\(\.cosmetic-chat-bubble\) :is\(\.message-text/, "own ink covers framed bubbles");
  assert.match(strip(dbub), /\.message-bubble\.own > \.message-caption:not\(\.cosmetic-chat-bubble\) :is\(\.message-text/, "own ink covers captions");
  assert.match(strip(dbub), /\.message-bubble\.own > \.message-caption:not\(\.cosmetic-chat-bubble\)\s*\{[^}]*background:\s*var\(--dbub-own\)/, "own caption wears the own paint");
  assert.match(strip(deskChat), /\.message-bubble\.own\.has-status:not\(\.is-frameless\)/, "the corner tick footer never applies to frameless rows");
}

// 5. Poke card + voice note: theme tokens, no fixed navy.
{
  const css = strip(poke);
  assert.match(css, /--dms-brand-rgb:\s*var\(--g-brand-rgb, 88, 122, 245\)/, "poke accent = theme brand");
  assert.match(css, /--dms-base:\s*var\(--g-base-1/, "poke base = theme base");
  const cards = rulesOf(poke).filter((r) => /\.dms-pokecard|\.dms-stamp/.test(r.sel));
  for (const { sel, body } of cards) {
    for (const navy of ["rgba(26, 28, 44", "rgba(30, 28, 40", "rgba(30, 26, 40", "rgba(30, 20, 8", "#dfe6ff", "#587af5", "88, 122, 245"]) {
      assert.ok(!body.includes(navy), `${sel} has no fixed navy (${navy})`);
    }
  }
  assert.doesNotMatch(css, /\.dms-pokecard-burst\s*\{[^}]*left:\s*100%/, "burst lines start on the hand, not over the title");
  const voice = rulesOf(frameless).filter((r) => /voice-/.test(r.sel));
  assert.ok(voice.length >= 8, "voice note rules exist");
  for (const { sel, body } of voice) {
    assert.ok(!/#587af5|rgba\(50, 56, 74|rgba\(40, 44, 58/i.test(body), `${sel}: no fixed navy`);
  }
  assert.ok(voice.some((r) => /--g-brand-rgb/.test(r.body)), "voice note uses the theme brand");
  assert.ok(voice.some((r) => /\.own/.test(r.sel) && /--dbub-own/.test(r.body)), "own voice note wears the own-bubble paint");
  assert.ok(voice.some((r) => /a11y-solid/.test(r.sel)), "voice note has a solid fallback");
}

// 6. Streak flame chip in the desk nav list: a backing tile, a light variant, a solid variant.
{
  const css = strip(deskHome);
  assert.match(css, /\.dnav-flame\s*\{[^}]*border-radius:\s*999px/, "flame + count sit on their own chip");
  assert.match(css, /\.dnav-flame\s*\{[^}]*background:\s*rgba\(8, 10, 18/, "dark chip under the flame on dark themes");
  assert.match(css, /:is\(\[data-theme="light"\], \.theme-light\) \.dnav-flame\s*\{[^}]*background/, "light themes get a light chip");
  assert.match(css, /html:is\(\.a11y-solid, \.gd-lite\) \.dnav-flame\s*\{\s*background:\s*#/, "solid chip under Reduce Transparency / gd-lite");
}

// 7. Seamless window: one static blur layer under every panel.
{
  const rule = rulesOf(shell).find((r) => r.sel === "html.glass-desktop .app-root::before");
  assert.ok(rule, "the window blur layer exists");
  assert.match(rule.body, /position:\s*fixed/);
  assert.match(rule.body, /z-index:\s*-1/);
  assert.match(rule.body, /pointer-events:\s*none/);
  assert.match(rule.body, /backdrop-filter:\s*blur\(var\(--gd-blur-panel/);
  assert.doesNotMatch(rule.body, /animation|transition|will-change/, "static layer (idle CPU rule)");
  // A body background paints above a z-index -1 layer of the root stacking context, so the
  // aurora must live on <html> only and every glass-desktop body selector stays transparent.
  const bodyRules = rulesOf(shell).filter((r) => /^html\.glass-desktop/.test(r.sel) && r.sel.split(",").some((p) => /\bbody(\.electron-app)?\s*$/.test(p.trim())) && /background/.test(r.body));
  assert.ok(bodyRules.length >= 1, "glass-desktop body rules found");
  for (const r of bodyRules) assert.match(r.body, /background:\s*transparent !important/, `body stays transparent: ${r.sel}`);
  assert.doesNotMatch(shell, /body[^{,]*\{[^}]*--gd-aurora/, "no aurora on body");
}

// Very wide pictures (19 Dec 2026: a 1920 x 196 banner was letterboxed into a 2.5:1 box, 130 px of
// empty frame with the tick pill floating under the picture): the box follows the picture
// (lib/mediaBox.js) and the pill stays on a ~26 px high banner.
{
  const fm = read("frameless-media.css");
  assert.match(fm, /\.message-media-meta \{[^}]*bottom: clamp\(2px, calc\(\(100% - 20px\) \/ 2\), 8px\);/, "pill centred on a short picture");
  assert.match(fm, /\.message-bubble\.is-frameless \.message-media \.chat-media\.is-boxed \{[^}]*min-height: 24px;/, "frame tall enough for the pill");
}

console.log("framelessMedia.selftest.mjs: ok");
