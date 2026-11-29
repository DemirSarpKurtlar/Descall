"use strict";

// Postgres regular expressions in supabase/migrations must be ones Postgres can run.
//   node frontend/backend/test/migrationRegex.test.cjs
//
// Postgres allows at most 255 repetitions in a bound ({m}, {m,}, {m,n}; RE_DUP_MAX). A larger
// bound is not refused when the table is created: the check only fails when a row is written,
// with "invalid regular expression: invalid repetition count(s)" (SQLSTATE 2201B). That is how
// passkey_credentials (20261124p) refused every passkey on every platform until 20261128b
// (iPhone bug report, 28 Nov 2026: "Bir seyler ters gitti" after "Passkey olustur").

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const RE_DUP_MAX = 255;
const dir = path.join(__dirname, "..", "..", "..", "supabase", "migrations");
const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
assert.ok(files.length > 100, "migrations found");

/** Regex literals in SQL: the right side of ~ ~* !~ !~* and the pattern of regexp_* calls. */
function regexLiterals(sql) {
  const body = sql.replace(/--[^\n]*/g, "");
  const out = [];
  const lit = "'((?:[^']|'')*)'";
  for (const m of body.matchAll(new RegExp(`!?~\\*?\\s*(?:E)?${lit}`, "g"))) out.push(m[1].replace(/''/g, "'"));
  for (const m of body.matchAll(new RegExp(`regexp_\\w+\\s*\\([^,()']*(?:\\([^()]*\\))?[^,()']*,\\s*(?:E)?${lit}`, "gi"))) out.push(m[1].replace(/''/g, "'"));
  return out;
}

/** Bounds over RE_DUP_MAX in one pattern ([] / escaped braces are not bounds). */
function badBounds(pattern) {
  const bad = [];
  const plain = pattern.replace(/\\./g, "").replace(/\[(?:\\.|[^\]])*\]/g, "x");
  for (const m of plain.matchAll(/\{(\d+)(?:,(\d*))?\}/g)) {
    const lo = Number(m[1]);
    const hi = m[2] ? Number(m[2]) : lo;
    if (lo > RE_DUP_MAX || hi > RE_DUP_MAX) bad.push(m[0]);
  }
  return bad;
}

// The scanner itself.
assert.deepEqual(badBounds("^[A-Za-z0-9_-]{16,1400}$"), ["{16,1400}"], "the passkey check is caught");
assert.deepEqual(badBounds("^[0-9a-f]{64}$"), []);
assert.deepEqual(badBounds("^a{256}$"), ["{256}"]);
assert.deepEqual(badBounds("^[{]{300}x$").length, 1, "a brace inside [] is not a bound");
assert.deepEqual(regexLiterals("CHECK (x ~ '^[a-z]{2,3}$') -- y ~ 'a{999}'"), ["^[a-z]{2,3}$"], "comments are skipped");
assert.deepEqual(regexLiterals("where regexp_replace(lower(name), 'a{300}', '')"), ["a{300}"]);

const problems = [];
for (const f of files) {
  const sql = fs.readFileSync(path.join(dir, f), "utf8");
  for (const p of regexLiterals(sql)) for (const b of badBounds(p)) problems.push(`${f}: '${p}' uses ${b}`);
}
assert.deepEqual(problems, [], `Postgres cannot run these regular expressions (bounds over ${RE_DUP_MAX}):\n${problems.join("\n")}`);

// The repair for databases that already have the broken check.
{
  const fix = fs.readFileSync(path.join(dir, "20261128b_passkey_credential_id_check.sql"), "utf8");
  assert.match(fix, /DROP CONSTRAINT IF EXISTS passkey_credentials_credential_id_check/);
  assert.match(fix, /ADD CONSTRAINT passkey_credentials_credential_id_check\s+CHECK \(credential_id ~ '\^\[A-Za-z0-9_-\]\+\$' AND char_length\(credential_id\) BETWEEN 16 AND 1400\)/);
  const created = fs.readFileSync(path.join(dir, "20261124p_passkeys.sql"), "utf8");
  assert.match(created, /credential_id text NOT NULL CHECK \(credential_id ~ '\^\[A-Za-z0-9_-\]\+\$' AND char_length\(credential_id\) BETWEEN 16 AND 1400\)/, "a new database gets the same rule");
  // Real credential ids: Apple 20 bytes (27 chars), Windows Hello / Android 32 bytes (43), a
  // security key's 1023-byte maximum (1364).
  const check = (id) => /^[A-Za-z0-9_-]+$/.test(id) && id.length >= 16 && id.length <= 1400;
  for (const bytes of [12, 20, 32, 64, 1023]) assert.ok(check(Buffer.alloc(bytes, 0xfb).toString("base64url")), `${bytes}-byte id`);
  assert.equal(check("short"), false);
  assert.equal(check(`${"A".repeat(20)}=`), false, "base64 padding is not base64url");
}

console.log(`migration regex test OK (${files.length} files)`);
