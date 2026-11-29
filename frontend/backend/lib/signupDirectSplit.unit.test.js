"use strict";

// "Direct" split classifier (lib/signupDirectSplit.js) + in-app browser detection and the
// privacy-safe touch (lib/inAppBrowser.js, lib/signupTouch.js), with real user agents and
// referrers. Row shapes follow prod users rows (Nov 2026).
const test = require("node:test");
const assert = require("node:assert/strict");
const { directSubSource, aggregateSourceSplit, effectivePlatform, landingSection, DIRECT_SUBS } = require("./signupDirectSplit");
const { detectInAppBrowser } = require("./inAppBrowser");
const { sanitizeTouch, templatePath, parseInstallReferrer, buildSignupAttribution, mergeInstallIntoFirst, refHost } = require("./signupTouch");
const { buildUserAttributionColumns } = require("./signupAttribution");
const { resolvePlatform } = require("./signupSourceTaxonomy");

const UA = {
  instagramIos:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 334.0.4.32.98 (iPhone14,5; iOS 17_5; tr_TR; tr; scale=3.00; 1170x2532; 606385236)",
  instagramAndroid:
    "Mozilla/5.0 (Linux; Android 14; SM-S911B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0.6422.165 Mobile Safari/537.36 Instagram 334.0.0.42.95 Android (34/14; 450dpi; 1080x2340; samsung; SM-S911B; dm1q; qcom; tr_TR; 606385227)",
  tiktokIos:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_34.1.0 JsSdk/2.0 NetType/WIFI Channel/App Store ByteLocale/tr Region/TR ByteFullLocale/tr-TR isDarkMode/1 WKWebView/1 RevealType/Dialog BytedanceWebview/d8a21c6",
  tiktokAndroid:
    "Mozilla/5.0 (Linux; Android 13; Redmi Note 11 Build/TKQ1.221114.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.179 Mobile Safari/537.36 trill_340204 JsSdk/1.0 NetType/WIFI Channel/googleplay AppName/trill app_version/34.2.4 ByteLocale/tr BytedanceWebview/d8a21c6",
  facebookIos:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/466.0.0.36.106;FBBV/600000000;FBDV/iPhone14,2;FBMD/iPhone;FBSN/iOS;FBSV/17.5;FBSS/3;FBID/phone;FBLC/tr_TR;FBOP/5;FBRV/0]",
  facebookAndroid:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/127.0.6533.103 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/478.0.0.41.86;]",
  whatsappAndroid: "Mozilla/5.0 (Linux; Android 12; M2101K6G; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36 WhatsApp/2.24.1.6",
  xIos: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Twitter for iPhone/10.48",
  snapchatIos: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Snapchat/13.0.0.43 (like Safari/8618.2.12.10.4, panda)",
  discordIos: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Discord/231.0",
  telegramAndroid:
    "Mozilla/5.0 (Linux; Android 14; SM-A525F Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.71 Mobile Safari/537.36 Telegram-Android/10.14.5 (Samsung SM-A525F; Android 14; SDK 34; AVERAGE)",
  threadsIos: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Barcelona 289.0.0.77.109 (iPhone15,2; iOS 17_5; tr_TR; tr; scale=3.00)",
  googleApp: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/321.0.645939573 Mobile/15E148 Safari/604.1",
  safariIos: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  chromeIos: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.54 Mobile/15E148 Safari/604.1",
  chromeAndroid: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
  chromeWindows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  edgeWebView2: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  electron: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Descall/4.2.2 Chrome/130.0.6723.191 Electron/33.4.0 Safari/537.36",
  capacitorIos: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
  telegramBot: "TelegramBot (like TwitterBot)",
};

test("in-app browsers are named from the user agent; real browsers are not", () => {
  const want = {
    instagramIos: "instagram", instagramAndroid: "instagram", tiktokIos: "tiktok", tiktokAndroid: "tiktok",
    facebookIos: "facebook", facebookAndroid: "facebook", whatsappAndroid: "whatsapp", xIos: "x", snapchatIos: "snapchat",
    discordIos: "discord", telegramAndroid: "telegram", threadsIos: "threads", googleApp: "google_app",
    safariIos: "", chromeIos: "", chromeAndroid: "", chromeWindows: "", edgeWebView2: "", electron: "", telegramBot: "",
    // A bare WKWebView: an in-app browser that does not say which app.
    capacitorIos: "webview",
  };
  for (const [k, v] of Object.entries(want)) assert.equal(detectInAppBrowser(UA[k]), v, k);
  assert.equal(detectInAppBrowser("Mozilla/5.0 (Linux; Android 13; SM-G991B; wv) AppleWebKit/537.36 Version/4.0 Chrome/120 Mobile Safari/537.36"), "webview");
});

