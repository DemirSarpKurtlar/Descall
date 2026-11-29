// Selftest: connection pill above the composer (messaging polish, 29 Nov 2026).
//   node frontend/src/lib/connectionStrip.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { connectionStripPhase, CONN_LOST_DELAY_MS, CONN_BACK_MS } from "./connectionStrip.js";

// Phases: down -> lost; back up after a shown drop -> back; a drop that was never shown stays ok.
assert.equal(connectionStripPhase("ok", { up: false }), "lost");
assert.equal(connectionStripPhase("back", { up: false }), "lost");
assert.equal(connectionStripPhase("lost", { up: true }), "back");
assert.equal(connectionStripPhase("ok", { up: true }), "ok", "a short blip never says Reconnected");
assert.equal(connectionStripPhase("back", { up: true }), "back");
assert.ok(CONN_LOST_DELAY_MS >= 1000 && CONN_LOST_DELAY_MS <= 3000, "short network hand-overs show nothing");
assert.ok(CONN_BACK_MS >= 1000 && CONN_BACK_MS <= 3000);

const here = dirname(fileURLToPath(import.meta.url));
const strip = readFileSync(join(here, "../components/chat/ConnectionStrip.jsx"), "utf8");
assert.ok(strip.includes('role="status"') && strip.includes('aria-live="polite"'), "announced politely");
assert.ok(strip.includes('reason === "io client disconnect"'), "a sign-out never shows the pill");
assert.ok(/socket\.off\?\.\("disconnect", onDown\)/.test(strip), "listeners are removed");
const panel = readFileSync(join(here, "../components/layout/ChatPanel.jsx"), "utf8");
assert.ok(panel.includes("<ConnectionStrip socket={socket} />"), "ChatPanel mounts the pill in the composer");
const css = readFileSync(join(here, "../styles.css"), "utf8");
assert.ok(css.includes(".composer-container > .chat-conn-bar ~ .chat-typing-bar { visibility: hidden; }"), "typing pill steps aside");
assert.ok(/@media \(prefers-reduced-motion: reduce\) \{\s*\.chat-conn-spin \{ animation: none; \}/.test(css), "no spin with Reduce Motion");

// Every UI language has the three strings.
const loc = join(here, "../i18n/locales");
for (const f of ["chatx.tr.js", "chatx.en.js"]) {
  const src = readFileSync(join(loc, f), "utf8");
  for (const k of ["connOffline", "connReconnecting", "connBack"]) assert.match(src, new RegExp(`\\n  ${k}: "[^"]+",`), `${f} ${k}`);
}
for (const l of ["de", "es", "pt-BR", "fr", "ru"]) {
  const src = readFileSync(join(loc, `${l}.js`), "utf8");
  const block = src.slice(src.indexOf('  "chatx": {'), src.indexOf("\n  },", src.indexOf('  "chatx": {')));
  for (const k of ["connOffline", "connReconnecting", "connBack"]) assert.match(block, new RegExp(`"${k}": "[^"]+"`), `${l} ${k}`);
}
console.log("connectionStrip selftest OK");
