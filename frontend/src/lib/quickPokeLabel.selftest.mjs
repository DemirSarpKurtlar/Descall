// The emoji panel "Dürt" quick button must never cut its label (owner report, Dec 2026:
// "D... seriye say..."). Label and note are stacked and wrap instead of an ellipsis.
// Run: node frontend/src/lib/quickPokeLabel.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(join(root, "styles/messaging-phase4.css"), "utf8");
const jsx = readFileSync(join(root, "components/streaks/PokeButton.jsx"), "utf8");

const rule = (sel) => {
  const at = css.indexOf(`${sel} {`);
  assert.ok(at >= 0, `missing ${sel}`);
  return css.slice(at, css.indexOf("}", at));
};
for (const sel of [".ds-quick-l", ".ds-quick-s"]) {
  const r = rule(sel);
  assert.ok(!/nowrap|ellipsis/.test(r), `${sel} must wrap, not cut`);
}
assert.ok(/flex-direction:\s*column/.test(rule(".ds-quick-t")), "label and note are stacked");
const t = jsx.indexOf('className="ds-quick-t"');
assert.ok(t > 0 && jsx.indexOf('className="ds-quick-l"', t) > t && jsx.indexOf('className="ds-quick-s"', t) > t, "label and note live in the stacked column");
// The own poke card lines up with the message content like every other bubble.
const streak = readFileSync(join(root, "styles/dm-streak-surfaces.css"), "utf8");
const own = streak.slice(streak.indexOf(".dms-pokecard.is-own {"), streak.indexOf("}", streak.indexOf(".dms-pokecard.is-own {")));
assert.ok(!/margin(-left|-inline-start)?:[^;]*auto/.test(own), "own poke card is not pushed right");
console.log("quickPokeLabel.selftest ok");
