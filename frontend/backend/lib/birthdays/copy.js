"use strict";

/** Doğum günü server copy lookup (backend/i18n/birthdays.js): live languages, Turkish fallback. */

const { COPY } = require("../../i18n/birthdays");
const { trGenitive } = require("../trSuffix");

const LANGS = Object.freeze(["tr", "en", "de", "es", "fr", "pt-BR", "ru"]);

function langOf(lang) {
  const l = String(lang || "").trim();
  if (LANGS.includes(l)) return l;
  const base = l.slice(0, 2).toLowerCase();
  if (base === "pt") return "pt-BR";
  return LANGS.includes(base) ? base : "tr";
}

/** rt(lang, key, { name }) -> text; {nameGen} = the Turkish genitive of {name}. */
function rt(lang, key, vars = {}) {
  const entry = COPY[key];
  if (!entry) return key;
  const all = { ...vars };
  if (vars.name != null && all.nameGen == null) all.nameGen = trGenitive(String(vars.name));
  const text = entry[langOf(lang)] ?? entry.en;
  return String(text).replace(/\{(\w+)\}/g, (m, k) => (k in all ? String(all[k]) : m));
}

module.exports = { LANGS, langOf, rt };
