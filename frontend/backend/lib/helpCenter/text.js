"use strict";

/**
 * Yardım merkezi (support.descall.com): Turkish-insensitive text helpers.
 * `fold` lower-cases with the Turkish rules and drops accents, so "sifre", "ŞİFRE"
 * and "şifre" all read "sifre" (i / ı / İ / I, ş / s, ç / c, ğ / g, ö / o, ü / u).
 * Same idea as lib/messageSearch.js and the admin nav search, kept per character so a
 * match can be mapped back to the original text for the highlighted snippet.
 */

const MIN_QUERY = 2;
const MAX_QUERY = 100;

function foldChar(ch) {
  const lower = ch.toLocaleLowerCase("tr");
  if (lower === "\u0131") return "i"; // dotless i
  return lower.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

function fold(text) {
  let out = "";
  for (const ch of String(text || "")) out += foldChar(ch);
  return out;
}

/** Folded text plus, for every folded index, the index in the original string. */
function foldWithMap(text) {
  const src = String(text || "");
  let out = "";
  const map = [];
  let i = 0;
  for (const ch of src) {
    const f = foldChar(ch);
    for (let k = 0; k < f.length; k += 1) map.push(i);
    out += f;
    i += ch.length;
  }
  map.push(src.length);
  return { folded: out, map };
}

function cleanQuery(raw) {
  const q = String(raw || "").replace(/\s+/g, " ").trim().slice(0, MAX_QUERY);
  return q.length >= MIN_QUERY ? q : "";
}

/** Folded words of at least two letters (digits count), duplicates removed. */
function tokens(text) {
  const words = fold(text).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2);
  return [...new Set(words)].slice(0, 12);
}

/** True when a word of `hay` (already folded) starts with `tok`. */
function hasWordPrefix(hay, tok) {
  let at = hay.indexOf(tok);
  while (at >= 0) {
    if (at === 0 || !/[\p{L}\p{N}]/u.test(hay[at - 1])) return true;
    at = hay.indexOf(tok, at + 1);
  }
  return false;
}

/**
 * Relevance of one document for a query. doc = { title, summary, body, keywords }.
 * Every query word must appear somewhere (as a word start in the title / keywords, or
 * anywhere in summary / body); 0 = not a hit.
 */
function scoreDoc(doc, query) {
  const q = fold(cleanQuery(query));
  const toks = tokens(q);
  if (!toks.length) return 0;
  const title = fold(doc.title);
  const keys = fold(Array.isArray(doc.keywords) ? doc.keywords.join(" ") : doc.keywords || "");
  const summary = fold(doc.summary);
  const body = fold(doc.body);
  let score = 0;
  if (q.length >= 3 && title.includes(q)) score += 40;
  if (q.length >= 3 && keys.includes(q)) score += 20;
  for (const tok of toks) {
    let hit = 0;
    if (hasWordPrefix(title, tok)) hit += 12;
    if (hasWordPrefix(keys, tok)) hit += 8;
    if (summary.includes(tok)) hit += 4;
    if (body.includes(tok)) hit += Math.min(4, body.split(tok).length - 1);
    if (!hit) return 0;
    score += hit;
  }
  return score;
}

/** Hits sorted by score (ties: views, then title). */
function search(docs, query, { limit = 20 } = {}) {
  const out = [];
  for (const doc of docs || []) {
    const score = scoreDoc(doc, query);
    if (score > 0) out.push({ doc, score });
  }
  out.sort((a, b) => b.score - a.score || (Number(b.doc.views) || 0) - (Number(a.doc.views) || 0)
    || String(a.doc.title).localeCompare(String(b.doc.title)));
  return out.slice(0, limit);
}

/** A short window around the first query word: { text, start, end } (end exclusive, -1 when none). */
function snippet(source, query, radius = 70) {
  const src = String(source || "").replace(/\s+/g, " ").trim();
  const { folded, map } = foldWithMap(src);
  const toks = tokens(query);
  let at = -1;
  let len = 0;
  for (const tok of toks) {
    const i = folded.indexOf(tok);
    if (i >= 0 && (at < 0 || i < at)) { at = i; len = tok.length; }
  }
  if (at < 0) {
    const cut = src.length > radius * 2;
    return { text: cut ? `${src.slice(0, radius * 2).trimEnd()}…` : src, start: -1, end: -1 };
  }
  const s = map[at];
  const e = map[at + len];
  const from = Math.max(0, s - radius);
  const to = Math.min(src.length, e + radius);
  const head = from > 0 ? "…" : "";
  const tail = to < src.length ? "…" : "";
  const text = `${head}${src.slice(from, to)}${tail}`;
  const start = head.length + (s - from);
  return { text, start, end: start + (e - s) };
}

/** URL slug from a title: folded, a-z0-9 and hyphens, max 80. */
function slugify(text) {
  return fold(text)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

/** Reading time in whole minutes (200 words a minute, at least 1). */
function readMinutes(text) {
  const words = String(text || "").split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

module.exports = { MIN_QUERY, MAX_QUERY, fold, foldWithMap, cleanQuery, tokens, scoreDoc, search, snippet, slugify, readMinutes };
