"use strict";

/**
 * descall.com footer form (routes/marketingWaitlist.js): bots used it to make our sender
 * mail strangers. Checks the honeypot, the Turnstile requirement (missing / refused /
 * unconfigured), the per-address and global confirmation caps, that a submit never mails
 * the owner, that a confirm does, and that no full address reaches the logs.
 * Cloudflare and Resend are mocked; nothing leaves the machine.
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.RESEND_API_KEY = "test-resend-key";
process.env.FEEDBACK_EMAIL_FROM = "support@descall.com";
process.env.WAITLIST_NOTIFY_TO = "owner@descall.test";
delete process.env.TURNSTILE_SITE_KEY;
delete process.env.TURNSTILE_SECRET_KEY;
delete process.env.TURNSTILE_ENFORCE;
delete process.env.WAITLIST_CONFIRM_PER_HOUR;

const http = require("http");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const SITE_KEY = "0x4AAAAAAAAAAAAAAAAAAAAsitekey";
const SECRET = "0x4AAAAAAAAAAAAAAAAAAAAsecret";
const GOOD = "tok-good";

const mails = [];
const siteverifyCalls = [];
const realFetch = global.fetch;
global.fetch = async (url, opts = {}) => {
  if (url === "https://api.resend.com/emails") {
    mails.push(JSON.parse(String(opts.body || "{}")));
    return { ok: true, status: 200, json: async () => ({ id: "fake" }) };
  }
  if (url === "https://challenges.cloudflare.com/turnstile/v0/siteverify") {
    const params = new URLSearchParams(String(opts.body || ""));
    siteverifyCalls.push(Object.fromEntries(params));
    if (params.get("response") !== GOOD) return { ok: true, status: 200, json: async () => ({ success: false, "error-codes": ["invalid-input-response"] }) };
    return { ok: true, status: 200, json: async () => ({ success: true, hostname: "descall.com", action: "waitlist", "error-codes": [] }) };
  }
  return realFetch(url, opts);
};

const supabasePath = require.resolve("../db/supabase");
const fake = createFakeSupabase({ marketing_subscribers: [], turnstile_config: [], turnstile_stats_hourly: [], system_settings: [] });
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const turnstile = require("../lib/turnstile");
const stats = require("../lib/turnstileStats");
const guard = require("../lib/waitlistGuard");
const { resetWaitlistNotify } = require("../lib/waitlistNotify");
const { resetLimits } = require("../lib/rateLimit");
const router = require("../routes/marketingWaitlist");

function assert(cond, msg) {
  if (!cond) throw new Error("FAIL: " + msg);
}

const logs = [];
for (const k of ["log", "info", "warn", "error"]) {
  const orig = console[k];
  console[k] = (...args) => {
    logs.push(args.map(String).join(" "));
    if (process.env.DEBUG_TEST) orig(...args);
  };
}

async function startServer() {
  const app = express();
  app.set("trust proxy", true);
  app.use(express.json());
  app.use("/api/marketing", router);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

let ipSeq = 0;
async function post(base, body, { ip } = {}) {
  ipSeq += 1;
  const res = await realFetch(`${base}/api/marketing/waitlist`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": ip || `203.0.113.${ipSeq % 250}` },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json = {};
  try {
    json = JSON.parse(text);
  } catch {
    /* html */
  }
  return { status: res.status, body: json, text };
}

const rows = () => fake._tables.marketing_subscribers.rows;
const ownerMails = () => mails.filter((m) => [].concat(m.to).includes("owner@descall.test"));
const confirmMails = () => mails.filter((m) => !([].concat(m.to).includes("owner@descall.test")));
const tick = () => new Promise((r) => setImmediate(r));

function resetAll() {
  turnstile.__resetForTests({ client: fake });
  stats.__resetForTests(fake);
  guard.__resetForTests();
  resetWaitlistNotify();
  resetLimits();
  fake._tables.marketing_subscribers.rows = [];
  mails.length = 0;
  siteverifyCalls.length = 0;
  logs.length = 0;
  delete process.env.WAITLIST_CONFIRM_PER_HOUR;
}

function configure() {
  process.env.TURNSTILE_SITE_KEY = SITE_KEY;
  process.env.TURNSTILE_SECRET_KEY = SECRET;
}

