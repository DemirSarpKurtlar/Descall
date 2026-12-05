/**
 * Avatar / tile initials. Upper-cased with the UI locale: Turkish rules
 * ("i" -> "İ") only when the app runs in Turkish, plain toUpperCase()
 * otherwise, so "ivan" reads "I" in English and "İ" only in a Turkish UI.
 * Letters are whole graphemes (an accented letter or a flag stays in one piece).
 */
import { getLocale } from "../i18n/runtime.js";

function currentLocale() {
  try {
    return getLocale() || "";
  } catch {
    return "";
  }
}

/** Upper-case `text` for the UI locale (default: the app's current locale). */
export function upperForLocale(text, locale = currentLocale()) {
  const s = String(text ?? "");
  const loc = String(locale || "").toLowerCase();
  if (loc === "tr" || loc.startsWith("tr-")) return s.toLocaleUpperCase("tr");
  return s.toUpperCase();
}

let segmenter = null;
function firstGrapheme(word) {
  const s = String(word || "");
  if (!s) return "";
  try {
    if (!segmenter && typeof Intl !== "undefined" && Intl.Segmenter) segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    if (segmenter) {
      for (const part of segmenter.segment(s)) return part.segment;
    }
  } catch {
    /* fall through */
  }
  return Array.from(s)[0] || "";
}

/**
 * "Ada Lovelace" -> "AL", "@ivan" -> "I" (en) / "İ" (tr), "" -> fallback.
 * First grapheme of up to `max` words (default 2); a leading "@" is dropped.
 */
export function initials(name, { max = 2, locale, fallback = "?" } = {}) {
  const words = String(name ?? "").trim().replace(/^@+/, "").split(/\s+/u).filter(Boolean);
  if (!words.length) return fallback;
  const out = words.slice(0, Math.max(1, max)).map(firstGrapheme).join("");
  return out ? upperForLocale(out, locale === undefined ? currentLocale() : locale) : fallback;
}

/** One letter: the first grapheme of the name, upper-cased for the UI locale. */
export function initialLetter(name, { locale, fallback = "?" } = {}) {
  return initials(name, { max: 1, locale, fallback });
}
