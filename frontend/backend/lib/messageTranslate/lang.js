"use strict";

/**
 * `lang` on save (message translation, draft A): dm_messages / group_messages /
 * server_messages get a nullable base language code from the offline detector
 * (langDetect.js) when a text message is stored. Until the migration
 * 20261212e_message_translations.sql adds the column, an insert that names it fails
 * with "column does not exist": insertMessage() then retries once without it and stops
 * sending the column for 10 minutes (no probe loop: the next send after that tries again).
 */

const { detectLang } = require("./langDetect");
const spoiler = require("../spoiler");

const RETRY_MS = 10 * 60_000;
const missingUntil = new Map(); // table -> ms

function isMissingLang(err) {
  const msg = String(err?.message || "");
  const code = String(err?.code || "");
  return (code === "42703" || code === "PGRST204") && /\blang\b/.test(msg);
}

/** Row with `lang` added when the table has the column (as far as we know). */
function withLang(table, row) {
  if (!row || (missingUntil.get(table) || 0) > Date.now()) return row;
  const text = String(row.content || "");
  if (!text || text.startsWith("__voice__:")) return row;
  return { ...row, lang: detectLang(text) };
}

/**
 * insert(row).select(cols).single() with `lang`, falling back to the row without it. A row
 * carrying `media_spoiler` (spoiler pictures, migration 20261219c_spoiler.sql) is retried
 * without that column the same way while the migration is not in.
 */
async function insertMessage(supabase, table, row, cols = "id, created_at") {
  let base = row;
  let full = withLang(table, base);
  let res = await supabase.from(table).insert(full).select(cols).single();
  for (let i = 0; i < 2 && res.error; i += 1) {
    if (Object.prototype.hasOwnProperty.call(full, "media_spoiler") && spoiler.isMissingSpoilerColumn(res.error)) {
      spoiler.noteMissing(table);
      base = spoiler.withoutSpoilerColumn(base);
      full = spoiler.withoutSpoilerColumn(full);
    } else if (full.lang !== undefined && base.lang === undefined && isMissingLang(res.error)) {
      missingUntil.set(table, Date.now() + RETRY_MS);
      full = base;
    } else break;
    res = await supabase.from(table).insert(full).select(cols).single();
  }
  return res;
}

module.exports = { withLang, insertMessage, isMissingLang };
