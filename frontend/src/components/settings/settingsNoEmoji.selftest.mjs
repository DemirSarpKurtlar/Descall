// Owner rule: no emoji in the UI. Settings › Görünüm's live preview chat used a game-controller emoji and a thumbs-up emoji in
// de, es, fr, pt-BR and ru (tr / en were clean), so five languages showed emoji in Settings.
// Checks every settings string family that has its own catalog files plus the preview lines.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const here = dirname(fileURLToPath(import.meta.url));
const dir = join(here, "../../i18n/locales");
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\u{2B06}\u{2194}-\u{21AA}]/u;

// Settings v4 tab catalogs and the wallet / promo / first-week settings strings: no emoji at all.
const FAMILIES = /^(voiceTab|privacyTab|settingsProfileV4|settingsV4Account|profileMediaPicker|promo|shell)\./;
let checked = 0;
for (const f of readdirSync(dir)) {
  if (!FAMILIES.test(f)) continue;
  const text = readFileSync(join(dir, f), "utf8");
  text.split("\n").forEach((line, i) => {
    assert.ok(!EMOJI.test(line), `${f}:${i + 1} has an emoji: ${line.trim().slice(0, 90)}`);
  });
  checked += 1;
}
assert.ok(checked >= 10, `expected the settings catalogs, found ${checked}`);

// The big per-language catalogs carry the Görünüm preview lines inline.
for (const f of ["de.js", "es.js", "fr.js", "pt-BR.js", "ru.js", "en.js", "tr.js"]) {
  const text = readFileSync(join(dir, f), "utf8");
  for (const m of text.matchAll(/"previewMsg\d":\s*"([^"]*)"/g)) {
    assert.ok(!EMOJI.test(m[1]), `${f}: Görünüm preview line has an emoji: ${m[1]}`);
  }
}
console.log(`settingsNoEmoji.selftest: ok (${checked} catalogs)`);