(async () => {
  const { server, base } = await startServer();
  try {
    /* ---- 1. honeypot: ok, nothing stored, nothing mailed, no siteverify ---- */
    resetAll();
    configure();
    let r = await post(base, { email: "bot@example.com", source: "footer", website: "http://spam.example" });
    assert(r.status === 200 && r.body.ok === true, "honeypot answers ok " + r.text);
    assert(rows().length === 0, "honeypot stores nothing");
    assert(mails.length === 0, "honeypot mails nothing");
    assert(siteverifyCalls.length === 0, "honeypot does not call Cloudflare");

    /* ---- 2. Turnstile configured: missing token is refused (no fallback budget) ---- */
    resetAll();
    configure();
    r = await post(base, { email: "ada@example.com", source: "footer" });
    assert(r.status === 400, "missing token -> 400 " + r.status);
    assert(r.body.errorKey === "Complete the security check to continue.", "missing token errorKey " + r.text);
    assert(r.body.code === "turnstile_required", "missing token code");
    r = await post(base, { email: "ada@example.com", source: "footer", turnstileUnavailable: "script" });
    assert(r.status === 400, "no token with a reason is still refused (fail closed)");
    assert(rows().length === 0 && mails.length === 0, "refused submits store and mail nothing");

    /* ---- 3. refused token ---- */
    r = await post(base, { email: "ada@example.com", source: "footer", turnstileToken: "tok-bad" });
    assert(r.status === 400 && r.body.code === "turnstile_failed", "bad token -> 400 turnstile_failed " + r.text);
    assert(siteverifyCalls.at(-1)?.remoteip, "siteverify gets the client address");
    assert(rows().length === 0 && mails.length === 0, "bad token stores and mails nothing");

    /* ---- 4. good token: stored, one confirmation to the address, NO owner mail ---- */
    r = await post(base, { email: "Ada@Example.com", source: "footer", path: "/", locale: "en", turnstileToken: GOOD });
    assert(r.status === 200 && r.body.ok === true, "good token ok " + r.text);
    assert(rows().length === 1 && rows()[0].email === "ada@example.com", "row stored");
    assert(confirmMails().length === 1 && [].concat(confirmMails()[0].to).includes("ada@example.com"), "confirmation mailed");
    await tick();
    assert(ownerMails().length === 0, "submit never mails the owner");

    /* ---- 5. same address again within 24 h: ok, nothing new ---- */
    const token1 = rows()[0].confirm_token;
    r = await post(base, { email: "ada@example.com", source: "footer", turnstileToken: GOOD });
    assert(r.status === 200 && r.body.ok === true, "repeat ok");
    assert(confirmMails().length === 1, "no second confirmation within a day");
    assert(rows()[0].confirm_token === token1, "first link not rotated");

    /* ---- 5b. the DB check holds after a restart (memory cap gone) ---- */
    guard.__resetForTests();
    r = await post(base, { email: "ada@example.com", source: "footer", turnstileToken: GOOD });
    assert(r.status === 200, "repeat after restart ok");
    assert(confirmMails().length === 1, "stored consent time blocks a second mail within a day");

    /* ---- 6. confirm: page ok, owner mailed once ---- */
    const res = await realFetch(`${base}/api/marketing/confirm?token=${token1}`);
    assert(res.status === 200, "confirm page 200");
    await tick();
    await tick();
    assert(ownerMails().length === 1, "owner mailed on confirm");
    assert(/confirmed/i.test(ownerMails()[0].subject), "owner subject says confirmed");
    // A confirmed address asking again gets nothing.
    guard.__resetForTests();
    r = await post(base, { email: "ada@example.com", source: "footer", turnstileToken: GOOD });
    assert(r.status === 200 && confirmMails().length === 1, "confirmed address is not mailed again");

    /* ---- 7. global hourly cap ---- */
    resetAll();
    configure();
    process.env.WAITLIST_CONFIRM_PER_HOUR = "3";
    for (let i = 0; i < 5; i += 1) {
      r = await post(base, { email: `stranger${i}@corp.example`, source: "footer", turnstileToken: GOOD });
      assert(r.status === 200 && r.body.ok === true, `capped submit ${i} still ok`);
    }
    assert(confirmMails().length === 3, "global cap: 3 confirmations " + confirmMails().length);
    assert(rows().length === 3, "over the cap nothing new is stored " + rows().length);

    /* ---- 8. unit: per-address cap expires after 24 h ---- */
    guard.__resetForTests();
    const t0 = 1_000_000_000_000;
    assert(guard.claimConfirmSend("x@y.z", t0, {}).ok, "first claim");
    assert(guard.claimConfirmSend("X@y.z", t0 + 1000, {}).reason === "address", "same address held");
    assert(guard.claimConfirmSend("x@y.z", t0 + guard.DAY_MS, {}).ok, "free again after a day");
    assert(guard.maskEmail("ada.lovelace@example.com") === "a***@example.com", "mask");
    assert(guard.isEmailAddress("a@b.co") && !guard.isEmailAddress("a@@b.co") && !guard.isEmailAddress("a b@c.de") && !guard.isEmailAddress("a@bco") && !guard.isEmailAddress("a@b.") && !guard.isEmailAddress("@b.co"), "email rule");
    const slow = "!@!." + "!.".repeat(50000);
    const t1 = Date.now();
    guard.isEmailAddress(slow);
    assert(Date.now() - t1 < 50, "email check is linear");
    assert(guard.honeypotFilled({ website: " " }) === false && guard.honeypotFilled({ website: "x" }) === true, "honeypot rule");

    /* ---- 9. Turnstile not configured: form works as before (helper convention) ---- */
    resetAll();
    delete process.env.TURNSTILE_SITE_KEY;
    delete process.env.TURNSTILE_SECRET_KEY;
    r = await post(base, { email: "grace@example.com", source: "footer" });
    assert(r.status === 200 && confirmMails().length === 1, "unconfigured: no token needed");
    assert(siteverifyCalls.length === 0, "unconfigured: no siteverify");

    /* ---- 10. invalid address ---- */
    r = await post(base, { email: "not-an-address", source: "footer" });
    assert(r.status === 400, "invalid email 400");

    /* ---- 11. no full address in any log line ---- */
    const all = logs.join("\n");
    for (const addr of ["ada@example.com", "stranger3@corp.example", "grace@example.com", "bot@example.com"]) {
      assert(!all.includes(addr), `log leaks ${addr}`);
    }

    process.stdout.write("marketingWaitlist.integration: ok\n");
  } finally {
    server.close();
  }
})().catch((err) => {
  process.stderr.write(String(err?.stack || err) + "\n");
  process.exit(1);
});
