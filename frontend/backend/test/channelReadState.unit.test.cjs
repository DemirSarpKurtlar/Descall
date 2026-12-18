/** lib/channelReadState.js: read write with / without mention_count, mention RPC fallback, read event. */
const assert = require("node:assert/strict");
const S = require("../lib/channelReadState");

(async () => {
  // 1. Column exists: one upsert with mention_count 0.
  S.__reset();
  const rows = [];
  const db1 = { from: () => ({ upsert: async (row) => { rows.push(row); return { error: null }; } }) };
  await S.markChannelReadRow(db1, { userId: "u1", channelId: "c1" });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].mention_count, 0);
  assert.equal(rows[0].unread_count, 0);

  // 2. Before the migration: retried without the column, and remembered.
  S.__reset();
  const rows2 = [];
  const db2 = { from: () => ({ upsert: async (row) => { rows2.push(row); return "mention_count" in row ? { error: { code: "PGRST204", message: "Could not find the 'mention_count' column" } } : { error: null }; } }) };
  await S.markChannelReadRow(db2, { userId: "u1", channelId: "c1" });
  await S.markChannelReadRow(db2, { userId: "u1", channelId: "c2" });
  assert.deepEqual(rows2.map((r) => "mention_count" in r), [true, false, false]);

  // 3. Mention RPC: counts unique ids; a missing function is skipped from then on.
  S.__reset();
  let calls = 0;
  const db3 = { rpc: async (name, args) => { calls += 1; assert.equal(name, "bump_channel_mentions"); assert.deepEqual(args.p_user_ids, ["a", "b"]); return { data: 2, error: null }; } };
  assert.equal(await S.bumpChannelMentions(db3, "c1", ["a", "b", "a", null]), 2);
  const db4 = { rpc: async () => { calls += 1; return { data: null, error: { code: "PGRST202", message: "Could not find the function public.bump_channel_mentions" } }; } };
  assert.equal(await S.bumpChannelMentions(db4, "c1", ["a"]), 0);
  assert.equal(await S.bumpChannelMentions(db4, "c1", ["a"]), 0);
  assert.equal(calls, 2);

  // 4. Read event goes to the reader's own room only.
  const sent = [];
  const io = { to: (room) => ({ emit: (ev, p) => sent.push([room, ev, p]) }) };
  S.emitChannelRead(io, "u1", { serverId: "s1", channelId: "c1" });
  assert.deepEqual(sent, [["user:u1", "server:channel:read", { serverId: "s1", channelId: "c1" }]]);
  console.log("channelReadState unit test OK");
})().catch((e) => { console.error(e); process.exit(1); });
