// Accessibility guards (a11y / l10n pass, Nov 2026). Static checks over the source:
//   1. aria-label only on elements that can carry a name: a <div> or <span> with a label needs
//      a role (group, img, status, log ...); screen readers ignore the label otherwise.
//   2. No English words written into an aria-label template (`${n} unread`): the text has to
//      go through t() like every other label.
//   3. Reduced motion: the system setting stops CSS animations everywhere and Framer Motion
//      follows it (and the in-app switch) through ReducedMotionConfig at the root.
//   4. The message composer has an accessible name.
//   node src/components/a11y/a11yGuards.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const src = join(root, "src");
const read = (rel) => readFileSync(join(root, rel), "utf8");
const walk = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith(".jsx")) out.push(p);
  }
  return out;
};

const noRole = [];
const englishTemplate = [];
for (const file of walk(src)) {
  const rel = relative(root, file).split("\\").join("/");
  if (rel.startsWith("src/site/")) continue; // marketing pages, own checks
  const text = readFileSync(file, "utf8");
  // Opening tags spread over several lines (stops at the first ">", so arrow functions in
  // attributes end the match early instead of matching too much).
  for (const m of text.matchAll(/<(div|span)\b([^>]*)>/g)) {
    const attrs = m[2];
    if (!attrs.includes("\n") || !/\baria-label=/.test(attrs) || /\brole=|aria-hidden/.test(attrs)) continue;
    noRole.push(`${rel}:${text.slice(0, m.index).split("\n").length}`);
  }
  text.split("\n").forEach((line, i) => {
    if (/<(div|span)\b(?![^>]*\brole=)[^>]*\baria-label=/.test(line) && !/aria-hidden/.test(line)) noRole.push(`${rel}:${i + 1}`);
    for (const m of line.matchAll(/aria-label=\{`([^`]*)`\}/g)) {
      // Names and units that are the same in every language may stay.
      const literal = m[1].replace(/\$\{[^}]*\}/g, " ").replace(/\b(DesCoin|FPS|GIF|HD)\b/g, " ");
      if (/[A-Za-z]{3,}/.test(literal)) englishTemplate.push(`${rel}:${i + 1}: ${m[1]}`);
    }
  });
}
assert.deepEqual(noRole, [], "a <div>/<span> with aria-label needs a role (group, img, status, log)");
assert.deepEqual(englishTemplate, [], "aria-label templates must not contain untranslated words; use t()");

const s3 = read("src/styles/settings-v3.css");
assert.match(s3, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\*,\s*\*::before,\s*\*::after\s*\{[^}]*animation-duration: 0\.01ms !important;[^}]*transition-duration: 0\.01ms !important;/, "global reduced-motion rule for the system setting");
assert.match(s3, /html\.reduce-motion \*,/, "in-app reduce motion rule");
const main = read("src/main.jsx");
assert.match(main, /import\("\.\/components\/a11y\/ReducedMotionConfig\.jsx"\)/, "main.jsx loads ReducedMotionConfig");
assert.match(main, /<ReducedMotionConfig>[\s\S]*<RootApp \/>[\s\S]*<\/ReducedMotionConfig>/, "the app renders inside ReducedMotionConfig");
const rmc = read("src/components/a11y/ReducedMotionConfig.jsx");
assert.match(rmc, /reducedMotion=\{forced \? "always" : "user"\}/, "system setting by default, always with the in-app switch");

const composer = read("src/components/chat/MessageComposer.jsx");
assert.match(composer, /aria-label=\{composerLabel\}\s*\n\s*placeholder=/, "composer textarea has an accessible name");
assert.match(composer, /t\("a11y\.chat\.composerTo", \{ name: composerTarget \}\)/);

console.log("a11yGuards.selftest ok");
