"use strict";

const { createFakeSupabase } = require("../test/fakeSupabase.cjs");
const store = require("./messageRequestStore");

function assert(cond, msg) {
  if (!cond) throw new Error("FAIL: " + msg);
}

function missingClient() {
  return {
    from() {
      const query = {
        upsert() { return query; },
        select() { return query; },
        eq() { return query; },
        delete() { return query; },
        maybeSingle() { return query; },
        then(resolve) {
          resolve({ data: null, error: { code: "42P01", message: "relation dm_message_requests does not exist" } });
        },
      };
      return query;
    },
  };
}

(async () => {
  store.resetMessageRequests();
  const preview = store.messageRequestPreview({ text: "hello there", mediaType: null, mediaUrl: null });
  assert(preview === "hello there", "text preview");
  assert(store.messageRequestPreview({ mediaType: "voice" }) === "Voice message", "voice preview");
  assert(store.messageRequestPreview({ mediaUrl: "https://cdn/a.png" }) === "Attachment", "media preview");

  const fake = createFakeSupabase({ dm_message_requests: [] });
  const saved = await store.upsertMessageRequest(fake, {
    fromUserId: "cara",
    toUserId: "bob",
    username: "cara",
    preview: "hi bob",
  });
  assert(saved && saved.id === "cara", "public id is the sender");
  assert(saved.preview === "hi bob", "preview stored");
  assert(fake._tables.dm_message_requests.rows.length === 1, "row persisted");

  const again = await store.upsertMessageRequest(fake, {
    fromUserId: "cara",
    toUserId: "bob",
    username: "cara",
    preview: "updated",
  });
  assert(again.preview === "updated", "upsert replaces preview");
  assert(fake._tables.dm_message_requests.rows.length === 1, "still one row");

  store.resetMessageRequests();
  const listed = await store.listMessageRequests(fake, "bob");
  assert(listed.length === 1 && listed[0].preview === "updated", "list hydrates from the table");

  const removed = await store.deleteMessageRequest(fake, "cara", "bob");
  assert(removed && removed.id === "cara", "delete returns the request");
  assert((await store.listMessageRequests(fake, "bob")).length === 0, "inbox empty after decline");
  assert(fake._tables.dm_message_requests.rows.length === 0, "row deleted");

  // A node that never saw the request (memory empty) still gets it back with its start time.
  await store.upsertMessageRequest(fake, { fromUserId: "dana", toUserId: "bob", username: "dana", preview: "x" });
  const startedAt = fake._tables.dm_message_requests.rows.find((r) => r.from_user_id === "dana").created_at;
  store.resetMessageRequests();
  const cold = await store.deleteMessageRequest(fake, "dana", "bob");
  assert(cold && cold.id === "dana" && cold.createdAt === startedAt, "cold delete returns the table row: " + JSON.stringify(cold));

  // The pending window: from the first message, with clock slack; only the sender's unread rows count.
  assert(store.pendingWindowStart("nope") === null, "bad time = no window");
  assert(store.pendingWindowStart("2026-12-05T10:00:05.000Z") === "2026-12-05T10:00:00.000Z", "5 s slack");
  const unread = store.countPendingUnread([
    { from: { id: "dana" }, timestamp: "2026-12-05T10:00:06.000Z" },
    { from: { id: "dana" }, timestamp: "2026-12-05T10:00:07.000Z", readAt: "2026-12-05T10:01:00.000Z" },
    { from: { id: "bob" }, timestamp: "2026-12-05T10:00:08.000Z" },
    { from: { id: "dana" }, timestamp: "2026-01-01T00:00:00.000Z" },
  ], { fromUserId: "dana", since: "2026-12-05T10:00:05.000Z" });
  assert(unread === 1, "one unread request message: " + unread);

  // Decline: only the request's own messages go.
  const msgs = createFakeSupabase({
    dm_messages: [
      { id: "old", from_user_id: "dana", to_user_id: "bob", created_at: "2026-01-01T00:00:00.000Z" },
      { id: "r1", from_user_id: "dana", to_user_id: "bob", created_at: "2026-12-05T10:00:06.000Z" },
      { id: "mine", from_user_id: "bob", to_user_id: "dana", created_at: "2026-12-05T10:00:07.000Z" },
    ],
  });
  const dropped = await store.dropPendingRequestMessages(msgs, { fromUserId: "dana", toUserId: "bob", since: "2026-12-05T10:00:05.000Z" });
  assert(dropped === 1, "one request message dropped: " + dropped);
  assert(msgs._tables.dm_messages.rows.map((r) => r.id).join(",") === "old,mine", "older history and the other side stay");
  assert(await store.dropPendingRequestMessages(msgs, { fromUserId: "dana", toUserId: "bob", since: null }) === 0, "no window = nothing deleted");

  store.resetMessageRequests();
  const mem = await store.upsertMessageRequest(missingClient(), {
    fromUserId: "cara",
    toUserId: "bob",
    username: "cara",
    preview: "offline table",
  });
  assert(mem && mem.preview === "offline table", "missing table still records the request");
  const memList = await store.listMessageRequests(missingClient(), "bob");
  assert(memList.length === 1, "missing table still lists from memory");

  console.log("messageRequestStore.selftest: ok");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
