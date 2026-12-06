// Sign-out stops this device's pushes (owner report, Dec 2026: an iPhone kept getting
// the account's notifications after "Çıkış yap"). Server side:
// backend/test/logoutPushTokens.integration.test.cjs.
//   node src/lib/logoutPush.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LOGOUT_PUSH_BUDGET_MS, buildLogoutPushBody, signOutDevicePush } from "./logoutPush.js";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const ALERT = "a".repeat(64);
const VOIP = "b".repeat(64);

// 1. Body: deduped, empty values dropped, null when the device registered nothing.
assert.deepEqual(buildLogoutPushBody({ tokens: [ALERT, "", ALERT, VOIP, null], endpoints: ["", "https://web.push.apple.com/x"] }), {
  push: { tokens: [ALERT, VOIP], endpoints: ["https://web.push.apple.com/x"] },
});
assert.equal(buildLogoutPushBody({ tokens: ["", null], endpoints: [""] }), null);
assert.equal(buildLogoutPushBody(), null);
assert.ok(LOGOUT_PUSH_BUDGET_MS > 0 && LOGOUT_PUSH_BUDGET_MS <= 5000, "sign-out never waits long on push cleanup");

// 2. Order: collect -> per-token DELETEs (session still valid) -> logout carrying the list.
{
  const steps = [];
  const res = await signOutDevicePush("jwt-1", {
    collect: async () => {
      steps.push("collect");
      return { tokens: [ALERT, VOIP], endpoints: [] };
    },
    unregister: async (auth) => {
      steps.push(`unregister:${auth}`);
    },
    logout: async (auth, body) => {
      steps.push(`logout:${auth}:${body?.push?.tokens?.length}`);
    },
    onSent: () => steps.push("sent"),
  });
  assert.deepEqual(steps, ["collect", "unregister:jwt-1", "logout:jwt-1:2", "sent"]);
  assert.deepEqual(res.body, { push: { tokens: [ALERT, VOIP], endpoints: [] } });
}

// 3. onSent fires as soon as the request starts (web navigates then; keepalive keeps it).
{
  let sentBeforeDone = false;
  let done = false;
  await signOutDevicePush("jwt", {
    collect: async () => ({ tokens: [ALERT] }),
    logout: () => new Promise((r) => setTimeout(() => { done = true; r(); }, 30)),
    onSent: () => { sentBeforeDone = !done; },
  });
  assert.ok(sentBeforeDone, "onSent before the response");
}

// 4. A hung collect / unregister never blocks sign-out: logout still goes out within the budget.
{
  const t0 = Date.now();
  let logoutBody;
  await signOutDevicePush("jwt", {
    budgetMs: 60,
    collect: () => new Promise(() => {}),
    unregister: () => new Promise(() => {}),
    logout: async (_a, body) => { logoutBody = body; },
  });
  assert.equal(logoutBody, null);
  assert.ok(Date.now() - t0 < 1000, "bounded");
}
{
  let logoutBody;
  await signOutDevicePush("jwt", {
    budgetMs: 60,
    collect: async () => ({ tokens: [ALERT] }),
    unregister: () => new Promise(() => {}),
    logout: async (_a, body) => { logoutBody = body; },
  });
  assert.deepEqual(logoutBody, { push: { tokens: [ALERT], endpoints: [] } }, "the list still reaches the server");
}

// 5. Failures stay quiet; no token = no request, but the caller is released.
{
  let sent = false;
  const r = await signOutDevicePush("jwt", {
    collect: async () => { throw new Error("x"); },
    unregister: async () => { throw new Error("y"); },
    logout: async () => { throw new Error("offline"); },
    onSent: () => { sent = true; },
  });
  assert.equal(r.body, null);
  assert.ok(sent);
}
{
  let called = false;
  let sent = false;
  await signOutDevicePush("", { logout: async () => { called = true; }, onSent: () => { sent = true; } });
  assert.ok(!called && sent);
}

// 6. Wiring (source checks).
const app = read("../App.jsx");
const logoutFn = app.slice(app.indexOf("const handleLogout = () => {"));
const body = logoutFn.slice(0, logoutFn.indexOf("const fetchFriends"));
const pushAt = body.indexOf("signOutDevicePush(token");
const clearAt = body.indexOf("clearToken();");
assert.ok(pushAt > 0 && clearAt > pushAt, "push cleanup starts with the token captured, before clearToken()");
assert.match(body, /getNativePushToken\(\)/, "native alert / FCM token is listed");
assert.match(body, /getIosVoipToken\(\)/, "VoIP token is listed");
assert.match(body, /unsubscribeWebPushForLogout\(\)/, "web push endpoint is listed and the browser unsubscribed");
assert.match(body, /logoutRequest\(auth, body\)/, "the list rides on POST /auth/logout");
assert.match(body, /window\.location\.replace\(home\)/, "web still hard-navigates");

const callKit = read("./iosCallKit.js");
const unreg = callKit.slice(callKit.indexOf("export async function unregisterIosVoipToken"));
assert.match(unreg.slice(0, 300), /getIosVoipToken\(\)/, "VoIP unregister falls back to the stored token");
assert.match(callKit, /return voipToken \|\| storedToken\(\);/);

const api = read("../api/auth.js");
const lo = api.slice(api.indexOf("export function logout"));
assert.match(lo.slice(0, 600), /keepalive: true/, "logout survives the web navigation");
assert.match(lo.slice(0, 600), /JSON\.stringify\(pushBody\)/, "logout sends the push list");

const native = read("./nativePush.js");
assert.match(native, /export function getNativePushToken\(\)/);
const unregNative = native.slice(native.indexOf("export async function unregisterNativePushToken"));
assert.match(unregNative.slice(0, 400), /uploadedFor = "";/, "next sign-in uploads the token again");

console.log("logoutPush selftest: OK");
