// Owner report (Dec 2026): during a call the Electron cookie bar could not be accepted.
// The full-screen CallOverlay makes the page behind it inert, and the cookie bar (a body
// portal at z 12000, drawn above the call at z 10000) went inert with it. The call must
// leave both the title bar and the cookie bar usable.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inertOutside } from "../lib/inertOutside.js";

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, "CallOverlay.jsx"), "utf8");
const keep = src.match(/const CALL_INERT_KEEP = "([^"]+)";/)?.[1];
assert.ok(keep, "CallOverlay names the layers it keeps usable");
assert.match(src, /inertOutside\(el, CALL_INERT_KEEP\)/, "the full-screen call passes its keep list");

const css = readFileSync(join(here, "..", "site", "cookie-consent.css"), "utf8");
assert.match(css, /\.dc-consent \{[^}]*z-index: 12000;/, "cookie bar layer");
assert.match(src, /dc-consent/, "keep list covers the cookie bar");

// Tiny DOM: class-only selectors, comma lists.
const mk = (tag, cls = "") => {
  const n = {
    tagName: tag, inert: false, children: [], parentElement: null, ownerDocument: null,
    matches: (sel) => sel.split(",").map((s) => s.trim()).some((s) => s === `.${cls}`),
    querySelector: (sel) => (function find(x) { for (const c of x.children) { if (c.matches(sel)) return c; const f = find(c); if (f) return f; } return null; })(n),
    contains: (o) => { for (let p = o; p; p = p.parentElement) if (p === n) return true; return false; },
    append(...cs) { for (const c of cs) { c.parentElement = n; n.children.push(c); } return n; },
  };
  return n;
};
const body = mk("BODY");
const titlebarHost = mk("DIV").append(mk("DIV", "titlebar"));
const root = mk("DIV", "root");
const consent = mk("DIV", "dc-consent");
const call = mk("DIV", "call-overlay");
const toasts = mk("DIV", "t2-stack");
root.append(mk("DIV", "app-root"), toasts);
body.append(titlebarHost, root, consent, call);
const doc = { body };
for (const n of [body, titlebarHost, titlebarHost.children[0], root, ...root.children, consent, call]) n.ownerDocument = doc;

const restore = inertOutside(call, keep);
assert.equal(consent.inert, false, "the cookie bar stays clickable during a call");
assert.equal(titlebarHost.children[0].inert, false, "the title bar stays usable");
assert.equal(root.children[0].inert, true, "the app behind the call is inert");
// User report (21 Dec 2026): "X is online" showed over a call, but neither its close x nor its
// Mesaj button took a click, because the toast stack went inert with the page.
assert.equal(root.inert, false, "the toast stack's host is not inert");
assert.equal(toasts.inert, false, "toasts stay clickable during a call");
restore();
assert.equal(root.children[0].inert, false, "restore undoes it");

// The default keep list (other modals) is unchanged.
inertOutside(call)();

console.log("callOverlayConsent selftest ok");
