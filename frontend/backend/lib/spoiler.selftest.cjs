"use strict";

// Spoiler (draft A "Buzlu cam"), server side: masking before every cut (pushes, previews,
// search snippets, watch, message requests), the media flag and its fallbacks before the
// migration, and translation keeping the hidden words between their markers.
// Run: node backend/lib/spoiler.selftest.cjs

process.env.SUPABASE_URL = process.env.SUPABASE_URL || "http://127.0.0.1:1";
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "test";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const spo = require("./spoiler");

(async () => {
  // Masking + cuts.
  assert.equal(spo.maskSpoilers("Final: ||katil uşak|| bitti"), "Final: [spoiler] bitti");
  const long = `${"a".repeat(130)} ||${"gizli ".repeat(10)}||`;
  assert.ok(!spo.maskedSlice(long, 140).includes("gizli"), "a cut never shows half a spoiler");
  assert.ok(!long.slice(0, 140).includes("||gizli gizli gizli||") && long.slice(0, 140).includes("gizli"), "(the naive cut would)");
  assert.equal(spo.onlySpoiler("||a|| ||b||"), true);
  assert.equal(spo.onlySpoiler("x ||a||"), false);
  assert.deepEqual(spo.widenToSpoilers("ab ||cdef|| gh", 5, 12), [3, 12]);

  // Media flag.
  assert.equal(spo.mediaSpoilerFlag({ spoiler: true }), true);
  assert.equal(spo.mediaSpoilerFlag({ spoiler: "true" }), false, "only a real boolean");
  assert.equal(spo.canSpoilerMedia("voice"), false);
  assert.equal(spo.spoilerMediaKey("video"), "push.spoilerVideo");
  assert.equal(spo.spoilerMediaKey("image"), "push.spoilerImage");

  // Insert fallback before the migration (lib/messageTranslate/lang.js insertMessage).
  spo.__reset();
  const { insertMessage } = require("./messageTranslate/lang");
  const seen = [];
  const fakeDb = {
    from: () => ({
      insert: (row) => ({
        select: () => ({
          single: async () => {
            seen.push(row);
            if ("media_spoiler" in row) return { data: null, error: { code: "PGRST204", message: "Could not find the 'media_spoiler' column of 'dm_messages' in the schema cache" } };
            return { data: { id: "m1", created_at: "2026-12-19T00:00:00Z" }, error: null };
          },
        }),
      }),
    }),
  };
  const row = spo.withSpoilerColumn("dm_messages", { content: "", media_url: "u", media_type: "image" }, true);
  assert.equal(row.media_spoiler, true);
  const res = await insertMessage(fakeDb, "dm_messages", row);
  assert.equal(res.data.id, "m1", "retried without the column");
  assert.equal(seen.length, 2);
  assert.equal(spo.columnReady("dm_messages"), false, "column left out for 10 minutes");
  assert.equal(spo.withSpoilerColumn("dm_messages", { a: 1 }, true).media_spoiler, undefined);
  spo.__reset();
  let calls = 0;
  const sel = await spo.selectWithSpoiler("server_messages", "id", async (cols) => {
    calls += 1;
    return cols.includes("media_spoiler") ? { error: { code: "42703", message: "column server_messages.media_spoiler does not exist" } } : { data: [{ id: 1 }], error: null };
  });
  assert.deepEqual(sel.data, [{ id: 1 }]);
  assert.equal(calls, 2);
  spo.__reset();

  // Pushes: the last line in webPush and the iOS alert text.
  const webPush = require("./webPush");
  const masked = webPush.withSpoilerPreview({ body: "Bak ||sır||", text: "Bak ||sır||", rawText: "Bak ||sır||" });
  assert.equal(masked.body, "Bak [spoiler]");
  assert.equal(masked.rawText, "Bak [spoiler]");
  const plain = { body: "selam" };
  assert.equal(webPush.withSpoilerPreview(plain), plain, "nothing to do: same object");
  const ios = require("./iosAlertPush");
  const ev = ios.describeEvent({ type: "dm", fromName: "Ayşe", text: "İzledim! ||Jinx kazanıyor|| ve", previewKind: "text" }, "tr");
  assert.ok(!ev.body.includes("Jinx"), "iOS alert text masks spoilers");
  const evImg = ios.describeEvent({ type: "dm", fromName: "Mert", text: "", previewKind: "spoiler" }, "tr");
  assert.equal(evImg.body, "Spoiler görsel");
  const evVid = ios.describeEvent({ type: "dm", fromName: "Mert", text: "", previewKind: "spoiler-video" }, "en");
  assert.equal(evVid.body, "Spoiler video");

  // Previews: DM list, group list, message request, watch, search snippet.
  const { formatDmPreview } = require("./dmMessages");
  assert.equal(formatDmPreview({ text: "İzledim! ||x|| ve" }), "İzledim! [spoiler] ve");
  const { formatGroupListPreview } = require("./groupList");
  assert.ok(!formatGroupListPreview({ content: `${"a ".repeat(30)}||gizli kelime burada||`, sender: { username: "can" } }).includes("gizli"));
  const { messageRequestPreview } = require("./messageRequestStore");
  assert.equal(messageRequestPreview({ text: "||sır||" }), "[spoiler]");
  const { snippet } = require("./messageSearch");
  const sn = snippet(`${"x".repeat(80)} ||uzun gizli metin burada|| ${"y".repeat(80)} anahtar`, "anahtar", 40);
  const pipes = (sn.text.match(/\|\|/g) || []).length;
  assert.equal(pipes % 2, 0, "a snippet never cuts a spoiler in half");
  const sn2 = snippet("aaaa ||gizli bir şey burada uzun|| son", "gizli", 3);
  assert.ok(sn2.text.includes("||gizli bir şey burada uzun||"), "window widened to the whole part");
  const { threadLine } = require("./notifyActions");
  assert.equal(threadLine({ id: 1, sender_id: "a", content: "a ||b||" }, { myId: "a", nameOf: () => "" }).text, "a [spoiler]");

  // Translation: markers kept around the hidden words, in order.
  const m = require("./messageTranslate/model");
  const p = m.protect("İzledim! ||Jinx kazanıyor|| ve https://a.com ||son||");
  assert.ok(!p.text.includes("||"), "markers are placeholders");
  assert.equal(p.tokens.filter((x) => x === "||").length, 4);
  const translated = p.text.replace("İzledim!", "I watched it!").replace("Jinx kazanıyor", "Jinx wins").replace(" ve ", " and ").replace("son", "end");
  const ok = m.restore(translated, p.tokens);
  assert.equal(ok.ok, true);
  assert.equal(ok.text, "I watched it! ||Jinx wins|| and https://a.com ||end||");
  const [o1, c1] = p.tokens.map((t, i) => (t === "||" ? i : -1)).filter((i) => i >= 0);
  const moved = translated.replace(`⟦${o1}⟧Jinx wins⟦${c1}⟧`, `⟦${o1}⟧⟦${c1}⟧ Jinx wins`);
  assert.equal(m.restore(moved, p.tokens).ok, false, "hidden words moved out = rejected");
  const swapped = translated.replace(`⟦${o1}⟧`, "@@").replace(`⟦${c1}⟧`, `⟦${o1}⟧`).replace("@@", `⟦${c1}⟧`);
  assert.equal(m.restore(swapped, p.tokens).ok, false, "markers swapped = rejected");
  const big = m.protect(`${"kelime ".repeat(40)}||${"gizli ".repeat(40)}||`);
  const cut = m.cutProtected(big.text, 300, big.tokens);
  assert.ok(!cut.text.includes("gizli"), "a cut inside a spoiler leaves the hidden words out");
  assert.equal(m.restore(m.keepUsed(cut.text, big.tokens).text, m.keepUsed(cut.text, big.tokens).tokens).ok, true);

  // Scheduled attachment keeps the flag (column or SPOILER_ name).
  const { attachmentOf } = require("./scheduledMessages");
  assert.equal(attachmentOf({ media_ref: "sb://x", media_type: "image", media_spoiler: true }).spoiler, true);
  assert.equal(attachmentOf({ media_ref: "sb://x", media_type: "image", original_name: "SPOILER_a.png" }).spoiler, true);
  assert.equal(attachmentOf({ media_ref: "sb://x", media_type: "document", original_name: "SPOILER_a.pdf" }).spoiler, undefined);

  // Send paths accept the flag and mask their notification text.
  const rd = (rel) => fs.readFileSync(path.join(__dirname, rel), "utf8");
  for (const f of ["../socket/handlers.js", "../socket/groupHandlers.js", "../socket/serverChannelHandlers.js"]) {
    const src = rd(f);
    assert.match(src, /spoiler: spoilerFlag, mediaSpoiler: mediaSpoilerFlag/, `${f} reads the flag`);
    assert.match(src, /withSpoilerColumn\(/, `${f} stores the flag`);
    assert.match(src, /maskSpoilers\(/, `${f} masks notification text`);
  }
  assert.match(rd("./notifyActions.js"), /media\.spoiler === true/, "quick replies / scheduled sends keep the flag");
  const mig = fs.readFileSync(path.join(__dirname, "../../../supabase/migrations/20261219c_spoiler.sql"), "utf8");
  for (const t of ["dm_messages", "group_messages", "server_messages", "scheduled_messages"]) {
    assert.match(mig, new RegExp(`alter table public\\.${t}\\s+add column if not exists media_spoiler boolean not null default false`));
  }
  assert.ok(!/\b(drop|grant)\b/i.test(mig.replace(/--.*$/gm, "")), "additive, no grants");

  console.log("spoiler.selftest: ok");
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
