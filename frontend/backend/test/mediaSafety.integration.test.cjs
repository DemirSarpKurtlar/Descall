"use strict";
// Medya güvenliği (lib/mediaSafety) end to end with a fake classifier and a fake Supabase:
// allow / block / queue / sexual_minors quarantine + owner alert / timeout -> published ->
// background block (quarantine, message delete + socket event, scheduled message failed,
// avatar cleared) / verdict cache by sha256 / table missing / the admin Medya queue
// (list, owner-only items, view, approve restore, remove) / every upload route wired.
process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.MEDIA_PUBLIC_BASE_URL = "http://media.test";
process.env.MEDIA_SAFETY_TIMEOUT_MS = "600";
delete process.env.MEDIA_SAFETY;

const fs = require("fs");
const path = require("path");
const http = require("http");
const assert = require("node:assert/strict");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";
const OWNER = "33333333-3333-4333-8333-333333333333";
const MOD = "44444444-4444-4444-8444-444444444444";
const fake = createFakeSupabase({
  users: [
    { id: ALICE, username: "alice", active_sessions: [{ id: "s-a" }], avatar_url: null },
    { id: BOB, username: "bob", active_sessions: [{ id: "s-b" }] },
    { id: OWNER, username: "admin", is_admin: true, active_sessions: [{ id: "s-o" }] },
    { id: MOD, username: "mod", is_admin: true, active_sessions: [{ id: "s-m" }] },
  ],
  media_uploads: [],
  dm_messages: [],
  scheduled_messages: [],
});
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const { signToken } = require("../config/jwt");
const mediaSafety = require("../lib/mediaSafety");
const classifier = require("../lib/mediaSafety/classifier");
const store = require("../lib/mediaSafety/store");
const privateMedia = require("../lib/privateMedia");
const state = require("../runtime/sharedState");

const alice = signToken({ id: ALICE, username: "alice", sid: "s-a" });

