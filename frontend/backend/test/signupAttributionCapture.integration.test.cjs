"use strict";

/**
 * Sign-up touch capture end to end (Nov 2026, "direct" split): the real /auth router on a
 * fake Supabase writes users.signup_attribution and the privacy-safe legacy columns for
 *   1. e-mail sign-up from the Rust desktop app (clientPlatform "tauri"),
 *   2. e-mail sign-up in Instagram's in-app browser, behind our own locale redirect (hop),
 *   3. Google sign-up through the OAuth round trip: 428 first, then the same credential with
 *      Terms + date of birth; the return from accounts.google.com is never the source,
 *   4. the Android app with a Google Play campaign install referrer,
 *   5. a database without the 20261128c column (the account is still created).
 * No raw click id, user agent, IP or personal URL part may reach the row.
 */

process.env.PASSWORD_HIBP = "0";
process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.RESEND_API_KEY = "test-resend-key";
process.env.GOOGLE_CLIENT_ID = "selftest-client.apps.googleusercontent.com";

const path = require("path");
const http = require("http");
const Module = require("module");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const realFetch = global.fetch;
global.fetch = async (url, opts) => {
  if (url === "https://api.resend.com/emails") return { ok: true, json: async () => ({ id: "fake_email_id" }) };
  return realFetch(url, opts);
};

class OAuth2ClientMock {
  async verifyIdToken({ idToken }) {
    if (idToken !== "tok-oauth-new") throw new Error("bad token");
    return { getPayload: () => ({ sub: "g-oauth-new", email: "oauthnew@example.com", email_verified: true, name: "Oauth New" }) };
  }
}
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === "google-auth-library") return { OAuth2Client: OAuth2ClientMock };
  return origLoad.apply(this, arguments);
};

const fakeOpts = {};
const supabasePath = require.resolve("../db/supabase");
const fake = createFakeSupabase({ users: [] }, fakeOpts);
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const authRouter = require("../routes/auth");

const UA = {
  webview2: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  instagram:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 334.0.4.32.98 (iPhone14,5; iOS 17_5; tr_TR; tr; scale=3.00; 1170x2532; 606385236)",
  tiktokAndroid:
    "Mozilla/5.0 (Linux; Android 13; Redmi Note 11 Build/TKQ1.221114.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.179 Mobile Safari/537.36 trill_340204 JsSdk/1.0 NetType/WIFI ByteLocale/tr BytedanceWebview/d8a21c6",
  androidApp: "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/127.0.6533.103 Mobile Safari/537.36",
};

function assert(cond, msg) {
  if (!cond) throw new Error("FAIL: " + msg);
}

