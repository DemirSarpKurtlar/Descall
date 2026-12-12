"use strict";

/**
 * public.message_translations: one shared row per (kind, message, target language), tied
 * to the sha256 of the content it was made from (supabase/migrations/20261212e_message_translations.sql,
 * not applied yet). A missing table pauses the table for 10 minutes with one warning; the
 * feature keeps working from the in-memory cache meanwhile. Edits and deletes drop rows
 * by trigger in the database; rows older than 30 days are swept by `sweep()`.
 */

const supabase = require("../../db/supabase");

const TABLE = "message_translations";
const PAUSE_MS = 10 * 60_000;
const RETENTION_MS = 30 * 24 * 60 * 60_000;
const S = { pausedUntil: 0, warned: false };

function isMissingTable(err) {
  const code = String(err?.code || "");
  const msg = String(err?.message || "");
  return code === "42P01" || code === "PGRST205" || /relation .* does not exist|could not find the table/i.test(msg);
}

function pause(err) {
  S.pausedUntil = Date.now() + PAUSE_MS;
  if (!S.warned) {
    S.warned = true;
    console.warn("[translate] message_translations table missing; memory cache only:", err?.code || err?.message || "");
  }
}

const ready = () => Date.now() >= S.pausedUntil;

/** Stored translation for this content, or null (also null while paused / on error). */
async function read({ kind, messageId, target, hash }) {
  if (!ready()) return null;
  try {
    const { data, error } = await supabase
      .from(TABLE)
      .select("text, source_lang, content_hash, truncated, created_at")
      .eq("kind", kind)
      .eq("message_id", String(messageId))
      .eq("target_lang", target)
      .maybeSingle();
    if (error) {
      if (isMissingTable(error)) pause(error);
      return null;
    }
    if (!data || data.content_hash !== hash) return null;
    if (Date.now() - Date.parse(data.created_at) > RETENTION_MS) return null;
    return { text: data.text, source: data.source_lang || null, truncated: Boolean(data.truncated) };
  } catch {
    return null;
  }
}

/** Save (upsert) a translation; never throws. */
async function write({ kind, messageId, target, hash, text, source, truncated, provider }) {
  if (!ready()) return false;
  try {
    const { error } = await supabase.from(TABLE).upsert(
      {
        kind,
        message_id: String(messageId),
        target_lang: target,
        source_lang: source || null,
        content_hash: hash,
        text,
        truncated: Boolean(truncated),
        provider,
        created_at: new Date().toISOString(),
      },
      { onConflict: "kind,message_id,target_lang" }
    );
    if (error) {
      if (isMissingTable(error)) pause(error);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** Delete rows older than the retention window (leader job, see index.js). */
async function sweep(now = Date.now()) {
  if (!ready()) return 0;
  const cutoff = new Date(now - RETENTION_MS).toISOString();
  const { data, error } = await supabase.from(TABLE).delete().lt("created_at", cutoff).select("message_id");
  if (error) {
    if (isMissingTable(error)) {
      pause(error);
      return 0;
    }
    throw error;
  }
  return (data || []).length;
}

function __reset() {
  S.pausedUntil = 0;
  S.warned = false;
}

module.exports = { read, write, sweep, ready, isMissingTable, RETENTION_MS, TABLE, __reset };
