import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shouldPrefetchAppOnMarketing, afterLoadIdle } from "./marketingAppPrefetch.js";

assert.equal(shouldPrefetchAppOnMarketing(null), true);
assert.equal(shouldPrefetchAppOnMarketing({}), true);
assert.equal(shouldPrefetchAppOnMarketing({ connection: { effectiveType: "4g" } }), true);
assert.equal(shouldPrefetchAppOnMarketing({ connection: { effectiveType: "4g", saveData: true } }), false);
for (const t of ["slow-2g", "2g", "3g"]) assert.equal(shouldPrefetchAppOnMarketing({ connection: { effectiveType: t } }), false, t);
assert.equal(shouldPrefetchAppOnMarketing({ get connection() { throw new Error("x"); } }), true);

// Waits for load, then idle; fires once.
{
  const listeners = {};
  let idleCb = null;
  const win = {
    addEventListener: (n, fn) => { listeners[n] = fn; },
    requestIdleCallback: (fn) => { idleCb = fn; },
    setTimeout: () => 0,
  };
  let n = 0;
  afterLoadIdle(() => n++, { win, doc: { readyState: "interactive" } });
  assert.equal(n, 0);
  listeners.load();
  assert.equal(n, 0);
  idleCb();
  idleCb();
  assert.equal(n, 1);
}

// main.jsx: the marketing boot warms the App chunk only through this gate.
const main = readFileSync(new URL("../main.jsx", import.meta.url), "utf8");
const hydrate = main.slice(main.indexOf("m.hydrateMarketing();"), main.indexOf("marketing hydrate failed"));
assert.match(hydrate, /shouldPrefetchAppOnMarketing\(\)/);
assert.match(hydrate, /afterLoadIdle\(/);
console.log("marketingAppPrefetch selftest ok");
