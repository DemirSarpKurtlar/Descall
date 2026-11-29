// In-app browser detection: the client copy (src/lib/inAppBrowser.js) and the backend one
// (backend/lib/inAppBrowser.js) give the same answer; plus the capture additions in
// lib/attribution.js (click id names, in-app, redirect hop, install referrer, server payload).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { detectInAppBrowser, IN_APP_KEYS } from "./inAppBrowser.js";
import { captureVisit, collectSnapshotFromLocation, peekAttribution, readHop, saveInstallReferrer, toServerAttribution } from "./attribution.js";

const require = createRequire(import.meta.url);
const backend = require("../../backend/lib/inAppBrowser.js");

const FIXTURES = [
  ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 334.0.4.32.98 (iPhone14,5; iOS 17_5; tr_TR; tr; scale=3.00; 1170x2532; 606385236)", "instagram"],
  ["Mozilla/5.0 (Linux; Android 13; Redmi Note 11 Build/TKQ1.221114.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.179 Mobile Safari/537.36 trill_340204 JsSdk/1.0 BytedanceWebview/d8a21c6", "tiktok"],
  ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/466.0.0.36.106;FBBV/600000000]", "facebook"],
  ["Mozilla/5.0 (Linux; Android 12; M2101K6G; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36 WhatsApp/2.24.1.6", "whatsapp"],
  ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Twitter for iPhone/10.48", "x"],
  ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Snapchat/13.0.0.43 (like Safari/8618.2.12.10.4, panda)", "snapchat"],
  ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Discord/231.0", "discord"],
  ["Mozilla/5.0 (Linux; Android 14; SM-A525F; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.71 Mobile Safari/537.36 Telegram-Android/10.14.5 (Samsung SM-A525F; Android 14; SDK 34; AVERAGE)", "telegram"],
  ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1", ""],
  ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Descall/4.2.2 Chrome/130.0.6723.191 Electron/33.4.0 Safari/537.36", ""],
  ["", ""],
];
for (const [ua, want] of FIXTURES) {
  assert.equal(detectInAppBrowser(ua), want, ua.slice(0, 60));
  assert.equal(backend.detectInAppBrowser(ua), want, `backend: ${ua.slice(0, 60)}`);
}
assert.deepEqual(IN_APP_KEYS, backend.IN_APP_KEYS, "same app keys on both sides");

// Capture: click id names and the in-app browser of the visit.
const snap = collectSnapshotFromLocation({
  search: "?ttclid=E.C.P.raw&utm_source=tiktok",
  href: "https://descall.com/tr?ttclid=E.C.P.raw&utm_source=tiktok",
  pathname: "/tr",
  referrer: "",
  userAgent: FIXTURES[1][0],
});
assert.deepEqual(snap.click_ids, ["ttclid"]);
assert.equal(snap.in_app, "tiktok");

// The locale redirect kept the real referrer: used once, only while fresh.
const mem = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const ss = mem();
ss.setItem("descall:attribution:hop", JSON.stringify({ r: "https://www.google.com/", p: "/", t: Date.now() }));
const win = {
  location: { search: "", href: "https://descall.com/tr", pathname: "/tr" },
  document: { referrer: "https://descall.com/" },
  navigator: { userAgent: FIXTURES[8][0] },
  localStorage: mem(),
  sessionStorage: ss,
};
captureVisit(win);
const att = peekAttribution(win);
assert.equal(att.first.hop_referrer, "https://www.google.com/");
assert.equal(att.first.entry_path, "/");
assert.equal(ss.getItem("descall:attribution:hop"), null, "the hop is read once");
const stale = mem();
stale.setItem("descall:attribution:hop", JSON.stringify({ r: "https://www.google.com/", p: "/", t: Date.now() - 10 * 60 * 1000 }));
assert.equal(readHop(stale), null, "an old hop is ignored");

// Back from the Google sign-in screen: last touch is not overwritten.
captureVisit({ ...win, document: { referrer: "https://accounts.google.com/" }, location: { search: "", href: "https://descall.com/register", pathname: "/register" }, sessionStorage: mem() });
assert.equal(peekAttribution(win).last.landing_path, "/tr", "OAuth return keeps the last touch");

// Install referrer (Android app) rides along; saved once.
saveInstallReferrer({ referrer: "utm_source=youtube&utm_medium=video" }, win.localStorage);
saveInstallReferrer({ referrer: "utm_source=other" }, win.localStorage);
assert.deepEqual(peekAttribution(win).install, { referrer: "utm_source=youtube&utm_medium=video" });

// To the server: click ids by name only.
const server = toServerAttribution({ first: { gclid: "Cj0KCQjwRAW", landing_page: "https://descall.com/?gclid=Cj0KCQjwRAW&utm_source=google" }, last: null });
assert.equal(server.first.gclid, "1");
assert.deepEqual(server.first.click_ids, ["gclid"]);
assert.ok(!server.first.landing_page.includes("Cj0KCQjwRAW"));

console.log("inAppBrowser.selftest.mjs: ok");