// ---- fakes ----------------------------------------------------------
let clock = Date.now();
const emitted = [];
const fakeIo = { to: (room) => ({ emit: (ev, payload) => emitted.push({ room, ev, payload }) }) };
const notified = [];
let classifyCalls = 0;
const answers = {
  clean: [{ category: "none", confidence: 0.97 }],
  explicit: [{ category: "sexual_explicit", confidence: 0.93 }],
  minors: [{ category: "sexual_minors", confidence: 0.6 }],
  goremid: [{ category: "gore", confidence: 0.6 }],
};
let slowAnswer = null; // what a "slow*" file gets once the background scan runs
classifier.__setClassifierForTests(async (frames, { signal }) => {
  classifyCalls += 1;
  const text = frames[0].toString("utf8");
  const word = text.replace(/[^a-z]/g, "");
  if (word.startsWith("slow")) {
    if (slowAnswer) return { ok: true, categories: answers[slowAnswer] };
    await new Promise((resolve, reject) => {
      const t = setTimeout(resolve, 3000);
      signal?.addEventListener?.("abort", () => {
        clearTimeout(t);
        reject(new Error("aborted"));
      });
    });
    return { ok: true, categories: answers.clean };
  }
  const key = Object.keys(answers).find((k) => word.startsWith(k));
  return { ok: true, categories: answers[key || "clean"] };
});
mediaSafety.__setForTests({
  io: fakeIo,
  extractFrames: async (buffer) => [buffer],
  notify: (kind, payload) => notified.push({ kind, payload }),
  now: () => clock,
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rows = () => fake._tables.media_scans?.rows || [];
const bucketKeys = (b) => [...(fake.storage._buckets[b]?.keys() || [])];

(async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/media", require("../routes/media"));
  // Admin Medya queue: mounted bare here (the admin chain is covered by its own tests).
  const admin = express.Router();
  admin.use((req, _res, next) => {
    const who = req.get("x-test-user") === "owner" ? { id: OWNER, username: "admin" } : { id: MOD, username: "mod" };
    req.user = who;
    next();
  });
  admin.use(express.json());
  admin.use(require("../routes/adminMediaSafety"));
  app.use("/admin", admin);
  app.set("io", fakeIo);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const send = (route, field, bytes, { purpose = null, type = "image/png", name = "x.png" } = {}) => {
    const fd = new FormData();
    if (purpose) fd.append("purpose", purpose);
    fd.append(field, new Blob([Buffer.from(bytes)], { type }), name);
    return fetch(`${base}/api/media/${route}`, { method: "POST", headers: { Authorization: `Bearer ${alice}` }, body: fd });
  };
  const adminCall = (method, p, body, who = "mod") =>
    fetch(`${base}/admin${p}`, { method, headers: { "Content-Type": "application/json", "x-test-user": who }, body: body ? JSON.stringify(body) : undefined });

  try {
    // 1. allow: stored, nothing recorded
    let res = await send("upload", "file", "clean-1", { purpose: "message" });
    assert.equal(res.status, 200, "a clean image is published");
    await sleep(20);
    assert.equal(rows().length, 0, "a clean upload writes no media_scans row");
    assert.equal(bucketKeys("media-private").length, 1);
    const callsAfterFirst = classifyCalls;

    // 2. cache hit: the same bytes are not classified again
    res = await send("upload", "file", "clean-1", { purpose: "message" });
    assert.equal(res.status, 200);
    assert.equal(classifyCalls, callsAfterFirst, "same sha256 = no second classifier call");

    // 3. block (explicit, high): 422 media.blocked, nothing stored
    const before = bucketKeys("media").length + bucketKeys("media-private").length;
    res = await send("upload", "file", "explicit-1", { purpose: "message" });
    assert.equal(res.status, 422);
    const body = await res.json();
    assert.equal(body.errorKey, "media.blocked");
    assert.equal(body.code, "MEDIA_BLOCKED");
    assert.equal(bucketKeys("media").length + bucketKeys("media-private").length, before, "a blocked file is never stored");
    await sleep(20);
    let r = rows().find((x) => x.verdict === "sexual_explicit");
    assert.ok(r, "blocked verdict stored");
    assert.equal(r.action, "block");
    assert.equal(r.quarantined, false);
    assert.equal(r.user_id, ALICE);
    assert.equal(r.purpose, "message");
    assert.ok(notified.some((n) => n.kind === "mediaFlagged"));

    // 4. sexual_minors: block + evidence in quarantine + urgent + critical owner alert
    res = await send("upload", "file", "minors-1", { purpose: "message" });
    assert.equal(res.status, 422);
    await sleep(20);
    r = rows().find((x) => x.verdict === "sexual_minors");
    assert.ok(r && r.urgent && r.quarantined, "urgent + quarantined");
    assert.match(r.object_path, /^quarantine\/images\//);
    assert.equal(r.bucket, "media-private");
    assert.equal(r.preview, null, "no preview is kept for this category");
    assert.ok(bucketKeys("media-private").includes(r.object_path), "evidence kept in the private quarantine folder");
    assert.ok(notified.some((n) => n.kind === "mediaBlockedCsam" && n.payload.severity === "critical"), "critical owner alert");
    const csamId = r.id;

    // 5. queue (gore, medium): published + review row with the object's location
    res = await send("upload", "file", "goremid-1");
    assert.equal(res.status, 200, "a medium verdict is published");
    const queuedUrl = (await res.json()).url;
    await sleep(20);
    r = rows().find((x) => x.verdict === "gore");
    assert.ok(r);
    assert.equal(r.action, "queue");
    assert.equal(r.origin_bucket, "media");
    assert.ok(bucketKeys("media").includes(r.origin_path));
    assert.equal(r.origin_url, queuedUrl);
    const goreId = r.id;

    // 6. timeout -> published now, background scan blocks later and takes it down
    const t0 = Date.now();
    res = await send("upload", "file", "slow-chat", { purpose: "message" });
    assert.equal(res.status, 200, "a check that does not finish in time allows the upload");
    assert.ok(Date.now() - t0 < 2500, "the upload waited only about the timeout");
    await sleep(20);
    assert.equal(mediaSafety.queueSize(), 1, "queued for a background re-scan");
    const item = mediaSafety.queueItems()[0];
    assert.equal(item.bucket, "media-private");
    const ref = privateMedia.refForPath(item.path);
    fake._tables.dm_messages.rows.push({ id: "m-1", from_user_id: ALICE, to_user_id: BOB, media_url: ref, content: "" });
    fake._tables.scheduled_messages.rows.push({ id: "sch-1", status: "pending", media_ref: ref });
    // the avatar of a second slow file
    res = await send("avatar", "avatar", "slow-avatar");
    assert.equal(res.status, 200, "avatar published while the check is pending");
    const avatarUrl = (await res.json()).avatarUrl;
    assert.equal(fake._tables.users.rows.find((u) => u.id === ALICE).avatar_url, avatarUrl);
    await sleep(20);
    assert.equal(mediaSafety.queueSize(), 2);

    slowAnswer = "explicit";
    assert.deepEqual(await mediaSafety.tick({ limit: 5 }), [], "nothing is due before the first retry delay");
    clock += 60_000;
    const results = await mediaSafety.tick({ limit: 5 });
    assert.deepEqual(results, ["block", "block"]);
    assert.equal(mediaSafety.queueSize(), 0);
    assert.ok(!bucketKeys("media-private").includes(item.path), "original object removed");
    assert.ok(bucketKeys("media-private").some((k) => k === `quarantine/images/${item.path.split("/").pop()}`), "moved to quarantine");
    assert.equal(fake._tables.dm_messages.rows.length, 0, "the message using it is deleted");
    assert.ok(emitted.some((e) => e.ev === "dm:message:deleted" && e.payload.messageId === "m-1" && e.room === `user:${BOB}`), "socket event to both sides");
    assert.equal(fake._tables.scheduled_messages.rows[0].status, "failed", "pending scheduled message with it fails");
    assert.equal(fake._tables.users.rows.find((u) => u.id === ALICE).avatar_url, null, "avatar pointing at it is cleared");
    const asyncRows = rows().filter((x) => x.source === "async");
    assert.equal(asyncRows.length, 2);
    assert.ok(asyncRows.every((x) => x.action === "block" && x.quarantined));

    // 7. banner / banner-image routes refuse a blocked file
    res = await send("banner-image", "banner", "explicit-banner");
    assert.equal(res.status, 422);
    res = await send("banner", "banner", "explicit-banner2");
    assert.equal(res.status, 422);
    res = await send("avatar", "avatar", "explicit-avatar");
    assert.equal(res.status, 422);
    assert.equal(fake._tables.users.rows.find((u) => u.id === ALICE).avatar_url, null, "a refused avatar never reaches the profile");

    // 8. not scanned: documents / audio pass untouched
    const callsBeforeDoc = classifyCalls;
    res = await send("upload", "file", "explicit-but-pdf", { purpose: "message", type: "application/pdf", name: "a.pdf" });
    assert.equal(res.status, 200);
    assert.equal(classifyCalls, callsBeforeDoc, "documents are not sent to the classifier");

    // 9. admin Medya queue
    res = await adminCall("GET", "/moderation/media");
    assert.equal(res.status, 200);
    let list = await res.json();
    assert.equal(list.ready, true);
    assert.equal(list.items[0].verdict, "sexual_minors", "urgent first");
    const minorsItem = list.items.find((x) => x.id === csamId);
    assert.equal(minorsItem.preview, null);
    assert.equal(minorsItem.canAct, false, "moderator cannot act on sexual_minors");
    assert.ok(!JSON.stringify(list).includes("object_path"), "storage paths never reach the list");
    res = await adminCall("POST", `/moderation/media/${csamId}/view`);
    assert.equal(res.status, 403, "only the owner opens a sexual_minors item");
    res = await adminCall("POST", `/moderation/media/${csamId}/view`, null, "owner");
    assert.equal(res.status, 200);
    assert.match((await res.json()).url, /\/object\/sign\/media-private\/quarantine\//);
    assert.ok(state.auditLog.some((a) => a.action === "flagged_media_view" && a.target === csamId), "view audited");

    // remove the queued gore file: taken down, verdict cached as block
    res = await adminCall("POST", `/moderation/media/${goreId}/decide`, { decision: "remove", note: "graphic" });
    assert.equal(res.status, 200);
    r = rows().find((x) => x.id === goreId);
    assert.equal(r.review, "removed");
    assert.equal(r.quarantined, true);
    assert.ok(!bucketKeys("media").includes(r.origin_path), "removed from the public bucket");
    assert.ok(state.auditLog.some((a) => a.action === "flagged_media_remove" && a.target === goreId));
    res = await adminCall("POST", `/moderation/media/${goreId}/decide`, { decision: "remove" });
    assert.equal(res.status, 409, "a decided item cannot be decided twice");
    res = await send("upload", "file", "goremid-1");
    assert.equal(res.status, 422, "the same bytes are refused after an admin removed them");

    // approve an async-blocked item: restored to where it was published
    const asyncChat = rows().find((x) => x.source === "async" && x.origin_bucket === "media-private");
    res = await adminCall("POST", `/moderation/media/${asyncChat.id}/decide`, { decision: "approve" });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).restored, true);
    assert.ok(bucketKeys("media-private").includes(asyncChat.origin_path), "object back in place");
    assert.equal(rows().find((x) => x.id === asyncChat.id).quarantined, false);
    res = await send("upload", "file", "slow-chat", { purpose: "message" });
    assert.equal(res.status, 200, "approved bytes are allowed afterwards");

    res = await adminCall("POST", `/moderation/media/${csamId}/decide`, { decision: "approve" });
    assert.equal(res.status, 403, "moderator cannot decide a sexual_minors item");
    res = await adminCall("POST", `/moderation/media/${csamId}/decide`, { decision: "sanctioned" }, "owner");
    assert.equal(res.status, 200);
    assert.ok(state.auditLog.some((a) => a.action === "flagged_media_sanctioned" && a.target === csamId));
    res = await adminCall("POST", `/moderation/media/not-a-uuid/decide`, { decision: "approve" });
    assert.equal(res.status, 400);
    res = await adminCall("GET", "/moderation/media?status=decided");
    list = await res.json();
    assert.ok(list.items.some((x) => x.id === goreId && x.review === "removed"));

    // 10. no table yet: uploads are still checked and refused, nothing stored, queue not ready
    const bare = createFakeSupabase({ users: [] }, { missingTables: ["media_scans"] });
    mediaSafety.__setForTests({ supabase: bare });
    const warn = console.warn;
    let warned = 0;
    console.warn = (...a) => { if (String(a[0]).includes("media_scans")) warned += 1; };
    try {
      const t = await mediaSafety.screen(Buffer.from("explicit-no-table"), { mime: "image/png", userId: ALICE, purpose: "message" });
      assert.equal(t.status, "block", "blocked without the table");
      const t2 = await mediaSafety.screen(Buffer.from("explicit-no-table-2"), { mime: "image/png", userId: ALICE, purpose: "message" });
      assert.equal(t2.status, "block");
      assert.equal(warned, 1, "the missing table is logged once");
      assert.deepEqual(await store.list(), { ready: false, items: [] });
    } finally {
      console.warn = warn;
      mediaSafety.__setForTests({ supabase: null });
    }

    // 11. MEDIA_SAFETY=off: nothing is checked
    process.env.MEDIA_SAFETY = "off";
    const callsOff = classifyCalls;
    const off = await mediaSafety.screen(Buffer.from("explicit-off"), { mime: "image/png" });
    assert.equal(off.status, "allow");
    assert.equal(classifyCalls, callsOff);
    delete process.env.MEDIA_SAFETY;

    // 12. every upload route is wired (static check)
    const src = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
    const mediaSrc = src("routes/media.js");
    for (const route of ["/upload", "/avatar", "/banner", "/banner-image"]) {
      const start = mediaSrc.indexOf(`router.post("${route}"`);
      assert.ok(start >= 0, route);
      const next = mediaSrc.indexOf("router.", start + 10);
      const handler = mediaSrc.slice(start, next < 0 ? undefined : next);
      assert.ok(handler.includes("mediaSafety.screen(") && handler.includes("sendBlocked(") && handler.includes("noteStored("), `media.js ${route} is checked`);
    }
    const sx = src("routes/serverExpressions.js");
    const fb = sx.slice(sx.indexOf("async function createFromBuffer"), sx.indexOf("async function createFromBuffer") + 4000);
    assert.ok(fb.indexOf("mediaSafety.screen(") > 0 && fb.indexOf("mediaSafety.screen(") < fb.indexOf("store.uploadObject("), "server emoji / stickers are checked before they are stored");
    const sp = src("routes/support.js");
    const su = sp.slice(sp.indexOf('router.post("/upload"'), sp.indexOf("function adminPing"));
    assert.ok(su.includes("mediaSafety.screen(") && su.indexOf("mediaSafety.screen(") < su.indexOf(".upload(path"), "help center screenshots are checked before they are stored");

    const st = src("routes/stories.js");
    const sh = st.slice(st.indexOf('router.post("/",'), st.indexOf("router.", st.indexOf('router.post("/",') + 10));
    assert.ok(sh.includes("mediaSafety.sendBlocked(") && sh.includes("mediaSafety.noteStored("), "stories: blocked + stored");
    assert.ok(sh.indexOf("mediaSafety.screen(") > 0 && sh.indexOf("mediaSafety.screen(") < sh.indexOf("stories.commit("), "story photos / videos are checked before they are stored");

    console.log("mediaSafety.integration: all checks passed");
  } finally {
    server.close();
    classifier.__setClassifierForTests(null);
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
