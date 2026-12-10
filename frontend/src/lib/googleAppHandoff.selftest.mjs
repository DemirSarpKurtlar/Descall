/**
 * Run: node frontend/src/lib/googleAppHandoff.selftest.mjs
 * iPhone "Google ile devam et" through Safari (lib/googleAppHandoff.js): PKCE pair, the page's
 * Google address (nonce = state = challenge), the fragment it comes back with, the
 * descall://auth/google callback, the app-side run with a fake plugin, and the wiring that only
 * shows on a device (Swift plugin in the Xcode project and registered, page routed on
 * descall.com, not claimed as a universal link).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash, webcrypto } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  GOOGLE_HANDOFF_PATH,
  HANDOFF_ROUTES,
  base64url,
  callbackUrl,
  challengeFromSearch,
  googleAuthUrl,
  handoffStartUrl,
  isValidChallenge,
  makePkcePair,
  parseCallbackUrl,
  parseGoogleReturn,
  runNativeGoogleSignIn,
} from "./googleAppHandoff.js";
import { isGoogleAppHandoffOffered, isGoogleSignInButtonOffered, isGoogleSignInOffered } from "./googleSignInOffer.js";

const here = dirname(fileURLToPath(import.meta.url));
const front = join(here, "..", "..");
const read = (p) => readFileSync(join(front, p), "utf8");

// ---- PKCE --------------------------------------------------------------------------------
{
  const { verifier, challenge } = await makePkcePair(webcrypto);
  assert.match(verifier, /^[A-Za-z0-9_-]{43}$/, "32 random bytes, base64url");
  assert.equal(challenge, createHash("sha256").update(verifier).digest("base64url"), "S256, same as backend challengeOf");
  assert.ok(isValidChallenge(challenge));
  const other = await makePkcePair(webcrypto);
  assert.notEqual(other.verifier, verifier, "fresh each time");
  assert.equal(base64url(new Uint8Array([251, 255])), "-_8", "URL-safe alphabet, no padding");
}

// ---- addresses ---------------------------------------------------------------------------
const challenge = createHash("sha256").update("v".repeat(43)).digest("base64url");
{
  const start = handoffStartUrl(challenge);
  assert.equal(start, `https://descall.com/app/google-signin?c=${challenge}`);
  assert.equal(challengeFromSearch(`?c=${challenge}`), challenge);
  assert.equal(challengeFromSearch("?c=short"), "", "only a real challenge");
  assert.equal(challengeFromSearch(""), "");

  const g = new URL(googleAuthUrl({ clientId: "cid.apps.googleusercontent.com", challenge, origin: "https://descall.com" }));
  assert.equal(g.origin + g.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(g.searchParams.get("redirect_uri"), "https://descall.com/app/google-signin", "comes back to this page");
  assert.equal(g.searchParams.get("response_type"), "id_token", "an ID token, as GIS gives");
  assert.equal(g.searchParams.get("nonce"), challenge, "nonce = challenge (the server checks it)");
  assert.equal(g.searchParams.get("state"), challenge);
  assert.match(g.searchParams.get("scope"), /openid/);

  const back = parseGoogleReturn(`#state=${challenge}&id_token=eyJ.a.b&authuser=0&prompt=none`);
  assert.deepEqual(back, { challenge, idToken: "eyJ.a.b", error: "" });
  assert.deepEqual(parseGoogleReturn("#error=access_denied&state=x"), { challenge: "", idToken: "", error: "access_denied" });
  assert.equal(parseGoogleReturn(""), null, "first visit");
  assert.equal(parseGoogleReturn("#foo=bar"), null, "not Google's return");
  assert.equal(parseGoogleReturn("#state=bad&id_token=x").challenge, "", "a bad state is no challenge");

  assert.equal(callbackUrl({ code: "g1.a.b.c" }), "descall://auth/google?code=g1.a.b.c");
  assert.equal(callbackUrl({ error: "canceled" }), "descall://auth/google?error=canceled");
  assert.equal(callbackUrl({ error: "<script>" }), "descall://auth/google?error=failed", "only known errors");
  assert.deepEqual(parseCallbackUrl("descall://auth/google?code=g1.a.b.c"), { code: "g1.a.b.c" });
  assert.deepEqual(parseCallbackUrl("descall://auth/google/?error=canceled"), { error: "canceled" });
  assert.deepEqual(parseCallbackUrl("descall://auth/google?error=weird"), { error: "failed" });
  assert.equal(parseCallbackUrl("descall://direct/foo?code=1"), null, "another deep link");
  assert.equal(parseCallbackUrl("https://descall.com/app/google-signin?code=1"), null);
}

// ---- app side, fake plugin + API ---------------------------------------------------------
{
  let opened = "";
  let sent = null;
  const plugin = {
    async start({ url }) {
      opened = url;
      return { url: "descall://auth/google?code=g1.code" };
    },
  };
  const request = async (path, opts) => {
    sent = { path, body: JSON.parse(opts.body) };
    return { credential: "google-id-token" };
  };
  const cred = await runNativeGoogleSignIn({ plugin, request, crypto: webcrypto });
  assert.equal(cred, "google-id-token", "the credential goes on to POST /auth/google");
  const c = new URL(opened).searchParams.get("c");
  assert.equal(sent.path, HANDOFF_ROUTES.exchange);
  assert.equal(sent.body.code, "g1.code");
  assert.equal(createHash("sha256").update(sent.body.verifier).digest("base64url"), c, "the verifier matches the challenge the page got");

  const canceled = { start: async () => Promise.reject(Object.assign(new Error("x"), { code: "canceled" })) };
  await assert.rejects(runNativeGoogleSignIn({ plugin: canceled, request, crypto: webcrypto }), (e) => e.code === "canceled");
  const pageCanceled = { start: async () => ({ url: "descall://auth/google?error=canceled" }) };
  await assert.rejects(runNativeGoogleSignIn({ plugin: pageCanceled, request, crypto: webcrypto }), (e) => e.code === "canceled");
  const pageFailed = { start: async () => ({ url: "descall://auth/google?error=failed" }) };
  await assert.rejects(runNativeGoogleSignIn({ plugin: pageFailed, request, crypto: webcrypto }), (e) => e.code === "failed");
  const noCred = async () => ({});
  await assert.rejects(runNativeGoogleSignIn({ plugin, request: noCred, crypto: webcrypto }), (e) => e.code === "failed");
}

// ---- where the button shows --------------------------------------------------------------
{
  const ios = (avail) => ({ Capacitor: { isNativePlatform: () => true, getPlatform: () => "ios", isPluginAvailable: (n) => avail && n === "DescallGoogleSignIn" } });
  assert.equal(isGoogleSignInOffered(ios(true)), false, "no GIS in the WKWebView");
  assert.equal(isGoogleAppHandoffOffered(ios(true)), true, "iPhone build with the plugin");
  assert.equal(isGoogleAppHandoffOffered(ios(false)), false, "older build without the plugin: no button");
  assert.equal(isGoogleSignInButtonOffered(ios(true)), true);
  assert.equal(isGoogleSignInButtonOffered(ios(false)), false);
  assert.equal(isGoogleAppHandoffOffered({}), false, "web uses GIS");
  assert.equal(isGoogleSignInButtonOffered({}), true);
  const android = { Capacitor: { isNativePlatform: () => true, getPlatform: () => "android", isPluginAvailable: () => true } };
  assert.equal(isGoogleAppHandoffOffered(android), false);
  assert.equal(isGoogleSignInButtonOffered({ electronAPI: { isElectron: true } }), false, "desktop app unchanged");

  const btn = read("src/components/auth/GoogleSignInButton.jsx");
  assert.match(btn, /isGoogleAppHandoffOffered\(\)\) return <GoogleAppHandoffButton/);
  assert.match(read("src/components/auth/adaptive/AdaptiveAuthCard.jsx"), /isGoogleSignInButtonOffered\(\) && onGoogle/);
  // Linking Google in Ayarlar stays web-only (isGoogleSignInOffered).
  assert.match(read("src/components/settings/v4/SecurityTab.jsx"), /isGoogleSignInOffered\(\)/);
}

// ---- wiring ------------------------------------------------------------------------------
{
  const pbx = read("ios/App/App.xcodeproj/project.pbxproj");
  const file = "DescallGoogleSignInPlugin.swift";
  const ref = new RegExp(`([0-9A-F]{24}) /\\* ${file} \\*/ = \\{isa = PBXFileReference`).exec(pbx)?.[1];
  assert.ok(ref, "file reference");
  const build = new RegExp(`([0-9A-F]{24}) /\\* ${file} in Sources \\*/ = \\{isa = PBXBuildFile; fileRef = ${ref} `).exec(pbx)?.[1];
  assert.ok(build, "build file");
  const appSources = /504EC3001FED79650016851F \/\* Sources \*\/ = \{[\s\S]*?files = \(([\s\S]*?)\);/.exec(pbx)?.[1] || "";
  assert.ok(appSources.includes(build), "compiles in the App target");
  const groupHasRef = new RegExp(`\\t${ref} /\\* ${file} \\*/,`).test(pbx);
  assert.ok(groupHasRef, "listed in the App group");
  assert.match(read("ios/App/App/DescallBridgeViewController.swift"), /registerPluginInstance\(DescallGoogleSignInPlugin\(\)\)/);
  const swift = read(`ios/App/App/${file}`);
  assert.match(swift, /jsName = "DescallGoogleSignIn"/);
  assert.match(swift, /ASWebAuthenticationSession\(url: url, callbackURLScheme: Self\.callbackScheme\)/);
  assert.match(swift, /callbackScheme = "descall"/);
  assert.match(swift, /url\.path == "\/app\/google-signin"/, "opens only the Descall page");
  assert.match(swift, /\.canceledLogin/);
  assert.match(read("ios/App/App/Info.plist"), /<string>descall<\/string>/, "descall scheme registered");

  // The JS loads the plugin boxed (capacitorBridge.selftest.mjs).
  const client = read("src/lib/googleAppHandoff.js");
  assert.match(client, /\{ plugin: registerPlugin\("DescallGoogleSignIn"\) \}/);

  // The page: standalone boot, served as the app shell on descall.com (Cloudflare + Vercel).
  const main = read("src/main.jsx");
  assert.match(main, /const isGoogleHandoffPage = \/\^\\\/app\\\/google-signin\\\/\?\$\/\.test\(path\);/);
  assert.match(main, /isGoogleHandoffPage\s*\n\s*\? lazy\(\(\) => import\("\.\/components\/auth\/GoogleHandoffPage\.jsx"\)\)/);
  assert.match(main, /\|\| isGoogleHandoffPage;/, "no app shell, no socket");
  assert.equal(GOOGLE_HANDOFF_PATH, "/app/google-signin");
  assert.match(read("public/_worker.js"), /\n  "\/app",\n/, "Cloudflare: /app/* gets the SPA shell");
  const vercel = JSON.parse(read("vercel.json"));
  assert.ok(JSON.stringify(vercel).includes('"source":"/app/:path*","destination":"/index.html"'), "Vercel: /app/* rewrite");
  // Not a universal link: Google's redirect back must stay in the sign-in sheet.
  const aasa = JSON.parse(read("public/.well-known/apple-app-site-association"));
  for (const c of aasa.applinks.details[0].components) {
    const pat = String(c["/"] || "");
    assert.ok(!(pat === "/app/*" || pat === "/app/google-signin" || pat === "/*"), `AASA must not claim the page (${pat})`);
  }
  // CSP lets the page reach Google and the API.
  const headers = read("public/_headers");
  assert.match(headers, /connect-src[^;]*https:\/\/des-call\.onrender\.com/);
}

console.log("googleAppHandoff.selftest ok");
