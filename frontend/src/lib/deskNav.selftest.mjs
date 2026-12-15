// node src/lib/deskNav.selftest.mjs
import assert from "node:assert/strict";
import { DESK_NAV_TABLETS, deskNavColumn, deskNavEnabled, deskNavHomeRow, readDeskNavOverride } from "./deskNav.js";
import { readDeviceLayout } from "./deviceLayout.js";
import { initGlassDesktop } from "./glassDesktop.js";
import { isTauriShell } from "./desktopShell.js";

const store = (v) => ({ getItem: () => v });

// Owner rule: Tauri desktop only, never phones.
assert.equal(deskNavEnabled({ tauri: true, isMobile: false, glassDesktop: true }), true);
assert.equal(deskNavEnabled({ tauri: false, isMobile: false, glassDesktop: true }), false, "Electron / web keep the old nav");
assert.equal(deskNavEnabled({ tauri: true, isMobile: true, glassDesktop: true }), false, "phone layout never changes");
assert.equal(deskNavEnabled({ tauri: true, isMobile: true, glassDesktop: true, override: "on" }), false, "override cannot reach phones");
assert.equal(deskNavEnabled({ tauri: true, isMobile: false, glassDesktop: false }), false, "needs the glass desktop theme");
assert.equal(deskNavEnabled({ tauri: true, isMobile: false, glassDesktop: true, override: "off" }), false);
assert.equal(deskNavEnabled({ tauri: false, isMobile: false, glassDesktop: true, override: "on" }), true);

// Tablets (owner: "tabletler için de öyle olsun"): on since the 4.5.0 rollout.
assert.equal(DESK_NAV_TABLETS, true, "4.5.0 rollout: tablets get the new desktop nav");
assert.equal(deskNavEnabled({ tablet: true, glassDesktop: true }), true, "tablets on by default since 4.5.0");
assert.equal(deskNavEnabled({ tablet: true, glassDesktop: true, tabletsOn: false }), false, "the switch still decides");
assert.equal(deskNavEnabled({ tablet: true, glassDesktop: true, tabletsOn: true }), true);
assert.equal(deskNavEnabled({ tablet: true, glassDesktop: true, override: "on" }), true);
assert.equal(deskNavEnabled({ tablet: true, glassDesktop: true, tabletsOn: true, override: "off" }), false);
assert.equal(deskNavEnabled({ tablet: true, isMobile: true, glassDesktop: true, tabletsOn: true }), false, "phone layout on a small tablet window stays");