async function post(base, route, body, ua) {
  const res = await fetch(`${base}${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": ua || "node-test", "X-Forwarded-For": "203.0.113.77" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

const row = (username) => fake._tables.users.rows.find((u) => u.username === username);
const rowByEmail = (email) => fake._tables.users.rows.find((u) => u.email === email);
const signup = (username, extra = {}) => ({
  username,
  password: "correct-horse-battery-9",
  email: `${username}@example.com`,
  termsAccepted: true,
  birthDate: "2000-01-15",
  ...extra,
});

// The sign-up source columns (sessions keep their own device data and are not checked here).
const SOURCE_COL = /^(first_touch_|last_touch_|signup_(attribution|source_|platform|os|browser|device|country)|auth_method)/;
function noSecrets(r, label) {
  const picked = Object.fromEntries(Object.entries(r).filter(([k]) => SOURCE_COL.test(k)));
  const text = JSON.stringify(picked);
  const hit = text.match(/RAWCLICKID|203\.0\.113\.77|Mozilla\/5\.0|aliveli|AbCd1234|search\?q=/);
  assert(!hit, `${label}: no raw id, IP, UA or personal URL part stored (found ${hit && hit[0]} in ${text.slice(0, 600)})`);
}

async function run() {
  const app = express();
  app.set("trust proxy", true);
  app.use(express.json());
  app.set("io", { sockets: { sockets: new Map() } });
  app.use("/api/auth", authRouter);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/auth`;
  try {
    // 1. Rust desktop app: no web touch, the platform names the app.
    let r = await post(base, "/register", signup("rustapp", { clientPlatform: "tauri", attribution: { first: { landing_path: "/", landing_page: "", referrer: "", captured_at: "2026-11-28T09:00:00Z" } } }), UA.webview2);
    assert(r.status === 201, "tauri register: " + JSON.stringify(r.body));
    let u = row("rustapp");
    assert(u.signup_platform === "tauri_windows", `tauri platform (got ${u.signup_platform})`);
    assert(u.signup_attribution?.v === 2 && u.signup_attribution.platform === "tauri_windows", "signup_attribution written");
    assert(u.signup_source_group === "app_direct" && u.signup_source_sub === "desktop_rust", `desktop_rust sub (got ${u.signup_source_group}/${u.signup_source_sub})`);
    assert(!u.signup_attribution.in_app, "our own app is not an in-app browser");

    // 2. Instagram in-app browser behind the /  -> /tr locale redirect, with click ids.
    r = await post(
      base,
      "/register",
      signup("instauser", {
        clientPlatform: "web",
        attribution: {
          first: {
            referrer: "https://descall.com/",
            hop_referrer: "https://l.instagram.com/",
            entry_path: "/",
            landing_page: "https://descall.com/tr?utm_source=instagram&utm_medium=bio&fbclid=1&ref=aliveli",
            landing_path: "/tr",
            click_ids: ["fbclid"],
            in_app: "instagram",
            captured_at: "2026-11-28T09:10:00Z",
          },
          last: { referrer: "https://descall.com/", landing_page: "https://descall.com/servers/join/AbCd1234", landing_path: "/servers/join/AbCd1234", captured_at: "2026-11-28T09:12:00Z" },
        },
      }),
      UA.instagram,
    );
    assert(r.status === 201, "instagram register: " + JSON.stringify(r.body));
    u = row("instauser");
    const a = u.signup_attribution;
    assert(a.in_app === "instagram", "request UA names Instagram");
    assert(a.first.ref_host === "l.instagram.com" && a.first.hop === true, "hop referrer recovered: " + JSON.stringify(a.first));
    assert(a.first.landing_path === "/tr" && a.first.entry_path === "/", "landing and entry paths");
    assert(JSON.stringify(a.first.click_ids) === '["fbclid"]', "click id by name");
    assert(a.last.landing_path === "/servers/join/:id", "invite code masked in the last touch");
    assert(u.first_touch_source === "instagram", `legacy source names Instagram, not direct (got ${u.first_touch_source})`);
    assert(u.first_touch_fbclid === "1", "fbclid presence only");
    assert(u.last_touch_landing_page === "https://descall.com/servers/join/:id", `legacy last landing masked (got ${u.last_touch_landing_page})`);
    noSecrets(u, "instauser");

    // 3. Google OAuth round trip. The first call (no Terms / DOB) creates nothing, the client
    //    shows the Terms step and re-sends the same credential + the same attribution, whose
    //    last touch is the return from accounts.google.com.
    const oauthAttribution = {
      first: {
        referrer: "",
        landing_page: "https://descall.com/tr/blog/discord-vs-descall?ttclid=RAWCLICKID&utm_source=tiktok&utm_medium=paid",
        landing_path: "/tr/blog/discord-vs-descall",
        ttclid: "RAWCLICKID",
        in_app: "tiktok",
        captured_at: "2026-11-28T10:00:00Z",
      },
      last: { referrer: "https://accounts.google.com/", landing_page: "https://descall.com/register", landing_path: "/register", captured_at: "2026-11-28T10:03:00Z" },
    };
    const usersBefore = fake._tables.users.rows.length;
    r = await post(base, "/google", { credential: "tok-oauth-new", clientPlatform: "android", attribution: oauthAttribution }, UA.tiktokAndroid);
    assert(r.status === 428 && r.body.code === "google_signup_required", `OAuth first call asks for the sign-up step (got ${r.status})`);
    assert(fake._tables.users.rows.length === usersBefore, "nothing created before Terms + DOB");
    r = await post(base, "/google", { credential: "tok-oauth-new", clientPlatform: "web", termsAccepted: true, birthDate: "2000-02-03", attribution: oauthAttribution }, UA.tiktokAndroid);
    assert(r.status === 200 && r.body.isNewUser === true, "google sign-up after the Terms step: " + JSON.stringify(r.body).slice(0, 200));
    u = rowByEmail("oauthnew@example.com");
    assert(u, "google user stored");
    assert(u.auth_method === "google", "auth method google");
    assert(u.first_touch_source === "tiktok", `first touch survives the OAuth round trip (got ${u.first_touch_source})`);
    assert(u.last_touch_source === "direct", `the accounts.google.com return is not Google organic (got ${u.last_touch_source})`);
    assert(!u.last_touch_referrer, "OAuth referrer not stored");
    assert(u.signup_attribution.first.utm.source === "tiktok" && u.signup_attribution.first.click_ids.includes("ttclid"), "first touch v2 with click id name");
    assert(!u.signup_attribution.last?.ref_host, "no OAuth host in the v2 last touch");
    assert(u.signup_attribution.in_app === "tiktok", "TikTok webview from the request UA");
    assert(u.signup_attribution.first.landing_path === "/tr/blog/discord-vs-descall", "public blog path kept");
    noSecrets(u, "oauthnew");

    // 4. Android app, Play campaign install, no web touch: the campaign is the first touch.
    r = await post(
      base,
      "/register",
      signup("playcamp", {
        clientPlatform: "android",
        attribution: { first: { landing_path: "/", referrer: "", captured_at: "2026-11-28T11:00:00Z" }, install: { referrer: "utm_source=youtube&utm_medium=video&utm_campaign=launch_tr&gclid=RAWCLICKID" } },
      }),
      UA.androidApp,
    );
    assert(r.status === 201, "android register: " + JSON.stringify(r.body));
    u = row("playcamp");
    assert(u.signup_platform === "android_app", "android platform");
    assert(u.signup_attribution.install.source === "youtube" && u.signup_attribution.install.organic === false, "install referrer parsed");
    assert(u.first_touch_source === "google_ads" || u.first_touch_source === "youtube", `campaign install is not direct (got ${u.first_touch_source})`);
    assert(!u.signup_attribution.in_app, "the Android app's own WebView is not an in-app browser");
    noSecrets(u, "playcamp");

    // 5. Column not migrated yet: the account is created without it.
    fakeOpts.missingColumns = { users: ["signup_attribution"] };
    r = await post(base, "/register", signup("oldschema", { attribution: { first: { landing_page: "https://descall.com/", landing_path: "/" } } }), UA.webview2);
    assert(r.status === 201, "register without the column: " + JSON.stringify(r.body));
    u = row("oldschema");
    assert(u && !("signup_attribution" in u), "no signup_attribution on an old schema");
    assert(u.first_touch_source === "direct", "legacy columns still written");
    fakeOpts.missingColumns = {};

    console.log("signupAttributionCapture.integration.test.cjs: ok");
  } finally {
    server.close();
  }
  setTimeout(() => process.exit(0), 50).unref();
}

run().catch((err) => {
  console.error(err.stack || err.message);
  process.exit(1);
});