test("touches keep host, masked path, utm and click id names only", () => {
  const t = sanitizeTouch({
    referrer: "https://www.google.com.tr/search?q=ali+veli+descall&client=safari",
    landing_page: "https://descall.com/servers/join/AbC123xyz?ref=aliveli&utm_source=TikTok&utm_medium=bio&utm_campaign=ali@mail.com&gclid=Cj0KCQjw&ttclid=E.C.P.abc",
    landing_path: "/servers/join/AbC123xyz",
    in_app: "tiktok",
    captured_at: "2026-11-20T10:00:00Z",
  });
  assert.equal(t.ref_host, "google.com.tr");
  assert.equal(t.landing_path, "/servers/join/:id");
  assert.deepEqual(t.utm, { source: "tiktok", medium: "bio" }, "an e-mail never becomes a campaign");
  assert.deepEqual(t.click_ids, ["gclid", "ttclid"]);
  assert.equal(t.in_app, "tiktok");
  const json = JSON.stringify(t);
  assert.ok(!/Cj0KCQjw|aliveli|AbC123|ali\+veli|E\.C\.P/.test(json), "no ids, codes or names are kept");

  assert.equal(templatePath("/direct/mehmet/call/voice"), "/direct/:id");
  assert.equal(templatePath("/tr/blog/discord-vs-descall"), "/tr/blog/discord-vs-descall");
  assert.equal(templatePath("/servers/c3ef9ce0-79f2-44cb-bc63-eb8eb4737424/a318cb3e"), "/servers/:id");
  assert.equal(templatePath("/index.html"), "/index.html");
  assert.equal(templatePath("/@ali"), "/:id");
  assert.equal(refHost("android-app://com.google.android.gm/"), "android-app:com.google.android.gm");
  assert.equal(refHost("javascript:alert(1)"), "");
  // Our own locale redirect: the hop keeps the real referrer.
  const hop = sanitizeTouch({ referrer: "https://descall.com/", hop_referrer: "https://www.tiktok.com/", landing_path: "/tr", entry_path: "/" });
  assert.equal(hop.ref_host, "tiktok.com");
  assert.equal(hop.hop, true);
  assert.equal(hop.entry_path, "/");
});

test("legacy columns store presence only and no personal query", () => {
  const cols = buildUserAttributionColumns({
    attribution: {
      first: { gclid: "Cj0KCQjwRawId", utm_source: "google", utm_medium: "cpc", referrer: "https://www.google.com/search?q=secret", landing_page: "https://descall.com/register?ref=ali&gclid=Cj0KCQjwRawId&utm_source=google", landing_path: "/register" },
      last: { referrer: "https://descall.com/", hop_referrer: "https://www.instagram.com/", landing_page: "https://descall.com/tr", landing_path: "/tr" },
    },
    authMethod: "email",
  });
  assert.equal(cols.first_touch_source, "google_ads");
  assert.equal(cols.first_touch_gclid, "1");
  assert.equal(cols.first_touch_referrer, "https://google.com/");
  assert.equal(cols.first_touch_landing_page, "https://descall.com/register?gclid=1&utm_source=google");
  assert.equal(cols.last_touch_source, "instagram", "the hop referrer names the source behind our redirect");
});

test("Play install referrer: organic vs campaign, merged into an empty first touch", () => {
  assert.deepEqual(parseInstallReferrer("utm_source=google-play&utm_medium=organic"), { store: "google_play", organic: true, source: "google-play", medium: "organic" });
  const camp = parseInstallReferrer("utm_source=tiktok&utm_medium=paid&utm_campaign=launch_tr&gclid=abc");
  assert.equal(camp.organic, false);
  assert.deepEqual(camp.click_ids, ["gclid"]);
  assert.equal(parseInstallReferrer(""), null);
  const merged = mergeInstallIntoFirst({ landing_path: "/" }, camp);
  assert.equal(merged.utm_source, "tiktok");
  assert.equal(mergeInstallIntoFirst({ referrer: "https://google.com/" }, camp).utm_source, undefined, "a real web touch wins");
});

