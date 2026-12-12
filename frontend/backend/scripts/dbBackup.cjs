#!/usr/bin/env node
"use strict";
/**
 * Off-site database backup tool (docs/ops/db-backup.md).
 *
 *   node scripts/dbBackup.cjs export --out=<file>          SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
 *   node scripts/dbBackup.cjs verify --file=<file>         row counts in the file match its own summary
 *   node scripts/dbBackup.cjs extract --file=<file> --dir=<dir>   one JSON file per table
 *   node scripts/dbBackup.cjs restore --file=<file> --tables=a,b [--yes]
 *        upserts those tables into SUPABASE_URL (dry run without --yes)
 *
 * The decrypt key is the service role key of the project the backup came from
 * (BACKUP_SECRET overrides it, e.g. after a key rotation).
 * Nothing here prints row data.
 */
const fs = require("node:fs");
const path = require("node:path");
const { createEncryptor, decryptBuffer } = require("../lib/dbBackup/format");
const { exportAll, parseBackup } = require("../lib/dbBackup/exporter");

function arg(name) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : null;
}
const has = (name) => process.argv.includes(`--${name}`);
const secret = () => process.env.BACKUP_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "";

function need(v, what) {
  if (!v) {
    console.error(`missing ${what}`);
    process.exit(2);
  }
  return v;
}

async function doExport() {
  const url = need(process.env.SUPABASE_URL, "SUPABASE_URL");
  const key = need(process.env.SUPABASE_SERVICE_ROLE_KEY, "SUPABASE_SERVICE_ROLE_KEY");
  const out = need(arg("out"), "--out");
  const stream = fs.createWriteStream(out);
  const { input, done } = createEncryptor(secret(), stream);
  const res = await exportAll({ url, key, write: (line) => input.write(line), log: (m) => console.log(m) });
  input.end();
  await done;
  await new Promise((r, j) => stream.end((e) => (e ? j(e) : r())));
  console.log(`backup written: ${(fs.statSync(out).size / 1048576).toFixed(1)} MB, ${res.tables} tables, ${res.rows} rows`);
}

function load() {
  const file = need(arg("file"), "--file");
  return parseBackup(decryptBuffer(secret(), fs.readFileSync(file)));
}

function doVerify() {
  const b = load();
  if (!b.meta || !b.end) throw new Error("backup incomplete (no meta or end line)");
  let bad = 0;
  for (const [t, n] of Object.entries(b.end.tables)) {
    const got = (b.tables[t] || []).length;
    if (got !== n) {
      bad += 1;
      console.error(`count mismatch in ${t}`);
    }
  }
  if (bad) process.exit(1);
  console.log(`verified: taken ${b.meta.at}, ${Object.keys(b.end.tables).length} tables, ${b.end.rows} rows`);
}

function doExtract() {
  const b = load();
  const dir = need(arg("dir"), "--dir");
  fs.mkdirSync(dir, { recursive: true });
  for (const t of b.meta.tables) {
    fs.writeFileSync(path.join(dir, `${t.name}.json`), JSON.stringify(b.tables[t.name] || []));
  }
  fs.writeFileSync(path.join(dir, "_summary.json"), JSON.stringify({ at: b.meta.at, tables: b.end.tables, pk: b.meta.tables }, null, 2));
  console.log(`extracted ${b.meta.tables.length} tables to ${dir}`);
}

async function doRestore() {
  const url = need(process.env.SUPABASE_URL, "SUPABASE_URL");
  const key = need(process.env.SUPABASE_SERVICE_ROLE_KEY, "SUPABASE_SERVICE_ROLE_KEY");
  const wanted = need(arg("tables"), "--tables").split(",").map((s) => s.trim()).filter(Boolean);
  const b = load();
  const pkOf = Object.fromEntries(b.meta.tables.map((t) => [t.name, t.pk]));
  for (const t of wanted) {
    const rows = b.tables[t] || [];
    if (!pkOf[t]) throw new Error(`table not in backup: ${t}`);
    console.log(`${t}: ${rows.length} rows${has("yes") ? "" : " (dry run, add --yes to write)"}`);
    if (!has("yes")) continue;
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500);
      const q = pkOf[t].length ? `?on_conflict=${encodeURIComponent(pkOf[t].join(","))}` : "";
      const res = await fetch(`${url.replace(/\/+$/, "")}/rest/v1/${encodeURIComponent(t)}${q}`, {
        method: "POST",
        headers: {
          apikey: key,
          authorization: `Bearer ${key}`,
          "content-type": "application/json",
          prefer: "resolution=merge-duplicates,return=minimal",
        },
        body: JSON.stringify(chunk),
      });
      if (!res.ok) throw new Error(`${t}: HTTP ${res.status} at row ${i}`);
    }
  }
}

const cmd = process.argv[2];
const run = { export: doExport, verify: doVerify, extract: doExtract, restore: doRestore }[cmd];
if (!run) {
  console.error("usage: dbBackup.cjs export|verify|extract|restore");
  process.exit(2);
}
Promise.resolve()
  .then(run)
  .catch((err) => {
    console.error(err && err.message ? err.message : "failed");
    process.exit(1);
  });
