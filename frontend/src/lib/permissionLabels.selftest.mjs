// Every permission the role editor or the channel overrides modal can show has a real
// translated name in all 7 locales (owner report Dec 2026: "Timeout members",
// "Manage nicknames", CREATE_EVENTS, MANAGE_EVENTS, DEAFEN_MEMBERS showed raw / English).
import assert from "node:assert/strict";
import fs from "node:fs";
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const i18n = await import("../i18n/index.js");
const { permLabel } = await import("./permissionLabels.js");
const routes = fs.readFileSync(new URL("../../backend/routes/servers.js", import.meta.url), "utf8");
const block = (name) => routes.slice(routes.indexOf(name), routes.indexOf("];", routes.indexOf(name)));
const keys = new Set([...block("const EDITABLE_PERMISSION_KEYS").matchAll(/"([A-Z_]+)"/g)].map((m) => m[1]));
for (const m of routes.slice(routes.indexOf("const CHANNEL_OVERRIDE_KEYS"), routes.indexOf("};", routes.indexOf("const CHANNEL_OVERRIDE_KEYS"))).matchAll(/"([A-Z_]+)"/g)) keys.add(m[1]);
for (const loc of ["en", "tr", "de", "es", "fr", "ru", "pt-BR"]) {
  await i18n.ensureLocaleLoaded("en");
  await i18n.ensureLocaleLoaded(loc);
  for (const k of keys) {
    const label = permLabel((x) => i18n.translate(loc, x), k, k);
    assert.ok(label && label !== k && !/^[A-Z_]+$/.test(label), `${loc}: ${k} has no translated name`);
  }
}
console.log(`permissionLabels selftest ok (${keys.size} keys x 7 locales)`);
