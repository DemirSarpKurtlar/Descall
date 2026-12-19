"use strict";

/**
 * Kelime zinciri dictionaries (content/chatGames/words.<lang>.txt.gz, sources in
 * WORDS_SOURCES.txt). Loaded lazily, once per language, into a Set (tr ~49k, en ~62k,
 * ru ~138k words). A language without a list plays with the English one.
 */

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const DIR = path.join(__dirname, "../../content/chatGames");
const AVAILABLE = Object.freeze(["tr", "en", "ru"]);
const cache = new Map();

/** The dictionary language a game started in `locale` uses. */
function dictLang(locale) {
  const l = String(locale || "").toLowerCase().slice(0, 2);
  return AVAILABLE.includes(l) ? l : "en";
}

function load(lang) {
  const l = dictLang(lang);
  if (cache.has(l)) return cache.get(l);
  let words = new Set();
  try {
    const raw = zlib.gunzipSync(fs.readFileSync(path.join(DIR, `words.${l}.txt.gz`))).toString("utf8");
    words = new Set(raw.split("\n").filter(Boolean));
  } catch (err) {
    console.warn(`[chatGames] dictionary ${l} not loaded:`, err?.message || err);
  }
  const starts = new Set();
  for (const w of words) starts.add([...w][0]);
  const dict = { lang: l, size: words.size, has: (w) => words.has(w), startsWith: (ch) => starts.has(ch) };
  cache.set(l, dict);
  return dict;
}

module.exports = { AVAILABLE, dictLang, load };
