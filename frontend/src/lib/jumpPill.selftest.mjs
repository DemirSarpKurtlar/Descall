// node src/lib/jumpPill.selftest.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { floatingJumpHost, jumpPillLabel } from "./jumpPill.js";

const el = (classes, children = []) => {
  const node = { classList: { contains: (c) => classes.includes(c) }, children, parentElement: null };
  children.forEach((c) => { c.parentElement = node; });
  return node;
};
const docWith = (cls) => ({ documentElement: { classList: { contains: (c) => cls.includes(c) } } });

{
  const scroller = el(["messages-container"]);
  const composer = el(["composer-container"]);
  el(["main-panel", "is-floating-header"], [scroller, composer]);
  assert.equal(floatingJumpHost(scroller, docWith(["glass-desktop"])), composer, "floating glass desktop: composer container is the host");
  assert.equal(floatingJumpHost(scroller, docWith(["glass-ui"])), null, "phone glass keeps the round button");
  assert.equal(floatingJumpHost(null, docWith(["glass-desktop"])), null);
}
{
  const scroller = el(["messages-container"]);
  el(["main-panel"], [scroller, el(["composer-container"])]);
  assert.equal(floatingJumpHost(scroller, docWith(["glass-desktop"])), null, "no floating header: round button");
}
{
  const scroller = el(["messages-container"]);
  el(["main-panel", "is-floating-header"], [scroller]);
  assert.equal(floatingJumpHost(scroller, docWith(["glass-desktop"])), null, "no composer (read-only channel): round button");
}
{
  const inner = el(["message-list"]);
  el(["main-panel", "is-floating-header"], [inner, el(["composer-container"])]);
  assert.equal(floatingJumpHost(inner, docWith(["glass-desktop"])), null, "only the panel's own messages-container scroller");
}

assert.deepEqual(jumpPillLabel(0), { key: "chatx.jumpLatest", vars: undefined });
assert.deepEqual(jumpPillLabel(1), { key: "chatx.newMessagesPill", vars: { count: 1 } });
assert.deepEqual(jumpPillLabel(250), { key: "chatx.newMessagesPillMany", vars: undefined });

// The CSS that the pill and the fade depend on.
const css = fs.readFileSync(new URL("../styles/glass-desktop/floatingHeader.css", import.meta.url), "utf8");
assert.match(css, /mask-image:\s*linear-gradient\(to bottom, #000 0, #000 calc\(100% - var\(--composer-float-h, 92px\) - 12px\), transparent calc\(100% - var\(--composer-float-h, 92px\) \+ 18px\)\)/, "list fades from 12px above to 18px below the composer top");
assert.match(css, /padding-bottom: calc\(var\(--composer-float-h, 92px\) - 14px\)/, "last message sits 32px above the field");
assert.match(css, /\.message-list > \.message-list-end \{\s*margin-top: -16px;/, "end marker adds no flex gap");
assert.match(css, /\.msg-jump-pill \{/, "pill styles");
const list = fs.readFileSync(new URL("../components/chat/MessageList.jsx", import.meta.url), "utf8");
assert.match(list, /className="message-list-end"/);
assert.match(list, /className="msg-jump-pill"/);
for (const lang of ["tr", "en"]) {
  const src = fs.readFileSync(new URL(`../i18n/locales/chatx.${lang}.js`, import.meta.url), "utf8");
  assert.match(src, /newMessagesPill:/, `${lang} pill count label`);
  assert.match(src, /jumpLatest:/, `${lang} pill plain label`);
  assert.match(src, /newMessagesPillMany:/, `${lang} pill 99+ label`);
}
console.log("jumpPill selftest: ok");
