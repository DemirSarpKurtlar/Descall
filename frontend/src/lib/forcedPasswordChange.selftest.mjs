// Run: node src/lib/forcedPasswordChange.selftest.mjs
// Temporary password from the Descall team: the login answer -> the "Yeni şifreni belirle"
// sheet (App.jsx), and the web site shell's hand-over through sessionStorage (15 minutes).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { forcedChangeFrom, isPasswordChangeRequired, stashForcedChange, takeForcedChange } from "./forcedPasswordChange.js";

function memStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
}

assert.equal(isPasswordChangeRequired({ token: "x" }), false);
assert.equal(isPasswordChangeRequired({ passwordChangeRequired: true }), false, "needs the token");
assert.equal(isPasswordChangeRequired(null), false);
assert.deepEqual(forcedChangeFrom({ passwordChangeRequired: true, changeToken: "ct", username: "kaan" }), { changeToken: "ct", username: "kaan" });
assert.deepEqual(forcedChangeFrom({ passwordChangeRequired: true, changeToken: "ct", username: 5 }), { changeToken: "ct", username: "" });

const s = memStore();
const t0 = 1_800_000_000_000;
assert.equal(stashForcedChange({ token: "session" }, s, t0), false, "a normal login stashes nothing");
assert.equal(s._m.size, 0);
assert.equal(stashForcedChange({ passwordChangeRequired: true, changeToken: "ct", username: "kaan" }, s, t0), true);
assert.deepEqual(takeForcedChange(s, t0 + 60_000), { changeToken: "ct", username: "kaan" });
assert.equal(takeForcedChange(s, t0 + 60_000), null, "taken once");
stashForcedChange({ passwordChangeRequired: true, changeToken: "ct" }, s, t0);
assert.equal(takeForcedChange(s, t0 + 16 * 60_000), null, "older than 15 minutes");
s.setItem("descall:pwChange", "{broken");
assert.equal(takeForcedChange(s, t0), null, "broken JSON");
assert.equal(takeForcedChange(undefined, t0), null, "no storage");

// Wiring: App shows the sheet while signed out; the web shell hands over to /direct.
const app = readFileSync(new URL("../App.jsx", import.meta.url), "utf8");
assert.match(app, /const forced = forcedChangeFrom\(data\);\s*if \(forced\) \{\s*setForcedPw\(forced\);/, "handleLogin opens the sheet");
assert.match(app, /useState\(\(\) => takeForcedChange\(\)\)/, "the hand-over is read at boot");
assert.equal((app.match(/\{forcedPwLayer\}/g) || []).length, 2, "over AuthView and the in-app marketing site");
const boot = readFileSync(new URL("../site/MarketingBoot.jsx", import.meta.url), "utf8");
assert.match(boot, /if \(stashForcedChange\(res\)\) \{\s*window\.location\.assign\("\/direct"\);/, "web shell hands over");
const sheet = readFileSync(new URL("../components/auth/ForcedPasswordChangeSheet.jsx", import.meta.url), "utf8");
assert.match(sheet, /createPortal\(/, "portal");
assert.match(sheet, /autoComplete="new-password"/, "password managers see a new password");
assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(sheet), "no emoji");
// Every authx.pwchange key the sheet uses exists in all seven languages.
const used = [...sheet.matchAll(/t\("authx\.pwchange\.([A-Za-z]+)"/g)].map((m) => m[1]);
assert.ok(used.length >= 10);
for (const loc of ["tr", "en", "de", "es", "fr", "pt-BR", "ru"]) {
  const mod = await import(new URL(`../i18n/locales/authx.${loc}.js`, import.meta.url).href);
  const cat = Object.values(mod)[0];
  for (const k of used) assert.ok(typeof cat.pwchange?.[k] === "string" && cat.pwchange[k].trim(), `${loc}: authx.pwchange.${k}`);
  assert.deepEqual(Object.keys(cat.pwchange).sort(), Object.keys((await import(new URL("../i18n/locales/authx.en.js", import.meta.url).href)).AUTHX_EN.pwchange).sort(), `${loc}: same keys`);
}

console.log("forcedPasswordChange.selftest: ok");
