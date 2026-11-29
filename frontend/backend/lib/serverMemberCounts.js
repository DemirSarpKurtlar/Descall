"use strict";

/**
 * Member counts per server for GET /servers/my (DB incident 29 Nov 2026).
 *
 * The list asked Postgres for one exact head count per server per request, so a reconnect
 * wave paid (members x servers) counts and the official community server was counted once
 * for every one of its members. The number is display only ("N üye"): it is shared by
 * every member for COUNT_TTL_MS, loaded once per server at a time, and forgotten when this
 * process adds or removes a member (join, leave, kick, ban).
 */

const { createCachedLoader } = require("./dbLoad/cachedLoader");

const COUNT_TTL_MS = 60_000;

function db() {
  return require("../db/supabase");
}

const counts = createCachedLoader({
  name: "server-member-counts",
  ttlMs: COUNT_TTL_MS,
  staleMs: 10 * 60_000,
  max: 20_000,
  load: async (serverId) => {
    const { count, error } = await db()
      .from("server_members")
      .select("user_id", { count: "exact", head: true })
      .eq("server_id", serverId);
    if (error) throw error;
    return count || 0;
  },
});

/** [[serverId, count], ...] for `ids`, at most `concurrency` loads at once. */
async function memberCounts(ids, { concurrency = 8 } = {}) {
  const list = [...new Set((ids || []).filter(Boolean))];
  const out = [];
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const id = list[next++];
      const n = await counts.get(id).catch(() => 0);
      out.push([id, n]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, list.length) }, worker));
  return out;
}

function forgetMemberCount(serverId) {
  if (serverId) counts.invalidate(serverId);
}

module.exports = { memberCounts, forgetMemberCount, COUNT_TTL_MS, _counts: counts };
