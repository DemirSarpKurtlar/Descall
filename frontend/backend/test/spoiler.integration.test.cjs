"use strict";

/**
 * Spoiler (draft A "Buzlu cam"): a spoiler picture on a scheduled message keeps its flag from
 * POST to the send (media_spoiler + SPOILER_ name), a plain one stays plain, and a document
 * is never a spoiler. Push text of a spoiler is masked on the way out (lib/webPush).
 *   node frontend/backend/test/spoiler.integration.test.cjs
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";

const assert = require("node:assert/strict");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const A = id(1), B = id(2);
const up = (path, extra = {}) => ({ id: `up-${path}`, uploader_id: A, storage_path: path, public_url: `sb://media-private/${path}`, media_type: "image", mime_type: "image/png", file_size: 2048, original_name: "final.png", ...extra });
const fake = createFakeSupabase({
  users: [{ id: A, username: "alice", active_sessions: [], blocked_users: [] }, { id: B, username: "bora", active_sessions: [], blocked_users: [] }],
  friendships: [{ id: "f1", user_id: A, friend_id: B, status: "accepted" }],
  scheduled_messages: [],
  dm_messages: [],
  media_uploads: [
    up("images/1-final.png"),
    up("images/2-plain.png", { original_name: "plain.png" }),
    up("files/3-rapor.pdf", { media_type: "document", mime_type: "application/pdf", original_name: "SPOILER_rapor.pdf" }),
    up("images/4-named.png", { original_name: "SPOILER_sahne.png" }),
  ],
});
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const pm = require("../lib/privateMedia");
const { createScheduledMessages } = require("../lib/scheduledMessages");

let clock = Date.parse("2026-12-19T12:00:00.000Z");
const sent = [];
const actions = { reply: async (io, userId, opts) => { sent.push({ userId, ...opts }); return { messageId: `msg-${sent.length}` }; } };
const svc = createScheduledMessages({ getDb: () => fake, now: () => clock, actions, canSend: async () => true, log: { warn() {} } });
const iso = (ms) => new Date(clock + ms).toISOString();
const signed = (p) => pm.signedUrlForPath(p);
const row = (rid) => fake._tables.scheduled_messages.rows.find((r) => r.id === rid);

(async () => {
  const s1 = await svc.create(A, { convType: "dm", convId: B, content: "Final ||Jinx kazanıyor||", sendAt: iso(3600e3), attachment: { url: signed("images/1-final.png"), spoiler: true } });
  assert.equal(s1.attachment.spoiler, true, "listed as a spoiler");
  assert.equal(row(s1.id).media_spoiler, true, "stored in media_spoiler");
  assert.equal(row(s1.id).original_name, "SPOILER_final.png", "the name carries it before the migration");
  assert.equal(row(s1.id).content, "Final ||Jinx kazanıyor||", "text spoilers are plain content");

  const s2 = await svc.create(A, { convType: "dm", convId: B, content: "", sendAt: iso(3600e3), attachment: { url: signed("images/2-plain.png") } });
  assert.equal(s2.attachment.spoiler, undefined, "plain picture stays plain");
  assert.equal(row(s2.id).media_spoiler, undefined);

  const s3 = await svc.create(A, { convType: "dm", convId: B, content: "", sendAt: iso(3600e3), attachment: { url: signed("files/3-rapor.pdf"), spoiler: true } });
  assert.equal(s3.attachment.spoiler, undefined, "a document is never blurred");

  const s4 = await svc.create(A, { convType: "dm", convId: B, content: "", sendAt: iso(3600e3), attachment: { url: signed("images/4-named.png") } });
  assert.equal(s4.attachment.spoiler, true, "SPOILER_ name marks itself");

  clock += 3601e3;
  await svc.tick({ to: () => ({ emit() {} }) });
  const out = (rid) => sent.find((x) => x.media && x.media.url === row(rid).media_ref);
  assert.equal(out(s1.id).media.spoiler, true, "sent as a spoiler");
  assert.equal(out(s1.id).text, "Final ||Jinx kazanıyor||");
  assert.equal(out(s2.id).media.spoiler, undefined);
  assert.equal(out(s4.id).media.spoiler, true);

  // Push text: masked before any cut.
  delete require.cache[require.resolve("../lib/webPush")];
  const webPush = require("../lib/webPush");
  const p = webPush.withTokenPreview({ body: "Bak ||sonunda barışıyorlar|| :ds-wave:", rawText: "Bak ||sonunda barışıyorlar||" });
  assert.ok(!JSON.stringify(p).includes("barışıyorlar"), "no hidden words in a push");

  console.log("spoiler integration test OK");
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
