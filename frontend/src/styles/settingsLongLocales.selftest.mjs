// Settings in the long-word locales (de, pt-BR, ru, fr, es) at 390 px and in the desktop card.
// Found with a capture of every settings tab in all 7 languages (Dec 2026 night bug hunt):
//  1. iPhone sub page bar: "‹ Einstellungen" / "‹ Configurações" (wider than the 104 px the
//     absolutely positioned title left free) ran into the title ("EinstellungenBenachrichtigungen").
//  2. Bildirimler load-failed card: "Benachrichtigungseinstellungen" could not shrink, so
//     "Erneut versuchen" sat 88 px off the right edge of the phone.
//  3. Ses ve Görüntü status tiles: the foot text got 45 px next to "Nicht gefunden" and read
//     "Lautstär" / "Vorscha".
//  4. Gizlilik "Başkaları ne görüyor" segments: equal thirds cut "Servermitglied" to "Servermitgl...".
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, p), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Every declaration block whose selector list contains `sel` exactly, joined. */
const blocks = (css, sel) => {
  const out = [];
  const re = /([^{}]+)\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(css))) {
    if (m[1].split(",").map((s) => s.trim().replace(/\s+/g, " ")).includes(sel)) out.push(m[2]);
  }
  return out.join("\n");
};
const noPxFont = (css, name) => assert.ok(!/font-size:\s*\d+px/.test(css), `${name}: no literal px font size`);

// 1. Phone settings bar = 1fr · title · 1fr grid; the title is in the flow, the back label ellipsizes.
const glass = read("glass/settings.css");
const P = "html.glass-ui .user-settings.is-mobile.g-settings .us-main-header";
const bar = blocks(glass, `${P}:not(.s3-nav)`);
assert.match(bar, /display:\s*grid/, "sub page bar is a grid");
assert.match(bar, /grid-template-columns:\s*minmax\(0,\s*1fr\)\s+minmax\(0,\s*max-content\)\s+minmax\(0,\s*1fr\)/);
const title = blocks(glass, `${P}:not(.s3-nav) .us-mobile-title`);
assert.match(title, /position:\s*static/, "the title no longer floats over the back button");
assert.match(title, /grid-column:\s*2/);
assert.match(title, /text-overflow:\s*ellipsis/);
const back = blocks(glass, `${P}:not(.s3-nav) > .us-text-back`);
assert.match(back, /grid-column:\s*1/);
assert.match(back, /min-width:\s*0/);
assert.match(blocks(glass, `${P} .s3-back > span`), /text-overflow:\s*ellipsis/, "the back label shortens with an ellipsis");
assert.match(blocks(glass, `${P}:not(.s3-nav) > .us-mobile-title ~ *`), /grid-column:\s*3/, "Önizle / close stay on the right");
// The older rule (absolute, left/right 104px) must stay overridable: same selector plus :not() wins.
assert.match(glass, new RegExp(`${esc(P)} \\.us-mobile-title \\{[^}]*position:\\s*absolute`));

// 2. Notification center load-failed card wraps.
const rg = read("reengage.css");
assert.match(blocks(rg, ".rg-state-card"), /flex-wrap:\s*wrap/);
const rgText = blocks(rg, ".rg-state-card > div");
assert.match(rgText, /min-width:\s*0/);
assert.match(rgText, /overflow-wrap:\s*anywhere/);
assert.match(blocks(rg, ".rg-state-card > .rg-btn"), /flex:\s*none/);

// 3. Voice status tile foot keeps 64 px for its text and lets the chip wrap.
const voice = read("settings-v4-voice.css");
assert.match(blocks(voice, ".s4v-st-f"), /flex-wrap:\s*wrap/);
assert.match(blocks(voice, ".s4v-st-f small"), /flex:\s*1 1 64px/);
noPxFont(blocks(voice, ".s4v-st-f small"), "voice foot");

// 4. Privacy preview segments size from their labels.
const priv = read("settings-v4-privacy.css");
const seg = blocks(priv, ".s4g-pv-seg button");
assert.match(seg, /flex:\s*1 1 auto/, "segments grow from their label width");
assert.ok(!/flex:\s*1;/.test(seg), "no equal-thirds basis 0");

console.log("settingsLongLocales.selftest: ok");
