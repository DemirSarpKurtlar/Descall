// Grouped settings rows (styles/settings-v3.css, components/settings/SettingsV3.jsx S3Row).
// A row with a subtitle (`.tall`) carries an explanation: Görünüm › "Şeffaflığı azalt" /
// "Hareketi azalt" and the desktop update status / badge hint. The subtitle used to be one
// line with an ellipsis, so at 390 px and in the 440 px desktop column it read
// "Cam yerine düz yüzey; eski bilgisayarlarda daha a..." and the rest was never visible.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, "settings-v3.css"), "utf8");

const rule = (sel) => {
  const re = new RegExp(`(^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`);
  const m = css.match(re);
  return m ? m[2] : null;
};

const tallSmall = rule(".s3-row.tall .lab small");
assert.ok(tallSmall, "a rule for the subtitle of a tall row exists");
assert.match(tallSmall, /white-space:\s*normal/, "tall-row subtitle wraps");
assert.ok(!/text-overflow:\s*ellipsis/.test(tallSmall), "tall-row subtitle is not cut with an ellipsis");
assert.ok(!/font-size:\s*\d+px/.test(tallSmall), "no literal px font size in the new rule");

const tall = rule(".s3-row.tall") || "";
assert.match(tall + (rule(".s3-row.tall ") || ""), /min-height:\s*60px/, "tall row keeps its minimum height");
assert.ok(/\.s3-row\.tall\s*\{[^}]*padding-top:\s*\d+px/.test(css), "a wrapped subtitle gets vertical padding");

// The plain (one-line) row title still truncates: the sidebar rows rely on it.
assert.match(rule(".s3-row .lab b") || "", /text-overflow:\s*ellipsis/);
console.log("settingsV3Rows.selftest: ok");
