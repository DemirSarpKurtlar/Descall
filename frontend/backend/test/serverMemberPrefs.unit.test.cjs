/**
 * lib/serverMemberPrefs.js (account server mute + mention filters) and lib/notifyTokens.js
 * (readable <#kanal> / <@kişi> in pushes).
 *   node frontend/backend/test/serverMemberPrefs.unit.test.cjs
 */
const assert = require("node:assert/strict");
const P = require("../lib/serverMemberPrefs");
const T = require("../lib/notifyTokens");

(async () => {
  const now = Date.parse("2026-12-18T10:00:00Z");

  // normalizeMutedUntil: null / forever / ISO / ms / past / far future / junk.
  assert.deepEqual(P.normalizeMutedUntil(null, now), { ok: true, value: null });
  assert.deepEqual(P.normalizeMutedUntil("forever", now), { ok: true, value: "infinity" });
  assert.deepEqual(P.normalizeMutedUntil(true, now), { ok: true, value: "infinity" });
  assert.deepEqual(P.normalizeMutedUntil(now + 3600_000, now), { ok: true, value: "2026-12-18T11:00:00.000Z" });
  assert.deepEqual(P.normalizeMutedUntil("2026-12-18T09:00:00Z", now), { ok: true, value: null }, "past = unmute");
  assert.deepEqual(P.normalizeMutedUntil(now + 900 * 24 * 3600_000, now), { ok: true, value: "infinity" });
  assert.equal(P.normalizeMutedUntil("yarın", now).ok, false);

  // prefsPayload: keys only when the columns exist; expired reads null; infinity = forever.
  assert.deepEqual(P.prefsPayload({ notification_level: "all" }, now), {});
  assert.deepEqual(P.prefsPayload({ muted_until: "infinity", suppress_everyone: true, suppress_roles: false }, now),
    { mutedUntil: "forever", suppressEveryone: true, suppressRoles: false });
  assert.deepEqual(P.prefsPayload({ muted_until: "2026-12-18T09:00:00Z" }, now).mutedUntil, null);
  assert.equal(P.prefsPayload({ muted_until: "2026-12-18T12:00:00+00:00" }, now).mutedUntil, "2026-12-18T12:00:00.000Z");
  assert.equal(P.isMutedNow({ muted_until: "infinity" }, now), true);
  assert.equal(P.isMutedNow({ muted_until: null }, now), false);

  // Push rules.
  const pref = (o = {}) => ({ level: "all", mutedUntilMs: null, suppressEveryone: false, suppressRoles: false, ...o });
  assert.equal(P.wantsPlainPush(pref(), { now }), true);
  assert.equal(P.wantsPlainPush(pref({ level: "mentions" }), { now }), false);
  assert.equal(P.wantsPlainPush(pref({ mutedUntilMs: Infinity }), { now }), false, "muted server: no plain push");
  assert.equal(P.wantsPlainPush(pref({ mutedUntilMs: now - 1 }), { now }), true, "expired mute");
  assert.equal(P.wantsPlainPush(pref(), { channelMuted: true, now }), false);
  assert.equal(P.dropsMentions(pref({ level: "muted" })), true);
  assert.equal(P.dropsMentions(pref({ mutedUntilMs: Infinity })), false, "muted server keeps mentions");
  assert.equal(P.dropsMentions(undefined), true, "not a member");

  // Suppress: per way of reaching.
  const viaMass = new Set(["a", "c"]);
  const viaRole = new Set(["b", "c"]);
  assert.equal(P.keepAfterSuppress("a", pref({ suppressEveryone: true }), { viaMass, viaRole }), false);
  assert.equal(P.keepAfterSuppress("a", pref({ suppressRoles: true }), { viaMass, viaRole }), true);
  assert.equal(P.keepAfterSuppress("b", pref({ suppressRoles: true }), { viaMass, viaRole }), false);
  assert.equal(P.keepAfterSuppress("c", pref({ suppressEveryone: true }), { viaMass, viaRole }), true, "role still pings");
  assert.equal(P.keepAfterSuppress("c", pref({ suppressEveryone: true, suppressRoles: true }), { viaMass, viaRole }), false);

  // loadMemberPrefs: new columns, then the fallback before the migration (remembered).
  P.__reset();
  const selects = [];
  const fakeDb = (missing) => ({
    from: () => {
      const q = { cols: "" };
      q.select = (c) => { q.cols = c; selects.push(c); return q; };
      q.eq = () => q;
      q.in = async () => (missing && /muted_until/.test(q.cols)
        ? { data: null, error: { code: "42703", message: "column server_members.muted_until does not exist" } }
        : { data: [{ user_id: "u1", notification_level: "mentions", ...(missing ? {} : { muted_until: "infinity", suppress_roles: true }) }], error: null });
      return q;
    },
  });
  let m = await P.loadMemberPrefs(fakeDb(false), "s1", ["u1"]);
  assert.equal(m.get("u1").mutedUntilMs, Infinity);
  assert.equal(m.get("u1").suppressRoles, true);
  P.__reset();
  selects.length = 0;
  m = await P.loadMemberPrefs(fakeDb(true), "s1", ["u1"]);
  m = await P.loadMemberPrefs(fakeDb(true), "s1", ["u1"]);
  assert.equal(m.get("u1").level, "mentions");
  assert.equal(m.get("u1").mutedUntilMs, null);
  assert.deepEqual(selects.map((c) => /muted_until/.test(c)), [true, false, false], "missing columns remembered");

  // channelMutedUsers: the channel or its category.
  let asked = null;
  const muteDb = { from: () => { const q = {}; q.select = () => q; q.in = (col, v) => { if (col === "channel_id") { asked = v; return q; } return Promise.resolve({ data: [{ user_id: "u2" }], error: null }); }; return q; } };
  const set = await P.channelMutedUsers(muteDb, { channelId: "c1", parentId: "cat1", userIds: ["u1", "u2"] });
  assert.deepEqual(asked, ["c1", "cat1"]);
  assert.equal(set.has("u2"), true);

  // notifyTokens: channel / user tokens, voice without "#", unknown / hidden placeholders.
  const C1 = "b12e8c55-8ff6-4374-bfc9-da77c85c69ff";
  const C2 = "11111111-2222-4333-8444-555555555555";
  const V1 = "99999999-2222-4333-8444-555555555555";
  const U1 = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  const text = `Soruların için <#${C1}> kanalına, sesli için <#${V1}>, gizli <#${C2}>; <@${U1}> ve <@!${U1}> burada. <@&${C1}> rol`;
  const out = T.replaceTokens(text, {
    channelOf: (id) => ({ [C1]: { name: "yardım-iste", type: "text" }, [V1]: { name: "Sohbet Odası", type: "voice" } }[id] || null),
    userOf: (id) => (id === U1 ? { username: "demir" } : null),
  });
  assert.equal(out, `Soruların için #yardım-iste kanalına, sesli için Sohbet Odası, gizli #…; @demir ve @demir burada. <@&${C1}> rol`);
  assert.equal(T.hasTokens("düz metin"), false);
  assert.equal(T.hasTokens(`<@&${C1}>`), false, "role tokens stay with serverMentions");

  // publicChannelIds: a channel (or its category) hidden from @everyone is not named.
  const VIEW = 1024n;
  const open = T.publicChannelIds(
    [{ id: C1 }, { id: C2, parent_id: "cat" }, { id: V1 }],
    [{ channel_id: "cat", target_type: "role", target_id: "every", deny_permissions: "1024" },
      { channel_id: V1, target_type: "role", target_id: "other", deny_permissions: "1024" }],
    "every",
    VIEW
  );
  assert.deepEqual([...open].sort(), [C1, V1].sort());

  // resolveNotifyTokens end to end with a tiny fake db.
  const tables = {
    server_channels: [{ id: C1, name: "yardım-iste", type: "text", parent_id: null, server_id: "s1" }, { id: C2, name: "yonetim", type: "text", parent_id: null, server_id: "s1" }],
    server_roles: [{ id: "every", server_id: "s1", is_everyone: true }],
    server_channel_overrides: [{ channel_id: C2, target_type: "role", target_id: "every", deny_permissions: "1024" }],
    server_members: [{ server_id: "s1", user_id: U1 }],
    users: [{ id: U1, username: "demir" }],
  };
  const db = {
    from: (t) => {
      let rows = tables[t] || [];
      const q = {
        select: () => q,
        eq: (c, v) => { rows = rows.filter((r) => r[c] === v); return q; },
        in: (c, v) => { rows = rows.filter((r) => v.includes(r[c])); return q; },
        then: (res) => res({ data: rows, error: null }),
      };
      return q;
    },
  };
  assert.equal(await T.resolveNotifyTokens(db, "s1", `<#${C1}> ve <#${C2}>, <@${U1}>`), "#yardım-iste ve #…, @demir");
  assert.equal(await T.resolveNotifyTokens(db, "s1", "selam"), "selam");

  console.log("serverMemberPrefs + notifyTokens unit test OK");
})().catch((e) => { console.error(e); process.exit(1); });