// The whole chain useDeskNav runs, on real device facts and with NO `descall:desknav` override
// (4.5.0 follow-up: an iPad emulation looked off without the override). Each device is a fake
// window: deviceLayout (tablet / phone layout) -> glassDesktop gate (html.glass-desktop) ->
// deskNavEnabled. Remote desktopGlass flag as production serves it (cached "1"), or not cached.
const IPAD_UA = "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const MAC_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const ANDROID_TABLET_UA = "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const ANDROID_PHONE_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
function fakeWindow({ ua, touch = 0, w, h, native = null, remote = "1" }) {
  const classes = new Set();
  const ls = new Map(remote == null ? [] : [["descall:glass-desktop-remote", remote]]);
  return {
    navigator: { userAgent: ua, maxTouchPoints: touch, hardwareConcurrency: 8 },
    screen: { width: w, height: h },
    innerWidth: w,
    innerHeight: h,
    location: { pathname: "/direct", search: "", href: "https://descall.com/direct" },
    history: { state: null, replaceState() {} },
    localStorage: { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) },
    document: { hidden: false, visibilityState: "visible", documentElement: { classList: { contains: (c) => classes.has(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) } } },
    addEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    ...(native ? { Capacitor: { getPlatform: () => native, isNativePlatform: () => true } } : {}),
  };
}
/** What useDeskNav decides for this window (hooks/useDeskNav.js, without React). */
function deskNavFor(win) {
  const glassDesktop = initGlassDesktop(win);
  const layout = readDeviceLayout(win);
  return deskNavEnabled({ tauri: isTauriShell(win), tablet: layout.tablet, isMobile: layout.phoneLayout, glassDesktop, override: readDeskNavOverride(win.localStorage) });
}
const DEVICES = [
  // [label, facts, expected]
  ["iPad Safari, iPad UA, landscape", { ua: IPAD_UA, touch: 5, w: 1180, h: 820 }, true],
  ["iPad Safari, iPad UA, portrait", { ua: IPAD_UA, touch: 5, w: 820, h: 1180 }, true],
  ["iPadOS Safari desktop UA, landscape", { ua: MAC_UA, touch: 5, w: 1180, h: 820 }, true],
  ["iPadOS Safari desktop UA, portrait", { ua: MAC_UA, touch: 5, w: 820, h: 1180 }, true],
  ["iPad app (Capacitor iOS), landscape", { ua: MAC_UA, touch: 5, w: 1180, h: 820, native: "ios" }, true],
  ["iPad app (Capacitor iOS), portrait", { ua: MAC_UA, touch: 5, w: 820, h: 1180, native: "ios" }, true],
  ["iPad app, remote flag not cached yet", { ua: MAC_UA, touch: 5, w: 1180, h: 820, native: "ios", remote: null }, true],
  ["Android tablet browser", { ua: ANDROID_TABLET_UA, touch: 10, w: 1280, h: 800 }, true],
  ["Android tablet app", { ua: ANDROID_TABLET_UA, touch: 10, w: 1280, h: 800, native: "android" }, true],
  ["iPhone Safari", { ua: IPHONE_UA, touch: 5, w: 390, h: 844 }, false],
  ["iPhone app", { ua: IPHONE_UA, touch: 5, w: 390, h: 844, native: "ios" }, false],
  ["Android phone app", { ua: ANDROID_PHONE_UA, touch: 10, w: 412, h: 915, native: "android" }, false],
  ["iPad mini portrait (744 pt = phone layout)", { ua: IPAD_UA, touch: 5, w: 744, h: 1133 }, false],
  ["Mac Safari (no touch): plain desktop web, old nav", { ua: MAC_UA, touch: 0, w: 1440, h: 900 }, false],
  ["remote desktopGlass off: no glass, no new nav", { ua: IPAD_UA, touch: 5, w: 1180, h: 820, remote: "0" }, false],
];
for (const [label, facts, expected] of DEVICES) {
  assert.equal(deskNavFor(fakeWindow(facts)), expected, `${label}: desk nav ${expected ? "on" : "off"} without the override`);
}
// Emulation trap (why an iPad looked off): Playwright's hasTouch reports maxTouchPoints = 1, and
// the iPadOS desktop UA with fewer than 2 touch points is a Mac (every real iPad reports 5).
// e2e/deskNav/run.cjs sets 5 through CDP (Emulation.setTouchEmulationEnabled).
assert.equal(deskNavFor(fakeWindow({ ua: MAC_UA, touch: 1, w: 1180, h: 820 })), false, "Mac UA + 1 touch point reads as a Mac");

assert.equal(readDeskNavOverride(store("1")), "on");
assert.equal(readDeskNavOverride(store("0")), "off");
assert.equal(readDeskNavOverride(store(null)), "");
assert.equal(readDeskNavOverride({ getItem() { throw new Error("blocked"); } }), "");

assert.equal(deskNavColumn({ activeView: "servers", activeServer: { id: "s1" } }), "server");
assert.equal(deskNavColumn({ activeView: "servers", activeServer: null }), "home");
assert.equal(deskNavColumn({ activeView: "chat", activeServer: { id: "s1" } }), "home");

assert.equal(deskNavHomeRow({ activeView: "friends" }), "friends");
assert.equal(deskNavHomeRow({ activeView: "activity" }), "friends");
assert.equal(deskNavHomeRow({ activeView: "calls" }), "friends");
assert.equal(deskNavHomeRow({ activeView: "calls", conversationOpen: true }), "");
assert.equal(deskNavHomeRow({ activeView: "chat", startOn: true }), "start");
assert.equal(deskNavHomeRow({ activeView: "chat", startOn: true, conversationOpen: true }), "");
assert.equal(deskNavHomeRow({ activeView: "chat", startOn: false }), "");
assert.equal(deskNavHomeRow({ activeView: "invite" }), "invite");
assert.equal(deskNavColumn({ activeView: "invite", activeServer: { id: "s1" } }), "home");

console.log("deskNav selftest ok");
