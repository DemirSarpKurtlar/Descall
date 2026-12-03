/**
 * Words shared by Hesabım and Güvenlik (Ayarlar v4): session titles and places, membership length.
 * Dates and places go through src/i18n/format.js with the UI locale.
 */
import { displayName, formatDate, formatRelativeTime } from "../../../i18n/format.js";
import { sessionKind, sessionTitleParts, maskIp } from "../../../lib/sessionDevice";

export function sessionTitle(t, s) {
  const p = sessionTitleParts(s);
  if (p.appKey) {
    const app = t(p.appKey === "desktop" ? "s4acc.dev.desktopApp" : "s4acc.dev.mobileApp");
    return p.system ? `${p.system} · ${app}` : app;
  }
  if (p.browser && p.system) return `${p.browser} · ${p.system}`;
  return p.browser || p.system || t("s4acc.dev.unknown");
}

export function sessionPlace(s, locale) {
  const pl = s?.place;
  if (!pl?.country) return "";
  return pl.city || displayName(pl.country, locale, "region");
}

/** "İstanbul · Şu an etkin" / "Ankara · 3 saat önce". */
export function sessionWhen(t, s, locale, now = Date.now()) {
  if (s?.current) return t("s4acc.dev.activeNow");
  const at = s?.lastActiveAt || s?.createdAt;
  return at ? formatRelativeTime(at, locale, { now, numeric: "always" }) : "";
}

export function sessionSub(t, s, locale, { ip = false } = {}) {
  return [sessionPlace(s, locale), ip ? maskIp(s?.ip) : "", sessionWhen(t, s, locale)].filter(Boolean);
}

export function sessionIconKind(s) {
  return sessionKind(s).kind;
}

/** { years, days } since `iso` (whole days). */
export function membershipParts(iso, now = Date.now()) {
  const start = Date.parse(iso || "");
  if (!Number.isFinite(start) || start > now) return null;
  const a = new Date(start);
  const b = new Date(now);
  let years = b.getFullYear() - a.getFullYear();
  const anniversary = new Date(a);
  anniversary.setFullYear(a.getFullYear() + years);
  if (anniversary.getTime() > now) {
    years -= 1;
    anniversary.setFullYear(a.getFullYear() + years);
  }
  const days = Math.floor((now - anniversary.getTime()) / 86400000);
  return { years: Math.max(0, years), days: Math.max(0, days) };
}

export function membershipText(t, iso, now = Date.now()) {
  const m = membershipParts(iso, now);
  if (!m) return "";
  if (m.years && m.days) return t("s4acc.acc.memberYD", { years: m.years, days: m.days });
  if (m.years) return t("s4acc.acc.memberY", { years: m.years });
  return t("s4acc.acc.memberD", { days: m.days });
}

export function longDate(iso, locale) {
  return iso ? formatDate(iso, locale, { day: "numeric", month: "long", year: "numeric" }) : "";
}