test("buildSignupAttribution: platform, in-app of the request, no UA stored", () => {
  const a = buildSignupAttribution({ attribution: { first: { landing_page: "https://descall.com/tr", referrer: "" } }, userAgent: UA.instagramIos, platform: "web_mobile" });
  assert.equal(a.v, 2);
  assert.equal(a.in_app, "instagram");
  assert.equal(a.platform, "web_mobile");
  assert.ok(!JSON.stringify(a).includes("Mozilla"));
  const app = buildSignupAttribution({ attribution: { first: { landing_path: "/" } }, userAgent: UA.capacitorIos, platform: "ios_app" });
  assert.equal(app.in_app, undefined, "our own iOS app is not an in-app browser");
  assert.equal(resolvePlatform({ clientPlatform: "tauri", userAgent: UA.edgeWebView2 }), "tauri_windows");
});

// --- the split ---------------------------------------------------------------------
const base = { first_touch_source: "direct", last_touch_source: "direct", signup_country: "TR" };
const pick = (row, opts) => directSubSource({ ...base, ...row }, opts).sub;

test("native apps (prod shapes: bare landing path, no referrer)", () => {
  assert.equal(pick({ first_touch_landing_page: "/index.html", signup_platform: "electron_windows", signup_os: "windows", signup_browser: "chrome" }), "app_windows");
  // Before the app sent its platform: bare path + OS.
  assert.equal(pick({ first_touch_landing_page: "/index.html", signup_os: "windows", signup_browser: "chrome", signup_device: "desktop" }), "app_windows");
  assert.equal(pick({ first_touch_landing_page: "/", signup_platform: "web_mobile", signup_os: "ios", signup_browser: "other", signup_device: "mobile" }), "app_ios");
  assert.equal(effectivePlatform({ first_touch_landing_page: "/", signup_os: "macos", signup_browser: "other" }), "ipad_app");
  assert.equal(pick({ first_touch_landing_page: "/", signup_platform: "tauri_windows", signup_os: "windows" }), "app_desktop_rust");
  assert.equal(pick({ first_touch_landing_page: "/", signup_platform: "android_app", signup_os: "android" }), "app_android");
  const play = directSubSource({ ...base, first_touch_landing_page: "/", signup_platform: "android_app", signup_attribution: { v: 2, install: { store: "google_play", organic: true } } });
  assert.equal(play.detail, "google_play");
});

test("invites win, also when the app consumed the invite after sign-up", () => {
  assert.equal(pick({ first_touch_landing_page: "/index.html", signup_platform: "electron_windows", joined_via_invite_code: "server:AbCd1234" }), "invite_server");
  assert.equal(pick({ first_touch_landing_page: "https://descall.com/tr", joined_via_invite_code: "group:x1y2" }), "invite_group");
  assert.equal(pick({ first_touch_landing_page: "https://descall.com/servers/join/:id" }), "invite_server");
  assert.equal(pick({ first_touch_landing_page: "https://descall.com/", referred_by: "u-1" }), "invite_friend");
  assert.equal(pick({ first_touch_landing_page: "https://descall.com/", signup_invite_kind: "vanity" }), "invite_vanity");
});

test("in-app browsers (new capture and the iPhone WKWebView heuristic for old rows)", () => {
  assert.equal(pick({ first_touch_landing_page: "https://descall.com/tr", signup_platform: "web_mobile", signup_attribution: { v: 2, in_app: "tiktok" } }), "inapp_tiktok");
  assert.equal(pick({ first_touch_landing_page: "https://descall.com/tr", signup_platform: "web_mobile", signup_attribution: { v: 2, first: { in_app: "instagram" } } }), "inapp_instagram");
  assert.equal(pick({ first_touch_landing_page: "https://descall.com/", signup_attribution: { in_app: "google_app" } }), "search_google");
  assert.equal(pick({ first_touch_landing_page: "https://descall.com/tr", signup_platform: "web_mobile", signup_os: "ios", signup_browser: "other", signup_device: "mobile" }), "inapp_unknown");
  assert.equal(pick({ first_touch_landing_page: "https://descall.com/tr", signup_platform: "web_mobile", signup_os: "ios", signup_browser: "safari", signup_device: "mobile" }), "typed");
});

