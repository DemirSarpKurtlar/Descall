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

/** insert(row).select(cols).single() with `lang`, falling back to the row without it. */
async function insertMessage(supabase, table, row, cols = "id, created_at") {
  const full = withLang(table, row);
  let res = await supabase.from(table).insert(full).select(cols).single();
  if (res.error && full !== row && isMissingLang(res.error)) {
    missingUntil.set(table, Date.now() + RETRY_MS);
    res = await supabase.from(table).insert(row).select(cols).single();
  }
  return res;
}

module.exports = { withLang, insertMessage, isMissingLang };
