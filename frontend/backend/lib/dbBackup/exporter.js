"use strict";
/**
 * Copies every public table out through two service-role RPCs
 * (supabase/migrations/20261212a_backup_export.sql) and writes NDJSON lines.
 * Pages are ordered by primary key; rows written while the copy runs may land
 * in it or not, which is fine for a disaster copy (Supabase's own backups are
 * the consistent ones).
 */
const PAGE = 1000;

async function rpc(base, key, fn, body, fetchImpl) {
  const res = await fetchImpl(`${base.replace(/\/+$/, "")}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      apikey: key,
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify(body || {}),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    // Never echo the response body: it may hold row data. Code only.
    let code = "";
    try { code = JSON.parse(text).code || ""; } catch { /* ignore */ }
    const err = new Error(`${fn} failed: HTTP ${res.status}${code ? ` ${code}` : ""}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

async function withRetry(fn, { tries = 4, waitMs = 2000, sleep } = {}) {
  let last;
  for (let i = 0; i < tries; i += 1) {
    try {
      return await fn();
    } catch (err) {
      last = err;
      if (err.status && err.status < 500 && err.status !== 429) break;
      await sleep(waitMs * (i + 1));
    }
  }
  throw last;
}

/**
 * @param {{ url: string, key: string, write: (line: string) => void, fetchImpl?: Function, log?: Function, skip?: string[], sleep?: Function, now?: () => Date }} opts
 */
async function exportAll(opts) {
  const fetchImpl = opts.fetchImpl || fetch;
  const log = opts.log || (() => {});
  const sleep = opts.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const skip = new Set(opts.skip || []);
  const now = opts.now ? opts.now() : new Date();
  const tables = await withRetry(() => rpc(opts.url, opts.key, "backup_list_tables", {}, fetchImpl), { sleep });
  const list = (Array.isArray(tables) ? tables : []).filter((t) => t && t.table_name && !skip.has(t.table_name));
  opts.write(JSON.stringify({ k: "meta", v: 1, at: now.toISOString(), tables: list.map((t) => ({ name: t.table_name, pk: t.pk || [] })) }) + "\n");
  const counts = {};
  let total = 0;
  for (const t of list) {
    let offset = 0;
    let n = 0;
    for (;;) {
      const rows = await withRetry(
        () => rpc(opts.url, opts.key, "backup_table_chunk", { p_table: t.table_name, p_offset: offset, p_limit: PAGE }, fetchImpl),
        { sleep }
      );
      const page = Array.isArray(rows) ? rows : [];
      for (const r of page) opts.write(JSON.stringify({ k: "row", t: t.table_name, r }) + "\n");
      n += page.length;
      offset += page.length;
      if (page.length < PAGE) break;
    }
    counts[t.table_name] = n;
    total += n;
  }
  opts.write(JSON.stringify({ k: "end", tables: counts, rows: total }) + "\n");
  log(`backup: ${list.length} tables, ${total} rows`);
  return { tables: list.length, rows: total, counts };
}

/** Reads NDJSON text back into { meta, tables: {name: rows[]}, end }. */
function parseBackup(text) {
  const out = { meta: null, tables: {}, end: null };
  for (const line of String(text).split("\n")) {
    if (!line) continue;
    const o = JSON.parse(line);
    if (o.k === "meta") out.meta = o;
    else if (o.k === "end") out.end = o;
    else if (o.k === "row") (out.tables[o.t] || (out.tables[o.t] = [])).push(o.r);
  }
  return out;
}

module.exports = { exportAll, parseBackup, PAGE };
