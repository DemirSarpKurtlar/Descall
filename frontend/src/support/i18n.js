// Help center copy: one small catalog per locale (src/i18n/locales/sup.<id>.js), loaded on
// demand; English is the fallback for a missing key. Kept apart from the app catalogs so
// the help site never downloads them (and the app never downloads these).
import { formatMessage } from "../i18n/message.js";
import en from "../i18n/locales/sup.en.js";
import registry from "../i18n/locales.json";

const LOADERS = {
  tr: () => import("../i18n/locales/sup.tr.js"),
  de: () => import("../i18n/locales/sup.de.js"),
  es: () => import("../i18n/locales/sup.es.js"),
  fr: () => import("../i18n/locales/sup.fr.js"),
  "pt-BR": () => import("../i18n/locales/sup.pt-BR.js"),
  ru: () => import("../i18n/locales/sup.ru.js"),
};

/** Native language names and Intl tags from the app registry (one source). */
export const NATIVE_NAMES = Object.fromEntries(registry.locales.map((l) => [l.id, l.name]));
const INTL = Object.fromEntries(registry.locales.map((l) => [l.id, l.intl || l.id]));

let current = { locale: "en", table: en };

export async function loadLocale(locale) {
  if (locale === "en" || !LOADERS[locale]) {
    current = { locale: "en", table: en };
    return current;
  }
  try {
    const mod = await LOADERS[locale]();
    current = { locale, table: mod.default || {} };
  } catch {
    current = { locale: "en", table: en };
  }
  return current;
}

export function activeLocale() {
  return current.locale;
}

/** Translate a help center key. */
export function tx(key, vars) {
  const str = current.table[key] ?? en[key] ?? key;
  return vars ? formatMessage(str, vars, current.locale) : str;
}

const dateCache = new Map();
/** "7 December 2026" in the page language. */
export function fmtDate(value, opts = { day: "numeric", month: "long", year: "numeric" }) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const key = `${current.locale}|${JSON.stringify(opts)}`;
  let f = dateCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(INTL[current.locale] || current.locale, opts);
    dateCache.set(key, f);
  }
  return f.format(d);
}

export function fmtNumber(n, opts) {
  return new Intl.NumberFormat(INTL[current.locale] || current.locale, opts).format(n);
}
