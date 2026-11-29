// Phone connection pill: state + timing rules and the wiring (App -> AppLayout -> pill).
// Run: node src/lib/connectionPill.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CONNECTION_PILL_BACK_MS,
  CONNECTION_PILL_DELAY_MS,
  CONNECTION_PILL_TEXT,
  connectionPillKind,
  nextConnectionPill,
} from "./connectionPill.js";

// Live state.
assert.equal(connectionPillKind({ online: false }), "offline", "no network wins");
assert.equal(connectionPillKind({ online: false, connected: true, everConnected: true }), "offline");
assert.equal(connectionPillKind({ online: true, connected: false, everConnected: false }), null, "first connect: boot covers it");
assert.equal(connectionPillKind({ online: true, connected: false, everConnected: true }), "reconnecting");
assert.equal(connectionPillKind({ online: true, connected: true, everConnected: true }), null);

// A short drop (background resume, node switch) never shows anything.
let r = nextConnectionPill({ shown: null, kind: "reconnecting", downForMs: 300 });
assert.deepEqual(r, { shown: null, wait: CONNECTION_PILL_DELAY_MS - 300 });
r = nextConnectionPill({ shown: null, kind: null });
assert.deepEqual(r, { shown: null, wait: null }, "recovered before the delay: no Back online either");

// A real drop shows after the delay and follows the state.
r = nextConnectionPill({ shown: null, kind: "offline", downForMs: CONNECTION_PILL_DELAY_MS });
assert.equal(r.shown, "offline");
r = nextConnectionPill({ shown: "offline", kind: "reconnecting", downForMs: 0 });
assert.deepEqual(r, { shown: "reconnecting", wait: null }, "offline -> reconnecting at once");

// Recovery: Back online for a while, then gone.
r = nextConnectionPill({ shown: "reconnecting", kind: null });
assert.deepEqual(r, { shown: "back", wait: CONNECTION_PILL_BACK_MS });
r = nextConnectionPill({ shown: "back", kind: null, sinceBackMs: 500 });
assert.deepEqual(r, { shown: "back", wait: CONNECTION_PILL_BACK_MS - 500 }, "idempotent re-ask keeps it");
r = nextConnectionPill({ shown: "back", kind: null, sinceBackMs: CONNECTION_PILL_BACK_MS });
assert.deepEqual(r, { shown: null, wait: null });

// A new short drop during Back online keeps Back online until the delay passes.
r = nextConnectionPill({ shown: "back", kind: "reconnecting", downForMs: 200 });
assert.equal(r.shown, "back");
r = nextConnectionPill({ shown: "back", kind: "reconnecting", downForMs: CONNECTION_PILL_DELAY_MS + 1 });
assert.equal(r.shown, "reconnecting");

// Strings exist in all 7 locales (flat app keys).
for (const lang of ["tr", "en", "de", "es", "pt-BR", "ru", "fr"]) {
  const src = readFileSync(new URL(`../i18n/locales/${lang}.js`, import.meta.url), "utf8");
  for (const key of Object.values(CONNECTION_PILL_TEXT)) {
    assert.ok(src.includes(`${JSON.stringify(key)}:`), `${lang}: ${key}`);
  }
}

// Wiring.
const app = readFileSync(new URL("../App.jsx", import.meta.url), "utf8");
assert.match(app, /socketConnected=\{isConnected\}/, "App passes the socket state");
const layout = readFileSync(new URL("../components/layout/AppLayout.jsx", import.meta.url), "utf8");
assert.match(layout, /\{isMobile && me \? <ConnectionPill connected=\{socketConnected\} \/> : null\}/, "phone layout renders the pill");
const css = readFileSync(new URL("../styles/connection-pill.css", import.meta.url), "utf8");
assert.match(css, /\.conn-pill \{[^}]*pointer-events: none;/, "never takes a tap");
assert.match(css, /\.app-root\.in-conversation \.conn-pill \{[^}]*top: calc\(env\(safe-area-inset-top, 0px\) \+ 52px\);/, "under the header in a chat");
assert.doesNotMatch(css, /[\u{1F300}-\u{1FAFF}]/u, "no emoji");
// Desktop / web chat (messaging polish, 29 Nov 2026): the same pill above the composer.
assert.match(layout, /<ChatPanel\s+socketConnected=\{socketConnected\}/, "AppLayout hands the socket state to the chat");
const panel = readFileSync(new URL("../components/layout/ChatPanel.jsx", import.meta.url), "utf8");
assert.ok(panel.includes('{!isMobile ? <ConnectionPill connected={socketConnected} className="in-composer" /> : null}'), "ChatPanel shows it in the composer off the phone (one pill per screen)");
assert.match(css, /\.composer-container > \.conn-pill\.in-composer \{[^}]*position: absolute;[^}]*bottom: calc\(100% \+ 4px\);/, "in the typing pill's slot");
assert.match(css, /\.conn-pill\.in-composer\.is-on ~ \.chat-typing-bar \{\s*visibility: hidden;/, "the typing pill steps aside");
console.log("connectionPill selftest ok");
