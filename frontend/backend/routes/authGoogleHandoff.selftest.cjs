"use strict";

// iPhone "Google ile giriş" through the browser (lib/googleHandoff.js), on the real /auth
// router: the page trades a Google credential + PKCE challenge for a 2 minute single-use code,
// the app trades the code + verifier for the credential and signs in with POST /google as
// before (a new account still gets 428 google_signup_required). Google is mocked.
process.env.SUPABASE_URL = process.env.SUPABASE_URL || "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "placeholder-key";
process.env.JWT_SECRET = process.env.JWT_SECRET || "selftest-jwt-secret-selftest-jwt-secret";
process.env.GOOGLE_CLIENT_ID = "selftest-client.apps.googleusercontent.com";

const crypto = require("crypto");
const Module = require("module");
const { createFakeSupabase } = require("../test/fakeSupabase.cjs");

const fake = createFakeSupabase({
  users: [{ id: "00000000-0000-4000-8000-0000000000b1", username: "gexisting", google_id: "g-existing", email: "old@example.com", email_confirmed_at: "2026-01-01T00:00:00Z", active_sessions: [] }],
});
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

class OAuth2ClientMock {
  async verifyIdToken({ idToken, audience }) {
    if (audience !== process.env.GOOGLE_CLIENT_ID) throw new Error("wrong audience");
    // "tok-existing|<nonce>": the page asked Google with that nonce (the app's challenge).
    const [name, nonce] = String(idToken).split("|");
    const map = {
      "tok-existing": { sub: "g-existing", email: "old@example.com", email_verified: true },
      "tok-new": { sub: "g-new", email: "fresh@example.com", email_verified: true, name: "Fresh" },
    };
    const base = map[name];
    if (!base) throw new Error("bad token");
    const payload = nonce ? { ...base, nonce } : base;
    return { getPayload: () => payload };
  }
}
const origLoad = Module._load;
Module._load = function (request) {
  if (request === "google-auth-library") return { OAuth2Client: OAuth2ClientMock };
  return origLoad.apply(this, arguments);
};

const express = require("express");
const router = require("./auth");
const handoff = require("../lib/googleHandoff");

function assert(cond, msg) {
  if (!cond) throw new Error("FAIL: " + msg);
}

async function main() {
  const app = express();
  app.use(express.json());
  app.set("io", null);
  app.use("/auth", router);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}/auth`;
  const post = async (route, body) => {
    const r = await fetch(base + route, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => ({})), cache: r.headers.get("cache-control") };
  };
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = handoff.challengeOf(verifier);

  try {
    // Page side: bad input.
    let r = await post("/google/handoff", { credential: "tok-existing" });
    assert(r.status === 400 && r.body.code === "HANDOFF_INVALID", `no challenge: ${r.status}`);
    r = await post("/google/handoff", { credential: "tok-bad", challenge });
    assert(r.status === 401, `a credential Google refuses gets no code: ${r.status}`);

    // Page side: the ID token must carry the challenge as its nonce.
    r = await post("/google/handoff", { credential: "tok-existing", challenge });
    assert(r.status === 400 && r.body.code === "HANDOFF_INVALID", `no nonce, no code: ${r.status}`);
    r = await post("/google/handoff", { credential: `tok-existing|${handoff.challengeOf("other-verifier-other-verifier-other-verifier")}`, challenge });
    assert(r.status === 400 && r.body.code === "HANDOFF_INVALID", `another session's nonce, no code: ${r.status}`);

    // Page side: a code.
    const cred = `tok-existing|${challenge}`;
    r = await post("/google/handoff", { credential: cred, challenge });
    assert(r.status === 200 && /^g1\./.test(r.body.code) && r.body.expiresInSec === 120, `code issued: ${r.status} ${JSON.stringify(r.body).slice(0, 120)}`);
    assert(/no-store/.test(r.cache || ""), "not cached");
    const code = r.body.code;

    // App side: wrong verifier, then the right one once.
    r = await post("/google/handoff/exchange", { code, verifier: crypto.randomBytes(32).toString("base64url") });
    assert(r.status === 400 && r.body.code === "HANDOFF_INVALID", `wrong verifier: ${r.status}`);
    r = await post("/google/handoff/exchange", { code, verifier });
    assert(r.status === 200 && r.body.credential === cred, `exchange: ${r.status} ${JSON.stringify(r.body)}`);
    r = await post("/google/handoff/exchange", { code, verifier });
    assert(r.status === 410 && r.body.code === "HANDOFF_USED", `single use: ${r.status} ${JSON.stringify(r.body)}`);

    // Expired code (made 3 minutes ago).
    const old = handoff.issueCode("tok-existing", challenge, { now: Date.now() - 3 * 60 * 1000 });
    r = await post("/google/handoff/exchange", { code: old.code, verifier });
    assert(r.status === 410 && r.body.code === "HANDOFF_EXPIRED", `expired: ${r.status}`);

    // The credential signs in through the usual route: existing account.
    r = await post("/google", { credential: cred });
    assert(r.status === 200 && r.body.token, `existing account signs in: ${r.status} ${JSON.stringify(r.body).slice(0, 160)}`);

    // A new account keeps the sign-up gate (Terms + date of birth first).
    r = await post("/google/handoff", { credential: `tok-new|${challenge}`, challenge });
    const x = await post("/google/handoff/exchange", { code: r.body.code, verifier });
    assert(x.status === 200 && x.body.credential === `tok-new|${challenge}`, "new account credential handed back");
    r = await post("/google", { credential: x.body.credential });
    assert(r.status === 428 && r.body.code === "google_signup_required", `sign-up gate kept: ${r.status}`);
  } finally {
    server.close();
  }
  console.log("authGoogleHandoff.selftest.cjs: ok");
  setTimeout(() => process.exit(0), 50).unref();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