test("recovered signals: last touch, redirect hop", () => {
  assert.equal(pick({ first_touch_landing_page: "https://descall.com/tr", last_touch_source: "google_organic", last_touch_referrer: "https://google.com/" }), "search_google");
  assert.equal(pick({ first_touch_landing_page: "https://descall.com/tr", last_touch_source: "chatgptcom", last_touch_referrer: "https://descall.com/" }), "ai_assistant");
  assert.equal(pick({ first_touch_landing_page: "https://descall.com/tr", signup_attribution: { v: 2, first: { ref_host: "steamcommunity.com", hop: true } } }), "site");
  assert.equal(pick({ first_touch_landing_page: "https://descall.com/", signup_attribution: { v: 2, last: { ref_host: "instagram.com" } } }), "social");
  // Last-touch view: the first touch is the "other" visit.
  assert.equal(pick({ first_touch_source: "google_organic", first_touch_referrer: "https://google.com/", last_touch_landing_page: "https://descall.com/register" }, { touch: "last" }), "search_google");
});

test("self-report, landing, and typed only without any signal", () => {
  assert.equal(pick({ first_touch_landing_page: "https://descall.com/tr", heard_about: "tiktok" }), "said_tiktok");
  assert.equal(pick({ first_touch_landing_page: "https://descall.com/tr", heard_about: "skipped" }), "typed");
  assert.equal(pick({ first_touch_landing_page: "https://descall.com/tr", first_touch_referrer: "https://descall.com/" }), "internal_nav");
  assert.equal(pick({ first_touch_landing_page: "https://descall.com/tr/download" }), "download_page");
  assert.equal(pick({ first_touch_landing_page: "https://descall.com/fr/blog/discord-vs-descall" }), "deep_link");
  assert.equal(pick({ first_touch_landing_page: "https://descall.com/" }), "typed");
  assert.equal(pick({ first_touch_landing_page: "https://descall.com/app" }), "typed");
  assert.equal(pick({}), "no_data");
  assert.equal(landingSection("/fr/blog/discord-vs-descall"), "/fr/blog");
  for (const subs of Object.values(DIRECT_SUBS)) for (const s of subs) assert.match(s, /^[a-z_]+$/);
});

test("aggregate: counts, shares, coverage, other by host", () => {
  const rows = [
    ...Array(5).fill({ ...base, first_touch_landing_page: "/index.html", signup_platform: "electron_windows", signup_os: "windows", heard_about: "ai_assistant" }),
    ...Array(3).fill({ ...base, first_touch_landing_page: "/", signup_platform: "ios_app", signup_os: "ios" }),
    { ...base, first_touch_landing_page: "https://descall.com/tr", joined_via_invite_code: "server:abcd" },
    { ...base, first_touch_landing_page: "https://descall.com/" },
    ...Array(4).fill({ first_touch_source: "google_organic", first_touch_referrer: "https://google.com/", first_touch_landing_page: "https://descall.com/tr" }),
    { first_touch_source: "other", first_touch_referrer: "https://steamcommunity.com/", first_touch_landing_page: "https://descall.com/tr" },
    { first_touch_source: "", first_touch_landing_page: null },
  ];
  const out = aggregateSourceSplit(rows);
  assert.equal(out.total, 16);
  const direct = out.sources.find((s) => s.key === "direct");
  assert.equal(direct.count, 10);
  assert.deepEqual(direct.subs.map((s) => [s.key, s.count]), [["app_windows", 5], ["app_ios", 3], ["invite_server", 1], ["typed", 1]]);
  assert.equal(direct.subs[0].pctOfDirect, 50);
  assert.deepEqual(direct.subs[0].heard, [{ key: "ai_assistant", count: 5 }]);
  assert.deepEqual(direct.subs[0].platforms, [{ key: "electron_windows", count: 5 }]);
  assert.equal(out.direct.explained, 9);
  assert.equal(out.direct.explainedPct, 90);
  assert.deepEqual(out.sources.find((s) => s.key === "other").hosts, [{ key: "steamcommunity.com", count: 1 }]);
  assert.equal(out.coverage.withSignal, 14, "typed + unknown have no signal");
  assert.equal(aggregateSourceSplit([]).total, 0);
});
