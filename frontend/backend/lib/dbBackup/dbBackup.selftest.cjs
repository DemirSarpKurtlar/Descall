"use strict";
const assert = require("node:assert/strict");
const { Writable } = require("node:stream");
const { createEncryptor, decryptBuffer } = require("./format");
const { exportAll, parseBackup, PAGE } = require("./exporter");

const SECRET = "service-role-key-for-tests-0123456789";

async function encrypt(lines) {
  const parts = [];
  const out = new Writable({ write(c, _e, cb) { parts.push(Buffer.from(c)); cb(); } });
  const { input, done } = createEncryptor(SECRET, out);
  for (const l of lines) input.write(l);
  input.end();
  await done;
  return Buffer.concat(parts);
}

(async () => {
  // Round trip, wrong key, tampering.
  const buf = await encrypt(["hello\n", "world\n"]);
  assert.equal(decryptBuffer(SECRET, buf), "hello\nworld\n");
  assert.throws(() => decryptBuffer("another-key-another-key-123", buf));
  const bad = Buffer.from(buf);
  bad[bad.length - 20] ^= 1;
  assert.throws(() => decryptBuffer(SECRET, bad));
  assert.throws(() => decryptBuffer(SECRET, Buffer.from("nope")));
  assert.throws(() => createEncryptor("", new Writable({ write(_c, _e, cb) { cb(); } })));
  // The plain text never appears in the file.
  assert.equal(buf.includes(Buffer.from("hello")), false);

  // Export pages through every table and writes a matching summary.
  const db = {
    users: Array.from({ length: PAGE + 3 }, (_, i) => ({ id: i, username: `u${i}` })),
    empty_table: [],
    pairs: [{ a: 1, b: 2 }],
  };
  const calls = [];
  let fail = 1;
  const fetchImpl = async (url, init) => {
    const fn = url.split("/rpc/")[1];
    const body = JSON.parse(init.body);
    calls.push(fn);
    assert.equal(init.headers.authorization, `Bearer ${SECRET}`);
    if (fn === "backup_list_tables") {
      if (fail-- > 0) return { ok: false, status: 503, text: async () => "{}" };
      return { ok: true, json: async () => [
        { table_name: "users", pk: ["id"] },
        { table_name: "empty_table", pk: [] },
        { table_name: "pairs", pk: ["a", "b"] },
        { table_name: "skipme", pk: ["id"] },
      ] };
    }
    const rows = db[body.p_table];
    assert.ok(rows, `unexpected table ${body.p_table}`);
    return { ok: true, json: async () => rows.slice(body.p_offset, body.p_offset + body.p_limit) };
  };
  let text = "";
  const res = await exportAll({ url: "https://x.supabase.co/", key: SECRET, write: (l) => { text += l; }, fetchImpl, skip: ["skipme"], sleep: async () => {}, now: () => new Date("2026-12-13T01:00:00Z") });
  assert.equal(res.rows, PAGE + 4);
  assert.deepEqual(res.counts, { users: PAGE + 3, empty_table: 0, pairs: 1 });
  const parsed = parseBackup(text);
  assert.equal(parsed.meta.at, "2026-12-13T01:00:00.000Z");
  assert.equal(parsed.tables.users.length, PAGE + 3);
  assert.equal(parsed.tables.users[PAGE + 2].username, `u${PAGE + 2}`);
  assert.deepEqual(parsed.end.tables, res.counts);
  assert.equal(calls.filter((c) => c === "backup_list_tables").length, 2, "retried after a 503");

  // A 4xx is not retried and its body is never put in the error.
  const denied = async () => ({ ok: false, status: 401, text: async () => JSON.stringify({ code: "PGRST301", message: "secret row data" }) });
  await assert.rejects(
    exportAll({ url: "https://x", key: SECRET, write: () => {}, fetchImpl: denied, sleep: async () => {} }),
    (err) => /HTTP 401 PGRST301/.test(err.message) && !/secret row data/.test(err.message)
  );

  // Full file round trip.
  const file = await encrypt([text]);
  assert.deepEqual(parseBackup(decryptBuffer(SECRET, file)).end, parsed.end);

  // The migration exposes the functions to the service role only.
  const sql = require("node:fs").readFileSync(require("node:path").join(__dirname, "../../../../supabase/migrations/20261212a_backup_export.sql"), "utf8");
  assert.match(sql, /revoke all on function public\.backup_table_chunk\(text, integer, integer\) from public, anon, authenticated/);
  assert.match(sql, /grant execute on function public\.backup_table_chunk\(text, integer, integer\) to service_role/);
  assert.match(sql, /format\('%I', a\.attname\)/);

  console.log("dbBackup selftest ok");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
