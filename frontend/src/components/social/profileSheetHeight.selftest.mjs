// iPhone profile sheet height (owner report 30 Nov 2026): opened while the composer had the
// keyboard up, the sheet kept the keyboard-time viewport (`bottom: 0` against the short
// viewport iOS keeps reporting) and stopped mid-screen with the chat showing under it. The
// sheet must size itself from --vv-height, which useMobileKeyboard restores on close.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, "ProfileSheet.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const rule = (sel) => {
  const m = css.match(new RegExp(`(^|\\n)${sel.replace(/\./g, "\\.")}\\s*\\{([^}]*)\\}`));
  assert.ok(m, `${sel} rule exists`);
  return m[2];
};
const sheet = rule(".pfs-sheet");
assert.match(sheet, /height:\s*calc\(var\(--vv-height,\s*100dvh\)/, "sheet height follows --vv-height");
assert.match(sheet, /bottom:\s*auto/, "sheet is not anchored with bottom: 0");
assert.doesNotMatch(sheet, /bottom:\s*0\b/, "no bottom: 0 on the sheet");
const medium = rule(".pfs-sheet.is-medium");
assert.match(medium, /top:\s*calc\(var\(--vv-offset-top,\s*0px\)\s*\+\s*var\(--vv-height,\s*100dvh\)/, "medium sheet sits on the live viewport bottom");
const hook = readFileSync(join(here, "../../hooks/useMobileKeyboard.js"), "utf8");
assert.match(hook, /setProperty\("--vv-height"/, "useMobileKeyboard publishes --vv-height");
console.log("profileSheetHeight selftest ok");
