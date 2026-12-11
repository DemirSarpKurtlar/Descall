// node src/lib/viewportMeta.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { isIosBrowser, viewportContentFor } from "./viewportMeta.js";

const FULL = "width=device-width, initial-scale=1.0, viewport-fit=cover, interactive-widget=resizes-content";
const NO_WIDGET = "width=device-width, initial-scale=1.0, viewport-fit=cover";
const UA = {
  iphoneSafari: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1",
  iphoneChrome: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0 Mobile/15E148 Safari/604.1",
  ipadDesktop: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15",
  android: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Mobile Safari/537.36",
  desktop: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36",
};

// Pure rule.
assert.equal(viewportContentFor(FULL, { userAgent: UA.iphoneSafari }), NO_WIDGET, "iPhone Safari drops resizes-content");
assert.equal(viewportContentFor(FULL, { userAgent: UA.iphoneChrome }), NO_WIDGET, "every iOS browser is WebKit");
assert.equal(viewportContentFor(FULL, { userAgent: UA.ipadDesktop, maxTouchPoints: 5 }), NO_WIDGET, "iPad asking for the desktop site");
assert.equal(viewportContentFor(FULL, { userAgent: UA.ipadDesktop, maxTouchPoints: 0 }), FULL, "a Mac keeps it");
assert.equal(viewportContentFor(FULL, { userAgent: UA.iphoneSafari, nativeApp: true }), FULL, "the iOS app keeps it (Swift relayout)");
assert.equal(viewportContentFor(FULL, { userAgent: UA.android }), FULL, "Android keeps it");
assert.equal(viewportContentFor(FULL, { userAgent: UA.desktop }), FULL);
assert.equal(isIosBrowser({ userAgent: UA.iphoneSafari }), true);
assert.equal(isIosBrowser({ userAgent: UA.android }), false);

// The inline script in index.html does the same before the first layout.
const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
const metaAt = html.indexOf('<meta name="viewport"');
assert.ok(metaAt > 0);
assert.ok(html.slice(metaAt, metaAt + 200).includes(FULL), "index.html still ships resizes-content for the app and Android");
const start = html.indexOf("<script>", metaAt);
const end = html.indexOf("</script>", start);
const inline = html.slice(start + "<script>".length, end);
assert.match(inline, /interactive-widget/, "the script right after the viewport meta is the iOS browser rule");

function run({ userAgent, maxTouchPoints = 0, nativeApp = false }) {
  const attrs = { content: FULL };
  const classes = new Set();
  const meta = { getAttribute: (k) => attrs[k], setAttribute: (k, v) => { attrs[k] = v; } };
  const window = nativeApp ? { Capacitor: { isNativePlatform: () => true } } : {};
  const ctx = {
    window,
    navigator: { userAgent, maxTouchPoints },
    document: {
      querySelector: (sel) => (sel === 'meta[name="viewport"]' ? meta : null),
      documentElement: { classList: { add: (c) => classes.add(c) } },
    },
  };
  vm.runInNewContext(inline, ctx);
  return { content: attrs.content, classes };
}
for (const [env, expected] of [
  [{ userAgent: UA.iphoneSafari }, NO_WIDGET],
  [{ userAgent: UA.iphoneChrome }, NO_WIDGET],
  [{ userAgent: UA.ipadDesktop, maxTouchPoints: 5 }, NO_WIDGET],
  [{ userAgent: UA.iphoneSafari, nativeApp: true }, FULL],
  [{ userAgent: UA.android }, FULL],
  [{ userAgent: UA.desktop }, FULL],
]) {
  const out = run(env);
  assert.equal(out.content, expected, `inline script: ${env.userAgent.slice(13, 40)} native=${Boolean(env.nativeApp)}`);
  assert.equal(out.content, viewportContentFor(FULL, env), "inline script and lib agree");
  assert.equal(out.classes.has("ios-browser-viewport"), expected === NO_WIDGET);
}

// The composer / attach sheet slide is the iOS app's only (Safari pans to the
// focused field while the keys come up; a sliding capsule was chased to the top).
const css = readFileSync(new URL("../styles/glass/chat.css", import.meta.url), "utf8");
const hook = readFileSync(new URL("../hooks/useMobileKeyboard.js", import.meta.url), "utf8");
const transitions = [...css.matchAll(/([^{}]+)\{[^}]*transition: bottom var\(--kb-anim-ms/g)].map((m) => m[1].trim());
assert.ok(transitions.length >= 2, "composer and attach sheet slide in the app");
for (const sel of transitions) assert.match(sel, /html\.glass-ui\.kb-native /, `only in the iOS app: ${sel}`);
assert.match(hook, /root\.classList\.toggle\("kb-native", native\)/);
assert.match(hook, /root\.classList\.remove\("kb-native"\)/);

console.log("viewportMeta selftest OK");
