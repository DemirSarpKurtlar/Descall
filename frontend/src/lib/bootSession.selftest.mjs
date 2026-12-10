// Run: node src/lib/bootSession.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { optimisticSessionReady } from "./bootSession.js";

assert.equal(optimisticSessionReady({ token: "jwt", cachedUser: { id: "u1" } }), true);
assert.equal(optimisticSessionReady({ token: "", cachedUser: { id: "u1" } }), false, "no token → wait / login");
assert.equal(optimisticSessionReady({ token: "jwt", cachedUser: null }), false, "no cached user → wait for /auth/me");
assert.equal(optimisticSessionReady({ token: "jwt", cachedUser: {} }), false);
assert.equal(optimisticSessionReady({}), false);

const app = readFileSync(new URL("../App.jsx", import.meta.url), "utf8");
assert.match(app, /useState\(\(\) =>\s*optimisticSessionReady\(/, "App starts sessionChecked from the cached session");
const main = readFileSync(new URL("../main.jsx", import.meta.url), "utf8");
assert.match(main, /prefetchAppChunk\(\)\.catch/, "native/desktop boot prefetches App.jsx in parallel with the Keychain read");
assert.doesNotMatch(main, /const \[\{ default: AppBootSkeleton \}\] = await/, "no second sequential import wave");

// Phone apps and desktop shells start on "/": with a stored token they keep the boot skeleton
// until /auth/me answers, never the sign-in screen (the native launch splash faded onto it).
// The one exception: the sign-up card's last step (the passkey of a passwordless account)
// runs with the new token stored, and must stay on screen until it ends (4.3.5 bug).
assert.match(app, /getToken\(\) && !signupStepOpen && \(isAuthenticatedAppPath\(location\.pathname\) \|\| nativeOrDesktop\)/, "token on a phone or desktop shell keeps the skeleton, not AuthView");
assert.match(app, /setSignupStepOpen\(true\);\s*setToken\(reg\.token\)/, "the sign-up step flag is set before the token is stored");
assert.match(app, /finally \{\s*setSignupStepOpen\(false\);/, "and always cleared when the sign-up ends");
console.log("bootSession selftest ok");
